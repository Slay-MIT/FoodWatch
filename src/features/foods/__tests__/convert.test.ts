import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FoodIdentityConflictError, trySaveMyFood, customFoodToItem, itemFromFood, kcalFromMacros, looksImplausible, planMyFoodSave, searchMyFoods, upsertMyFood, type MyFood } from '../convert';
import { itemNutrients } from '../../../lib/itemNutrition';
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

test('per-serving values without a weight are counted in servings, with no invented weight', () => {
  const { item, servingGrams, basis } = customFoodToItem({ name: 'Burrito', basis: 'serving', amount: 1.5, values: { calories: 800 } });
  assert.equal(servingGrams, undefined);
  assert.equal(basis, 'serving');
  assert.equal(item.grams, 0);
  assert.equal(item.measure?.unit, 'serving');
  assert.equal(itemNutrients(item).calories, 1200);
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

const cal = (f: MyFood, calories: number): MyFood => ({ ...f, per100g: { ...ZERO_NUTRIENTS, calories } });
const A = cal(food('product-a', 'Milk', '2026-12-01', '1111111111111'), 65);
const B = cal(food('product-b', 'Milk', '2026-12-02', '2222222222222'), 42);

test('different barcodes with the same name stay separate products', () => {
  const list = upsertMyFood(upsertMyFood([], A), B);
  assert.equal(list.length, 2);
  const a = list.find((f) => f.id === 'product-a')!;
  const b = list.find((f) => f.id === 'product-b')!;
  assert.deepEqual([a.barcode, a.per100g.calories], ['1111111111111', 65]);
  assert.deepEqual([b.barcode, b.per100g.calories], ['2222222222222', 42]);
});

test('same barcode with a new name or new nutrition updates only that record', () => {
  const start = [A, B];
  let list = upsertMyFood(start, { ...A, id: 'other-id', name: 'Whole milk' });
  assert.equal(list.length, 2);
  assert.equal(list.find((f) => f.barcode === A.barcode)!.id, 'product-a');
  assert.equal(list.find((f) => f.barcode === A.barcode)!.name, 'Whole milk');
  assert.equal(list.find((f) => f.id === 'product-b')!.name, 'Milk');
  list = upsertMyFood(list, cal(A, 70));
  assert.equal(list.find((f) => f.id === 'product-a')!.per100g.calories, 70);
  assert.equal(list.find((f) => f.id === 'product-b')!.per100g.calories, 42);
});

test('explicit edit by id renames without touching the barcode or other foods', () => {
  const list = upsertMyFood([A, B], { ...A, name: 'Oat milk', barcode: undefined });
  assert.equal(list.length, 2);
  const a = list.find((f) => f.id === 'product-a')!;
  assert.deepEqual([a.name, a.barcode], ['Oat milk', '1111111111111']);
  assert.equal(list.find((f) => f.id === 'product-b')!.name, 'Milk');
});

test('a scanned food never overwrites a manual food with the same name or id', () => {
  const manual = cal(food('m1', 'Milk', '2026-12-01'), 50);
  let list = upsertMyFood([manual], B);
  assert.equal(list.length, 2);
  assert.deepEqual(list.find((f) => f.id === 'm1'), manual);
  // Even when the scan arrives with the manual food's id.
  list = upsertMyFood([manual], { ...B, id: 'm1' });
  assert.equal(list.length, 2);
  assert.deepEqual(list.find((f) => f.id === 'm1'), manual);
  assert.equal(list.find((f) => f.barcode === B.barcode)!.per100g.calories, 42);
});

test('barcodes keep leading zeros and are matched exactly', () => {
  const z = food('z', 'Tea', '2026-12-01', '0123456789012');
  const list = upsertMyFood([z], food('z2', 'Tea', '2026-12-02', '123456789012'));
  assert.equal(list.length, 2);
  assert.equal(list.find((f) => f.id === 'z')!.barcode, '0123456789012');
  assert.equal(typeof list[0].barcode, 'string');
  const again = upsertMyFood(list, { ...z, id: 'x', name: 'Green tea', barcode: ' 0123456789012 ' });
  assert.equal(again.length, 2);
  assert.equal(again.find((f) => f.id === 'z')!.name, 'Green tea');
});

test('empty barcodes count as no barcode; foods with differing nutrition stay apart', () => {
  const m1 = cal(food('m1', 'Soup', '2026-12-01'), 40);
  let list = upsertMyFood([m1], { ...cal(food('m2', 'Soup', '2026-12-02', ''), 90) });
  assert.equal(list.length, 2);
  assert.equal(list[0].barcode, undefined);
  // Exact duplicate (same name and nutrition, no barcode) is reused.
  list = upsertMyFood(list, cal(food('m3', ' soup ', '2026-12-03'), 40));
  assert.equal(list.length, 2);
  assert.ok(list.some((f) => f.id === 'm1') && !list.some((f) => f.id === 'm3'));
});

test('id and barcode pointing at different records throw and change neither', () => {
  const list = [A, B];
  const snapshot = JSON.stringify(list);
  const clash: MyFood = { ...A, barcode: B.barcode, per100g: { ...ZERO_NUTRIENTS, calories: 65 } };
  assert.throws(() => upsertMyFood(list, clash), FoodIdentityConflictError);
  assert.equal(JSON.stringify(list), snapshot);
  assert.deepEqual(list.find((f) => f.id === 'product-a'), A);
  assert.deepEqual(list.find((f) => f.id === 'product-b'), B);
  assert.equal(B.per100g.calories, 42);
});

test('same id with a different barcode becomes a new record, keeping both', () => {
  const { saved, list } = planMyFoodSave([A], { ...B, id: 'product-a' });
  assert.equal(list.length, 2);
  assert.notEqual(saved.id, 'product-a');
  assert.deepEqual(list.find((f) => f.id === 'product-a'), A);
});

test('saving the same food repeatedly creates no duplicates and leaves others alone', () => {
  const other = food('o', 'Rice', '2026-12-01', '5555555555555');
  let list = [other];
  for (let n = 0; n < 3; n++) list = upsertMyFood(list, A);
  for (let n = 0; n < 3; n++) list = upsertMyFood(list, cal(food('m', 'Bread', '2026-12-05'), 250));
  assert.equal(list.length, 3);
  assert.deepEqual(list.find((f) => f.id === 'o'), other);
});

test('logged items are snapshots: changing the saved food later does not change them', () => {
  const item = itemFromFood(A, { kind: 'manual', from: 'barcode' });
  const before = JSON.stringify(item);
  upsertMyFood([A], cal(A, 999));
  assert.equal(JSON.stringify(item), before);
  assert.equal(item.per100g.calories, 65);
});

test('trySaveMyFood: success returns the stored record as confirmed', async () => {
  const stored = { ...A, id: 'stored' };
  const r = await trySaveMyFood(async () => stored, A);
  assert.equal(r.confirmed, stored);
  assert.equal(r.food, stored);
});

test('trySaveMyFood: identity conflict still logs the food but confirms nothing', async () => {
  const incoming = { ...A, barcode: B.barcode };
  const r = await trySaveMyFood(async (f) => planMyFoodSave([A, B], f).saved, incoming);
  assert.equal(r.confirmed, undefined);
  assert.equal(r.food, incoming);
  assert.ok(r.error instanceof FoodIdentityConflictError);
});

test('trySaveMyFood: an ordinary storage failure confirms nothing either', async () => {
  const r = await trySaveMyFood(async () => {
    throw new Error('disk full');
  }, A);
  assert.equal(r.confirmed, undefined);
  assert.equal(r.food, A);
  assert.equal((r.error as Error).message, 'disk full');
});
