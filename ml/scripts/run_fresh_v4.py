"""Follow-on job (detached, unattended): fresh-test v2 vs v3, then train v4 only if v3 misses the bar.

1. Waits for run_v3_job.py and collect_fresh_test.py to finish.
2. Same end-to-end harness on the fresh set for v2 (release models) and v3 -> runs/e2e_fresh_{v2,v3}.
3. Decision (fresh set): v3 is accurate enough if
     Indian:  classifier top-3 >= 80%, top-1 >= 65%, and the VLM's own dish answer >= 65% (what the app
              shows until the classifier ships as Core ML);
     Western: classifier top-3 >= 93%;
     made-up filler items in <= 15% of item lists.
4. If not: v4 targets the weak dishes:
   - more Commons photos for Indian dishes under 70% top-3 (cap 300 each, at most 30 min),
   - rebuilt pool (still deduped against both test sets),
   - classifier from v3: 10 passes, 400 per Indian dish and 450 per Food-101 dish (v3 lost ~10 points on
     Western photos: Indian classes like jalebi took waffles etc.),
   - VLM from v2 (see v4_vlm), 300 per Indian dish, single-dish answers on fewer photos, more Nutrition5k,
   - GGUF, then the fresh + standard tests again -> runs/e2e_fresh_v4, runs/e2e_v4.
5. runs/V3_RESULTS.md gets a fresh-set section; runs/V4_RESULTS.md if v4 ran.
Weights stay local (the scraped Hugging Face set is in the training data).
"""
import datetime as dt
import json
import os
import subprocess
import time
from pathlib import Path

import numpy as np
import psutil

import run_v3_job as j
from common import keep_awake

ROOT = j.ROOT
RUNS = ROOT / "runs"
REL = ROOT / "release" / "models-v1"
V3C, V3V = j.CLS, j.VLM
V4C, V4V = RUNS / "classifier_v4_indian", RUNS / "vlm_256m_v4_indian"
j.LOG = RUNS / "fresh_v4_job.log"
BAR = {"ind_top3": 0.80, "ind_top1": 0.65, "ind_vlm": 0.65, "west_top3": 0.93, "filler": 0.15}


def running(name):
    return any(name in " ".join(p.info["cmdline"] or []) for p in psutil.process_iter(["cmdline"]))


def wait():
    while running("run_v3_job.py") or running("collect_fresh_test.py"):
        time.sleep(60)
    assert (ROOT / "data" / "fresh" / "fresh.csv").exists(), "fresh test set missing"


def harness(cls_dir_or_rel, vlm_gguf_dir, out, sets="fresh"):
    if cls_dir_or_rel == REL:
        c, k = REL / "dish_classifier_fp16.onnx", REL / "classes.json"
    else:
        c, k = cls_dir_or_rel / "dish_classifier_fp16.onnx", cls_dir_or_rel / "classes.json"
    j.run([j.PY, "-u", "e2e_harness.py", "--classifier", c, "--classes", k,
           "--vlm", vlm_gguf_dir / "foodwatch-vlm-q4_k_m.gguf", "--mmproj", vlm_gguf_dir / "mmproj-foodwatch-vlm-q8_0.gguf",
           "--out", out, "--sets", sets], "fresh_harness")
    env = dict(os.environ, E2E_RUN=str(out).replace("\\", "/"), npm_config_cache=str(ROOT / "cache" / "npm"),
               TEMP=str(ROOT / "tmp"), TMP=str(ROOT / "tmp"))
    j.run(f'npx tsx "{ROOT / "scripts" / "e2e_score.ts"}"', "fresh_score", cwd=j.APP, env=env, shell=True)


def norm(s):
    return " ".join(s.lower().replace("_", " ").replace("-", " ").strip(" .!\"'").split())


def match(a, b):
    a, b = norm(a), norm(b)
    wa, wb = set(a.split()), set(b.split())
    return a == b or (bool(wa) and bool(wb) and (wa <= wb or wb <= wa))


def metrics(out):
    rows = [json.loads(l) for l in open(out / "raw.jsonl", encoding="utf-8")]
    labels = rows[0]["labels"]
    g, per = {}, {}
    for r in rows:
        if not r["set"].startswith(("fresh_", "wild_")):
            continue
        top = [labels[i] for i in np.argsort(r["logits"])[::-1][:3]]
        want = r["food101_label"] or r["dish"]
        t = r["vlm_items_text"]
        try:
            names = [i["name"] for i in json.loads(t[t.index("{"):t.rindex("}") + 1])["items"]]
            valid = 1
        except Exception:
            names, valid = [], 0
        x = {"top1": match(top[0], want), "top3": any(match(c, want) for c in top),
             "vlm": match(r["vlm_dish_text"], r["dish"]) or match(r["vlm_dish_text"], want),
             "filler": any(n in j.PAD for n in names), "valid": valid, "ms": r["ms"]["vlm_items"] + r["ms"]["classifier"],
             "example": f"chips={top} vlm={r['vlm_dish_text']!r} items={names[:5]}"}
        for key in (r["set"], f"{r['set']}|{r['dish']}"):
            a = (g if "|" not in key else per).setdefault(key, {"n": 0, "top1": 0, "top3": 0, "vlm": 0, "filler": 0,
                                                                "valid": 0, "ms": 0, "fails": []})
            a["n"] += 1
            for k in ("top1", "top3", "vlm", "filler", "valid", "ms"):
                a[k] += x[k]
            if not x["top3"] and len(a["fails"]) < 2:
                a["fails"].append(x["example"])
    return g, per


def table(g, per, title):
    md = [f"### {title}", "", "| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |",
          "|---|---|---|---|---|---|---|---|"]
    for k, a in sorted(g.items()):
        n = a["n"]
        md.append(f"| {k} | {n} | {a['top1']/n:.1%} | {a['top3']/n:.1%} | {a['vlm']/n:.1%} | {a['filler']/n:.1%} | "
                  f"{a['valid']/n:.0%} | {a['ms']/n:.0f} |")
    md += ["", "| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |", "|---|---|---|---|---|---|"]
    for k, a in sorted(per.items()):
        n = a["n"]
        md.append(f"| {k} | {n} | {a['top1']/n:.0%} | {a['top3']/n:.0%} | {a['vlm']/n:.0%} | "
                  f"{(a['fails'] or [''])[0].replace('|', '/')} |")
    return md


def verdict(g):
    ind, west = g.get("fresh_indian"), g.get("fresh_western")
    filler = sum(a["filler"] for a in (ind, west)) / sum(a["n"] for a in (ind, west))
    v = {"ind_top3": ind["top3"] / ind["n"], "ind_top1": ind["top1"] / ind["n"], "ind_vlm": ind["vlm"] / ind["n"],
         "west_top3": west["top3"] / west["n"], "filler": filler}
    ok = all(v[k] >= BAR[k] for k in BAR if k != "filler") and v["filler"] <= BAR["filler"]
    return ok, v


STATE = {}


def fresh_tests():
    harness(REL, REL, RUNS / "e2e_fresh_v2")
    harness(V3C, V3V / "gguf", RUNS / "e2e_fresh_v3")


def decide():
    g2, p2 = metrics(RUNS / "e2e_fresh_v2")
    g3, p3 = metrics(RUNS / "e2e_fresh_v3")
    ok, v = verdict(g3)
    STATE.update(ok=ok, v=v, weak=sorted({k.split("|")[1] for k, a in p3.items()
                                           if k.startswith("fresh_indian|") and a["top3"] / a["n"] < 0.70}))
    md = ["", "## Fresh real-world test (photos never used anywhere before)", "",
          f"Decision bar: {json.dumps(BAR)}", f"v3 on the fresh set: {json.dumps({k: round(x, 3) for k, x in v.items()})}",
          f"**v3 {'meets' if ok else 'misses'} the bar.**" + ("" if ok else f" Weak dishes (top-3 < 70%): {', '.join(STATE['weak'])}"), ""]
    md += table(g2, p2, "v2 (current release) on the fresh set") + [""] + table(g3, p3, "v3 on the fresh set")
    with open(RUNS / "V3_RESULTS.md", "a", encoding="utf-8") as f:
        f.write("\n".join(md) + "\n")
    j.log(f"verdict: {'OK' if ok else 'MISS'} {v} weak={STATE['weak']}")


def more_photos():
    env = dict(os.environ, MAX_PER_DISH="300", ONLY_DISHES=",".join(STATE["weak"]))
    p = subprocess.Popen([j.PY, "-u", "collect_indian_train.py"], cwd=ROOT / "scripts", env=env,
                         stdout=open(RUNS / "collect_indian_v4.log", "a"), stderr=subprocess.STDOUT)
    try:
        p.wait(timeout=1800)
    except subprocess.TimeoutExpired:
        p.terminate()
        j.log("v4 photo download stopped after 30 min")
    j.run([j.PY, "-u", "build_indian_pool.py"], "v4_pool")


def v4_classifier():
    j.run([j.PY, "-u", "train_classifier_v3.py", "--init", V3C, "--run", V4C.name, "--epochs", "10",
           "--indian-per-dish", "400", "--food101-per-class", "450"], "v4_classifier")
    j.run([j.PY, "-u", "export_classifier_v2.py", "--run", V4C.name, "--per-class", "10"], "v4_export")


def v4_vlm():
    # From v2, not v3: v3 learned to answer almost every photo with one item (avg 1.1), which hurt
    # multi-item plates and Nutrition5k weights. Fewer single-dish answers, more Nutrition5k replay.
    j.run([j.PY, "-u", "train_vlm_v2.py", "--run", V4V.name, "--init-from", ROOT / "runs" / "vlm_256m_vision" / "best_model",
           "--train-vision", "--grad-ckpt", "--epochs", "2", "--lr", "4e-5", "--food101-per-class", "120",
           "--n5k-repeat", "3", "--indian", "--indian-per-dish", "300", "--dish-items", "--dish-items-every", "4",
           "--workers", "2"], "v4_vlm")
    g = V4V / "gguf"
    g.mkdir(parents=True, exist_ok=True)
    conv, src = j.SRC / "convert_hf_to_gguf.py", V4V / "best_model"
    j.run([j.PY, conv, src, "--outtype", "f16", "--outfile", g / "foodwatch-vlm-f16.gguf"], "v4_gguf")
    j.run([j.PY, conv, src, "--outtype", "q8_0", "--mmproj", "--outfile", g / "mmproj-foodwatch-vlm-q8_0.gguf"], "v4_gguf")
    j.run([j.LLAMA / "bin" / "llama-quantize.exe", g / "foodwatch-vlm-f16.gguf", g / "foodwatch-vlm-q4_k_m.gguf",
           "Q4_K_M"], "v4_gguf")
    (g / "foodwatch-vlm-f16.gguf").unlink()


def v4_tests():
    harness(V4C, V4V / "gguf", RUNS / "e2e_fresh_v4", sets="all")
    g3, _ = metrics(RUNS / "e2e_fresh_v3")
    g4, p4 = metrics(RUNS / "e2e_fresh_v4")
    ok, v = verdict(g4)
    md = ["# v4: before / after", "", f"Written {dt.datetime.now(dt.timezone.utc):%Y-%m-%d %H:%M} UTC by run_fresh_v4.py.",
          "", f"Trained because v3 missed the bar: {json.dumps({k: round(x, 3) for k, x in STATE['v'].items()})}",
          f"Weak dishes targeted: {', '.join(STATE['weak'])}", "",
          f"v4: {json.dumps({k: round(x, 3) for k, x in v.items()})} -> **{'meets' if ok else 'still misses'} the bar**", ""]
    md += table(g3, {}, "v3, fresh + first real-world sets") + [""] + table(g4, p4, "v4, fresh + first real-world sets")
    for tag, f in (("Classifier v4", V4C / "result.json"), ("VLM v4 (PyTorch, standard test sets)", V4V / "result.json")):
        if f.exists():
            md += ["", f"## {tag}", "", "```json", f.read_text(), "```"]
    md += ["", "## Standard + first real-world sets (app scoring)", "", (RUNS / "e2e_fresh_v4" / "score.md").read_text(encoding="utf-8")]
    (RUNS / "V4_RESULTS.md").write_text("\n".join(md), encoding="utf-8")
    j.log(f"v4 verdict: {'OK' if ok else 'MISS'} {v}")


def main():
    keep_awake()
    j.log("fresh/v4 job started")
    j.step("wait", wait)
    j.step("fresh_tests", fresh_tests, needs=("wait",))
    j.step("decide", decide, needs=("fresh_tests",))
    if j.ok.get("decide") and not STATE["ok"]:
        if not STATE["weak"]:  # missed on the averages but no single dish under 70%: give every dish more
            STATE["weak"] = []
        j.step("more_photos", more_photos)
        j.step("v4_classifier", v4_classifier)
        j.step("v4_vlm", v4_vlm)
        j.step("v4_tests", v4_tests, needs=("v4_classifier", "v4_vlm"))
    j.log("DONE " + json.dumps(j.ok))


if __name__ == "__main__":
    main()
