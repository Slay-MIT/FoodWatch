# Fine-tuning SmolVLM-256M for dish names and portion grams

Script: `scripts/train_vlm.py`. Data prep: `scripts/prep_nutrition5k.py`.
Run folder: `runs/smolvlm256_n5k/`. The untuned model's scores go in `runs/smolvlm256_n5k_baseline/`.

## What the model learns

One photo plus one of two questions:

| Question | Training data | Expected answer |
|---|---|---|
| "What dish is this? Answer with just the dish name." | Food-101: 100 photos for each of 101 dishes | `pizza` |
| "List the foods on this plate with their weight in grams as JSON…" | Nutrition5k: 2,755 weighed cafeteria plates | `{"items":[{"name":"brown rice","g":68},…],"total_g":193}` |

Calories and nutrients are left out of the answer on purpose. The app looks those up in USDA FoodData Central from the name and grams, so the model doesn't have to memorize nutrition tables.

## Watching it

```powershell
Get-Content D:\Coding\foodwatch-ml\runs\smolvlm256_n5k\progress.txt          # one line: % done + ETA
Get-Content D:\Coding\foodwatch-ml\runs\train_vlm.log -Wait -Tail 20          # live log
. D:\Coding\foodwatch-ml\activate-env.ps1
tensorboard --logdir D:\Coding\foodwatch-ml\runs --reload_interval 15         # then http://localhost:6006
```
In TensorBoard, tick only the `smolvlm256_n5k` run in the left panel to hide the older classifier run.

## Every TensorBoard graph

**Progress**
- `progress/percent_done`: optimizer steps done ÷ total. It rises in a straight line, and pauses while the model is being tested.
- `progress/eta_minutes`: estimated minutes of training left, based on the average speed so far. It doesn't count test time (about 8 minutes per test, three tests in a run). It jumps after each test and then settles.

**Training health**
- `train/loss`: cross-entropy on the **answer tokens only**. The question and image tokens are masked out. Expect it to start around 1.5–2, fall quickly over the first few hundred steps, then flatten out around 0.3–0.6. Each point is one batch, so it's noisy. Use the Smoothing slider (about 0.8) to see the trend. If it goes back up late in training, the learning rate is too high or the data is broken.
- `train/lr`: the learning rate. It ramps up linearly over the first 5% of steps, then follows a cosine curve down to 0. Use this graph to check the schedule.
- `train/grad_norm`: the size of the gradient *before* clipping at 1.0. It's high at the start, then settles. Frequent spikes above about 5 mean training is unstable.
- `train/samples_per_sec`: speed. Expect about 17. With one loader process, CPU image preprocessing is the limit; the GPU alone could do about 45.

**GPU**
- `gpu/mem_gb`: the most memory PyTorch has actually used, about 5 GB.
- `gpu/reserved_gb`: memory PyTorch has reserved, including its cache. It is capped at 65% of the card. **On Windows, every GB of reserved video memory also counts against system RAM**, which is why the first attempts crashed the laptop's memory.

**Quality**, measured on held-out photos after each epoch
- `n5k/json_valid`: the fraction of answers that are valid JSON in the required shape. It should reach about 100% after the first epoch. Below 95% means the app would need a fallback.
- `n5k/mass_mae_g`: the average absolute error in total plate weight, in grams, on 506 test plates (average plate about 250 g). Lower is better.
- `n5k/mass_pct_err`: the same error as a percentage of each plate's true weight. This is the most useful portion number. Nutrition5k's published image-only baselines are roughly 20–40%, and a 256M model will probably land above that.
- `n5k/ingredient_f1`: how well the predicted ingredient names match the true ones. F1 combines "is what it named actually there" with "did it name everything that's there". Names must match exactly after lowercasing, so close variants like "rice" and "white rice" count as misses, and the score is pessimistic.
- `food101/top1`: on 505 held-out Food-101 photos (5 per dish), the fraction where the answer matches the dish name exactly. The 16 MB classifier scored 88.7% on the full test set. This shows how close the VLM gets.

**Text tab**
- `samples`: four plate answers and four dish answers after each epoch, with the true label next to the prediction. Read these. They show the kinds of mistakes the model makes better than any single number does.

## Why each setting was chosen

| Setting | Value | Why |
|---|---|---|
| Model | SmolVLM-256M-Instruct | Apache 2.0, about 0.5 GB in bf16 and about 150–250 MB once compressed, which fits the app size budget. It already gave `Pizza.` correctly without any training. |
| Image splitting | off | Off: the photo is resized to 512 px and becomes 64 visual tokens. On: about 1,100 tokens for 17 tiles, which is 13× slower for little gain on a single plate photo. |
| Image encoder | frozen | About 4 GB less GPU memory. With only about 2.7k plates, it also protects the encoder's general visual knowledge from overfitting. The connector and language model, 170M parameters, are trained. Use `--train-vision` to try training it too. |
| Precision | fp32 weights, bf16 autocast | bf16 math runs fast on the RTX 50-series. Weights stay in fp32 because at lr 5e-5 an Adam update is often smaller than bf16 can represent, so pure-bf16 weights would quietly stop learning. |
| Attention | SDPA | PyTorch's fused attention kernel. "Hub kernels", which download third-party code, are turned off. They need Triton, which has no Windows build. |
| Batch size | 8 × 2 accumulation = 16 | A batch of 16 in one go pushed reserved video memory past 12 GB, and Windows then spilled it into system RAM. Two batches of 8 give the same gradient at half the peak memory. |
| Padding | to a multiple of 32 tokens | Keeps the number of different tensor shapes small, so the GPU memory cache doesn't fragment and grow. |
| GPU memory cap | 65% | A hard limit, so PyTorch frees its cache before it can push Windows into paging. |
| Learning rate | 5e-5, 5% warmup, cosine to 0 | A standard full fine-tune rate for a model this size. Warmup stops the first large gradients from damaging the pretrained weights. Cosine decay lets the model settle at the end. |
| Optimizer | AdamW, weight decay 0.01 on weights only | Decaying LayerNorm and bias parameters toward 0 only hurts. (This fixes the issue in the classifier script.) |
| Gradient clipping | 1.0 | Guards against occasional large gradients from unusual batches. |
| Loss | Answer tokens only | The model should learn to *answer*, not to predict the question it was asked. I checked the masking: only ` apple pie<end_of_utterance>` is supervised. |
| Epochs | 3 | Each epoch sees every Nutrition5k plate twice and 10,100 Food-101 photos, so 15,610 samples. That's enough for the answer format and portion sizes to sink in, without the small model memorizing 2.7k plates. |
| Nutrition5k repeat | ×2 per epoch | Balances about 5.5k plate samples against 10k dish samples. Portions are the new skill, and the dish classifier already exists. |
| Trace ingredients | dropped below 2 g, top 8 kept | Salt, pepper and drizzles aren't visible in a photo and don't change calories much. Keeping them would teach the model to guess them. |
| Augmentation | horizontal flip; plates also rotated 0/90/180/270° | Overhead plate photos have no "up". Colors aren't changed, because color matters for identifying food. |
| Loader workers | 1 (training), 0 (testing) | Each Windows worker process reserves about 1.4 GB. With about 13 GB free, more workers crashed the system. |
| Test sets | Official Nutrition5k test split (506 plates), Food-101 test (5 per dish) | Kept fully separate from training. The final epoch is kept, not the best one, so test scores aren't cherry-picked. |
| Decoding | Greedy (no sampling), up to 160 new tokens | Gives the same answer every time, so it can be measured. 160 tokens fits the longest 8-item answer. |
| Baseline | The untuned model, same questions | Shows how much the fine-tuning actually added. |

## Storage

- Nutrition5k photos (512 px JPEG): 119 MB. Metadata: 2.4 MB.
- SmolVLM-256M download in `cache/hf`: 0.5 GB.
- Saved model (`runs/smolvlm256_n5k/model`, fp32 safetensors, overwritten each epoch): about 1.0 GB. Converted to bf16 for the app, it would be about 0.5 GB, and about 150–250 MB after compression.
- TensorBoard and logs: under 10 MB.
- **Total new: about 1.7 GB on D:. Nothing on C:.**
