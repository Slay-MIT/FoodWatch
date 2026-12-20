import { findCatalogFood } from '../features/pantry/foodCatalog';
import type { FoodItem } from '../types/log';
import { ZERO_NUTRIENTS } from '../types/nutrition';
import { newId } from './id';
import { DEFAULT_DISH_GRAMS, DISH_CONFIDENT, type DishGuess } from './ml/foodModels';
import { analyzeMealOnDevice, classifyDish } from './ml/runner';
import { katoriPer100g, portionGrams, portionText, servingFor, type PortionSize } from './ml/servings';
import { searchUsda } from './usda';

export type Recognition = {
  title: string;
  notes: string;
  isFood: boolean;
  photoUri: string;
  items: FoodItem[];
  /** Top dish guesses from the on-device classifier, best first. */
  dishes: DishGuess[];
  /**
   * 'dish': the classifier is sure of one dish; items is that dish at a standard
   * serving, sized with Small / Medium / Large. 'plate': the VLM listed the foods.
   */
  mode: 'dish' | 'plate';
};

type Stage = 'analyzing' | 'looking-up';

/**
 * Recognizes a meal photo with the models built into the app (free, offline,
 * the photo never leaves the phone):
 * 1. The dish classifier names the dish (top 3). When it is sure
 *    (>= DISH_CONFIDENT), the meal is that dish at its standard serving.
 * 2. Otherwise the VLM lists the foods and grams on the plate.
 */
export async function recognizeMeal(opts: { photoUri: string; usdaKey: string; onStage?: (stage: Stage) => void }): Promise<Recognition> {
  opts.onStage?.('analyzing');
  const dishes = await classifyDish(opts.photoUri).catch((): DishGuess[] => []);
  const top = dishes[0];
  if (top && top.prob >= DISH_CONFIDENT && servingFor(top.label ?? top.name)) {
    opts.onStage?.('looking-up');
    return {
      title: top.name,
      notes: 'Recognized on this phone. Pick the portion size, or type the grams.',
      isFood: true,
      photoUri: opts.photoUri,
      items: [await dishItem(top, 'medium', opts.usdaKey)],
      dishes,
      mode: 'dish',
    };
  }
  return analyzePlate({ ...opts, dishes });
}

/**
 * The VLM path: every food on the plate with grams, nutrition per 100 g from
 * USDA FoodData Central first, the built-in food catalog if USDA has no match.
 */
export async function analyzePlate(opts: {
  photoUri: string;
  usdaKey: string;
  dishes?: DishGuess[];
  onStage?: (stage: Stage) => void;
}): Promise<Recognition> {
  opts.onStage?.('analyzing');
  const analysis = await analyzeMealOnDevice(opts.photoUri, opts.dishes);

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
    mode: 'plate',
  };
}

/**
 * One logged item for a dish at a picker size. Nutrition: the Katori table for
 * the Indian dishes it covers, else USDA, else the built-in catalog.
 */
export async function dishItem(dish: DishGuess, size: PortionSize, usdaKey: string): Promise<FoodItem> {
  const serving = servingFor(dish.label ?? dish.name);
  const grams = serving ? portionGrams(serving.grams, size) : DEFAULT_DISH_GRAMS;
  const portion = serving ? portionText(serving, size, grams) : `${grams} g`;
  const katori = serving && katoriPer100g(serving);
  if (serving && katori) {
    return { id: newId(), name: dish.name, grams, portion, per100g: katori, source: { kind: 'katori', dish: serving.katori ?? dish.name }, confidence: 'medium' };
  }
  const usda = await searchUsda(serving?.usda ?? dish.name.toLowerCase(), usdaKey).catch(() => null);
  const catalog = usda ? undefined : findCatalogFood(dish.name);
  return {
    id: newId(),
    name: dish.name,
    grams,
    portion,
    per100g: usda ? usda.per100g : { ...ZERO_NUTRIENTS, ...catalog?.per100g },
    source: usda ? { kind: 'usda', fdcId: usda.fdcId, description: usda.description } : catalog ? { kind: 'manual', from: 'catalog' } : { kind: 'ai' },
    confidence: usda || catalog ? 'medium' : 'low',
  };
}
