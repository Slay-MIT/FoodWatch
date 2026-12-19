/**
 * What the on-phone food scanner needs to download, and how it should run.
 * Pure data and math, no React Native imports, so it can be unit tested.
 *
 * The models are not trained yet. When they are uploaded to Hugging Face:
 *  1. set `repo` and `revision` (a full commit hash, so a later push to the
 *     repo can never change what installed apps download),
 *  2. replace each `bytes` estimate with the real file size,
 *  3. set `published: true`.
 * Until then the app never offers the download.
 */

export type ModelFileId = 'segment' | 'portion' | 'runtime';

export type ModelFile = {
  id: ModelFileId;
  /** File name inside the Hugging Face repo and on the phone. Include the version so old and new can sit side by side. */
  name: string;
  /** Size in bytes. Used for the heads-up and the storage check, and to verify the download. */
  bytes: number;
  /** For models: the longest edge, in pixels, of the photo the model is fed. Photos are shrunk to this on the phone. */
  inputSize?: number;
};

export type ModelManifest = {
  version: string;
  published: boolean;
  repo: string;
  revision: string;
  files: ModelFile[];
  /** How the web view should run the models (see the performance plan, section 2). */
  runtime: {
    backend: 'wasm';
    /** Expo Go's web view is not cross-origin isolated, so WebAssembly threads aren't available. */
    numThreads: 1;
    precision: 'int8';
    /** Use WebGPU only when the web view reports it, otherwise fall back to WebAssembly. */
    webgpuIfAvailable: true;
  };
};

export const SEGMENT_INPUT_SIZE = 512;
export const PORTION_INPUT_SIZE = 384;

export const MODEL_MANIFEST: ModelManifest = {
  version: 'v1',
  published: false,
  repo: 'foodwatch/food-scanner', // placeholder until the Hugging Face repo exists
  revision: 'main', // replace with a commit hash before publishing
  files: [
    // Sizes are estimates from the training plan; replace with real sizes.
    { id: 'segment', name: 'food-segment-v1.int8.onnx', bytes: 14_000_000, inputSize: SEGMENT_INPUT_SIZE },
    { id: 'portion', name: 'food-portion-v1.int8.onnx', bytes: 18_000_000, inputSize: PORTION_INPUT_SIZE },
    { id: 'runtime', name: 'ort-wasm-simd-v1.wasm', bytes: 11_000_000 },
  ],
  runtime: { backend: 'wasm', numThreads: 1, precision: 'int8', webgpuIfAvailable: true },
};

export function fileUrl(m: Pick<ModelManifest, 'repo' | 'revision'>, name: string): string {
  return `https://huggingface.co/${m.repo}/resolve/${encodeURIComponent(m.revision)}/${encodeURIComponent(name)}`;
}

export function downloadBytes(m: Pick<ModelManifest, 'files'>): number {
  return m.files.reduce((sum, f) => sum + f.bytes, 0);
}

/**
 * Free space to ask for: the download itself plus headroom, so the phone
 * isn't left completely full. 20% or 50 MB, whichever is more.
 */
export function storageNeededBytes(m: Pick<ModelManifest, 'files'>): number {
  const d = downloadBytes(m);
  return d + Math.max(Math.round(d * 0.2), 50_000_000);
}

export function hasEnoughSpace(availableBytes: number, m: Pick<ModelManifest, 'files'>): boolean {
  // A negative or NaN reading means the platform couldn't tell; don't block on it.
  if (!(availableBytes >= 0)) return true;
  return availableBytes >= storageNeededBytes(m);
}

/** Sizes the way iOS Settings shows them (1 MB = 1,000,000 bytes). */
export function formatBytes(bytes: number): string {
  if (!(bytes > 0)) return '0 MB';
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 10_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** Overall progress, 0 to 1, across all files. */
export function progressFraction(done: Partial<Record<string, number>>, m: Pick<ModelManifest, 'files'>): number {
  const total = downloadBytes(m);
  if (total <= 0) return 0;
  let got = 0;
  for (const f of m.files) got += Math.min(f.bytes, Math.max(0, done[f.name] ?? 0));
  return Math.min(1, got / total);
}

/**
 * Resize to send a photo to a model: scale the longest edge down to `max`
 * pixels, keeping the aspect ratio. Never scales up. Returns null when the
 * photo is already small enough.
 */
export function resizeForModel(width: number, height: number, max: number): { width: number } | { height: number } | null {
  if (width <= max && height <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

/** A downloaded file counts as good if its size is within 1% of the manifest (real sizes are filled in before release). */
export function sizeLooksRight(actual: number | null | undefined, expected: number): boolean {
  if (typeof actual !== 'number' || actual <= 0) return false;
  return Math.abs(actual - expected) <= expected * 0.01;
}
