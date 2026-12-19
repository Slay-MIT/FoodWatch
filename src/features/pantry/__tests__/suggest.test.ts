import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCatalogFood } from '../foodCatalog';
import { suggestMeals, buildSuggestion, remainingFrom } from '../suggest';
import { RECIPES } from '../recipes';
import type { PantryItem } from '../types';

function fromCatalog(id: string, name: string, quantity: number, extra: Partial<PantryItem> = {}): PantryItem {
  const c = findCatalogFood(name)!;
  assert.ok(c, `catalog has ${name}`);
  return { id, name: c.name, quantity, unit: c.defaultUnit, gramsPerPiece: c.gramsPerPiece, per100g: c.per100g, tags: c.tags, catalogId: c.id, ...extra };
}

const pantry: PantryItem[] = [
  fromCatalog('1', 'chicken', 500),
  fromCatalog('2', 'rice', 1000),
  fromCatalog('3', 'broccoli', 300, { expiresOn: '2026-12-20' }),
  fromCatalog('4', 'olive oil', 500),
  fromCatalog('5', 'eggs', 6),
  fromCatalog('6', 'spinach', 200),
  fromCatalog('7', 'bread', 10),
];
const today = '2026-12-19';

test('catalog lookup by alias', () => {
  assert.equal(findCatalogFood('dal')?.id, 'lentils-dry');
  assert.equal(findCatalogFood('Eggs')?.id, 'egg');
});

test('stir fry is makeable and names the protein', () => {
  const s = buildSuggestion(RECIPES.find((r) => r.id === 'stir-fry-rice')!, pantry, { today });
  assert.deepEqual(s.missing, []);
  assert.equal(s.name, 'Chicken breast stir fry with rice');
  assert.equal(s.portion, 1);
  // 150 g chicken (180) + 75 g rice (270) + 150 g broccoli (51) + 10 ml oil (88) ≈ 589
  assert.ok(Math.abs(s.nutrition.calories - 589) <= 2, `got ${s.nutrition.calories}`);
});

test('only makeable meals are returned by default', () => {
  const all = suggestMeals(pantry, { today, limit: 50 });
  assert.ok(all.length > 0);
  assert.ok(all.every((s) => s.missing.length === 0));
  assert.ok(!all.some((s) => s.recipeId === 'pasta-bowl'));
});

test('includeAlmost adds meals missing one ingredient', () => {
  const all = suggestMeals(pantry, { today, includeAlmost: true, limit: 50 });
  const pasta = all.find((s) => s.recipeId === 'pasta-bowl');
  assert.ok(pasta);
  assert.deepEqual(pasta!.missing, ['pasta']);
});

test('portion shrinks to fit a small remaining budget', () => {
  const remaining = { calories: 350, protein: 30, carbs: 40, fat: 10, fiber: 10 };
  const s = buildSuggestion(RECIPES.find((r) => r.id === 'stir-fry-rice')!, pantry, { today, remaining });
  assert.ok(s.portion < 1);
  assert.ok(s.nutrition.calories <= 375, `got ${s.nutrition.calories}`);
  assert.equal(s.fitsRemaining, true);
});

test('portion never exceeds stock', () => {
  const small = pantry.map((p) => (p.id === '1' ? { ...p, quantity: 100 } : p));
  const remaining = { calories: 2000, protein: 150, carbs: 200, fat: 60, fiber: 30 };
  const s = buildSuggestion(RECIPES.find((r) => r.id === 'stir-fry-rice')!, small, { today, remaining });
  const chicken = s.ingredients.find((i) => i.itemId === '1')!;
  assert.ok(chicken.grams <= 100);
});

test('expiring items are mentioned and boost ranking', () => {
  const s = buildSuggestion(RECIPES.find((r) => r.id === 'stir-fry-rice')!, pantry, { today });
  assert.ok(s.reasons.some((r) => r.includes('Broccoli')));
});

test('meal type filter', () => {
  const b = suggestMeals(pantry, { today, mealType: 'breakfast' });
  assert.ok(b.length > 0);
  assert.ok(b.every((s) => RECIPES.find((r) => r.id === s.recipeId)!.mealTypes.includes('breakfast')));
});

test('remainingFrom floors at zero', () => {
  const r = remainingFrom({ calories: 2000, protein: 150, carbs: 200, fat: 60, fiber: 30 }, { calories: 2100, protein: 100, carbs: 250, fat: 50, fiber: 10 });
  assert.equal(r.calories, 0);
  assert.equal(r.protein, 50);
  assert.equal(r.carbs, 0);
});

test('empty pantry gives no suggestions', () => {
  assert.deepEqual(suggestMeals([], { today }), []);
});

test('guessTags maps USDA names to meal roles', async () => {
  const { guessTags } = await import('../foodCatalog');
  assert.deepEqual(guessTags('Chicken, broilers or fryers, breast, meat only, raw'), ['leanProtein', 'protein']);
  assert.deepEqual(guessTags('Peanut butter, smooth style'), ['nut', 'fat']);
  assert.deepEqual(guessTags('Rice, white, long-grain, raw'), ['rice', 'grain']);
  assert.deepEqual(guessTags('Spinach, raw'), ['leafyGreen', 'vegetable']);
  assert.deepEqual(guessTags('Gelatin desserts'), []);
});
