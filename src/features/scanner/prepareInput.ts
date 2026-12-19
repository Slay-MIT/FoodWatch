import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { resizeForModel, SEGMENT_INPUT_SIZE } from './manifest';

export type ModelInput = {
  /** JPEG, base64 without a data: prefix. Small enough (tens of KB) to pass into the web view cheaply. */
  base64: string;
  width: number;
  height: number;
};

/**
 * Shrinks a meal photo to what the on-phone model actually looks at, before it
 * is handed to the scanner's web view. Done natively, so the web view never
 * has to encode, copy or decode a full-size photo. Keeps the aspect ratio; the
 * web view pads it to a square.
 */
export async function prepareModelInput(photoUri: string, maxEdge: number = SEGMENT_INPUT_SIZE): Promise<ModelInput> {
  const ctx = ImageManipulator.manipulate(photoUri);
  const original = await ctx.renderAsync();
  const resize = resizeForModel(original.width, original.height, maxEdge);
  const image = resize ? await ctx.resize(resize).renderAsync() : original;
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
  if (!saved.base64) throw new Error('Could not read the photo.');
  return { base64: saved.base64, width: saved.width, height: saved.height };
}
