import type { FoodTag, NutritionFacts, Unit } from './types';

/**
 * Built-in foods used to autofill nutrition when adding a pantry item.
 * Values are per 100 g, rounded from USDA FoodData Central entries
 * (raw/dry weight unless the name says cooked). GUESS: rounded typical values,
 * not brand-specific. The user can edit any item after adding it.
 */
export type CatalogFood = {
  id: string;
  name: string;
  aliases?: string[];
  defaultUnit: Unit;
  gramsPerPiece?: number;
  per100g: NutritionFacts;
  tags: FoodTag[];
};

const f = (
  calories: number,
  protein: number,
  carbs: number,
  fat: number,
  fiber: number,
): NutritionFacts => ({ calories, protein, carbs, fat, fiber });

export const FOOD_CATALOG: CatalogFood[] = [
  // Proteins
  { id: 'chicken-breast', name: 'Chicken breast', aliases: ['chicken'], defaultUnit: 'g', per100g: f(120, 22.5, 0, 2.6, 0), tags: ['leanProtein', 'protein'] },
  { id: 'chicken-thigh', name: 'Chicken thigh', defaultUnit: 'g', per100g: f(177, 19.7, 0, 10.9, 0), tags: ['protein'] },
  { id: 'ground-beef', name: 'Ground beef (90% lean)', aliases: ['beef', 'mince'], defaultUnit: 'g', per100g: f(176, 20, 0, 10, 0), tags: ['protein'] },
  { id: 'ground-turkey', name: 'Ground turkey', aliases: ['turkey'], defaultUnit: 'g', per100g: f(150, 19.7, 0, 8.3, 0), tags: ['protein'] },
  { id: 'salmon', name: 'Salmon', defaultUnit: 'g', per100g: f(208, 20.4, 0, 13.4, 0), tags: ['protein'] },
  { id: 'tuna-canned', name: 'Tuna (canned in water)', aliases: ['tuna'], defaultUnit: 'g', per100g: f(116, 25.5, 0, 0.8, 0), tags: ['leanProtein', 'protein'] },
  { id: 'shrimp', name: 'Shrimp', aliases: ['prawns'], defaultUnit: 'g', per100g: f(85, 20.1, 0, 0.5, 0), tags: ['leanProtein', 'protein'] },
  { id: 'egg', name: 'Eggs', aliases: ['egg'], defaultUnit: 'pcs', gramsPerPiece: 50, per100g: f(143, 12.6, 0.7, 9.5, 0), tags: ['egg', 'protein'] },
  { id: 'tofu-firm', name: 'Tofu (firm)', aliases: ['tofu'], defaultUnit: 'g', per100g: f(144, 17.3, 2.8, 8.7, 2.3), tags: ['protein'] },
  { id: 'paneer', name: 'Paneer', defaultUnit: 'g', per100g: f(296, 20, 3.6, 22, 0), tags: ['protein', 'cheese', 'dairy'] },
  { id: 'chickpeas-canned', name: 'Chickpeas (canned, drained)', aliases: ['chickpeas', 'chana', 'garbanzo'], defaultUnit: 'g', per100g: f(139, 7, 22.5, 2.6, 6.4), tags: ['legume'] },
  { id: 'black-beans-canned', name: 'Black beans (canned, drained)', aliases: ['black beans', 'beans'], defaultUnit: 'g', per100g: f(91, 6, 16.6, 0.3, 6.9), tags: ['legume'] },
  { id: 'lentils-dry', name: 'Lentils (dry)', aliases: ['lentils', 'dal', 'daal'], defaultUnit: 'g', per100g: f(352, 24.6, 63.4, 1.1, 10.7), tags: ['legume', 'protein'] },

  // Dairy
  { id: 'greek-yogurt', name: 'Greek yogurt (plain, nonfat)', aliases: ['yogurt', 'curd', 'dahi'], defaultUnit: 'g', per100g: f(59, 10.2, 3.6, 0.4, 0), tags: ['yogurt', 'dairy', 'leanProtein'] },
  { id: 'milk', name: 'Milk (2%)', defaultUnit: 'ml', per100g: f(50, 3.3, 4.8, 2, 0), tags: ['dairy'] },
  { id: 'cheddar', name: 'Cheddar cheese', aliases: ['cheese'], defaultUnit: 'g', per100g: f(403, 22.9, 3.1, 33.3, 0), tags: ['cheese', 'dairy'] },
  { id: 'mozzarella', name: 'Mozzarella', defaultUnit: 'g', per100g: f(280, 27.5, 3.1, 17.1, 0), tags: ['cheese', 'dairy'] },
  { id: 'cottage-cheese', name: 'Cottage cheese (low fat)', defaultUnit: 'g', per100g: f(81, 10.5, 4.3, 2.3, 0), tags: ['dairy', 'leanProtein'] },

  // Grains and starches
  { id: 'rice-white', name: 'White rice (dry)', aliases: ['rice', 'basmati'], defaultUnit: 'g', per100g: f(360, 6.6, 79.3, 0.6, 1.3), tags: ['rice', 'grain'] },
  { id: 'rice-brown', name: 'Brown rice (dry)', defaultUnit: 'g', per100g: f(367, 7.5, 76.2, 3.2, 3.6), tags: ['rice', 'grain'] },
  { id: 'quinoa', name: 'Quinoa (dry)', defaultUnit: 'g', per100g: f(368, 14.1, 64.2, 6.1, 7), tags: ['grain'] },
  { id: 'pasta', name: 'Pasta (dry)', aliases: ['spaghetti', 'penne', 'noodles'], defaultUnit: 'g', per100g: f(371, 13, 74.7, 1.5, 3.2), tags: ['pasta', 'grain'] },
  { id: 'oats', name: 'Rolled oats', aliases: ['oatmeal'], defaultUnit: 'g', per100g: f(379, 13.2, 67.7, 6.5, 10.1), tags: ['oats', 'grain'] },
  { id: 'bread-whole-wheat', name: 'Whole wheat bread', aliases: ['bread', 'toast'], defaultUnit: 'pcs', gramsPerPiece: 32, per100g: f(252, 12.5, 42.7, 3.5, 6), tags: ['bread', 'grain'] },
  { id: 'tortilla', name: 'Flour tortilla', aliases: ['wrap', 'roti', 'chapati'], defaultUnit: 'pcs', gramsPerPiece: 45, per100g: f(306, 8.2, 50.8, 7.9, 3.5), tags: ['tortilla', 'grain'] },
  { id: 'potato', name: 'Potato', aliases: ['potatoes'], defaultUnit: 'g', per100g: f(77, 2, 17.5, 0.1, 2.1), tags: ['potato'] },
  { id: 'sweet-potato', name: 'Sweet potato', defaultUnit: 'g', per100g: f(86, 1.6, 20.1, 0.1, 3), tags: ['potato'] },

  // Vegetables
  { id: 'broccoli', name: 'Broccoli', defaultUnit: 'g', per100g: f(34, 2.8, 6.6, 0.4, 2.6), tags: ['vegetable'] },
  { id: 'spinach', name: 'Spinach', defaultUnit: 'g', per100g: f(23, 2.9, 3.6, 0.4, 2.2), tags: ['leafyGreen', 'vegetable'] },
  { id: 'lettuce', name: 'Lettuce', aliases: ['salad greens', 'romaine'], defaultUnit: 'g', per100g: f(17, 1.2, 3.3, 0.3, 2.1), tags: ['leafyGreen', 'vegetable'] },
  { id: 'bell-pepper', name: 'Bell pepper', aliases: ['capsicum', 'pepper'], defaultUnit: 'pcs', gramsPerPiece: 120, per100g: f(31, 1, 6, 0.3, 2.1), tags: ['vegetable'] },
  { id: 'onion', name: 'Onion', defaultUnit: 'pcs', gramsPerPiece: 110, per100g: f(40, 1.1, 9.3, 0.1, 1.7), tags: ['vegetable'] },
  { id: 'tomato', name: 'Tomato', aliases: ['tomatoes'], defaultUnit: 'pcs', gramsPerPiece: 120, per100g: f(18, 0.9, 3.9, 0.2, 1.2), tags: ['vegetable'] },
  { id: 'carrot', name: 'Carrot', aliases: ['carrots'], defaultUnit: 'pcs', gramsPerPiece: 60, per100g: f(41, 0.9, 9.6, 0.2, 2.8), tags: ['vegetable'] },
  { id: 'cucumber', name: 'Cucumber', defaultUnit: 'pcs', gramsPerPiece: 200, per100g: f(15, 0.7, 3.6, 0.1, 0.5), tags: ['vegetable'] },
  { id: 'mushrooms', name: 'Mushrooms', defaultUnit: 'g', per100g: f(22, 3.1, 3.3, 0.3, 1), tags: ['vegetable'] },
  { id: 'zucchini', name: 'Zucchini', aliases: ['courgette'], defaultUnit: 'pcs', gramsPerPiece: 200, per100g: f(17, 1.2, 3.1, 0.3, 1), tags: ['vegetable'] },
  { id: 'frozen-mixed-veg', name: 'Frozen mixed vegetables', aliases: ['mixed veg', 'peas'], defaultUnit: 'g', per100g: f(65, 3.3, 13.5, 0.5, 4), tags: ['vegetable'] },
  { id: 'avocado', name: 'Avocado', defaultUnit: 'pcs', gramsPerPiece: 150, per100g: f(160, 2, 8.5, 14.7, 6.7), tags: ['fat', 'fruit'] },

  // Fruit
  { id: 'banana', name: 'Banana', aliases: ['bananas'], defaultUnit: 'pcs', gramsPerPiece: 118, per100g: f(89, 1.1, 22.8, 0.3, 2.6), tags: ['fruit'] },
  { id: 'apple', name: 'Apple', aliases: ['apples'], defaultUnit: 'pcs', gramsPerPiece: 180, per100g: f(52, 0.3, 13.8, 0.2, 2.4), tags: ['fruit'] },
  { id: 'berries', name: 'Mixed berries', aliases: ['blueberries', 'strawberries'], defaultUnit: 'g', per100g: f(50, 0.8, 12, 0.3, 2.5), tags: ['fruit'] },

  // Fats, nuts, sauces
  { id: 'olive-oil', name: 'Olive oil', aliases: ['oil'], defaultUnit: 'ml', per100g: f(884, 0, 0, 100, 0), tags: ['fat'] },
  { id: 'butter', name: 'Butter', aliases: ['ghee'], defaultUnit: 'g', per100g: f(717, 0.9, 0.1, 81.1, 0), tags: ['fat'] },
  { id: 'peanut-butter', name: 'Peanut butter', defaultUnit: 'g', per100g: f(588, 25.1, 20, 50.4, 6), tags: ['nut', 'fat'] },
  { id: 'almonds', name: 'Almonds', aliases: ['nuts'], defaultUnit: 'g', per100g: f(579, 21.2, 21.6, 49.9, 12.5), tags: ['nut', 'fat'] },
  { id: 'tomato-sauce', name: 'Tomato pasta sauce', aliases: ['marinara', 'passata'], defaultUnit: 'g', per100g: f(50, 1.6, 8, 1.5, 1.9), tags: ['sauce'] },
  { id: 'salsa', name: 'Salsa', defaultUnit: 'g', per100g: f(36, 1.5, 7, 0.2, 1.9), tags: ['sauce'] },
  { id: 'soy-sauce', name: 'Soy sauce', defaultUnit: 'ml', per100g: f(53, 8.1, 4.9, 0.6, 0.8), tags: ['sauce'] },
];

/** Lower-case words, singular: "Scrambled Eggs" -> ["scrambled", "egg"]. */
function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 4 && w.endsWith('oes') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/**
 * Best catalog match for a food name: an exact name or alias first, then a name whose
 * words all appear in the query ("scrambled eggs" -> Egg), then the other way round.
 * Whole words only: "eggplant" must not become Egg, nor "pineapple" Apple.
 */
const catalogNames = (c: CatalogFood) => [c.name.toLowerCase(), ...(c.aliases ?? []).map((a) => a.toLowerCase())];

/** The catalog food whose name or alias is exactly this name (case and plurals aside). */
export function findCatalogFoodExact(query: string): CatalogFood | undefined {
  const q = query.trim().toLowerCase();
  const qWords = words(q).join(' ');
  if (!qWords) return undefined;
  return FOOD_CATALOG.find((c) => catalogNames(c).some((n) => n === q || words(n).join(' ') === qWords));
}

export function findCatalogFood(query: string): CatalogFood | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const qWords = words(q);
  if (!qWords.length) return undefined;
  const names = catalogNames;
  const exact = findCatalogFoodExact(q);
  if (exact) return exact;
  // The longest name contained in the query wins: "peanut butter" over "butter".
  let best: CatalogFood | undefined;
  let bestLen = 0;
  for (const c of FOOD_CATALOG) {
    for (const n of names(c)) {
      const nWords = words(n);
      if (nWords.length > bestLen && nWords.every((w) => qWords.includes(w))) {
        best = c;
        bestLen = nWords.length;
      }
    }
  }
  return best ?? FOOD_CATALOG.find((c) => names(c).some((n) => qWords.every((w) => words(n).includes(w))));
}

export function searchCatalog(query: string, limit = 8): CatalogFood[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return FOOD_CATALOG.filter((c) =>
    [c.name, ...(c.aliases ?? [])].some((n) => n.toLowerCase().includes(q)),
  ).slice(0, limit);
}

const TAG_KEYWORDS: [RegExp, FoodTag[]][] = [
  [/\b(chicken|turkey|fish|salmon|tuna|cod|shrimp|prawn|tofu|tempeh|seitan)\b/, ['leanProtein', 'protein']],
  [/\b(beef|pork|lamb|mutton|sausage|bacon|ham)\b/, ['protein']],
  [/\beggs?\b/, ['egg', 'protein']],
  [/\b(yogurt|yoghurt|curd|skyr)\b/, ['yogurt', 'dairy']],
  [/\b(cheese|paneer)\b/, ['cheese', 'dairy']],
  [/\bmilk\b/, ['dairy']],
  [/\b(lentil|bean|chickpea|pea|dal|gram)s?\b/, ['legume']],
  [/\b(oat|oats|oatmeal)\b/, ['oats', 'grain']],
  [/\brice\b/, ['rice', 'grain']],
  [/\b(pasta|spaghetti|macaroni|noodle)s?\b/, ['pasta', 'grain']],
  [/\b(bread|bagel|bun)s?\b/, ['bread', 'grain']],
  [/\b(tortilla|wrap|roti|chapati|naan|pita)s?\b/, ['tortilla', 'grain']],
  [/\b(quinoa|couscous|barley|millet|bulgur)\b/, ['grain']],
  [/\bpotato/, ['potato']],
  [/\b(spinach|lettuce|kale|arugula|greens)\b/, ['leafyGreen', 'vegetable']],
  [/\b(broccoli|carrot|pepper|onion|tomato|cucumber|zucchini|cauliflower|cabbage|mushroom|eggplant|okra|beans, snap|vegetable)s?\b/, ['vegetable']],
  [/\b(apple|banana|berr|orange|mango|grape|pear|peach|kiwi|melon|pineapple|fruit)/, ['fruit']],
  [/\b(almond|walnut|cashew|peanut|pistachio|nut|seed)s?\b/, ['nut', 'fat']],
  [/\b(oil|butter|ghee|avocado)\b/, ['fat']],
  [/\b(sauce|salsa|ketchup|dressing|chutney)\b/, ['sauce']],
];

/** GUESS at a food's meal roles from its name, for foods from the USDA search. Empty if unsure. */
export function guessTags(name: string): FoodTag[] {
  const n = name.toLowerCase();
  for (const [re, tags] of TAG_KEYWORDS) if (re.test(n)) return tags;
  return [];
}
