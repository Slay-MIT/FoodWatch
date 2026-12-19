"""Export the trained Food-101 classifier to ONNX and check it matches PyTorch.

ONNX is a portable model format; from it we can convert to Core ML for iOS.
The exported model takes a normalized 1x3x224x224 float image (ImageNet mean/std)
and returns 101 logits; classes.json maps index -> dish name.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch

from train_food101 import ROOT, build_model


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--run", default="food101_effb0")
    p.add_argument("--img-size", type=int, default=224)
    args = p.parse_args()
    out = ROOT / "runs" / args.run
    classes = json.loads((out / "classes.json").read_text())

    model = build_model(len(classes))
    model.load_state_dict(torch.load(out / "final_weights.pt", map_location="cpu"))
    model.eval()

    dummy = torch.randn(1, 3, args.img_size, args.img_size)
    onnx_path = out / "food101_effb0.onnx"
    torch.onnx.export(model, (dummy,), onnx_path, input_names=["image"], output_names=["logits"],
                      dynamic_axes={"image": {0: "batch"}, "logits": {0: "batch"}}, opset_version=17,
                      dynamo=False)

    x = torch.randn(4, 3, args.img_size, args.img_size)
    with torch.no_grad():
        ref = model(x).numpy()
    got = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"]).run(None, {"image": x.numpy()})[0]
    max_diff = float(np.abs(ref - got).max())
    same_top1 = bool((ref.argmax(1) == got.argmax(1)).all())
    print(f"saved {onnx_path} ({onnx_path.stat().st_size/1e6:.1f} MB); max |torch-onnx| = {max_diff:.2e}; "
          f"same top-1: {same_top1}")
    if max_diff > 1e-3 or not same_top1:
        raise SystemExit("ONNX output does not match PyTorch")


if __name__ == "__main__":
    main()
