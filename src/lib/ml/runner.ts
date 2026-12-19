import { isTextRecognitionAvailable, recognizeLines } from '../../../modules/text-recognizer';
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
