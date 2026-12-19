import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { FoodItem } from '../types/log';
import { ZERO_NUTRIENTS } from '../types/nutrition';
import { analyzeMealPhoto } from './analyze';
import { newId } from './id';
import { plausible, searchUsda } from './usda';

export type Recognition = {
  title: string;
  notes: string;
  isFood: boolean;
  photoUri: string;
  items: FoodItem[];
};

/** Shrink the photo before upload: faster, cheaper, and plenty for recognition. */
async function preparePhoto(uri: string): Promise<{ uri: string; base64: string }> {
  const ctx = ImageManipulator.manipulate(uri);
  ctx.resize({ width: 1280 });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
  if (!saved.base64) throw new Error('Could not read the photo.');
  return { uri: saved.uri, base64: saved.base64 };
}

export async function recognizeMeal(opts: {
  photoUri: string;
  note?: string;
  anthropicKey: string;
  usdaKey: string;
  onStage?: (stage: 'preparing' | 'analyzing' | 'looking-up') => void;
}): Promise<Recognition> {
  opts.onStage?.('preparing');
  const photo = await preparePhoto(opts.photoUri);

  opts.onStage?.('analyzing');
  const analysis = await analyzeMealPhoto({
    apiKey: opts.anthropicKey,
    base64Jpeg: photo.base64,
    note: opts.note,
  });

  opts.onStage?.('looking-up');
  const items = await Promise.all(
    analysis.items.map(async (it): Promise<FoodItem> => {
      const ai = { ...ZERO_NUTRIENTS, ...it.per_100g };
      const usda = await searchUsda(it.usda_query, opts.usdaKey);
      const useUsda = usda && plausible(usda.per100g, ai);
      return {
        id: newId(),
        name: it.name,
        portion: it.portion,
        grams: Math.max(1, Math.round(it.grams)),
        confidence: it.confidence,
        per100g: useUsda ? usda.per100g : ai,
        source: useUsda ? { kind: 'usda', fdcId: usda.fdcId, description: usda.description } : { kind: 'ai' },
      };
    }),
  );

  return {
    title: analysis.title,
    notes: analysis.notes,
    isFood: analysis.is_food,
    photoUri: photo.uri,
    items,
  };
}
