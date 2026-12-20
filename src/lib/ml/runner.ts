import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { classifyDishPhoto, isDishClassifierAvailable } from '../../../modules/dish-classifier';
import { isTextRecognitionAvailable, recognizeLines } from '../../../modules/text-recognizer';
import {
  MODEL_FILES,
  mergeAnalysis,
  prettyDishName,
  parseVlmItems,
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

/** True when this build has the Core ML dish classifier (iOS app built by CI). */
export function classifierAvailable(): boolean {
  return isDishClassifierAvailable();
}

/**
 * Top-3 dish guesses from the dish classifier (Core ML, on this phone).
 * Empty when this build doesn't have it (Expo Go, web, local builds).
 */
export async function classifyDish(imageUri: string): Promise<DishGuess[]> {
  if (!isDishClassifierAvailable()) return [];
  const top = await classifyDishPhoto(imageUri, 3);
  return top.map((d) => ({ name: prettyDishName(d.label), prob: d.prob, label: d.label }));
}

/*
 * The model can run one completion at a time: a second call while one is running
 * fails with "Context is busy". That happened when a Log a meal was cancelled mid-
 * analysis and the next photo came in. So every use of the context goes through
 * this queue, and a cancelled screen stops its completion (stopVlm).
 */
let vlmQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = vlmQueue.then(job);
  vlmQueue = run.catch(() => {});
  return run;
}

/** Stops the completion in progress, if any (e.g. the person closed Log a meal). */
export async function stopVlm(): Promise<void> {
  const ctx = vlm ? await vlm.catch(() => null) : null;
  await ctx?.stopCompletion().catch(() => {});
}

/**
 * Frees the model (~230 MB) once nothing is using it, e.g. when the app goes to the
 * background, so iOS is less likely to close FoodWatch. The next photo loads it again.
 */
export function releaseVlm(): Promise<void> {
  return enqueue(async () => {
    const pending = vlm;
    if (!pending) return;
    vlm = null;
    const ctx = await pending.catch(() => null);
    await ctx?.release().catch(() => {});
  });
}

function askVlm(photoUri: string, prompt: string, maxTokens: number): Promise<string> {
  return enqueue(() => runVlm(photoUri, prompt, maxTokens));
}

async function runVlm(photoUri: string, prompt: string, maxTokens: number): Promise<string> {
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
 * Foods and grams on the plate from the VLM, on this phone. Used when the
 * classifier isn't sure of one dish, or when the person says the plate has
 * several foods. Same item shape as the Claude path (analyze.ts) minus
 * per_100g; the caller looks nutrition up in USDA (or the built-in catalog).
 * Pass `dishes` when the classifier already ran, so it doesn't run twice.
 */
export async function analyzeMealOnDevice(imageUri: string, dishes?: DishGuess[]): Promise<OnDeviceAnalysis> {
  const photo = await vlmPhoto(imageUri);
  // The classifier is cheap; run it alongside the VLM. If it fails, carry on without it.
  const dishesP = dishes ? Promise.resolve(dishes) : classifyDish(imageUri).catch((): DishGuess[] => []);
  const text = await askVlm(photo, VLM_PROMPTS.items, VLM_MAX_TOKENS.items);
  let found = await dishesP;
  if (!found.length) {
    // No classifier in this build: ask the VLM for the dish name instead.
    const name = (await askVlm(photo, VLM_PROMPTS.dish, VLM_MAX_TOKENS.dish).catch(() => '')).trim();
    if (name) found = [{ name: name[0].toUpperCase() + name.slice(1), prob: 0.5 }];
  }
  return mergeAnalysis(found, parseVlmItems(text));
}
