"""Fine-tune SmolVLM-256M-Instruct to (a) name a dish and (b) list foods + grams from one photo.

Usage (after `. .\\activate-env.ps1`):
    python scripts/train_vlm.py --baseline-only     # score the untuned model, no training
    python scripts/train_vlm.py --smoke             # a few steps + tiny eval, to time it
    python scripts/train_vlm.py                     # full run
Watch:  Get-Content runs\\smolvlm256_n5k\\progress.txt   |   tensorboard --logdir runs --reload_interval 15
See TRAINING_NOTES_VLM.md for why every setting is what it is.
"""
import os

for _v in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_v, "1")  # Windows: one math thread per loader process, or RAM runs out
# transformers otherwise downloads and runs optimized "hub kernels" (third-party code from the Hub,
# needing Triton, which has no official Windows build). Plain PyTorch is fast enough for a 256M model.
os.environ["USE_HUB_KERNELS"] = "NO"

import argparse
import json
import math
import random
import re
import time
from pathlib import Path

import torch
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torch.utils.tensorboard import SummaryWriter
from transformers import AutoModelForImageTextToText, AutoProcessor

ROOT = Path(__file__).resolve().parent.parent
MODEL_ID = "HuggingFaceTB/SmolVLM-256M-Instruct"
Q_DISH = "What dish is this? Answer with just the dish name."
Q_ITEMS = ("List the foods on this plate with their weight in grams as JSON: "
           '{"items":[{"name":...,"g":...}],"total_g":...}')


# ----------------------------------------------------------------------------- data
def norm_name(s: str) -> str:
    return re.sub(r"[^a-z ]", "", s.lower().replace("_", " ")).strip()


def items_target(row) -> str:
    return json.dumps({"items": row["items"], "total_g": row["total_g"]}, separators=(",", ":"))


def load_n5k(split):
    base = ROOT / "data" / "nutrition5k"
    rows = [json.loads(l) for l in open(base / f"{split}.jsonl")]
    return [dict(kind="items", image=str(base / r["image"]), q=Q_ITEMS, a=items_target(r), meta=r) for r in rows]


def load_food101(split, per_class, seed):
    base = ROOT / "data" / "food-101"
    by_cls = {}
    for line in open(base / "meta" / f"{split}.txt"):
        cls = line.split("/")[0]
        by_cls.setdefault(cls, []).append(line.strip())
    rng = random.Random(seed)
    out = []
    for cls, paths in sorted(by_cls.items()):
        for p in rng.sample(paths, min(per_class, len(paths))):
            name = cls.replace("_", " ")
            out.append(dict(kind="dish", image=str(base / "images" / f"{p}.jpg"), q=Q_DISH, a=name, meta={"dish": name}))
    return out


class Samples(Dataset):
    def __init__(self, samples, train):
        self.s, self.train = samples, train

    def __len__(self):
        return len(self.s)

    def __getitem__(self, i):
        s = self.s[i]
        im = Image.open(s["image"]).convert("RGB")
        if self.train:
            if random.random() < 0.5:
                im = im.transpose(Image.FLIP_LEFT_RIGHT)
            if s["kind"] == "items":  # overhead plate photos have no "up": any 90-degree rotation is valid
                im = im.rotate(90 * random.randrange(4), expand=True)
        return s, im


class Collate:
    """Turns (sample, image) pairs into model inputs. Loss only on the answer tokens."""

    def __init__(self, proc, train):
        self.proc, self.train = proc, train
        self.marker = proc.tokenizer.encode("Assistant:", add_special_tokens=False)

    def prompt(self, q):
        msgs = [{"role": "user", "content": [{"type": "image"}, {"type": "text", "text": q}]}]
        return self.proc.apply_chat_template(msgs, add_generation_prompt=True)

    def __call__(self, batch):
        samples, ims = zip(*batch)
        if self.train:
            texts = [self.prompt(s["q"]) + " " + s["a"] + "<end_of_utterance>" for s in samples]
            self.proc.tokenizer.padding_side = "right"
        else:
            texts = [self.prompt(s["q"]) for s in samples]
            self.proc.tokenizer.padding_side = "left"  # generation continues from the right edge
        # pad to a multiple of 32 tokens: few distinct tensor shapes -> less GPU-memory fragmentation
        enc = self.proc(text=texts, images=[[im] for im in ims], return_tensors="pt", padding=True,
                        pad_to_multiple_of=32)
        if self.train:
            labels = enc["input_ids"].clone()
            m = len(self.marker)
            for r in range(labels.shape[0]):
                ids = enc["input_ids"][r].tolist()
                start = max(i for i in range(len(ids) - m + 1) if ids[i:i + m] == self.marker) + m
                labels[r, :start] = -100
            labels[enc["attention_mask"] == 0] = -100
            enc["labels"] = labels
        return enc, list(samples)


# ----------------------------------------------------------------------------- eval
def parse_items(text):
    try:
        j = json.loads(text[text.index("{"): text.rindex("}") + 1])
        items = [(norm_name(str(it["name"])), float(it["g"])) for it in j["items"]]
        total = float(j.get("total_g", sum(g for _, g in items)))
        return items, total
    except Exception:
        return None


@torch.no_grad()
def evaluate(model, proc, samples, args, device):
    model.eval()
    dl = DataLoader(Samples(samples, train=False), batch_size=args.eval_batch, shuffle=False,
                    num_workers=0, collate_fn=Collate(proc, train=False))  # no extra processes: RAM is tight
    res = {"items": [], "dish": []}
    for enc, ss in dl:
        enc = {k: v.to(device) for k, v in enc.items()}
        with torch.autocast("cuda", dtype=torch.bfloat16):
            out = model.generate(**enc, max_new_tokens=160 if ss[0]["kind"] == "items" else 16, do_sample=False)
        texts = proc.batch_decode(out[:, enc["input_ids"].shape[1]:], skip_special_tokens=True)
        for s, t in zip(ss, texts):
            res[s["kind"]].append((s, t.strip()))
    m = {}
    if res["dish"]:
        m["food101/top1"] = sum(norm_name(t) == norm_name(s["meta"]["dish"]) for s, t in res["dish"]) / len(res["dish"])
    if res["items"]:
        valid, abs_err, pct_err, tp, fp, fn = 0, [], [], 0, 0, 0
        for s, t in res["items"]:
            p = parse_items(t)
            truth = {norm_name(i["name"]) for i in s["meta"]["items"]}
            if p is None:
                fn += len(truth)
                continue
            valid += 1
            items, total = p
            gt = s["meta"]["total_g"]
            abs_err.append(abs(total - gt)); pct_err.append(abs(total - gt) / gt)
            pred = {n for n, _ in items}
            tp += len(pred & truth); fp += len(pred - truth); fn += len(truth - pred)
        n = len(res["items"])
        m["n5k/json_valid"] = valid / n
        m["n5k/mass_mae_g"] = sum(abs_err) / max(1, len(abs_err))
        m["n5k/mass_pct_err"] = sum(pct_err) / max(1, len(pct_err))
        prec, rec = tp / max(1, tp + fp), tp / max(1, tp + fn)
        m["n5k/ingredient_f1"] = 2 * prec * rec / max(1e-9, prec + rec)
    model.train()
    return m, res


# ----------------------------------------------------------------------------- progress
class Progress:
    def __init__(self, out, total_steps, tb):
        self.out, self.total, self.tb, self.t0 = out, total_steps, tb, time.time()

    def update(self, step, phase, extra=""):
        el = time.time() - self.t0
        frac = step / self.total
        eta = el / frac * (1 - frac) if frac > 0 else float("nan")
        line = (f"{phase} | step {step}/{self.total} ({100*frac:.1f}%) | elapsed {el/60:.1f} min | "
                f"ETA {eta/60:.1f} min (training only; +~2-4 min per eval) {extra}")
        (self.out / "progress.txt").write_text(line + "\n")
        self.tb.add_scalar("progress/percent_done", 100 * frac, step)
        if frac > 0:
            self.tb.add_scalar("progress/eta_minutes", eta / 60, step)
        return line


# ----------------------------------------------------------------------------- main
def main():
    p = argparse.ArgumentParser()
    p.add_argument("--run", default="smolvlm256_n5k")
    p.add_argument("--epochs", type=int, default=3)
    p.add_argument("--batch-size", type=int, default=8)
    p.add_argument("--grad-accum", type=int, default=2, help="optimizer step every N batches (effective batch 16)")
    p.add_argument("--gpu-mem-frac", type=float, default=0.65,
                   help="cap on GPU memory PyTorch may reserve; on Windows reserved VRAM also counts against RAM")
    p.add_argument("--eval-batch", type=int, default=24)
    p.add_argument("--lr", type=float, default=5e-5)
    p.add_argument("--weight-decay", type=float, default=0.01)
    p.add_argument("--warmup-frac", type=float, default=0.05)
    p.add_argument("--n5k-repeat", type=int, default=2, help="show each Nutrition5k plate this many times per epoch")
    p.add_argument("--food101-train-per-class", type=int, default=100)
    p.add_argument("--food101-test-per-class", type=int, default=5)
    p.add_argument("--workers", type=int, default=3)
    p.add_argument("--log-every", type=int, default=20)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--train-vision", action="store_true", help="also fine-tune the image encoder (needs ~4 GB more)")
    p.add_argument("--smoke", action="store_true")
    p.add_argument("--baseline-only", action="store_true")
    args = p.parse_args()

    random.seed(args.seed); torch.manual_seed(args.seed)
    device = torch.device("cuda")
    torch.cuda.set_per_process_memory_fraction(args.gpu_mem_frac)
    out = ROOT / "runs" / (args.run + ("_smoke" if args.smoke else "") + ("_baseline" if args.baseline_only else ""))
    out.mkdir(parents=True, exist_ok=True)
    tb = SummaryWriter(out / "tb", flush_secs=15)

    proc = AutoProcessor.from_pretrained(MODEL_ID)
    proc.image_processor.do_image_splitting = False  # 1 image = 64 visual tokens at 512 px, not ~1,000
    # fp32 master weights + bf16 autocast: bf16 weights can't absorb tiny Adam updates at lr 5e-5
    model = AutoModelForImageTextToText.from_pretrained(MODEL_ID, dtype=torch.float32).to(device)

    train = load_n5k("train") * args.n5k_repeat + load_food101("train", args.food101_train_per_class, args.seed)
    test = load_n5k("test") + load_food101("test", args.food101_test_per_class, args.seed)
    if args.smoke:
        random.shuffle(train); train = train[:args.batch_size * 30]; args.epochs = 1
        test = load_n5k("test")[:32] + load_food101("test", 1, args.seed)[:32]
    print(f"train samples/epoch {len(train)}, test {len(test)}", flush=True)

    def run_eval(step, tag):
        t = time.time()
        m, res = evaluate(model, proc, test, args, device)
        for k, v in m.items():
            tb.add_scalar(k, v, step)
        md = ["| kind | truth | prediction |", "|---|---|---|"]
        for kind in ("items", "dish"):
            for s, pred in res[kind][:4]:
                md.append(f"| {kind} | `{s['a']}` | `{pred}` |")
        tb.add_text("samples", "\n".join(md), step)
        tb.flush()
        msg = f"[{tag}] eval at step {step} ({(time.time()-t)/60:.1f} min): " + \
              ", ".join(f"{k} {v:.3f}" for k, v in m.items())
        print(msg, flush=True)
        with open(out / "eval.jsonl", "a") as f:
            f.write(json.dumps({"step": step, "tag": tag, **m}) + "\n")
        return m

    if args.baseline_only:
        run_eval(0, "untuned baseline")
        return

    dl = DataLoader(Samples(train, train=True), batch_size=args.batch_size, shuffle=True, drop_last=True,
                    num_workers=args.workers, persistent_workers=args.workers > 0,
                    collate_fn=Collate(proc, train=True))
    if not args.train_vision:
        # Frozen image encoder: saves ~4 GB of GPU memory (no stored activations/grads for 1,024
        # patches x 12 layers) and protects its general visual features from 2.7k plates of overfitting.
        model.model.vision_model.requires_grad_(False)
    params = [(n, p) for n, p in model.named_parameters() if p.requires_grad]
    print(f"trainable params: {sum(p.numel() for _, p in params)/1e6:.0f}M", flush=True)
    decay = [p for n, p in params if p.ndim >= 2]
    no_decay = [p for n, p in params if p.ndim < 2]  # norms + biases: decaying them only hurts
    opt = torch.optim.AdamW([{"params": decay, "weight_decay": args.weight_decay},
                             {"params": no_decay, "weight_decay": 0.0}], lr=args.lr)
    total = args.epochs * (len(dl) // args.grad_accum)
    warm = max(1, int(args.warmup_frac * total))
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda s: (s + 1) / warm if s < warm else 0.5 * (1 + math.cos(math.pi * (s - warm) / max(1, total - warm))))
    prog = Progress(out, total, tb)
    print(f"{len(dl)} steps/epoch x {args.epochs} epochs = {total} steps", flush=True)

    model.train()
    step, t_log, seen = 0, time.time(), 0
    opt.zero_grad(set_to_none=True)
    for epoch in range(args.epochs):
        for b, (enc, _) in enumerate(dl):
            enc = {k: v.to(device, non_blocking=True) for k, v in enc.items()}
            with torch.autocast("cuda", dtype=torch.bfloat16):
                loss = model(**enc).loss
            (loss / args.grad_accum).backward()
            seen += enc["input_ids"].shape[0]
            if (b + 1) % args.grad_accum:
                continue
            gn = torch.nn.utils.clip_grad_norm_([p for _, p in params], 1.0)
            opt.step(); sched.step(); opt.zero_grad(set_to_none=True)
            step += 1
            if step % args.log_every == 0 or step == total:
                sps = seen / (time.time() - t_log); t_log, seen = time.time(), 0
                tb.add_scalar("train/loss", loss.item(), step)
                tb.add_scalar("train/lr", sched.get_last_lr()[0], step)
                tb.add_scalar("train/grad_norm", gn.item(), step)
                tb.add_scalar("train/samples_per_sec", sps, step)
                tb.add_scalar("gpu/mem_gb", torch.cuda.max_memory_allocated() / 1e9, step)
                tb.add_scalar("gpu/reserved_gb", torch.cuda.memory_reserved() / 1e9, step)
                line = prog.update(step, f"epoch {epoch+1}/{args.epochs}",
                                   f"| loss {loss.item():.3f} | {sps:.1f} samples/s")
                print(line, flush=True)
                tb.flush()
            if step >= total:
                break
        run_eval(step, f"epoch {epoch+1}")
        model.save_pretrained(out / "model"); proc.save_pretrained(out / "model")  # final epoch kept, not best
    prog.update(step, "done")
    tb.close()
    print(f"done -> {out/'model'}", flush=True)


if __name__ == "__main__":
    main()
