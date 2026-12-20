"""VLM v2: better accuracy recipe on top of train_vlm.py (v1).

What changed vs v1 (v1 test: 33% plate-weight error, strict ingredient F1 0.47, dish 83.2%):
- More data: angled photos from Nutrition5k side videos (prep_n5k_side.py), and 200 Food-101 photos per dish (was 100).
- Image encoder can train too, at 1/5 of the learning rate (--train-vision), so it can learn food
  textures and portion cues. Gradient checkpointing keeps memory in budget.
- 500M model option, trained with LoRA (--lora), because full fine-tuning it doesn't fit in memory on this PC.
- Validation split (150 Nutrition5k train plates + 3 Food-101 train photos per dish, never trained on)
  picks the best epoch. The test sets are scored once, at the end, on that checkpoint.
- Lenient ingredient matching ("rice" = "white rice") reported next to the strict one.
- A separate test set of angled photos (n5k_side) to see how it does on phone-like views.
"""
from common import Progress, cap_threads, keep_awake

cap_threads()
import os

os.environ["USE_HUB_KERNELS"] = "NO"  # don't download/run third-party Hub kernels (need Triton; none on Windows)

import argparse
import json
import math
import random
import statistics
import time
from pathlib import Path

import torch
from torch.utils.data import DataLoader
from torch.utils.tensorboard import SummaryWriter
from transformers import AutoModelForImageTextToText, AutoProcessor

from train_vlm import (Q_DISH, Q_ITEMS, ROOT, Collate, Samples, items_target, norm_name, parse_items)

N5K = ROOT / "data" / "nutrition5k"
MODELS = {"256m": "HuggingFaceTB/SmolVLM-256M-Instruct", "500m": "HuggingFaceTB/SmolVLM-500M-Instruct"}


# ----------------------------------------------------------------------------- data
def n5k_overhead(split):
    rows = [json.loads(l) for l in open(N5K / f"{split}.jsonl")]
    return {r["dish_id"]: [dict(kind="items", set="n5k", image=str(N5K / r["image"]), q=Q_ITEMS,
                                a=items_target(r), meta=r)] for r in rows}


def n5k_side(split):
    f = N5K / f"side_{split}.jsonl"
    out = {}
    if f.exists():
        for l in open(f):
            r = json.loads(l)
            out[r["dish_id"]] = [dict(kind="items", set="n5k_side", image=str(N5K / im), q=Q_ITEMS,
                                      a=items_target(r), meta=r) for im in r["images"]]
    return out


def food101(split, per_class, skip, seed):
    """per_class photos per dish, after skipping the first `skip` of a seeded shuffle (keeps val/train disjoint)."""
    base = ROOT / "data" / "food-101"
    by_cls = {}
    for line in open(base / "meta" / f"{split}.txt"):
        by_cls.setdefault(line.split("/")[0], []).append(line.strip())
    rng = random.Random(seed)
    out = []
    for cls, paths in sorted(by_cls.items()):
        rng.shuffle(paths)
        name = cls.replace("_", " ")
        out += [dict(kind="dish", set="food101", image=str(base / "images" / f"{p}.jpg"), q=Q_DISH, a=name,
                     meta={"dish": name}) for p in paths[skip:skip + per_class]]
    return out


def build_sets(args):
    rng = random.Random(args.seed)
    over, side = n5k_overhead("train"), n5k_side("train")
    dish_ids = sorted(set(over) | set(side)); rng.shuffle(dish_ids)
    val_ids = set([d for d in dish_ids if d in over][:args.val_dishes])  # val on overhead plates
    train = []
    for d in dish_ids:
        if d in val_ids:
            continue
        train += over.get(d, []) * args.n5k_repeat + side.get(d, [])
    train += food101("train", args.food101_per_class, skip=args.food101_val_per_class, seed=args.seed)
    val = [s for d in sorted(val_ids) for s in over[d]] + food101("train", args.food101_val_per_class, 0, args.seed)
    test = [s for v in n5k_overhead("test").values() for s in v] + \
           [v[1] for v in n5k_side("test").values()] + \
           food101("test", 5, 0, args.seed)  # same 5/dish Food-101 test photos as v1, for a fair comparison
    # side test uses the middle frame (50%) of each test video: one angled photo per dish
    return train, val, test


# ----------------------------------------------------------------------------- metrics
def names_match(a: str, b: str) -> bool:
    """Lenient: same after normalizing, or one name's words are all inside the other ('rice' vs 'white rice')."""
    if a == b:
        return True
    wa, wb = set(a.split()), set(b.split())
    return bool(wa) and bool(wb) and (wa <= wb or wb <= wa)


def f1(pred, truth, lenient):
    pred, truth = list(pred), list(truth)
    used, tp = set(), 0
    for p in pred:
        for j, t in enumerate(truth):
            if j not in used and (names_match(p, t) if lenient else p == t):
                used.add(j); tp += 1
                break
    return tp, len(pred) - tp, len(truth) - tp


@torch.no_grad()
def evaluate(model, proc, samples, batch, device):
    model.eval()
    by_set = {}
    for s in samples:
        by_set.setdefault(s["set"], []).append(s)
    metrics, shown = {}, {}
    for name, ss in by_set.items():
        dl = DataLoader(Samples(ss, train=False), batch_size=batch, shuffle=False, num_workers=0,
                        collate_fn=Collate(proc, train=False))
        outs = []
        for enc, chunk in dl:
            enc = {k: v.to(device) for k, v in enc.items()}
            with torch.autocast("cuda", dtype=torch.bfloat16):
                o = model.generate(**enc, max_new_tokens=160 if chunk[0]["kind"] == "items" else 16, do_sample=False)
            outs += list(zip(chunk, [t.strip() for t in proc.batch_decode(o[:, enc["input_ids"].shape[1]:],
                                                                             skip_special_tokens=True)]))
        shown[name] = outs[:4]
        if ss[0]["kind"] == "dish":
            metrics[f"{name}/top1"] = sum(norm_name(t) == norm_name(s["meta"]["dish"]) for s, t in outs) / len(outs)
            continue
        valid, pct, ae = 0, [], []
        c = {"strict": [0, 0, 0], "lenient": [0, 0, 0]}
        for s, t in outs:
            truth = [norm_name(i["name"]) for i in s["meta"]["items"]]
            p = parse_items(t)
            if p is None:
                for k in c:
                    c[k][2] += len(truth)
                continue
            valid += 1
            items, total = p
            gt = s["meta"]["total_g"]
            ae.append(abs(total - gt)); pct.append(abs(total - gt) / gt)
            for k in c:
                tp, fp, fn = f1([n for n, _ in items], truth, k == "lenient")
                c[k][0] += tp; c[k][1] += fp; c[k][2] += fn
        metrics[f"{name}/json_valid"] = valid / len(outs)
        metrics[f"{name}/mass_mae_g"] = sum(ae) / max(1, len(ae))
        metrics[f"{name}/mass_pct_err"] = sum(pct) / max(1, len(pct))
        metrics[f"{name}/mass_pct_err_median"] = statistics.median(pct) if pct else 1.0
        for k, (tp, fp, fn) in c.items():
            pr, rc = tp / max(1, tp + fp), tp / max(1, tp + fn)
            metrics[f"{name}/ingredient_f1_{k}"] = 2 * pr * rc / max(1e-9, pr + rc)
    model.train()
    return metrics, shown


def val_score(m):
    """One number to pick the best epoch: dish accuracy, lenient ingredient F1 and portion accuracy, equally weighted."""
    return (m.get("food101/top1", 0) + m.get("n5k/ingredient_f1_lenient", 0)
            + max(0.0, 1 - m.get("n5k/mass_pct_err", 1))) / 3


# ----------------------------------------------------------------------------- main
def main():
    p = argparse.ArgumentParser()
    p.add_argument("--model", default="256m", choices=list(MODELS))
    p.add_argument("--run", default=None)
    p.add_argument("--epochs", type=int, default=5)
    p.add_argument("--batch-size", type=int, default=8)
    p.add_argument("--grad-accum", type=int, default=2)
    p.add_argument("--lr", type=float, default=5e-5)
    p.add_argument("--vision-lr-mult", type=float, default=0.2)
    p.add_argument("--train-vision", action="store_true")
    p.add_argument("--lora", action="store_true", help="LoRA on the language model (+ full connector); for 500M")
    p.add_argument("--lora-r", type=int, default=64)
    p.add_argument("--grad-ckpt", action="store_true")
    p.add_argument("--weight-decay", type=float, default=0.01)
    p.add_argument("--warmup-frac", type=float, default=0.05)
    p.add_argument("--n5k-repeat", type=int, default=2)
    p.add_argument("--food101-per-class", type=int, default=200)
    p.add_argument("--food101-val-per-class", type=int, default=3)
    p.add_argument("--val-dishes", type=int, default=150)
    p.add_argument("--eval-batch", type=int, default=24)
    p.add_argument("--workers", type=int, default=1)
    p.add_argument("--gpu-mem-frac", type=float, default=0.65)
    p.add_argument("--log-every", type=int, default=20)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--smoke", action="store_true")
    p.add_argument("--eval-model", type=Path, help="only score this saved model on the test sets")
    args = p.parse_args()
    skip = ROOT / "runs" / f"SKIP_{args.model}"
    if skip.exists() and not args.eval_model:  # lets the overnight queue drop a job without stopping the queue
        print(f"skipped: {skip} exists", flush=True)
        return
    run = args.run or f"vlm_{args.model}" + ("_vision" if args.train_vision else "") + ("_lora" if args.lora else "")
    if args.smoke:
        run += "_smoke"

    keep_awake()
    random.seed(args.seed); torch.manual_seed(args.seed)
    device = torch.device("cuda")
    torch.cuda.set_per_process_memory_fraction(args.gpu_mem_frac)
    out = ROOT / "runs" / run
    out.mkdir(parents=True, exist_ok=True)
    tb = SummaryWriter(out / "tb", flush_secs=15)

    src = str(args.eval_model) if args.eval_model else MODELS[args.model]
    proc = AutoProcessor.from_pretrained(src)
    proc.image_processor.do_image_splitting = False
    model = AutoModelForImageTextToText.from_pretrained(src, dtype=torch.float32).to(device)

    train, val, test = build_sets(args)
    if args.smoke:
        random.shuffle(train); train = train[:args.batch_size * 40]; args.epochs = 1
        val = val[:24] + val[-24:]; test = [s for s in test if s["set"] == "n5k_side"][:24] + test[-24:]
    sets = lambda xs: {k: sum(1 for s in xs if s["set"] == k) for k in ("n5k", "n5k_side", "food101")}
    print(f"train {len(train)} {sets(train)} | val {sets(val)} | test {sets(test)}", flush=True)

    def log_eval(samples, step, tag):
        t = time.time()
        m, shown = evaluate(model, proc, samples, args.eval_batch, device)
        prefix = "val" if tag.startswith("val") else "test"
        for k, v in m.items():
            tb.add_scalar(f"{prefix}/{k}", v, step)
        md = ["| set | truth | prediction |", "|---|---|---|"]
        for name, rows in shown.items():
            md += [f"| {name} | `{s['a']}` | `{pred}` |" for s, pred in rows]
        tb.add_text(f"{prefix}_samples", "\n".join(md), step); tb.flush()
        print(f"[{tag}] step {step} ({(time.time()-t)/60:.1f} min): " +
              ", ".join(f"{k} {v:.3f}" for k, v in sorted(m.items())), flush=True)
        with open(out / "eval.jsonl", "a") as f:
            f.write(json.dumps({"step": step, "tag": tag, **m}) + "\n")
        return m

    if args.eval_model:
        m = log_eval(test, 0, "test")
        (out / "result.json").write_text(json.dumps({"model": str(args.eval_model), "test": m}, indent=2))
        return

    # --- what trains
    vision = model.model.vision_model
    vision.requires_grad_(args.train_vision)
    if args.lora:
        from peft import LoraConfig, get_peft_model
        cfg = LoraConfig(r=args.lora_r, lora_alpha=2 * args.lora_r, lora_dropout=0.05,
                         target_modules=r".*text_model.*\.(q_proj|k_proj|v_proj|o_proj|gate_proj|up_proj|down_proj)",
                         modules_to_save=["connector"])
        model = get_peft_model(model, cfg)
        vision = model.base_model.model.model.vision_model
    if args.grad_ckpt:
        model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        model.enable_input_require_grads()
    vis_ids = {id(p) for p in vision.parameters()}
    groups = {}
    for n, p_ in model.named_parameters():
        if not p_.requires_grad:
            continue
        key = ("vision" if id(p_) in vis_ids else "main", p_.ndim >= 2)
        groups.setdefault(key, []).append(p_)
    opt = torch.optim.AdamW([{"params": ps, "lr": args.lr * (args.vision_lr_mult if k[0] == "vision" else 1),
                              "weight_decay": args.weight_decay if k[1] else 0.0} for k, ps in groups.items()],
                            lr=args.lr)
    trainable = [p_ for ps in groups.values() for p_ in ps]
    print(f"trainable params: {sum(p_.numel() for p_ in trainable)/1e6:.0f}M "
          f"(vision {'on' if args.train_vision else 'frozen'}, lora {'on' if args.lora else 'off'})", flush=True)

    dl = DataLoader(Samples(train, train=True), batch_size=args.batch_size, shuffle=True, drop_last=True,
                    num_workers=args.workers, persistent_workers=False, collate_fn=Collate(proc, train=True))
    total = args.epochs * (len(dl) // args.grad_accum)
    warm = max(1, int(args.warmup_frac * total))
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda s: (s + 1) / warm if s < warm else 0.5 * (1 + math.cos(math.pi * (s - warm) / max(1, total - warm))))
    prog = Progress(out, total, tb, note=" (training only; + ~1-2 min validation per epoch, ~5 min final test)")
    print(f"{total} optimizer steps ({len(dl)} batches/epoch x {args.epochs} epochs)", flush=True)

    best, step, t_log, seen = -1.0, 0, time.time(), 0
    model.train(); opt.zero_grad(set_to_none=True)
    for epoch in range(args.epochs):
        for b, (enc, _) in enumerate(dl):
            enc = {k: v.to(device, non_blocking=True) for k, v in enc.items()}
            with torch.autocast("cuda", dtype=torch.bfloat16):
                loss = model(**enc).loss
            (loss / args.grad_accum).backward()
            seen += enc["input_ids"].shape[0]
            if (b + 1) % args.grad_accum:
                continue
            gn = torch.nn.utils.clip_grad_norm_(trainable, 1.0)
            opt.step(); sched.step(); opt.zero_grad(set_to_none=True); step += 1
            if step % args.log_every == 0 or step == total:
                sps = seen / (time.time() - t_log); t_log, seen = time.time(), 0
                for k, v in {"train/loss": loss.item(), "train/lr": sched.get_last_lr()[0], "train/grad_norm": gn.item(),
                             "train/samples_per_sec": sps, "gpu/mem_gb": torch.cuda.max_memory_allocated() / 1e9,
                             "gpu/reserved_gb": torch.cuda.memory_reserved() / 1e9}.items():
                    tb.add_scalar(k, v, step)
                print(prog.update(step, f"epoch {epoch+1}/{args.epochs}",
                                  f"| loss {loss.item():.3f} | {sps:.1f} samples/s"), flush=True)
                tb.flush()
            if step >= total:
                break
        m = log_eval(val, step, f"val epoch {epoch+1}")
        score = val_score(m)
        tb.add_scalar("val/score", score, step)
        if score > best:
            best = score
            # LoRA: save just the adapters (small); they are merged into the base model at the end.
            model.save_pretrained(out / ("best_adapter" if args.lora else "best_model"))
            print(f"  val score {score:.4f} <- best so far, saved", flush=True)

    # Final: score the best (validation-selected) model once on the test sets.
    del model, opt
    torch.cuda.empty_cache()
    if args.lora:
        from peft import PeftModel
        base = AutoModelForImageTextToText.from_pretrained(MODELS[args.model], dtype=torch.float32)
        merged = PeftModel.from_pretrained(base, out / "best_adapter").merge_and_unload()
        merged.save_pretrained(out / "best_model")
        del base, merged
    proc.save_pretrained(out / "best_model")
    model = AutoModelForImageTextToText.from_pretrained(out / "best_model", dtype=torch.float32).to(device)
    m = log_eval(test, step, "test (best val checkpoint)")
    (out / "result.json").write_text(json.dumps({"run": run, "best_val_score": best, "test": m}, indent=2))
    prog.update(total, "done")
    tb.close()
    print(f"done -> {out/'best_model'}", flush=True)


if __name__ == "__main__":
    main()
