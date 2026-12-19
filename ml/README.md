# FoodWatch ML: on-device food models

The training code for the two models the app uses:

| Model | What it does | Script |
|---|---|---|
| Dish classifier (EfficientNet, Food-101) | photo → top-k of 101 dish names | `scripts/train_food101.py`, export with `scripts/export_onnx.py` |
| Vision-language model (SmolVLM, Nutrition5k + Food-101) | photo → dish name, or `{"items":[{"name","g"}],"total_g"}` | `scripts/train_vlm.py` |

Datasets, checkpoints and exported models are **not** in git (see `.gitignore`). They live in a
local working folder (`D:\Coding\foodwatch-ml` on the training PC), next to the venv.

## Setup (Windows, PowerShell, NVIDIA GPU)

```powershell
python -m venv .venv
. .\activate-env.ps1            # activates the venv; keeps pip/HF/torch caches + temp inside this folder
pip install torch==2.14.1 torchvision==0.29.1 --index-url https://download.pytorch.org/whl/cu130
pip install -r requirements.txt
python scripts\prep_food101.py      # Food-101, ~5 GB
python scripts\prep_nutrition5k.py  # Nutrition5k overhead photos, ~120 MB
```

## Train

```powershell
python scripts\train_food101.py --epochs 12 --workers 3
python scripts\export_onnx.py
python scripts\train_vlm.py --workers 1
```

Progress: `runs\<run>\progress.txt`, or `tensorboard --logdir runs --reload_interval 15`.
For every setting and graph, see `scripts/TRAINING_NOTES_VLM.md`.

Data licenses: Food-101 (ETH Zurich) and Nutrition5k (Google, CC BY 4.0).
Model licenses: torchvision EfficientNet weights (BSD) and SmolVLM (Apache 2.0).
