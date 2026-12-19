"""Fine-tune an ImageNet-pretrained EfficientNet-B0 on Food-101 (101 dishes).

Usage (after `. .\\activate-env.ps1`):
    python scripts/train_food101.py --epochs 12
    python scripts/train_food101.py --resume runs/food101_effb0/last.pt

Why these choices:
- EfficientNet-B0 (torchvision, BSD): ~5M params / ~20 MB, built for mobile,
  converts cleanly to Core ML.
- Fine-tuning: start from ImageNet weights so the model already knows edges,
  textures and shapes; we only teach it the 101 dishes.
- bf16 autocast ("mixed precision"): roughly halves memory and speeds up
  matmuls on RTX 50-series tensor cores with no accuracy loss in practice.
- Label smoothing + light augmentation: reduce over-confidence/overfitting.
Food-101 only has official train/test splits, so the test split is used for
reporting per-epoch accuracy; we keep the final epoch (no picking the best
test epoch), so the reported number is not cherry-picked.
"""
import os

# Windows starts each data-loader worker as a fresh Python process. By default every
# one of them gets math-library thread pools sized for all 24 CPU threads, and each
# pool reserves memory up front. That ran the laptop out of memory, so: 1 thread each.
for _v in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_v, "1")

import argparse
import csv
import json
import time
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torch.utils.tensorboard import SummaryWriter
from torchvision import datasets, models
from torchvision.transforms import v2 as T

ROOT = Path(__file__).resolve().parent.parent
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]  # ImageNet stats the backbone was trained with


def build_loaders(args):
    train_tf = T.Compose([
        T.RandomResizedCrop(args.img_size, scale=(0.35, 1.0), antialias=True),
        T.RandomHorizontalFlip(),
        T.TrivialAugmentWide(),
        T.PILToTensor(),  # stays uint8: 4x less memory between processes; normalized on the GPU
    ])
    test_tf = T.Compose([
        T.Resize(int(args.img_size * 256 / 224), antialias=True),
        T.CenterCrop(args.img_size),
        T.PILToTensor(),
    ])
    data_root = ROOT / "data"
    train_ds = datasets.Food101(data_root, split="train", transform=train_tf)
    test_ds = datasets.Food101(data_root, split="test", transform=test_tf)
    # Train workers stay alive between epochs (saves start-up time); test workers are
    # started only while evaluating so both sets never hold memory at the same time.
    train_dl = DataLoader(train_ds, args.batch_size, shuffle=True, drop_last=True,
                          num_workers=args.workers, persistent_workers=args.workers > 0)
    test_dl = DataLoader(test_ds, args.batch_size * 2, shuffle=False,
                         num_workers=args.workers, persistent_workers=False)
    return train_ds, train_dl, test_dl


def build_model(num_classes: int) -> nn.Module:
    m = models.efficientnet_b0(weights=models.EfficientNet_B0_Weights.IMAGENET1K_V1)
    m.classifier[1] = nn.Linear(m.classifier[1].in_features, num_classes)
    return m


_mean = _std = None


def to_gpu(x: torch.Tensor, device) -> torch.Tensor:
    """uint8 NCHW batch -> normalized float on the GPU, channels_last for faster convs."""
    global _mean, _std
    if _mean is None:
        _mean = torch.tensor(MEAN, device=device).view(1, 3, 1, 1)
        _std = torch.tensor(STD, device=device).view(1, 3, 1, 1)
    x = x.to(device, non_blocking=True).float().div_(255).sub_(_mean).div_(_std)
    return x.contiguous(memory_format=torch.channels_last)


@torch.no_grad()
def evaluate(model, loader, device, max_batches=None):
    model.eval()
    top1 = top5 = n = 0
    for b, (x, y) in enumerate(loader):
        if max_batches is not None and b == max_batches:
            break
        x = to_gpu(x, device)
        y = y.to(device, non_blocking=True)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            logits = model(x)
        pred5 = logits.topk(5, dim=1).indices
        top1 += (pred5[:, 0] == y).sum().item()
        top5 += (pred5 == y[:, None]).any(dim=1).sum().item()
        n += y.numel()
    return top1 / n, top5 / n


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--epochs", type=int, default=12)
    p.add_argument("--batch-size", type=int, default=128)
    p.add_argument("--lr", type=float, default=1e-3)
    p.add_argument("--weight-decay", type=float, default=0.05)
    p.add_argument("--img-size", type=int, default=224)
    p.add_argument("--workers", type=int, default=6)
    p.add_argument("--run", default="food101_effb0")
    p.add_argument("--resume", type=Path)
    p.add_argument("--smoke", action="store_true", help="30 train steps + 10 test batches, to check memory")
    args = p.parse_args()

    assert torch.cuda.is_available(), "CUDA GPU not visible to PyTorch"
    device = torch.device("cuda")
    torch.backends.cudnn.benchmark = True  # pick fastest conv kernels for fixed input size
    out = ROOT / "runs" / args.run
    out.mkdir(parents=True, exist_ok=True)

    train_ds, train_dl, test_dl = build_loaders(args)
    (out / "classes.json").write_text(json.dumps(train_ds.classes))
    model = build_model(len(train_ds.classes)).to(device).to(memory_format=torch.channels_last)

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.weight_decay)
    steps_per_epoch = len(train_dl)
    total = args.epochs * steps_per_epoch
    warmup = steps_per_epoch  # 1 epoch linear warmup, then cosine decay
    sched = torch.optim.lr_scheduler.SequentialLR(opt, [
        torch.optim.lr_scheduler.LinearLR(opt, 0.01, 1.0, warmup),
        torch.optim.lr_scheduler.CosineAnnealingLR(opt, total - warmup),
    ], milestones=[warmup])
    loss_fn = nn.CrossEntropyLoss(label_smoothing=0.1)

    start_epoch = 0
    if args.resume:
        ck = torch.load(args.resume, map_location=device)
        model.load_state_dict(ck["model"]); opt.load_state_dict(ck["opt"]); sched.load_state_dict(ck["sched"])
        start_epoch = ck["epoch"] + 1
        print(f"resumed from epoch {start_epoch}")

    log_path = out / "log.csv"
    new_log = not log_path.exists() or not args.resume
    with open(log_path, "w" if new_log else "a", newline="") as f:
        if new_log:
            csv.writer(f).writerow(["epoch", "train_loss", "test_top1", "test_top5", "train_sec", "eval_sec"])

    tb = SummaryWriter(out / "tb")  # live charts: tensorboard --logdir runs
    print(f"{len(train_ds)} train images, {steps_per_epoch} steps/epoch, {args.epochs} epochs", flush=True)
    t_all = time.time()
    for epoch in range(start_epoch, args.epochs):
        model.train()
        t0, running, seen = time.time(), 0.0, 0
        for i, (x, y) in enumerate(train_dl):
            x = to_gpu(x, device)
            y = y.to(device, non_blocking=True)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                loss = loss_fn(model(x), y)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step(); sched.step()
            running += loss.item() * y.numel(); seen += y.numel()
            if args.smoke and i == 29:
                break
            if (i + 1) % 100 == 0:
                el = time.time() - t0
                gstep = epoch * steps_per_epoch + i + 1
                tb.add_scalar("train/loss", running / seen, gstep)
                tb.add_scalar("train/img_per_sec", seen / el, gstep)
                tb.add_scalar("train/lr", sched.get_last_lr()[0], gstep)
                print(f"  ep {epoch+1} step {i+1}/{steps_per_epoch}  loss {running/seen:.3f}  "
                      f"{seen/el:.0f} img/s  epoch ETA {(steps_per_epoch-i-1)*el/(i+1)/60:.1f} min", flush=True)
        train_sec = time.time() - t0
        t1 = time.time()
        top1, top5 = evaluate(model, test_dl, device, max_batches=10 if args.smoke else None)
        eval_sec = time.time() - t1
        print(f"epoch {epoch+1}/{args.epochs}: loss {running/seen:.3f}  test top1 {top1:.4f} top5 {top5:.4f}  "
              f"train {train_sec/60:.1f} min, eval {eval_sec/60:.1f} min, "
              f"peak VRAM {torch.cuda.max_memory_allocated()/1e9:.1f} GB", flush=True)
        tb.add_scalar("test/top1", top1, epoch + 1)
        tb.add_scalar("test/top5", top5, epoch + 1)
        tb.flush()
        with open(log_path, "a", newline="") as f:
            csv.writer(f).writerow([epoch + 1, f"{running/seen:.4f}", f"{top1:.4f}", f"{top5:.4f}",
                                    f"{train_sec:.0f}", f"{eval_sec:.0f}"])
        torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(),
                    "epoch": epoch, "args": vars(args) | {"resume": None}}, out / "last.pt")

    tb.close()
    torch.save(model.state_dict(), out / "final_weights.pt")
    print(f"done in {(time.time()-t_all)/60:.1f} min -> {out/'final_weights.pt'}")


if __name__ == "__main__":
    main()
