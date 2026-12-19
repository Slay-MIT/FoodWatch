import { requireOptionalNativeModule } from 'expo';

export type TextLine = { text: string; x: number; y: number; width: number; height: number };

type NativeModule = { recognize(uri: string): Promise<TextLine[]> };

// Optional so the JS bundle still loads where the native code isn't built in (web, tests).
const native = requireOptionalNativeModule<NativeModule>('TextRecognizer');

export const isTextRecognitionAvailable = native != null;

export async function recognizeLines(uri: string): Promise<TextLine[]> {
  if (!native) throw new Error('Text recognition is not available in this build.');
  return native.recognize(uri);
}
