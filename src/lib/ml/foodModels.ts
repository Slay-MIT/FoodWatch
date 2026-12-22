/**
 * The on-device food models: what they are, how to feed them, and how to read
 * their answers. Pure data and math with no React Native imports, so it is unit
 * tested (src/lib/ml/__tests__) and reused by the PC test harness.
 *
 * Files come from GitHub releases (`models-v1`: the food VLM; `models-v2`: the
 * dish classifier weights, converted to Core ML in CI) and are bundled into the
 * iOS app by plugins/withBundledModels.js (CI downloads them before prebuild).
 */

export const MODELS_RELEASE = 'models-v1';
export const CLASSIFIER_RELEASE = 'models-v2';

/**
 * Files CI downloads. Each line keeps the `name: '…', bytes: …, sha256: '…'`
 * shape: the iOS workflow parses it and checks every download against it.
 */
export const MODEL_FILES = {
  vlm: { name: 'foodwatch-vlm-q4_k_m.gguf', bytes: 125_056_832, sha256: '6713037433a985dc27c6e591ca0f4714b93c6cfb69a9fa684f6d4e0745a59571' },
  mmproj: { name: 'mmproj-foodwatch-vlm-q8_0.gguf', bytes: 103_768_640, sha256: 'c85eab405cef0b023b7ce3af66fe6873cca6bb37a85e50d43bbec144b6871c89' },
} as const;

/** Dish classifier v4 (128 dishes: Food-101 + 27 Indian), PyTorch weights from `models-v2`. */
export const CLASSIFIER_FILES = {
  weights: { name: 'dish_classifier_v4.pth', bytes: 41_238_655, sha256: '917c40028e93945bcba6606c90fb527bc72e64242da6982b831e03c4ff77c649' },
  classes: { name: 'dish_classifier_v4_classes.json', bytes: 1_795, sha256: '8b7f117a77b12c399a86b142e4472385465c85992d421387c3c24005c7ec270c' },
} as const;

/** The Core ML model CI builds from CLASSIFIER_FILES and bundles into the app. */
export const CLASSIFIER_COREML = 'dish_classifier.mlmodel';

/**
 * Below this top probability the classifier's guess is shown but not trusted on
 * its own: the app also asks the VLM for the foods and grams on the plate.
 */
export const DISH_CONFIDENT = 0.5;

/** Dish classifier (EfficientNetV2-S): RGB, short side 329, center crop 288, ImageNet normalization. */
export const CLASSIFIER = {
  size: 288,
  resizeShortSide: 329,
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
  input: 'image',
  output: 'logits',
} as const;

/** The VLM was fine-tuned with exactly this wording; changing it hurts accuracy. */
export const VLM_PROMPTS = {
  items: 'List the foods on this plate with their weight in grams as JSON: {"items":[{"name":...,"g":...}],"total_g":...}',
  dish: 'What dish is this? Answer with just the dish name.',
} as const;
export const VLM_MAX_TOKENS = { items: 160, dish: 16 } as const;
/** Photos are shrunk so the long side is this many pixels before the VLM sees them. */
export const VLM_IMAGE_EDGE = 512;

/** A dish guess: display name, probability, and the classifier label when it came from the classifier. */
export type DishGuess = { name: string; prob: number; label?: string };
export type VlmItem = { name: string; grams: number };
export type VlmItems = {
  items: VlmItem[];
  totalGrams: number | null;
  /** Names the model listed more than once (their weights were added together). */
  repeated?: number;
};

/** The model's own total_g is a second, unverified opinion: more than 10 % (and 10 g) away from its items is flagged. */
export function totalDisagrees(sumGrams: number, totalGrams: number | null): boolean {
  if (totalGrams === null || sumGrams <= 0) return false;
  const gap = Math.abs(sumGrams - totalGrams);
  return gap > 10 && gap > 0.1 * Math.max(sumGrams, totalGrams);
}

/** "chicken_curry" -> "Chicken curry". */
export function prettyDishName(label: string): string {
  const s = label.replace(/_/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function softmax(logits: ArrayLike<number>): number[] {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) max = Math.max(max, logits[i]);
  const exps = Array.from(logits, (v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

export function topK(logits: ArrayLike<number>, labels: readonly string[], k = 3): DishGuess[] {
  return softmax(logits)
    .map((prob, i) => ({ name: prettyDishName(labels[i] ?? `class ${i}`), prob, label: labels[i] }))
    .sort((a, b) => b.prob - a.prob)
    .slice(0, k);
}

/**
 * RGBA pixels (row-major, already resized + cropped to size x size) -> normalized
 * float32 NCHW tensor data, which is what the classifier expects.
 */
export function rgbaToNchw(rgba: ArrayLike<number>, size: number = CLASSIFIER.size): Float32Array {
  const plane = size * size;
  if (rgba.length < plane * 4) throw new Error(`Expected ${plane * 4} RGBA bytes, got ${rgba.length}`);
  const out = new Float32Array(3 * plane);
  for (let p = 0; p < plane; p++) {
    for (let c = 0; c < 3; c++) {
      out[c * plane + p] = (rgba[p * 4 + c] / 255 - CLASSIFIER.mean[c]) / CLASSIFIER.std[c];
    }
  }
  return out;
}

/** Resize so the short side is `short`, then the centered crop of `crop` x `crop`, in resized pixels. */
export function centerCropPlan(width: number, height: number, short: number = CLASSIFIER.resizeShortSide, crop: number = CLASSIFIER.size) {
  const scale = short / Math.min(width, height);
  const w = Math.max(crop, Math.round(width * scale));
  const h = Math.max(crop, Math.round(height * scale));
  return { resize: { width: w, height: h }, crop: { originX: Math.floor((w - crop) / 2), originY: Math.floor((h - crop) / 2), width: crop, height: crop } };
}

function cleanName(s: unknown): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
}

function toGrams(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) && n > 0 && n < 5000 ? n : null;
}

/**
 * Reads the VLM's answer. It is trained to reply with
 * {"items":[{"name":"rice","g":120}],"total_g":120}, but a small model can
 * wrap it in text, cut it short, or repeat items, so this is forgiving:
 * takes the JSON between the first "{" and the last "}", and if that fails,
 * pulls out every complete {"name":..,"g":..} pair it can find.
 * Merges repeated names and drops items with no usable weight.
 */
export function parseVlmItems(text: string): VlmItems | null {
  if (!text) return null;
  let raw: { name?: unknown; g?: unknown }[] = [];
  let total: number | null = null;
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  let parsed = false;
  if (a >= 0 && b > a) {
    try {
      const obj = JSON.parse(text.slice(a, b + 1)) as { items?: unknown; total_g?: unknown };
      if (Array.isArray(obj.items)) {
        raw = obj.items as typeof raw;
        total = toGrams(obj.total_g);
        parsed = true;
      }
    } catch {}
  }
  if (!parsed) {
    const re = /\{\s*"name"\s*:\s*"([^"]{1,80})"\s*,\s*"g"\s*:\s*([\d.]+)\s*\}/g;
    for (let m = re.exec(text); m; m = re.exec(text)) raw.push({ name: m[1], g: m[2] });
    const t = /"total_g"\s*:\s*([\d.]+)/.exec(text);
    total = t ? toGrams(t[1]) : null;
    if (!raw.length) return null;
  }
  const merged = new Map<string, VlmItem>();
  let repeated = 0;
  for (const r of raw) {
    const name = cleanName(r?.name);
    const grams = toGrams(r?.g);
    if (!name || grams === null) continue;
    const key = name.toLowerCase();
    const prev = merged.get(key);
    if (prev) repeated++;
    merged.set(key, { name: prev?.name ?? name, grams: Math.round((prev?.grams ?? 0) + grams) });
  }
  return { items: [...merged.values()], totalGrams: total, ...(repeated ? { repeated } : {}) };
}

/** A typical single serving, used when the photo is one dish the VLM couldn't break down. */
export const DEFAULT_DISH_GRAMS = 300;

export type OnDeviceItem = {
  name: string;
  portion: string;
  grams: number;
  usda_query: string;
  confidence: 'low' | 'medium' | 'high';
};

export type OnDeviceAnalysis = {
  is_food: boolean;
  title: string;
  items: OnDeviceItem[];
  notes: string;
  dishes: DishGuess[];
  /**
   * True when the VLM really listed the foods; false when `items` is only the
   * classifier's one-dish estimate (or empty). Callers must use this flag, never
   * the grams, to tell the two apart: a real detection can also weigh 300 g.
   */
  detected: boolean;
};

/**
 * Combines the dish classifier and the VLM into the shape the app logs.
 * - Title: the classifier's top guess when it is fairly sure, else a list of the foods.
 * - Items: the VLM's foods with grams. If it found none, the photo is logged as
 *   one item of the top dish (the user can fix the grams).
 * - Not food: the VLM found nothing and the classifier isn't sure of any dish.
 */
export function mergeAnalysis(dishes: DishGuess[], vlm: VlmItems | null): OnDeviceAnalysis {
  const top = dishes[0];
  const sureDish = top && top.prob >= 0.5;
  const vlmItems = vlm?.items ?? [];
  // Disagreement between the items and the model's own total is flagged for review; weights are never rescaled to it.
  const sum = vlmItems.reduce((t, i) => t + i.grams, 0);
  const disagree = totalDisagrees(sum, vlm?.totalGrams ?? null);
  const confidence: OnDeviceItem['confidence'] = vlmItems.length > 4 || disagree || (vlm?.repeated ?? 0) > 0 ? 'low' : 'medium';
  const detected = vlmItems.length > 0;
  let items: OnDeviceItem[] = vlmItems.map((it) => ({
    name: prettyDishName(it.name),
    portion: `${it.grams} g`,
    grams: it.grams,
    usda_query: it.name.toLowerCase(),
    confidence,
  }));
  if (!items.length && top && top.prob >= 0.3) {
    const grams = Math.round(vlm?.totalGrams ?? DEFAULT_DISH_GRAMS);
    items = [{ name: top.name, portion: `${grams} g`, grams, usda_query: top.name.toLowerCase(), confidence: 'low' }];
  }
  const isFood = items.length > 0;
  const title = sureDish ? top.name : items.map((i) => i.name).slice(0, 3).join(', ') || (top?.name ?? '');
  const review = disagree
    ? ` The model's total (${Math.round(vlm!.totalGrams!)} g) does not match its foods (${Math.round(sum)} g): check the grams.`
    : (vlm?.repeated ?? 0) > 0
      ? ' A food was listed more than once and its weights were added: check the grams.'
      : '';
  const notes = !isFood
    ? ''
    : sureDish
      ? 'Recognized on this phone. Check the grams; tap a dish suggestion to rename.'
      : 'Recognized on this phone, not sure of the dish. Check the foods and grams.';
  return { is_food: isFood, title, items, notes: notes + (isFood ? review : ''), dishes, detected };
}

