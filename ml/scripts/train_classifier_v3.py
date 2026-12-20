"""Dish classifier v3: Food-101 + everyday Indian dishes (Wikimedia Commons), for the Core ML build.

Starts from v2 (EfficientNetV2-S @288, 91.1% Food-101 top-1). The 101 existing output rows are
copied, and a new row is added for each Indian dish not already in Food-101, so the model keeps
what it knows and only has to learn the new dishes plus the shared features.

Data: a subsample of Food-101 train (per class) + the Commons photos (collect_indian_train.py),
oversampled because there are far fewer of them. Validation: 3% of the Food-101 subsample and 12%
of each Indian dish (same split rule and seed as train_vlm_v2.py --indian). Test: the full Food-101
test split (comparable to v2); the in-the-wild Indian test is run afterwards by e2e_harness.py.

    python scripts/train_classifier_v3.py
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
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torch.utils.tensorboard import SummaryWriter
from torchvision.transforms import v2 as T

from train_food101 import ROOT, to_gpu
from train_food101_v2 import build_model, evaluate

F101 = ROOT / "data" / "food-101"


class Files(Dataset):
    def __init__(self, items, tf):
        self.items, self.tf = items, tf

    def __len__(self):
        return len(self.items)

    def __getitem__(self, i):
        path, y = self.items[i]
        return self.tf(Image.open(path).convert("RGB")), y


def food101_split(split, classes):
    by = {}
    for line in open(F101 / "meta" / f"{split}.txt"):
        by.setdefault(line.split("/")[0], []).append(F101 / "images" / f"{line.strip()}.jpg")
    return {c: by[c] for c in classes if c in by}  # Food-101 dishes only (an init may already hold Indian ones)


def indian_split(val_frac, seed):
    """Same pool and split as train_vlm_v2.indian_by_dish()."""
    from train_vlm_v2 import indian_by_dish
    tr, va = {}, {}
    for dish, (t, v) in indian_by_dish(val_frac, seed).items():
        tr[dish] = [ROOT / "data" / r["file"] for r in t]
        va[dish] = [ROOT / "data" / r["file"] for r in v]
    return tr, va


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--init", type=Path, default=ROOT / "runs" / "food101_efficientnet_v2_s_288")
    p.add_argument("--img-size", type=int, default=288)
    p.add_argument("--epochs", type=int, default=5)
    p.add_argument("--batch-size", type=int, default=32)
    p.add_argument("--lr", type=float, default=1e-4)
    p.add_argument("--head-lr-mult", type=float, default=10.0)
    p.add_argument("--weight-decay", type=float, default=0.05)
    p.add_argument("--food101-per-class", type=int, default=300)
    p.add_argument("--indian-per-dish", type=int, default=400,
                   help="training samples per Indian dish per epoch (class-balanced, repeats small dishes)")
    p.add_argument("--workers", type=int, default=3)
    p.add_argument("--gpu-mem-frac", type=float, default=0.6)
    p.add_argument("--run", default="classifier_v3_indian")
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--smoke", action="store_true")
    args = p.parse_args()

    keep_awake()
    random.seed(args.seed); torch.manual_seed(args.seed)
    device = torch.device("cuda")
    torch.cuda.set_per_process_memory_fraction(args.gpu_mem_frac)
    torch.backends.cudnn.benchmark = True
    out = ROOT / "runs" / args.run
    out.mkdir(parents=True, exist_ok=True)

    old_classes = json.loads((args.init / "classes.json").read_text())
    ind_tr, ind_va = indian_split(0.12, args.seed)
    new = [d for d in sorted(ind_tr) if d.replace(" ", "_") not in old_classes]
    classes = old_classes + [d.replace(" ", "_") for d in new]
    idx = {c: i for i, c in enumerate(classes)}
    (out / "classes.json").write_text(json.dumps(classes))

    rng = random.Random(args.seed)
    f101 = food101_split("train", old_classes)  # dict of the Food-101 classes present
    train, val = [], []
    for c, paths in f101.items():
        paths = paths[:]; rng.shuffle(paths)
        take = paths[:args.food101_per_class]
        k = max(1, int(len(take) * 0.03))
        val += [(q, idx[c]) for q in take[:k]]
        train += [(q, idx[c]) for q in take[k:]]
    for d in sorted(ind_tr):  # every Indian dish, also ones the init model already knows (v4 from v3)
        y = idx[d.replace(" ", "_")]
        rep, rest = divmod(args.indian_per_dish, len(ind_tr[d]))
        train += [(q, y) for q in ind_tr[d] * rep + rng.sample(ind_tr[d], rest)]
        val += [(q, y) for q in ind_va[d]]
    test = [(q, idx[c]) for c, paths in food101_split("test", old_classes).items() for q in paths]
    if args.smoke:
        rng.shuffle(train); train, val, test = train[:args.batch_size * 30], val[:256], test[:256]

    train_tf = T.Compose([T.RandomResizedCrop(args.img_size, scale=(0.35, 1.0), antialias=True),
                          T.RandomHorizontalFlip(), T.TrivialAugmentWide(), T.PILToTensor()])
    test_tf = T.Compose([T.Resize(int(args.img_size * 256 / 224), antialias=True),
                         T.CenterCrop(args.img_size), T.PILToTensor()])
    # Non-persistent workers: train and val workers never coexist (RAM commit is tight on this PC).
    train_dl = DataLoader(Files(train, train_tf), args.batch_size, shuffle=True, drop_last=True,
                          num_workers=args.workers, persistent_workers=False)
    val_dl = DataLoader(Files(val, test_tf), args.batch_size * 2, num_workers=args.workers)

    model = build_model("efficientnet_v2_s", len(classes), pretrained=False)
    sd = torch.load(args.init / "best_weights.pt", map_location="cpu")
    w, b = sd.pop("classifier.1.weight"), sd.pop("classifier.1.bias")
    model.load_state_dict(sd, strict=False)
    with torch.no_grad():  # keep the 101 known dishes; new rows start small and learn fast (head LR x10)
        model.classifier[1].weight[: len(old_classes)] = w
        model.classifier[1].bias[: len(old_classes)] = b
        model.classifier[1].weight[len(old_classes):].normal_(0, 0.01)
        model.classifier[1].bias[len(old_classes):].fill_(float(b.mean()))
    model = model.to(device).to(memory_format=torch.channels_last)

    head = list(model.classifier.parameters())
    head_ids = {id(q) for q in head}
    body = [q for q in model.parameters() if id(q) not in head_ids]
    opt = torch.optim.AdamW([
        {"params": [q for q in body if q.ndim >= 2], "weight_decay": args.weight_decay},
        {"params": [q for q in body if q.ndim < 2], "weight_decay": 0.0},
        {"params": head, "lr": args.lr * args.head_lr_mult, "weight_decay": 0.0}], lr=args.lr)
    spe = len(train_dl); total = args.epochs * spe; warm = max(1, spe // 4)
    sched = torch.optim.lr_scheduler.SequentialLR(opt, [
        torch.optim.lr_scheduler.LinearLR(opt, 0.05, 1.0, warm),
        torch.optim.lr_scheduler.CosineAnnealingLR(opt, max(1, total - warm))], milestones=[warm])
    loss_fn = nn.CrossEntropyLoss(label_smoothing=0.1)
    tb = SummaryWriter(out / "tb", flush_secs=15)
    prog = Progress(out, total, tb, note=" (training; + ~1 min validation per epoch)")
    with open(out / "log.csv", "w", newline="") as f:
        csv.writer(f).writerow(["epoch", "train_loss", "val_top1", "val_top5", "train_sec"])
    print(f"{len(classes)} classes (+{len(new)} Indian: {', '.join(new)}) | {len(train)} train / "
          f"{len(val)} val / {len(test)} test | {spe} steps/epoch x {args.epochs}", flush=True)

    best, step = -1.0, 0
    for epoch in range(args.epochs):
        t0, running, seen = time.time(), 0.0, 0
        for x, y in train_dl:
            x = to_gpu(x, device); y = y.to(device, non_blocking=True)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                loss = loss_fn(model(x), y)
            opt.zero_grad(set_to_none=True); loss.backward(); opt.step(); sched.step(); step += 1
            running += loss.item() * y.numel(); seen += y.numel()
            if step % (10 if args.smoke else 50) == 0:
                el = time.time() - t0
                tb.add_scalar("train/loss", running / seen, step); tb.add_scalar("train/img_per_sec", seen / el, step)
                print(prog.update(step, f"epoch {epoch+1}/{args.epochs}",
                                  f"| loss {running/seen:.3f} | {seen/el:.0f} img/s"), flush=True)
        v1, v5 = evaluate(model, val_dl, device)
        tb.add_scalar("val/top1", v1, epoch + 1); tb.add_scalar("val/top5", v5, epoch + 1); tb.flush()
        with open(out / "log.csv", "a", newline="") as f:
            csv.writer(f).writerow([epoch + 1, f"{running/seen:.4f}", f"{v1:.4f}", f"{v5:.4f}", f"{time.time()-t0:.0f}"])
        tag = ""
        if v1 > best:
            best = v1; torch.save(model.state_dict(), out / "best_weights.pt"); tag = "  <- best so far, saved"
        print(f"epoch {epoch+1}: val top1 {v1:.4f} top5 {v5:.4f}{tag}", flush=True)

    model.load_state_dict(torch.load(out / "best_weights.pt", map_location=device))
    t1, t5 = evaluate(model, DataLoader(Files(test, test_tf), args.batch_size * 2, num_workers=args.workers), device)
    res = {"classes": len(classes), "new_indian": new, "best_val_top1": best, "food101_test_top1": t1,
           "food101_test_top5": t5}
    (out / "result.json").write_text(json.dumps(res, indent=2))
    prog.update(total, "done")
    print(f"TEST Food-101 (best-val checkpoint): top1 {t1:.4f} top5 {t5:.4f}", flush=True)


if __name__ == "__main__":
    main()
