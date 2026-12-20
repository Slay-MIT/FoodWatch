import { findCatalogFood } from '../features/pantry/foodCatalog';
import type { FoodItem } from '../types/log';
import { ZERO_NUTRIENTS } from '../types/nutrition';
import { newId } from './id';
import type { DishGuess } from './ml/foodModels';
import { analyzeMealOnDevice } from './ml/runner';
import { searchUsda } from './usda';

export type Recognition = {
  title: string;
  notes: string;
  isFood: boolean;
  photoUri: string;
  items: FoodItem[];
  /** Top dish guesses from the on-device classifier, best first. */
  dishes: DishGuess[];
};

/**
 * Recognizes a meal photo with the models built into the app (free, offline,
 * the photo never leaves the phone), then looks up nutrition per 100 g:
 * USDA FoodData Central first, the built-in food catalog if USDA has no match.
 */
export async function recognizeMeal(opts: {
  photoUri: string;
  usdaKey: string;
  onStage?: (stage: 'analyzing' | 'looking-up') => void;
}): Promise<Recognition> {
  opts.onStage?.('analyzing');
  const analysis = await analyzeMealOnDevice(opts.photoUri);

  opts.onStage?.('looking-up');
  const items = await Promise.all(
    analysis.items.map(async (it): Promise<FoodItem> => {
      const usda = await searchUsda(it.usda_query, opts.usdaKey);
      const catalog = usda ? undefined : findCatalogFood(it.name);
      return {
        id: newId(),
        name: it.name,
        portion: it.portion,
        grams: Math.max(1, Math.round(it.grams)),
        // No match anywhere: zeros, marked low so the person checks it.
        confidence: usda || catalog ? it.confidence : 'low',
        per100g: usda ? usda.per100g : { ...ZERO_NUTRIENTS, ...catalog?.per100g },
        source: usda
          ? { kind: 'usda', fdcId: usda.fdcId, description: usda.description }
          : catalog
            ? { kind: 'manual', from: 'catalog' }
            : { kind: 'ai' },
      };
    }),
  );

  return {
    title: analysis.title,
    notes: analysis.notes,
    isFood: analysis.is_food,
    photoUri: opts.photoUri,
    items,
    dishes: analysis.dishes,
  };
}
