import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemNutrients, withAmount } from '../../../lib/itemNutrition';
import { parseDayChecked } from '../../../lib/security/validate';
import type { LogEntry } from '../../../types/log';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';
import { parseNutritionLabel } from '../../pantry/labelParser';
import { ScanSession } from '../../pantry/scanSession';
import { lookupSavedFirst } from '../barcodeLookup';
import { customFoodToItem, findFoodByBarcode, itemFromFood, quantityKind, type MyFood } from '../convert';
import { packageOptions } from '../portion';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
// A 330 ml shake: 60 kcal and 10 g protein per 100 ml, saved from a scan (UPC-A form of a UPC-E code).
const shake = (over: Partial<MyFood> = {}): MyFood => ({
  id: 'shake',
  name: 'Shake',
  per100g: { ...ZERO_NUTRIENTS, calories: 60, protein: 10 },
  basis: 'per100ml',
  servingMl: 330,
  packageMl: 330,
  barcode: '012345000058',
  from: 'barcode',
  lastUsed: '2026-12-01T00:00:00.000Z',
  ...over,
});
const bar = (): MyFood => ({ id: 'bar', name: 'Bar', per100g: { ...ZERO_NUTRIENTS, calories: 200, protein: 18 }, basis: 'serving', barcode: '4006381333931', from: 'barcode', lastUsed: '2026-12-01T00:00:00.000Z' });
const find = (list: MyFood[]) => (code: string) => lookupSavedFirst(code, { findMine: async (c) => findFoodByBarcode(list, c), remote: async () => ({ kind: 'notFound' }) });

test('H1. a saved drink keeps its ml basis through an offline rescan, including a camera UPC-E', async () => {
  const lookup = find([shake()]);
  const found: unknown[] = [];
  const s = new ScanSession({ lookup, onFound: (f) => found.push(f) });
  s.setPermission({ granted: true, canAskAgain: true });
  s.open();
  s.cameraReady();
  s.scanned('01234558', 'upc_e');
  await new Promise((r) => setImmediate(r));
  s.close();
  const food = found[0] as { defaultUnit: string; servingMl?: number; packageMl?: number; per100g: { calories: number } };
  assert.equal(food.defaultUnit, 'ml');
  assert.equal(food.servingMl, 330);
  assert.equal(food.packageMl, 330);
  assert.equal(food.per100g.calories, 60); // still per 100 ml, never relabelled per 100 g
});

test('H2. the shake: 330 ml = 198 kcal / 33 g, 165 ml = 99 / 16.5, after save, reopen and a name edit', () => {
  const item = itemFromFood(shake(), { kind: 'manual', from: 'barcode' });
  assert.equal(item.grams, 0);
  assert.deepEqual(item.measure?.unit, 'ml');
  assert.equal(item.measure?.amount, 330); // its own serving, not a package guess and not 100
  near(itemNutrients(item).calories, 198);
  near(itemNutrients(item).protein, 33);
  const half = withAmount(item, 165, 'entered');
  near(itemNutrients(half).calories, 99);
  near(itemNutrients(half).protein, 16.5);
  assert.deepEqual(packageOptions(item).map((o) => o.amount), [165, 330]);

  const entry: LogEntry = { id: 'e', date: '2026-12-22', time: '2026-12-22T10:00:00.000Z', meal: 'snack', title: 'Shake', items: [half] };
  const back = parseDayChecked(JSON.stringify([entry])).entries[0].items[0];
  near(itemNutrients(back).calories, 99);
  assert.equal(back.measure?.unit, 'ml');

  // Editing the name in the custom form keeps the volume basis, the serving and the package.
  const edited = customFoodToItem({ name: 'Shake renamed', basis: '100ml', servingMl: 330, amount: 330, values: shake().per100g });
  assert.equal(edited.basis, 'per100ml');
  assert.equal(edited.servingMl, 330);
  near(itemNutrients(edited.item).calories, 198);
  const resaved: MyFood = { ...shake(), name: 'Shake renamed', per100g: edited.per100g, basis: edited.basis, servingMl: edited.servingMl };
  assert.equal(quantityKind(resaved), 'per100ml');
  assert.equal(resaved.packageMl, 330);
  near(itemNutrients(itemFromFood(resaved, { kind: 'manual', from: 'barcode' })).calories, 198);
});

test('H3. a serving-only food is counted in servings, found offline, and is not a gram product', async () => {
  const r = await find([bar()])('4006381333931');
  assert.equal(r.kind === 'found' && r.food.servingOnly, true);
  const item = itemFromFood(bar(), { kind: 'manual', from: 'barcode' });
  assert.equal(item.grams, 0);
  near(itemNutrients(item).calories, 200);
  const two = withAmount(item, 2, 'entered');
  near(itemNutrients(two).calories, 400);
  near(itemNutrients(two).protein, 36);
  // Gram foods and drinks are never flagged.
  const g = await find([shake()])('012345000058');
  assert.equal(g.kind === 'found' && g.food.servingOnly, undefined);
});

test('H4. an old record without a basis is not guessed to be a drink or a serving', () => {
  const old: MyFood = { ...shake(), basis: undefined, servingMl: undefined, packageMl: undefined };
  assert.equal(quantityKind(old), 'legacy');
  const item = itemFromFood(old, { kind: 'manual', from: 'barcode' });
  assert.equal(item.measure, undefined);
  assert.equal(item.package, undefined);
});

test('H5. the nutrition label photo keeps per 100 ml as ml and never calls it grams', () => {
  const ml = parseNutritionLabel(['Nutrition facts per 100 ml', 'Energy 250 kJ / 60 kcal', 'Protein 10 g', 'Carbohydrate 5 g', 'Fat 1 g'].join('\n'));
  assert.equal(ml?.unit, 'ml');
  assert.equal(ml?.per100g.calories, 60);
  const g = parseNutritionLabel(['Per 100 g', 'Energy (kcal) 250', 'Protein 5 g', 'Carbohydrate 30 g', 'Fat 12 g'].join('\n'));
  assert.equal(g?.unit, 'g');
  const servingMl = parseNutritionLabel(['Serving size 250 ml', 'Calories 100', 'Total Fat 0g', 'Total Carbohydrate 25g', 'Protein 0g'].join('\n'));
  assert.equal(servingMl?.unit, 'ml');
  assert.equal(servingMl?.basis, 'serving');
  const mixed = parseNutritionLabel(['Per 100 g Per 100 ml', 'Energy (kcal) 250 100', 'Protein 5 2 g', 'Carbohydrate 30 12 g', 'Fat 12 5 g'].join('\n'));
  assert.equal(mixed, null);
});

test('H6. the custom form saves a new drink per 100 ml with its serving in ml', () => {
  const r = customFoodToItem({ name: 'Juice', basis: '100ml', servingMl: 250, amount: 250, values: { ...ZERO_NUTRIENTS, calories: 45 } });
  assert.equal(r.basis, 'per100ml');
  assert.equal(r.servingGrams, undefined);
  near(itemNutrients(r.item).calories, 112.5);
  assert.equal(r.item.grams, 0);
});

const lab = (...rows: string[]) => parseNutritionLabel(rows.join('\n'));
const macros = ['Energy 60 kcal', 'Protein 10 g', 'Carbohydrate 4 g', 'Total Fat 0.5 g'];

test('J1. a serving in the other unit than the per-100 basis is dropped, never reinterpreted', () => {
  const gServingMlBasis = lab('Serving size 250 g', 'Per 100 ml', ...macros);
  assert.equal(gServingMlBasis?.unit, 'ml');
  assert.equal(gServingMlBasis?.per100g.calories, 60); // valid per-100 values are kept
  assert.equal(gServingMlBasis?.servingGrams, undefined);
  const mlServingGBasis = lab('Serving size 250 ml', 'Per 100 g', ...macros);
  assert.equal(mlServingGBasis?.unit, 'g');
  assert.equal(mlServingGBasis?.per100g.calories, 60);
  assert.equal(mlServingGBasis?.servingGrams, undefined);
});

test('J2. a serving in the same unit as the basis is carried', () => {
  assert.equal(lab('Serving size 250 ml', 'Per 100 ml', ...macros)?.servingGrams, 250);
  assert.equal(lab('Serving size 40 g', 'Per 100 g', ...macros)?.servingGrams, 40);
  assert.equal(lab('Serving size 40 g', 'Per 100 g', ...macros)?.unit, 'g');
});

test('J3. a label with no serving carries none, so nothing from an earlier scan can apply', () => {
  const first = lab('Serving size 250 ml', 'Per 100 ml', ...macros);
  const second = lab('Per 100 g', ...macros);
  assert.equal(first?.servingGrams, 250);
  assert.equal(second?.servingGrams, undefined);
});
