"""Dish classifier v2: stronger backbone, validation-based checkpoint selection.

Changes vs train_food101.py (v1, EfficientNet-B0 @224, 88.7% top-1):
- Backbone choice (default EfficientNetV2-S @288: ImageNet top-1 84.2% vs B0's 77.7%, 21M params).
- 5% of the *training* images held out (stratified) as validation. The best epoch is picked on
  validation, and the official test split is scored once at the end, so the test number is untouched.
- No weight decay on norm/bias parameters.
- GPU memory cap, progress.txt, keep-awake (overnight runs).

    python scripts/train_food101_v2.py                  # defaults below
    python scripts/train_food101_v2.py --arch efficientnet_b2 --img-size 288
"""
from common import Progress, cap_threads, keep_awake

cap_threads()

import argparse
import csv
import json
import random
import time
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Subset
from torch.utils.tensorboard import SummaryWriter
from torchvision import datasets, models
from torchvision.transforms import v2 as T

from train_food101 import MEAN, ROOT, STD, to_gpu  # noqa: F401  (shared GPU-side normalization)

ARCHS = {
    "efficientnet_v2_s": (models.efficientnet_v2_s, models.EfficientNet_V2_S_Weights.IMAGENET1K_V1),
    "efficientnet_b2": (models.efficientnet_b2, models.EfficientNet_B2_Weights.IMAGENET1K_V1),
    "efficientnet_b0": (models.efficientnet_b0, models.EfficientNet_B0_Weights.IMAGENET1K_V1),
    "convnext_tiny": (models.convnext_tiny, models.ConvNeXt_Tiny_Weights.IMAGENET1K_V1),
}


def build_model(arch: str, num_classes: int, pretrained: bool = True) -> nn.Module:
    fn, w = ARCHS[arch]
    m = fn(weights=w if pretrained else None)
    head = m.classifier[-1]
    m.classifier[-1] = nn.Linear(head.in_features, num_classes)
    return m


def split_train_val(targets, frac, seed):
    by_cls = {}
    for i, t in enumerate(targets):
        by_cls.setdefault(t, []).append(i)
    rng = random.Random(seed)
    tr, va = [], []
    for idx in by_cls.values():
        rng.shuffle(idx)
        k = max(1, int(round(len(idx) * frac)))
        va += idx[:k]; tr += idx[k:]
    return tr, va


@torch.no_grad()
def evaluate(model, loader, device):
    model.eval()
    top1 = top5 = n = 0
    for x, y in loader:
        x = to_gpu(x, device); y = y.to(device, non_blocking=True)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            pred5 = model(x).topk(5, dim=1).indices
        top1 += (pred5[:, 0] == y).sum().item()
        top5 += (pred5 == y[:, None]).any(dim=1).sum().item()
        n += y.numel()
    model.train()
    return top1 / n, top5 / n


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--arch", default="efficientnet_v2_s", choices=list(ARCHS))
    p.add_argument("--img-size", type=int, default=288)
    p.add_argument("--epochs", type=int, default=15)
    p.add_argument("--batch-size", type=int, default=32)
    p.add_argument("--lr", type=float, default=3e-4)
    p.add_argument("--weight-decay", type=float, default=0.05)
    p.add_argument("--val-frac", type=float, default=0.05)
    p.add_argument("--workers", type=int, default=3)
    p.add_argument("--gpu-mem-frac", type=float, default=0.6)
    p.add_argument("--run", default=None)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--smoke", action="store_true")
    args = p.parse_args()
    run = args.run or f"food101_{args.arch}_{args.img_size}"

    keep_awake()
    random.seed(args.seed); torch.manual_seed(args.seed)
    device = torch.device("cuda")
    torch.cuda.set_per_process_memory_fraction(args.gpu_mem_frac)
    torch.backends.cudnn.benchmark = True
    out = ROOT / "runs" / run
    out.mkdir(parents=True, exist_ok=True)

    train_tf = T.Compose([T.RandomResizedCrop(args.img_size, scale=(0.35, 1.0), antialias=True),
                          T.RandomHorizontalFlip(), T.TrivialAugmentWide(), T.PILToTensor()])
    test_tf = T.Compose([T.Resize(int(args.img_size * 256 / 224), antialias=True),
                         T.CenterCrop(args.img_size), T.PILToTensor()])
    data = ROOT / "data"
    full_train = datasets.Food101(data, split="train", transform=train_tf)
    full_val = datasets.Food101(data, split="train", transform=test_tf)  # same files, test-style transform
    test_ds = datasets.Food101(data, split="test", transform=test_tf)
    tr_idx, va_idx = split_train_val(full_train._labels, args.val_frac, args.seed)
    if args.smoke:
        tr_idx, va_idx = tr_idx[:args.batch_size * 30], va_idx[:512]
    (out / "classes.json").write_text(json.dumps(full_train.classes))

    # Workers are NOT persistent: training and validation workers must never coexist, because each
    # Windows worker process reserves ~1.4 GB and RAM (commit) is the tightest resource on this PC.
    train_dl = DataLoader(Subset(full_train, tr_idx), args.batch_size, shuffle=True, drop_last=True,
                          num_workers=args.workers, persistent_workers=False)
    val_dl = DataLoader(Subset(full_val, va_idx), args.batch_size * 2, num_workers=args.workers)

    model = build_model(args.arch, 101).to(device).to(memory_format=torch.channels_last)
    decay = [p for p in model.parameters() if p.ndim >= 2]
    no_decay = [p for p in model.parameters() if p.ndim < 2]
    opt = torch.optim.AdamW([{"params": decay, "weight_decay": args.weight_decay},
                             {"params": no_decay, "weight_decay": 0.0}], lr=args.lr)
    spe = len(train_dl); total = args.epochs * spe; warm = spe
    sched = torch.optim.lr_scheduler.SequentialLR(opt, [
        torch.optim.lr_scheduler.LinearLR(opt, 0.01, 1.0, warm),
        torch.optim.lr_scheduler.CosineAnnealingLR(opt, max(1, total - warm))], milestones=[warm])
    loss_fn = nn.CrossEntropyLoss(label_smoothing=0.1)

    tb = SummaryWriter(out / "tb", flush_secs=15)
    prog = Progress(out, total, tb, note=" (training; + ~1 min validation per epoch)")
    with open(out / "log.csv", "w", newline="") as f:
        csv.writer(f).writerow(["epoch", "train_loss", "val_top1", "val_top5", "train_sec"])
    print(f"{args.arch} @{args.img_size}: {len(tr_idx)} train / {len(va_idx)} val images, "
          f"{spe} steps/epoch x {args.epochs}", flush=True)

    best, step = -1.0, 0
    for epoch in range(args.epochs):
        t0, running, seen = time.time(), 0.0, 0
        for i, (x, y) in enumerate(train_dl):
            x = to_gpu(x, device); y = y.to(device, non_blocking=True)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                loss = loss_fn(model(x), y)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step(); sched.step(); step += 1
            running += loss.item() * y.numel(); seen += y.numel()
            if step % (10 if args.smoke else 50) == 0:
                el = time.time() - t0
                tb.add_scalar("train/loss", running / seen, step)
                tb.add_scalar("train/img_per_sec", seen / el, step)
                tb.add_scalar("train/lr", sched.get_last_lr()[0], step)
                tb.add_scalar("gpu/reserved_gb", torch.cuda.memory_reserved() / 1e9, step)
                print(prog.update(step, f"epoch {epoch+1}/{args.epochs}",
                                  f"| loss {running/seen:.3f} | {seen/el:.0f} img/s"), flush=True)
        train_sec = time.time() - t0
        v1, v5 = evaluate(model, val_dl, device)
        tb.add_scalar("val/top1", v1, epoch + 1); tb.add_scalar("val/top5", v5, epoch + 1); tb.flush()
        with open(out / "log.csv", "a", newline="") as f:
            csv.writer(f).writerow([epoch + 1, f"{running/seen:.4f}", f"{v1:.4f}", f"{v5:.4f}", f"{train_sec:.0f}"])
        tag = ""
        if v1 > best:
            best = v1
            torch.save(model.state_dict(), out / "best_weights.pt")
            tag = "  <- best so far, saved"
        print(f"epoch {epoch+1}: loss {running/seen:.3f} | val top1 {v1:.4f} top5 {v5:.4f} | "
              f"{train_sec/60:.1f} min{tag}", flush=True)

    # Score the selected checkpoint once on the official test split.
    model.load_state_dict(torch.load(out / "best_weights.pt", map_location=device))
    test_dl = DataLoader(test_ds if not args.smoke else Subset(test_ds, range(512)), args.batch_size * 2,
                         num_workers=args.workers)
    t1, t5 = evaluate(model, test_dl, device)
    res = {"arch": args.arch, "img_size": args.img_size, "best_val_top1": best, "test_top1": t1, "test_top5": t5}
    (out / "result.json").write_text(json.dumps(res, indent=2))
    tb.add_scalar("test/top1", t1, step); tb.add_scalar("test/top5", t5, step); tb.close()
    prog.update(total, "done")
    print(f"TEST (best-val checkpoint): top1 {t1:.4f} top5 {t5:.4f}", flush=True)


if __name__ == "__main__":
    main()
