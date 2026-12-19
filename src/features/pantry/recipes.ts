import type { FoodTag, MealType } from './types';

/**
 * A recipe is a set of slots. Each slot is filled by any pantry item carrying one of
 * its tags, so one template covers many real meals (chicken or tofu stir fry).
 * Gram amounts are for one serving. GUESS: portions are typical single servings,
 * tuned for a ~500-700 kcal main meal.
 */
export type RecipeSlot = {
  role: string;
  anyOf: FoodTag[];
  grams: number;
  optional?: boolean;
};

export type RecipeTemplate = {
  id: string;
  name: string;
  mealTypes: MealType[];
  slots: RecipeSlot[];
  steps: string[];
};

export const RECIPES: RecipeTemplate[] = [
  {
    id: 'stir-fry-rice',
    name: '{protein} stir fry with rice',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'protein', anyOf: ['leanProtein', 'protein'], grams: 150 },
      { role: 'rice', anyOf: ['rice', 'grain'], grams: 75 },
      { role: 'vegetables', anyOf: ['vegetable'], grams: 150 },
      { role: 'oil', anyOf: ['fat'], grams: 10, optional: true },
      { role: 'sauce', anyOf: ['sauce'], grams: 15, optional: true },
    ],
    steps: [
      'Cook the rice.',
      'Slice the protein and vegetables into bite-size pieces.',
      'Heat the oil in a pan, cook the protein until done, then add the vegetables for 3-4 minutes.',
      'Add the sauce and serve over the rice.',
    ],
  },
  {
    id: 'pasta-bowl',
    name: '{protein} pasta',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'pasta', anyOf: ['pasta'], grams: 85 },
      { role: 'protein', anyOf: ['leanProtein', 'protein'], grams: 120 },
      { role: 'sauce', anyOf: ['sauce'], grams: 120, optional: true },
      { role: 'vegetables', anyOf: ['vegetable', 'leafyGreen'], grams: 100, optional: true },
      { role: 'cheese', anyOf: ['cheese'], grams: 15, optional: true },
    ],
    steps: [
      'Boil the pasta in salted water.',
      'Cook the protein in a pan, add the vegetables and sauce and simmer for 5 minutes.',
      'Toss with the pasta and top with cheese.',
    ],
  },
  {
    id: 'protein-salad',
    name: '{protein} salad',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'greens', anyOf: ['leafyGreen'], grams: 80 },
      { role: 'protein', anyOf: ['leanProtein', 'protein', 'egg', 'legume'], grams: 130 },
      { role: 'vegetables', anyOf: ['vegetable'], grams: 120, optional: true },
      { role: 'dressing', anyOf: ['nut', 'cheese', 'fat'], grams: 10, optional: true },
    ],
    steps: [
      'Cook the protein if needed and let it cool slightly.',
      'Chop the vegetables and toss with the greens.',
      'Top with the protein and dress with oil, or add the nuts or cheese.',
    ],
  },
  {
    id: 'wrap',
    name: '{protein} wrap',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'wrap', anyOf: ['tortilla'], grams: 90 },
      { role: 'protein', anyOf: ['leanProtein', 'protein', 'legume', 'egg'], grams: 120 },
      { role: 'vegetables', anyOf: ['vegetable', 'leafyGreen'], grams: 80, optional: true },
      { role: 'extra', anyOf: ['cheese', 'sauce', 'yogurt'], grams: 25, optional: true },
    ],
    steps: [
      'Cook and season the protein.',
      'Warm the wraps in a dry pan.',
      'Fill with the protein, vegetables and topping, then roll up.',
    ],
  },
  {
    id: 'grain-bowl',
    name: '{protein} grain bowl',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'grain', anyOf: ['grain', 'rice'], grams: 70 },
      { role: 'protein', anyOf: ['leanProtein', 'protein', 'legume'], grams: 130 },
      { role: 'vegetables', anyOf: ['vegetable', 'leafyGreen'], grams: 150 },
      { role: 'topping', anyOf: ['yogurt', 'nut', 'cheese', 'fat'], grams: 20, optional: true },
    ],
    steps: [
      'Cook the grain.',
      'Roast or pan-cook the protein and vegetables.',
      'Assemble in a bowl and add the topping.',
    ],
  },
  {
    id: 'potato-plate',
    name: '{protein} with potatoes and veg',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'protein', anyOf: ['leanProtein', 'protein'], grams: 150 },
      { role: 'potato', anyOf: ['potato'], grams: 250 },
      { role: 'vegetables', anyOf: ['vegetable', 'leafyGreen'], grams: 150, optional: true },
      { role: 'oil', anyOf: ['fat'], grams: 10, optional: true },
    ],
    steps: [
      'Cube the potatoes, toss with oil and roast at 220°C (425°F) for 25-30 minutes.',
      'Cook the protein in a pan or the oven.',
      'Steam or roast the vegetables and plate it all together.',
    ],
  },
  {
    id: 'legume-curry',
    name: '{legume} curry with rice',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'legume', anyOf: ['legume'], grams: 200 },
      { role: 'rice', anyOf: ['rice', 'grain', 'tortilla'], grams: 70 },
      { role: 'vegetables', anyOf: ['vegetable', 'leafyGreen'], grams: 150, optional: true },
      { role: 'fat', anyOf: ['fat'], grams: 10, optional: true },
      { role: 'yogurt', anyOf: ['yogurt'], grams: 50, optional: true },
    ],
    steps: [
      'Fry onion (if you have it) in the oil with your spices.',
      'Add the legumes, vegetables and a splash of water and simmer for 15 minutes (cook dry lentils first).',
      'Serve with the rice or flatbread and a spoon of yogurt.',
    ],
  },
  {
    id: 'omelette',
    name: 'Veggie omelette',
    mealTypes: ['breakfast', 'lunch', 'dinner'],
    slots: [
      { role: 'eggs', anyOf: ['egg'], grams: 150 },
      { role: 'vegetables', anyOf: ['vegetable', 'leafyGreen'], grams: 80 },
      { role: 'cheese', anyOf: ['cheese'], grams: 20, optional: true },
      { role: 'toast', anyOf: ['bread'], grams: 64, optional: true },
      { role: 'fat', anyOf: ['fat'], grams: 5, optional: true },
    ],
    steps: [
      'Whisk the eggs with a pinch of salt.',
      'Cook the chopped vegetables in a little butter or oil for 2 minutes.',
      'Pour in the eggs, add the cheese, fold when set. Serve with toast.',
    ],
  },
  {
    id: 'eggs-on-toast',
    name: 'Eggs on toast',
    mealTypes: ['breakfast'],
    slots: [
      { role: 'eggs', anyOf: ['egg'], grams: 100 },
      { role: 'bread', anyOf: ['bread'], grams: 64 },
      { role: 'avocado', anyOf: ['fat'], grams: 50, optional: true },
      { role: 'greens', anyOf: ['leafyGreen', 'vegetable'], grams: 40, optional: true },
    ],
    steps: ['Toast the bread.', 'Fry, poach or scramble the eggs.', 'Top the toast with avocado or greens, then the eggs.'],
  },
  {
    id: 'oatmeal',
    name: 'Oatmeal with fruit',
    mealTypes: ['breakfast'],
    slots: [
      { role: 'oats', anyOf: ['oats'], grams: 60 },
      { role: 'milk', anyOf: ['dairy'], grams: 200, optional: true },
      { role: 'fruit', anyOf: ['fruit'], grams: 100, optional: true },
      { role: 'nuts', anyOf: ['nut'], grams: 15, optional: true },
    ],
    steps: ['Simmer the oats in milk or water for 4-5 minutes.', 'Top with fruit and nuts or peanut butter.'],
  },
  {
    id: 'yogurt-bowl',
    name: 'Yogurt bowl',
    mealTypes: ['breakfast', 'snack'],
    slots: [
      { role: 'yogurt', anyOf: ['yogurt'], grams: 200 },
      { role: 'fruit', anyOf: ['fruit'], grams: 100, optional: true },
      { role: 'oats', anyOf: ['oats'], grams: 30, optional: true },
      { role: 'nuts', anyOf: ['nut'], grams: 15, optional: true },
    ],
    steps: ['Spoon the yogurt into a bowl.', 'Top with fruit, oats and nuts.'],
  },
  {
    id: 'toast-pb-banana',
    name: 'Peanut butter banana toast',
    mealTypes: ['breakfast', 'snack'],
    slots: [
      { role: 'bread', anyOf: ['bread'], grams: 64 },
      { role: 'nut butter', anyOf: ['nut'], grams: 20 },
      { role: 'fruit', anyOf: ['fruit'], grams: 100, optional: true },
    ],
    steps: ['Toast the bread.', 'Spread the nut butter and top with sliced fruit.'],
  },
  {
    id: 'fruit-and-nuts',
    name: 'Fruit and nuts',
    mealTypes: ['snack'],
    slots: [
      { role: 'fruit', anyOf: ['fruit'], grams: 150 },
      { role: 'nuts', anyOf: ['nut'], grams: 20 },
    ],
    steps: ['Slice the fruit and serve with the nuts.'],
  },
  {
    id: 'cottage-cheese-snack',
    name: 'High-protein snack plate',
    mealTypes: ['snack'],
    slots: [
      { role: 'protein', anyOf: ['dairy', 'egg', 'leanProtein'], grams: 150 },
      { role: 'vegetables', anyOf: ['vegetable', 'fruit'], grams: 100, optional: true },
    ],
    steps: ['Plate the protein (cottage cheese, boiled eggs, tuna) with sliced vegetables or fruit.'],
  },
  {
    id: 'quesadilla',
    name: '{protein} quesadilla',
    mealTypes: ['lunch', 'dinner'],
    slots: [
      { role: 'tortilla', anyOf: ['tortilla'], grams: 90 },
      { role: 'cheese', anyOf: ['cheese'], grams: 40 },
      { role: 'protein', anyOf: ['leanProtein', 'protein', 'legume'], grams: 100, optional: true },
      { role: 'vegetables', anyOf: ['vegetable'], grams: 60, optional: true },
      { role: 'salsa', anyOf: ['sauce'], grams: 30, optional: true },
    ],
    steps: [
      'Fill half of each tortilla with cheese, protein and vegetables, then fold.',
      'Cook in a dry pan for 2-3 minutes a side until golden.',
      'Serve with salsa.',
    ],
  },
  {
    id: 'smoothie',
    name: 'Protein smoothie',
    mealTypes: ['breakfast', 'snack'],
    slots: [
      { role: 'fruit', anyOf: ['fruit'], grams: 150 },
      { role: 'base', anyOf: ['yogurt', 'dairy'], grams: 200 },
      { role: 'oats or nuts', anyOf: ['oats', 'nut'], grams: 20, optional: true },
      { role: 'greens', anyOf: ['leafyGreen'], grams: 30, optional: true },
    ],
    steps: ['Blend everything with a few ice cubes until smooth.'],
  },
];
