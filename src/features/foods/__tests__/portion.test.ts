import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOffProduct } from '../../pantry/openFoodFacts';
import { relogEntries } from '../../relog/quickPicks';
import { amountLabel, carriedOrigin, itemNutrients, portionSummary, portionText, withAmount } from '../../../lib/itemNutrition';
import { mergeAnalysis, parseVlmItems, totalDisagrees } from '../../../lib/ml/foodModels';
import { parseDayChecked } from '../../../lib/security/validate';
import type { FoodItem, LogEntry } from '../../../types/log';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';
import { customFoodToItem, itemFromFood } from '../convert';
import { fitToTotal } from '../fitTotal';
import { amountIn, parsePortion, portionOrigin, portionUnits, quickServings, sizeOptions } from '../portion';
import { buildReplacement } from '../replace';

const N = (calories: number, protein = 0, over = {}) => ({ ...ZERO_NUTRIENTS, calories, protein, ...over });
const chickenPer = N(165, 27.3);
const chicken = (over: Partial<FoodItem> = {}): FoodItem => ({
  ...itemFromFood({ name: 'Chicken', per100g: chickenPer, servingGrams: 85, servingLabel: '1 serving', servingFrom: 'usda' }, { kind: 'usda', fdcId: 1, description: 'Chicken' }),
  ...over,
});
const photo = (id: string, name: string, grams: number, over: Partial<FoodItem> = {}): FoodItem => ({
  id,
  name,
  grams,
  portion: `${grams} g`,
  per100g: N(100, 5),
  source: { kind: 'ai' },
  confidence: 'medium',
  amountOrigin: 'ai-photo',
  ...over,
});
const kcal = (i: FoodItem) => itemNutrients(i).calories;

test('C1. each way an amount gets chosen records its own origin; identity never confirms a weight', () => {
  assert.equal(chicken().amountOrigin, 'standard'); // database serving
  assert.equal(itemFromFood({ name: 'Rice', per100g: N(130) }, { kind: 'manual', from: 'catalog' }).amountOrigin, 'fallback'); // nobody sized it
  const pack = itemFromFood({ name: 'Bar', per100g: N(400), servingGrams: 40, servingFrom: 'package' }, { kind: 'manual', from: 'barcode' });
  assert.equal(pack.amountOrigin, 'package');
  const mine = itemFromFood({ name: 'Mine', per100g: N(300), servingGrams: 50, servingFrom: 'saved' }, { kind: 'manual', from: 'custom' });
  assert.equal(mine.amountOrigin, 'saved');
  assert.equal(customFoodToItem({ name: 'X', basis: '100g', amount: 80, values: { calories: 100 } }).item.amountOrigin, 'entered');
  // replacing a photo-estimated Fish with Chicken: still the photo's estimate, still not confirmed
  const fish = photo('f', 'Fish', 150, { confidence: 'low' });
  const r = buildReplacement(fish, chicken(), 150, false);
  assert.deepEqual([r.amountOrigin, r.confidence, r.grams], ['ai-photo', 'low', 150]);
  // an amount that came from the OLD food's serving becomes a carried-over estimate
  assert.equal(buildReplacement(chicken(), photo('x', 'Rice', 100), 85, false).amountOrigin, 'carried');
  assert.equal(carriedOrigin('measured'), 'measured');
  // typing the new amount in the sheet is the person's
  assert.equal(buildReplacement(fish, chicken(), 120, true).amountOrigin, 'entered');
});

test('C2. rows say where the amount came from in neutral words; legacy items are shown as saved', () => {
  assert.equal(amountLabel(photo('a', 'Rice', 150)), 'Estimated 150 g');
  const dosa = withAmount({ ...photo('d', 'Dosa', 150), amountOrigin: 'standard', serving: { label: '1 medium dosa (150 g)', amount: 150, unit: 'g', from: 'katori', sizes: true } }, 150);
  assert.equal(amountLabel(dosa), 'Standard serving: 1 medium dosa, 150 g');
  assert.equal(amountLabel(withAmount(photo('a', 'Rice', 150), 120, 'entered')), 'Manually entered 120 g');
  assert.equal(amountLabel(withAmount(photo('a', 'Rice', 150), 120, 'measured')), 'Weighed 120 g');
  assert.equal(amountLabel(itemFromFood({ name: 'Rice', per100g: N(130) }, { kind: 'manual', from: 'catalog' })), 'Default amount 100 g, not verified');
  const unknown = customFoodToItem({ name: 'Bar', basis: 'serving', amount: 1, values: { calories: 200 } }).item;
  assert.equal(portionText(unknown), '1 serving');
  assert.ok(!/ g\b/.test(amountLabel(unknown)), 'no fictional grams');
  const legacy: FoodItem = { id: 'l', name: 'Old', grams: 150, portion: '1 medium', per100g: N(100), source: { kind: 'ai' }, confidence: 'medium' };
  assert.equal(amountLabel(legacy), '1 medium');
  assert.equal(portionSummary([legacy]), '');
  assert.equal(portionSummary([photo('a', 'A', 1), photo('b', 'B', 1), { ...photo('c', 'C', 1), amountOrigin: 'entered' }]), '2 portions estimated');
  assert.equal(portionSummary([photo('a', 'A', 1)]), '1 portion estimated');
});

test('C3. editor rules: half/1/1.5/2 servings, database sizes, and nothing without trustworthy serving data', () => {
  assert.deepEqual(quickServings(chicken()).map((q) => q.amount), [42.5, 85, 127.5, 170]);
  assert.ok(Math.abs(kcal(withAmount(chicken(), 42.5)) - 0.5 * kcal(chicken())) < 1e-9);
  assert.equal(portionText(withAmount(chicken(), 42.5)), '0.5 servings, 42.5 g');
  assert.equal(sizeOptions(chicken()).length, 0); // USDA has no S/M/L
  const dosa = { ...photo('d', 'Dosa', 150), serving: { label: '1 medium dosa', amount: 150, unit: 'g' as const, from: 'katori' as const, sizes: true } };
  assert.deepEqual(sizeOptions(dosa).map((s) => [s.size, s.amount]), [['small', 90], ['medium', 150], ['large', 225]]);
  const none = photo('n', 'Rice', 150); // photo estimate, no serving record
  assert.deepEqual([quickServings(none), sizeOptions(none), portionUnits(none)], [[], [], ['g']]);
  assert.equal(parsePortion(none, 'serving', '2').ok, false);
});

test('C4. serving units come only from a documented serving (pantry piece, USDA, saved, package)', () => {
  const egg = itemFromFood({ name: 'Egg', per100g: N(143, 12.6), servingGrams: 50, servingLabel: '1 piece', servingFrom: 'pantry' }, { kind: 'manual', from: 'pantry' });
  assert.deepEqual(portionUnits(egg), ['g', 'serving']);
  const two = parsePortion(egg, 'serving', '2');
  assert.deepEqual(two, { ok: true, native: 100 });
  // a pantry item with no known piece weight gets no piece unit and no assumed weight
  const unknownPiece = itemFromFood({ name: 'Bun', per100g: N(250) }, { kind: 'manual', from: 'pantry' });
  assert.deepEqual(portionUnits(unknownPiece), ['g']);
  assert.equal(unknownPiece.amountOrigin, 'fallback');
});

test('C5. per 100 ml: 330 ml shake with 60 kcal and 10 g protein per 100 ml', () => {
  const shake = itemFromFood({ name: 'Shake', per100g: N(60, 10), basis: 'per100ml', servingMl: 330, servingFrom: 'package' }, { kind: 'manual', from: 'barcode' });
  assert.deepEqual([shake.grams, shake.measure?.unit, shake.measure?.amount, shake.amountOrigin], [0, 'ml', 330, 'package']);
  const full = itemNutrients(shake);
  assert.ok(Math.abs(full.calories - 198) < 1e-9 && Math.abs(full.protein - 33) < 1e-9);
  const half = itemNutrients(withAmount(shake, 165));
  assert.ok(Math.abs(half.calories - 99) < 1e-9 && Math.abs(half.protein - 16.5) < 1e-9);
  // no density: millilitres never become grams
  assert.deepEqual(portionUnits(shake), ['ml', 'serving']);
  assert.throws(() => amountIn(shake, 'g'));
  assert.equal(parsePortion(shake, 'g', '100').ok, false);
  // without a labelled serving it starts at 100 ml, flagged as unverified; the package is never assumed eaten
  const noServing = itemFromFood({ name: 'Shake', per100g: N(60, 10), basis: 'per100ml' }, { kind: 'manual', from: 'barcode' });
  assert.deepEqual([noServing.measure?.amount, noServing.amountOrigin], [100, 'fallback']);
});

test('C5. Open Food Facts: a liquid keeps ml (real response shape); bad package data is dropped', () => {
  const nm = { 'energy-kcal_100g': 44, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0 };
  const coke = parseOffProduct('5449000000996', {
    status: 1,
    product: { product_name: 'Coca-Cola Original', serving_quantity: 330, serving_quantity_unit: 'ml', product_quantity: 330, product_quantity_unit: 'ml', nutriments: nm },
  })!;
  assert.deepEqual([coke.defaultUnit, coke.servingMl, coke.gramsPerPiece, coke.packageMl, coke.packageGrams], ['ml', 330, undefined, 330, undefined]);
  const nutella = parseOffProduct('3017620422003', { status: 1, product: { product_name: 'Nutella', serving_quantity: 15, serving_quantity_unit: 'g', product_quantity: 400, product_quantity_unit: 'g', nutriments: { ...nm, 'energy-kcal_100g': 539 } } })!;
  assert.deepEqual([nutella.defaultUnit, nutella.gramsPerPiece, nutella.packageGrams, nutella.servingMl], ['g', 15, 400, undefined]);
  // a serving in the other unit cannot be converted: dropped, not guessed
  const mixed = parseOffProduct('1', { status: 1, product: { product_name: 'Drink', serving_quantity: 30, serving_quantity_unit: 'g', product_quantity: 500, product_quantity_unit: 'ml', nutriments: nm } })!;
  assert.deepEqual([mixed.defaultUnit, mixed.servingMl, mixed.gramsPerPiece], ['ml', undefined, undefined]);
  for (const bad of [0, -5, 'abc', NaN]) {
    const f = parseOffProduct('2', { status: 1, product: { product_name: 'X', serving_quantity: bad as never, product_quantity: bad as never, nutriments: nm } })!;
    assert.deepEqual([f.gramsPerPiece, f.servingMl, f.packageGrams, f.packageMl], [undefined, undefined, undefined, undefined]);
  }
});

test('C6. unit switching never drifts; portion text always matches the amount', () => {
  const c = chicken();
  const kcal0 = kcal(c);
  const p = parsePortion(c, 'serving', '1.5');
  assert.deepEqual(p, { ok: true, native: 127.5 });
  let item = withAmount(c, 127.5);
  for (let n = 0; n < 1000; n++) item = withAmount(item, amountIn(item, 'serving') * 85); // g -> servings -> g, 1000 times
  assert.equal(item.grams, 127.5);
  assert.ok(Math.abs(kcal(item) - 1.5 * kcal0) < 1e-9);
  const thirty = withAmount({ ...c, serving: { ...c.serving!, amount: 30 } }, 30);
  assert.equal(portionText(thirty), '1 serving, 30 g');
  assert.equal(portionText(withAmount(thirty, 60)), '2 servings, 60 g'); // never "1 serving, 30 g"
  assert.equal(withAmount(thirty, 60).portion, '2 servings, 60 g');
});

test('C6. one amount validator for decimals, limits and serving conversion', () => {
  const c = chicken();
  assert.equal(parsePortion(c, 'g', '1.2.3').ok, false);
  assert.equal(parsePortion(c, 'g', '-3').ok, false);
  assert.equal(parsePortion(c, 'g', '0').ok, false);
  assert.deepEqual(parsePortion(c, 'g', '12,5'), { ok: true, native: 12.5 });
  assert.equal(parsePortion(c, 'serving', '100').ok, true); // 8,500 g
  const big = { ...c, serving: { ...c.serving!, amount: 150 } };
  const r = parsePortion(big, 'serving', '100'); // 15,000 g: over the gram limit
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /15000|allowed/);
});

test('C6. portion origin: confirm keeps the amount, typing or weighing changes what it says', () => {
  const est = photo('a', 'Rice', 150);
  assert.equal(portionOrigin(est, 150, 'none', 'g', false), 'confirmed');
  assert.equal(portionOrigin(est, 150, 'none', 'g', true), 'measured');
  assert.equal(portionOrigin(est, 120, 'typed', 'g', false), 'entered');
  assert.equal(portionOrigin(est, 120, 'step', 'g', false), 'entered');
  assert.equal(portionOrigin(chicken(), 127.5, 'typed', 'serving', false), 'converted');
  assert.equal(portionOrigin(chicken(), 127.5, 'quick', 'serving', false), 'standard');
  assert.equal(portionOrigin({ ...est, amountOrigin: 'entered' }, 150, 'none', 'g', false), 'entered');
});

test('C6. one engine: save/reopen, quick re-log and history use the same totals; legacy amounts are not reinterpreted', () => {
  const items = [withAmount(chicken(), 127.5, 'converted'), customFoodToItem({ name: 'Bar', basis: 'serving', amount: 2, values: { calories: 200 } }).item];
  const entry: LogEntry = { id: 'e', date: '2026-12-22', time: '2026-12-22T08:00:00.000Z', meal: 'lunch', title: 'T', items };
  const back = parseDayChecked(JSON.stringify([entry]));
  assert.equal(back.damaged, false);
  assert.deepEqual(back.entries[0].items, items);
  assert.equal(back.entries[0].items[0].amountOrigin, 'converted');
  assert.equal(back.entries[0].items[0].serving?.from, 'usda');
  const relog = relogEntries({ entries: [entry] }, { id: 'new', date: '2026-12-23', time: '2026-12-23T08:00:00.000Z' } as never, 'dinner');
  assert.deepEqual(relog[0].items.map((i) => [i.amountOrigin, i.measure?.amount, i.grams]), items.map((i) => [i.amountOrigin, i.measure?.amount, i.grams]));
  assert.equal(relog[0].items.reduce((t, i) => t + kcal(i), 0), items.reduce((t, i) => t + kcal(i), 0));
  // an entry saved before origins existed keeps its numbers and text exactly
  const old = { ...entry, items: [{ id: 'o', name: 'Rice', grams: 150, portion: '1 bowl', per100g: N(130), source: { kind: 'ai' }, confidence: 'medium' }] };
  const o = parseDayChecked(JSON.stringify([old])).entries[0].items[0];
  assert.equal(o.amountOrigin, undefined);
  assert.equal(o.serving, undefined);
  assert.equal(kcal(o), 195);
  assert.equal(amountLabel(o), '1 bowl');
  // an origin this version doesn't know is dropped rather than guessed
  const odd = JSON.parse(JSON.stringify([{ ...old, items: [{ ...old.items[0], amountOrigin: 'magic' }] }]));
  assert.equal(parseDayChecked(JSON.stringify(odd)).entries[0].items[0].amountOrigin, undefined);
});

// ---- C7 ----
test('C7. fit to total: 150/200/100 g estimates scaled to 360 g give 120/160/80, other items untouched', () => {
  const items = [photo('a', 'Rice', 150), photo('b', 'Dal', 200), photo('c', 'Veg', 100)];
  const r = fitToTotal(items, 360);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.items.map((i) => i.grams), [120, 160, 80]);
  assert.deepEqual([r.totalBefore, r.totalAfter], [450, 360]);
  assert.ok(r.items.every((i) => i.amountOrigin === 'adjusted' && /Adjusted estimate/.test(amountLabel(i))));
  assert.ok(r.kcalAfter < r.kcalBefore);
  assert.equal(r.changes.length, 3);
});

test('C7. a confirmed or weighed amount is a fixed part of the total; ml and unknown weights are excluded with a reason', () => {
  const items = [photo('a', 'Rice', 150), photo('b', 'Dal', 200), photo('c', 'Chicken', 150, { amountOrigin: 'confirmed' }), photo('d', 'Scale', 50, { amountOrigin: 'measured' })];
  const milk = itemFromFood({ name: 'Milk', per100g: N(60), basis: 'per100ml', servingMl: 200, servingFrom: 'package' }, { kind: 'manual', from: 'barcode' });
  const bar = customFoodToItem({ name: 'Bar', basis: 'serving', amount: 1, values: { calories: 200 } }).item;
  const legacy: FoodItem = { id: 'l', name: 'Old', grams: 10, portion: '10 g', per100g: N(1), source: { kind: 'ai' }, confidence: 'medium' };
  const all = [...items, milk, bar, legacy];
  const r = fitToTotal(all, 500); // 500 - 150 - 50 - 10 fixed = 290 for Rice + Dal
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.items[2], items[2]);
  assert.equal(r.items[3], items[3]);
  assert.equal(r.items[4], milk);
  assert.equal(r.items[5], bar);
  assert.equal(r.items[6], legacy);
  const [a, b] = [r.items[0].grams, r.items[1].grams];
  assert.ok(Math.abs(a + b - 290) < 1e-9);
  assert.ok(Math.abs(a / b - 150 / 200) < 0.01);
  assert.equal(r.excluded.length, 5);
  assert.ok(r.excluded.find((e) => e.id === milk.id)!.why.includes('ml'));
  assert.ok(r.excluded.find((e) => e.id === bar.id)!.why.includes('unknown weight'));
  assert.equal(r.totalAfter, 500); // measured in grams only: ml and servings are not part of it
});

test('C7. rejected totals and rounding', () => {
  const items = [photo('a', 'Rice', 100), photo('b', 'Dal', 100), photo('c', 'Veg', 100, { amountOrigin: 'entered' })];
  for (const bad of [0, -5, NaN, Infinity]) assert.deepEqual((fitToTotal(items, bad) as { reason: string }).reason, 'invalid-total');
  assert.equal((fitToTotal(items, 90) as { reason: string }).reason, 'below-fixed'); // less than the 100 g you set
  assert.equal((fitToTotal(items, 100.5) as { reason: string }).reason, 'too-small'); // 0.5 g for two foods
  assert.equal((fitToTotal([photo('c', 'Veg', 100, { amountOrigin: 'entered' })], 80) as { reason: string }).reason, 'no-eligible');
  const thirds = fitToTotal([photo('a', 'A', 100), photo('b', 'B', 100), photo('c', 'C', 100)], 100)!;
  assert.ok(thirds.ok);
  if (thirds.ok) assert.equal(Math.round(thirds.items.reduce((t, i) => t + i.grams, 0) * 10), 1000); // parts add up exactly to the total
});

// ---- C8 ----
test('C8. plate parsing: unusable weights are dropped, repeats are summed and flagged, a total that disagrees is flagged and never used to rescale', () => {
  const p = parseVlmItems('{"items":[{"name":"rice","g":-5},{"name":"dal","g":0},{"name":"x","g":"Infinity"},{"name":"y","g":"NaN"},{"name":"egg","g":50},{"name":"egg","g":50}],"total_g":100}');
  assert.deepEqual(p, { items: [{ name: 'egg', grams: 100 }], totalGrams: 100, repeated: 1 });
  // truncated JSON: the complete pairs survive, and the cut-off one does not
  const t = parseVlmItems('{"items":[{"name":"rice","g":120},{"name":"dal","g":80},{"name":"nai');
  assert.deepEqual(t?.items, [{ name: 'rice', grams: 120 }, { name: 'dal', grams: 80 }]);
  assert.equal(parseVlmItems('no json here'), null);
  const clean = mergeAnalysis([], { items: [{ name: 'rice', grams: 120 }, { name: 'dal', grams: 80 }], totalGrams: 200 });
  assert.ok(!/does not match/.test(clean.notes));
  const off = mergeAnalysis([], { items: [{ name: 'rice', grams: 120 }, { name: 'dal', grams: 80 }], totalGrams: 450 });
  assert.deepEqual(off.items.map((i) => i.grams), [120, 80]); // not rescaled to 450
  assert.ok(/does not match/.test(off.notes));
  assert.ok(off.items.every((i) => i.confidence === 'low'));
  assert.equal(totalDisagrees(200, 205), false);
  assert.equal(totalDisagrees(200, 300), true);
  assert.equal(totalDisagrees(0, 300), false);
  assert.equal(totalDisagrees(200, null), false);
});
