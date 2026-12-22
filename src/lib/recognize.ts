import type { FoodItem } from '../types/log';
import { newId } from './id';
import { DEFAULT_DISH_GRAMS, DISH_CONFIDENT, type DishGuess } from './ml/foodModels';
import { analyzeMealOnDevice, classifyDish } from './ml/runner';
import { itemPortionText } from './itemNutrition';
import { katoriPer100g, portionGrams, servingFor, type PortionSize } from './ml/servings';
import { nutritionFor } from './usda';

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
  /** True when the foods are a real plate detection, false for a classifier fallback estimate. */
  detected: boolean;
};

type Stage = 'analyzing' | 'looking-up';

/**
 * Recognizes a meal photo with the models built into the app (free, offline,
 * the photo never leaves the phone):
 * 1. The dish classifier names the dish (top 3). When it is sure
 *    (>= DISH_CONFIDENT), the meal is that dish at its standard serving.
 * 2. Otherwise the VLM lists the foods and grams on the plate.
 */
export async function recognizeMeal(opts: { photoUri: string; onStage?: (stage: Stage) => void }): Promise<Recognition> {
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
      items: [dishItem(top, 'medium')],
      dishes,
      mode: 'dish',
      detected: false,
    };
  }
  return analyzePlate({ ...opts, dishes });
}

/**
 * The VLM path: every food on the plate with grams, nutrition per 100 g from
 * USDA FoodData Central first (the table built into the app), the built-in
 * food catalog if USDA has no match.
 */
export async function analyzePlate(opts: {
  photoUri: string;
  dishes?: DishGuess[];
  onStage?: (stage: Stage) => void;
}): Promise<Recognition> {
  opts.onStage?.('analyzing');
  const analysis = await analyzeMealOnDevice(opts.photoUri, opts.dishes);

  opts.onStage?.('looking-up');
  const items = analysis.items.map((it): FoodItem => {
    // The model's USDA-style query first, then the plain name it showed.
    const n = nutritionFor([it.usda_query, it.name], it.name);
    return {
      id: newId(),
      name: it.name,
      portion: it.portion,
      grams: Math.max(1, Math.round(it.grams)),
      // No match anywhere, or only a loose one: marked low so the person checks it.
      confidence: n.sure ? it.confidence : 'low',
      per100g: n.per100g,
      source: n.source,
      // The photo model's guess of the weight; the classifier's one-dish fallback is only a default.
      amountOrigin: analysis.detected ? 'ai-photo' : 'fallback',
    };
  });

  return {
    title: analysis.title,
    notes: analysis.notes,
    isFood: analysis.is_food,
    photoUri: opts.photoUri,
    items,
    dishes: analysis.dishes,
    mode: 'plate',
    detected: analysis.detected,
  };
}

/**
 * One logged item for a dish at a picker size. Nutrition: the Katori table for
 * the Indian dishes it covers, else USDA, else the built-in catalog.
 */
export function dishItem(dish: DishGuess, size: PortionSize): FoodItem {
  const serving = servingFor(dish.label ?? dish.name);
  const grams = serving ? portionGrams(serving.grams, size) : DEFAULT_DISH_GRAMS;
  const katori = serving && katoriPer100g(serving);
  const n = katori ? undefined : nutritionFor([serving?.usda, dish.name], dish.name);
  const item: FoodItem = {
    id: newId(),
    name: dish.name,
    grams,
    portion: '',
    per100g: katori ?? n!.per100g,
    source: katori ? { kind: 'katori', dish: serving!.katori ?? dish.name } : n!.source,
    confidence: katori ? 'medium' : n!.sure ? 'medium' : 'low',
    // A database standard serving (sized small/medium/large by the picker, not measured from the photo);
    // a dish with no serving record only has the typical-serving default.
    amountOrigin: serving ? 'standard' : 'fallback',
  };
  if (serving) item.serving = { label: serving.serving, amount: serving.grams, unit: 'g', from: serving.source === 'katori' ? 'katori' : 'catalog', sizes: true };
  item.portion = itemPortionText(item);
  return item;
}
