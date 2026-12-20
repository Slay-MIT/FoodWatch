"""Export the v2 dish classifier to ONNX: fp32, plus int8 (static, calibrated) for the phone.

Checks:
- fp32 ONNX vs PyTorch on random input (max abs diff, same top-1)
- top-1/top-5 of PyTorch, fp32 ONNX and int8 ONNX on the same 2,020 Food-101 test photos (20 per dish)

Model input: float32 [N,3,288,288], RGB, resize short side to 329, center-crop 288, /255, ImageNet mean/std.
Output: 101 logits; classes.json maps index -> dish name.
"""
from common import cap_threads

cap_threads()

import argparse
import json
import random
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnxruntime.quantization import CalibrationDataReader, QuantFormat, QuantType, quantize_static
from onnxruntime.quantization.shape_inference import quant_pre_process
from PIL import Image
from torchvision.transforms import v2 as T

from train_food101 import MEAN, ROOT, STD
from train_food101_v2 import build_model


def load_images(paths, size):
    tf = T.Compose([T.Resize(int(size * 256 / 224), antialias=True), T.CenterCrop(size), T.PILToTensor(),
                    T.ToDtype(torch.float32, scale=True), T.Normalize(MEAN, STD)])
    return torch.stack([tf(Image.open(p).convert("RGB")) for p in paths]).numpy()


def topk_acc(logits, labels):
    top5 = np.argsort(-logits, axis=1)[:, :5]
    return float((top5[:, 0] == labels).mean()), float((top5 == labels[:, None]).any(1).mean())


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--run", default="food101_efficientnet_v2_s_288")
    p.add_argument("--arch", default="efficientnet_v2_s")
    p.add_argument("--img-size", type=int, default=288)
    p.add_argument("--per-class", type=int, default=20)
    args = p.parse_args()
    out = ROOT / "runs" / args.run
    classes = json.loads((out / "classes.json").read_text())
    data = ROOT / "data" / "food-101"
    rng = random.Random(0)
    by_cls = {}
    for line in open(data / "meta" / "test.txt"):
        by_cls.setdefault(line.split("/")[0], []).append(line.strip())
    test = [(data / "images" / f"{q}.jpg", classes.index(c)) for c in sorted(by_cls)
            for q in rng.sample(by_cls[c], args.per_class)]
    calib_lines = [l.strip() for l in open(data / "meta" / "train.txt")]
    calib = [data / "images" / f"{q}.jpg" for q in random.Random(1).sample(calib_lines, 256)]  # train photos only

    model = build_model(args.arch, len(classes), pretrained=False)
    model.load_state_dict(torch.load(out / "best_weights.pt", map_location="cpu"))
    model.eval()
    fp32 = out / "dish_classifier_fp32.onnx"
    torch.onnx.export(model, (torch.randn(1, 3, args.img_size, args.img_size),), fp32,
                      input_names=["image"], output_names=["logits"],
                      dynamic_axes={"image": {0: "batch"}, "logits": {0: "batch"}}, opset_version=17, dynamo=False)

    x = torch.randn(2, 3, args.img_size, args.img_size)
    with torch.no_grad():
        ref = model(x).numpy()
    s32 = ort.InferenceSession(str(fp32), providers=["CPUExecutionProvider"])
    got = s32.run(None, {"image": x.numpy()})[0]
    parity = {"max_abs_diff": float(np.abs(ref - got).max()), "same_top1": bool((ref.argmax(1) == got.argmax(1)).all())}

    class Reader(CalibrationDataReader):
        def __init__(self):
            self.batches = iter([{"image": load_images(calib[i:i + 16], args.img_size)} for i in range(0, len(calib), 16)])

        def get_next(self):
            return next(self.batches, None)

    pre = out / "dish_classifier_pre.onnx"
    quant_pre_process(str(fp32), str(pre))
    int8 = out / "dish_classifier_int8.onnx"
    quantize_static(str(pre), str(int8), Reader(), quant_format=QuantFormat.QDQ,
                    activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8, per_channel=True,
                    # only the heavy ops: quantizing SiLU/squeeze-excite (Sigmoid, Mul) wrecks EfficientNet accuracy
                    op_types_to_quantize=["Conv", "Gemm", "MatMul"])
    pre.unlink()
    s8 = ort.InferenceSession(str(int8), providers=["CPUExecutionProvider"])
    # fp16: half the size, near-lossless; the fallback if int8 loses too much accuracy
    from onnxruntime.transformers.float16 import convert_float_to_float16
    fp16 = out / "dish_classifier_fp16.onnx"
    onnx.save(convert_float_to_float16(onnx.load(str(fp32)), keep_io_types=True), str(fp16))
    s16 = ort.InferenceSession(str(fp16), providers=["CPUExecutionProvider"])

    labels = np.array([y for _, y in test])
    res = {"parity_fp32_vs_torch": parity, "eval_photos": len(test)}
    logits = {"torch": [], "onnx_fp32": [], "onnx_int8": [], "onnx_fp16": []}
    for i in range(0, len(test), 32):
        xb = load_images([q for q, _ in test[i:i + 32]], args.img_size)
        with torch.no_grad():
            logits["torch"].append(model(torch.from_numpy(xb)).numpy())
        logits["onnx_fp32"].append(s32.run(None, {"image": xb})[0])
        logits["onnx_int8"].append(s8.run(None, {"image": xb})[0])
        logits["onnx_fp16"].append(s16.run(None, {"image": xb})[0])
    for k, v in logits.items():
        t1, t5 = topk_acc(np.concatenate(v), labels)
        res[k] = {"top1": t1, "top5": t5}
    res["size_mb"] = {"fp32": fp32.stat().st_size / 1e6, "int8": int8.stat().st_size / 1e6, "fp16": fp16.stat().st_size / 1e6}
    (out / "export_result.json").write_text(json.dumps(res, indent=2))
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
