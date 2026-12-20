# Overnight training results (2026-12-20)

All numbers are on held-out **test** photos the models never trained on:
Nutrition5k test plates (506 overhead photos, and 113 angled photos from the side cameras)
and Food-101 test photos.

## Dish classifier (photo -> one of 101 dishes)

| Model | Test top-1 | Test top-5 | File | Size |
|---|---|---|---|---|
| v1 EfficientNet-B0 @224 | 88.66% | 98.06% | `runs/food101_effb0/food101_effb0.onnx` | 16.5 MB |
| **v2 EfficientNetV2-S @288** (best epoch chosen on validation) | **91.1%** | **98.4%** | `runs/food101_efficientnet_v2_s_288/dish_classifier_fp32.onnx` | 81.08 MB |
| **v2 fp16 (recommended for the app)** | 91.0%* | 98.6%* | `.../dish_classifier_fp16.onnx` | 40.67 MB |

\*Scored on 2,020 test photos (20 per dish). On the same photos fp32 ONNX scored
91.0% top-1, so fp16 loses nothing. fp32 ONNX vs PyTorch parity: {'max_abs_diff': 2.86102294921875e-06, 'same_top1': True}.
int8 (static, calibrated) collapsed to 9.1% top-1 even with only Conv/Gemm quantized.
EfficientNet's depthwise convs and SiLU are known to be hard to quantize without quantization-aware training, so I
deleted that file. fp16 is the phone build: it's half the size of fp32, and the iPhone's Neural Engine runs fp16 natively.

## Vision-language model (photo -> foods + grams, or dish name)

| Model | Valid JSON | Plate weight error (MAE / %) | Ingredient F1 strict / lenient | Angled-photo weight error | Dish top-1 | Size |
|---|---|---|---|---|---|---|
| v1 256M, image encoder frozen (3 epochs) | 100.0% | 50.02 g / 33.4% | 0.47 / n/a | n/a | 83.2% | 979 MB fp32 |
| **v2 256M, image encoder trained, + angled photos (4 epochs)** | 100.0% | 33.99 g / 22.5% | 0.59 / 0.61 | 33.3% | 88.9% | 979 MB fp32 |
| v2 GGUF Q8_0 (llama.cpp) | 99.6% | 39.91 g / 28.6% | 0.58 / 0.60 | 38.6% | 89.1% | 175.06 + 190.03 MB |
| v2 GGUF Q4_K_M (llama.cpp) | 99.6% | 37.07 g / 27.6% | 0.58 / 0.60 | 36.8% | 89.3% | 125.06 + 103.77 MB |

v1 had no angled test set, and its lenient F1 wasn't measured. SmolVLM-500M was skipped, by your choice.

## Recommended files for the app

- **Dish name:** the v2 classifier, `dish_classifier_fp16.onnx` (41 MB, same accuracy as fp32).
  Show the top 3 guesses and let the user tap to confirm.
- **Foods + grams:** the v2 VLM as **GGUF Q4_K_M + mmproj Q8_0** (llama.cpp; on iOS via its
  xcframework or the `llama.rn` React Native binding). Use Q8_0 if Q4 is noticeably worse in the table above.
- Files are in `D:\Coding\foodwatch-ml\runs\vlm_256m_vision\gguf\`.

## How the app must call them

**Classifier:** RGB photo, resize the short side to 329 px, center-crop 288x288, scale to 0..1, normalize with
mean [0.485, 0.456, 0.406] and std [0.229, 0.224, 0.225], NCHW float32 input `image`. Softmax over
`logits` (101), then names from `classes.json`.

**VLM (llama.cpp chat, temperature 0):** one image (downscaled so the long side is 512 px) followed by exactly one of these
texts:
- Dish: `What dish is this? Answer with just the dish name.` (max 16 tokens)
- Foods + grams: `List the foods on this plate with their weight in grams as JSON: {"items":[{"name":...,"g":...}],"total_g":...}`
  (max 160 tokens). Parse the JSON between the first `{` and the last `}`. Look up nutrition in USDA
  FoodData Central from the name and grams, and let the user edit the grams before saving.

## Caveats

- Nutrition5k plates come from one cafeteria, so home-cooked meals will look different. Expect larger errors there.
- A single photo has no sense of scale. Large single items (a bowl of rice) are where the grams are least accurate.
- Overnight the GPU slowed sharply (classifier epochs went from about 5 to about 30 minutes), probably laptop power or heat
  throttling once the screen was off. Keep it plugged in with the screen on for future runs.
