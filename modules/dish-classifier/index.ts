import { requireOptionalNativeModule } from 'expo';

/** A dish label from the model (e.g. "paneer_tikka") and its probability. */
export type DishScore = { label: string; prob: number };

type NativeModule = {
  isModelBundled(): boolean;
  classify(uri: string, topK: number): Promise<DishScore[]>;
};

// Optional so the JS bundle still loads where the native code isn't built in (web, Expo Go, tests).
const native = requireOptionalNativeModule<NativeModule>('DishClassifier');

/** True when this build has the native code and the Core ML model file. */
export function isDishClassifierAvailable(): boolean {
  try {
    return native?.isModelBundled() ?? false;
  } catch {
    return false;
  }
}

export async function classifyDishPhoto(uri: string, topK = 3): Promise<DishScore[]> {
  if (!native) throw new Error('The dish classifier is not available in this build.');
  return native.classify(uri, topK);
}
