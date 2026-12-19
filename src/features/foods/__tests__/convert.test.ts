import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customFoodToItem, itemFromFood, kcalFromMacros, looksImplausible, searchMyFoods, upsertMyFood, type MyFood } from '../convert';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';

const kcalOf = (item: { grams: number; per100g: { calories: number } }) => (item.per100g.calories * item.grams) / 100;

test('per-serving values with a serving weight scale to per 100 g', () => {
  const { item, per100g, servingGrams } = customFoodToItem({
    name: ' Protein bar ',
    basis: 'serving',
    servingGrams: 60,
    amount: 2,
    values: { calories: 210, protein: 20, carbs: 22, fat: 7 },
  });
  assert.equal(item.name, 'Protein bar');
  assert.equal(item.grams, 120);
  assert.equal(Math.round(per100g.calories), 350);
  assert.equal(servingGrams, 60);
  assert.equal(Math.round(kcalOf(item)), 420);
  assert.equal(item.portion, '2 servings (120 g)');
  assert.deepEqual(item.source, { kind: 'manual', from: 'custom' });
});

test('per-serving values without a weight keep the totals right', () => {
  const { item, servingGrams } = customFoodToItem({ name: 'Burrito', basis: 'serving', amount: 1.5, values: { calories: 800 } });
  assert.equal(servingGrams, undefined);
  assert.equal(Math.round(kcalOf(item)), 1200);
  assert.equal(item.portion, '1.5 servings');
});

test('per 100 g values use the grams eaten', () => {
  const { item } = customFoodToItem({ name: 'Dal', basis: '100g', amount: 250, values: { calories: 120, protein: 7, sodium: 300 } });
  assert.equal(item.grams, 250);
  assert.equal(kcalOf(item), 300);
  assert.equal(item.per100g.sodium, 300);
});

test('bad numbers become 0 and a zero amount becomes 1', () => {
  const { item } = customFoodToItem({ name: 'X', basis: '100g', amount: 0, values: { calories: NaN, protein: -5 } });
  assert.equal(item.grams, 1);
  assert.deepEqual(item.per100g, ZERO_NUTRIENTS);
});

test('itemFromFood uses the serving weight, else 100 g', () => {
  const per100g = { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5, fiber: 0 };
  const egg = itemFromFood({ name: 'Eggs', per100g, servingGrams: 50 }, { kind: 'manual', from: 'catalog' });
  assert.equal(egg.grams, 50);
  assert.equal(egg.per100g.sugar, 0);
  assert.equal(itemFromFood({ name: 'Rice', per100g }, { kind: 'manual', from: 'catalog' }).grams, 100);
});

test('implausible values and kcal from macros', () => {
  assert.equal(looksImplausible({ ...ZERO_NUTRIENTS, calories: 1200 }), true);
  assert.equal(looksImplausible({ ...ZERO_NUTRIENTS, calories: 540, fat: 31, carbs: 57, protein: 6 }), false);
  assert.equal(kcalFromMacros({ protein: 10, carbs: 20, fat: 5 }), 165);
});

const food = (id: string, name: string, lastUsed: string, barcode?: string): MyFood => ({
  id,
  name,
  per100g: ZERO_NUTRIENTS,
  from: barcode ? 'barcode' : 'custom',
  barcode,
  lastUsed,
});

test('searchMyFoods ranks prefix matches first and shows recent when empty', () => {
  const list = [food('1', 'Chicken curry', '2026-12-01'), food('2', 'Curry rice', '2026-12-10'), food('3', 'Oat bar', '2026-12-18')];
  assert.deepEqual(searchMyFoods(list, 'curry').map((f) => f.id), ['2', '1']);
  assert.deepEqual(searchMyFoods(list, '').map((f) => f.id), ['3', '2', '1']);
  assert.deepEqual(searchMyFoods(list, 'pizza'), []);
});

test('upsertMyFood replaces by name or barcode and keeps the old id', () => {
  let list = [food('1', 'Oat bar', '2026-12-01', '12345678')];
  list = upsertMyFood(list, food('2', 'oat bar', '2026-12-02'));
  assert.equal(list.length, 1);
  assert.equal(list[0].id, '1');
  assert.equal(list[0].barcode, '12345678');
  list = upsertMyFood(list, food('3', 'Renamed bar', '2026-12-03', '12345678'));
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Renamed bar');
  list = upsertMyFood(list, food('4', 'Other', '2026-12-04'));
  assert.equal(list.length, 2);
  assert.equal(list[0].id, '4');
});
