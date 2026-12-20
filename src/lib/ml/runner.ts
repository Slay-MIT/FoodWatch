import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { isTextRecognitionAvailable, recognizeLines } from '../../../modules/text-recognizer';
import {
  centerCropPlan,
  CLASSIFIER,
  MODEL_FILES,
  mergeAnalysis,
  parseVlmItems,
  rgbaToNchw,
  topK,
  VLM_IMAGE_EDGE,
  VLM_MAX_TOKENS,
  VLM_PROMPTS,
  type DishGuess,
  type OnDeviceAnalysis,
} from './foodModels';
import { linesToText } from './ocrLayout';

/** Whether on-device text recognition is built into this app (iOS standalone build). */
export const canRecognizeText = isTextRecognitionAvailable;

/**
 * On-device OCR (Apple Vision). Returns the text with table rows rebuilt,
 * one visual row per line. Free and offline.
 */
export async function recognizeText(imageUri: string): Promise<string> {
  return linesToText(await recognizeLines(imageUri));
}

/*
 * On-device food recognition. Both models ship inside the app (see
 * plugins/withBundledModels.js), so this works offline and photos never leave
 * the phone. The native libraries are loaded lazily: Expo Go, the web build
 * and unit tests don't have them, and the rest of the app must still run there.
 * Models load on first use (a second or two) and then stay in memory.
 */

/** Path of a bundled model file, or null when this build doesn't include it. */
function bundledPath(name: string): string | null {
  try {
    const f = new File(Paths.bundle, name);
    if (!f.exists) return null;
    return decodeURIComponent(f.uri.replace(/^file:\/\//, ''));
  } catch {
    return null;
  }
}

/** True when this build has the models and the native code to run them. */
export function onDeviceAvailable(): boolean {
  return bundledPath(MODEL_FILES.vlm.name) !== null && bundledPath(MODEL_FILES.mmproj.name) !== null && loadLlama() !== null;
}

type LlamaModule = typeof import('llama.rn');
type OrtModule = typeof import('onnxruntime-react-native');

let llamaMod: LlamaModule | null | undefined;
function loadLlama(): LlamaModule | null {
  if (llamaMod === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      llamaMod = require('llama.rn') as LlamaModule;
    } catch {
      llamaMod = null;
    }
  }
  return llamaMod;
}

let ortMod: OrtModule | null | undefined;
function loadOrt(): OrtModule | null {
  if (ortMod === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ortMod = require('onnxruntime-react-native') as OrtModule;
    } catch {
      ortMod = null;
    }
  }
  return ortMod;
}

type LlamaContext = Awaited<ReturnType<LlamaModule['initLlama']>>;
let vlm: Promise<LlamaContext> | null = null;

function getVlm(): Promise<LlamaContext> {
  if (!vlm) {
    vlm = (async () => {
      const llama = loadLlama();
      const model = bundledPath(MODEL_FILES.vlm.name);
      const mmproj = bundledPath(MODEL_FILES.mmproj.name);
      if (!llama || !model || !mmproj) throw new OnDeviceUnavailableError();
      // n_ctx 2048 is plenty: 64 image tokens + prompt + up to 160 answer tokens.
      const ctx = await llama.initLlama({ model, n_ctx: 2048, n_gpu_layers: 99, ctx_shift: false });
      const ok = await ctx.initMultimodal({ path: mmproj, use_gpu: true });
      if (!ok) {
        await ctx.release();
        throw new Error('Could not start the on-device food model.');
      }
      return ctx;
    })();
    vlm.catch(() => {
      vlm = null; // let the next photo try again
    });
  }
  return vlm;
}

type Session = Awaited<ReturnType<OrtModule['InferenceSession']['create']>>;
let classifier: Promise<{ session: Session; labels: string[] }> | null = null;

function getClassifier(): Promise<{ session: Session; labels: string[] }> | null {
  const ort = loadOrt();
  const model = bundledPath(MODEL_FILES.classifier.name);
  const labelsPath = bundledPath(MODEL_FILES.classes.name);
  if (!ort || !model || !labelsPath) return null;
  if (!classifier) {
    classifier = (async () => {
      const labels = JSON.parse(await new File(Paths.bundle, MODEL_FILES.classes.name).text()) as string[];
      const session = await ort.InferenceSession.create(model);
      return { session, labels };
    })();
    classifier.catch(() => {
      classifier = null;
    });
  }
  return classifier;
}

export class OnDeviceUnavailableError extends Error {
  constructor() {
    super('On-device food recognition is only in the installed iPhone app, not in Expo Go.');
  }
}

/** Shrink to what the VLM looks at (long side 512 px). */
async function vlmPhoto(imageUri: string): Promise<string> {
  const ctx = ImageManipulator.manipulate(imageUri);
  const img = await ctx.renderAsync();
  if (Math.max(img.width, img.height) > VLM_IMAGE_EDGE) {
    ctx.resize(img.width >= img.height ? { width: VLM_IMAGE_EDGE } : { height: VLM_IMAGE_EDGE });
  }
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
  return out.uri;
}

/** Classifier input: short side 329, center crop 288, as a decoded RGBA buffer. */
async function classifierPixels(imageUri: string): Promise<Uint8Array> {
  const ctx = ImageManipulator.manipulate(imageUri);
  const img = await ctx.renderAsync();
  const plan = centerCropPlan(img.width, img.height);
  ctx.resize(plan.resize).crop(plan.crop);
  // Best-quality JPEG: the round trip barely changes pixels, and jpeg-js (pure JS) can decode it.
  const saved = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 1 });
  const { decode } = await import('jpeg-js');
  const raw = decode(await new File(saved.uri).bytes(), { useTArray: true, formatAsRGBA: true });
  if (raw.width !== CLASSIFIER.size || raw.height !== CLASSIFIER.size) throw new Error('Unexpected crop size.');
  return raw.data;
}

/** Top-3 dish guesses from the classifier. Empty when this build has no classifier. */
export async function classifyDish(imageUri: string): Promise<DishGuess[]> {
  const c = getClassifier();
  if (!c) return [];
  const { session, labels } = await c;
  const ort = loadOrt()!;
  const data = rgbaToNchw(await classifierPixels(imageUri));
  const input = new ort.Tensor('float32', data, [1, 3, CLASSIFIER.size, CLASSIFIER.size]);
  const out = await session.run({ [CLASSIFIER.input]: input });
  return topK(out[CLASSIFIER.output].data as Float32Array, labels, 3);
}

async function askVlm(photoUri: string, prompt: string, maxTokens: number): Promise<string> {
  const ctx = await getVlm();
  const res = await ctx.completion({
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: photoUri } },
          { type: 'text', text: prompt },
        ],
      },
    ],
    n_predict: maxTokens,
    temperature: 0,
  });
  return res.text;
}

/**
 * Foods, grams and dish suggestions for a meal photo, on this phone.
 * Same item shape as the Claude path (analyze.ts) minus per_100g; the caller
 * looks nutrition up in USDA (or the built-in catalog).
 * The note can't steer a small model, so it is only used by the caller.
 */
export async function analyzeMealOnDevice(imageUri: string): Promise<OnDeviceAnalysis> {
  const photo = await vlmPhoto(imageUri);
  // The classifier is cheap; run it alongside the VLM. If it fails, carry on without it.
  const dishesP = classifyDish(imageUri).catch(() => [] as DishGuess[]);
  const text = await askVlm(photo, VLM_PROMPTS.items, VLM_MAX_TOKENS.items);
  let dishes = await dishesP;
  if (!dishes.length) {
    // No classifier in this build: ask the VLM for the dish name instead.
    const name = (await askVlm(photo, VLM_PROMPTS.dish, VLM_MAX_TOKENS.dish).catch(() => '')).trim();
    if (name) dishes = [{ name: name[0].toUpperCase() + name.slice(1), prob: 0.5 }];
  }
  return mergeAnalysis(dishes, parseVlmItems(text));
}
