"""Converts the dish classifier (PyTorch weights from the models release) to Core ML for the iPhone app.

Runs in CI on the macOS runner (coremltools has no Windows build):

    python scripts/coreml/convert_dish_classifier.py --weights W.pth --classes C.json --out assets/models/dish_classifier.mlmodel

- Architecture: torchvision EfficientNetV2-S with a len(classes)-way head (as trained in ml/).
- The image normalization and softmax are built into the model, so the app only feeds RGB pixels
  (Core ML image input, 288x288) and gets probabilities per dish label back.
- Saved as a single-file neural-network .mlmodel with fp16 weights (~41 MB). The app compiles it
  on first use (MLModel.compileModel), so no folder bundling is needed.
- Before saving, checks that Core ML and PyTorch agree on a few test images; exits non-zero if not.
"""
import argparse
import json
import sys

import coremltools as ct
import numpy as np
import torch
from coremltools.models.neural_network import quantization_utils
from PIL import Image
from torchvision import models

SIZE = 288
MEAN = [0.485, 0.456, 0.406]
STD = [0.229, 0.224, 0.225]


class AppModel(torch.nn.Module):
    """Pixels in 0..1 (Core ML scales the 0..255 image) -> ImageNet normalization -> network -> softmax."""

    def __init__(self, net):
        super().__init__()
        self.net = net
        self.register_buffer("mean", torch.tensor(MEAN).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(STD).view(1, 3, 1, 1))

    def forward(self, x):
        return torch.softmax(self.net((x - self.mean) / self.std), dim=1)


def test_images():
    rng = np.random.default_rng(0)
    yield Image.fromarray(rng.integers(0, 256, (SIZE, SIZE, 3), dtype=np.uint8))
    g = np.linspace(0, 255, SIZE, dtype=np.uint8)
    yield Image.fromarray(np.stack([np.tile(g, (SIZE, 1)), np.tile(g[:, None], (1, SIZE)), np.full((SIZE, SIZE), 128, np.uint8)], -1))
    yield Image.fromarray(np.full((SIZE, SIZE, 3), (200, 150, 60), np.uint8))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--weights", required=True)
    p.add_argument("--classes", required=True)
    p.add_argument("--out", required=True)
    args = p.parse_args()

    labels = json.load(open(args.classes))
    net = models.efficientnet_v2_s(weights=None, num_classes=len(labels))
    state = torch.load(args.weights, map_location="cpu", weights_only=True)
    net.load_state_dict({k: (v.float() if v.is_floating_point() else v) for k, v in state.items()})
    model = AppModel(net).eval()
    traced = torch.jit.trace(model, torch.rand(1, 3, SIZE, SIZE))

    mlmodel = ct.convert(
        traced,
        inputs=[ct.ImageType(name="image", shape=(1, 3, SIZE, SIZE), scale=1 / 255.0, color_layout=ct.colorlayout.RGB)],
        classifier_config=ct.ClassifierConfig(labels),
        convert_to="neuralnetwork",
        minimum_deployment_target=ct.target.iOS14,
    )
    mlmodel = quantization_utils.quantize_weights(mlmodel, nbits=16)
    mlmodel.short_description = "FoodWatch dish classifier: EfficientNetV2-S, 288 px center crop, softmax over dish labels"
    mlmodel.author = "FoodWatch"

    probs_name = mlmodel.get_spec().description.predictedProbabilitiesName
    worst = 0.0
    for i, img in enumerate(test_images()):
        x = torch.from_numpy(np.asarray(img, dtype=np.float32) / 255.0).permute(2, 0, 1)[None]
        with torch.no_grad():
            ref = model(x)[0].numpy()
        out = mlmodel.predict({"image": img})
        got = np.array([out[probs_name][label] for label in labels])
        diff = float(np.abs(got - ref).max())
        worst = max(worst, diff)
        same = labels[int(ref.argmax())] == out["classLabel"]
        print(f"image {i}: torch top-1 {labels[int(ref.argmax())]} ({ref.max():.3f}), "
              f"Core ML {out['classLabel']} ({got.max():.3f}), max diff {diff:.4f}", flush=True)
        if not same:
            print("Core ML and PyTorch disagree on the top dish", file=sys.stderr)
            sys.exit(1)
    if worst > 0.02:
        print(f"probabilities differ by up to {worst:.4f} (limit 0.02)", file=sys.stderr)
        sys.exit(1)
    mlmodel.save(args.out)
    print(f"saved {args.out}: {len(labels)} dishes, worst probability difference {worst:.4f}")


if __name__ == "__main__":
    main()
