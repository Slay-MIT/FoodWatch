import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import classes from '../../../scripts/servings/classes.json';
import { prettyDishName } from '../ml/foodModels';
import { katoriPer100g, servingFor } from '../ml/servings';
import { lookupUsda, nutritionFor, searchUsdaList, usefulPortion } from '../usda';

// The lookups are on the phone now: any network call is a bug.
const realFetch = globalThis.fetch;
let fetched = 0;
globalThis.fetch = (async () => {
  fetched++;
  throw new Error('no network in USDA lookups');
}) as typeof fetch;
afterEach(() => assert.equal(fetched, 0, 'a USDA lookup used the network'));
process.on('exit', () => {
  globalThis.fetch = realFetch;
});

test('lookupUsda gives the USDA id, name and nutrition per 100 g', () => {
  const m = lookupUsda('white rice')!;
  assert.ok(m.fdcId > 0);
  assert.match(m.description, /^Rice, white, cooked/);
  assert.equal(m.confidence, 'high');
  assert.ok(m.per100g.calories > 100 && m.per100g.calories < 160, String(m.per100g.calories));
  assert.ok(m.per100g.carbs > 20);
});

test('lookupUsda returns a copy: changing it does not change the table', () => {
  const a = lookupUsda('banana')!;
  a.per100g.calories = 0;
  assert.ok(lookupUsda('banana')!.per100g.calories > 50);
});

test('empty, control characters and over-long names are safe', () => {
  assert.equal(lookupUsda(''), null);
  assert.equal(lookupUsda('  \u0000 \u0007 '), null);
  assert.deepEqual(searchUsdaList('\u0000'), []);
  assert.ok(lookupUsda(`apple ${'x'.repeat(5000)}`) !== undefined); // cut to 100 characters, no throw
});

test('searchUsdaList returns up to the limit', () => {
  assert.equal(searchUsdaList('chicken', 4).length, 4);
  assert.ok(searchUsdaList('chick').length > 0);
});

test('usefulPortion keeps everyday portions only', () => {
  assert.deepEqual(usefulPortion({ grams: 158, label: '1 cup' }), { grams: 158, label: '1 cup' });
  assert.deepEqual(usefulPortion({ grams: 245.4, label: '1 serving' }), { grams: 245, label: '1 serving' });
  assert.equal(usefulPortion({ grams: 453.6, label: '1 lb' }), undefined);
  assert.equal(usefulPortion({ grams: 85, label: '3 oz' }), undefined);
  assert.equal(usefulPortion({ grams: 114, label: '1 RACC' }), undefined);
  assert.equal(usefulPortion({ grams: 15, label: '1 tbsp' }), undefined);
  assert.equal(usefulPortion({ grams: 5, label: '1 piece' }), undefined);
  assert.equal(usefulPortion({ grams: 1200, label: '1 cake' }), undefined);
  assert.equal(usefulPortion({ grams: 100, label: '1 piece, cooked, excluding refuse (yield from 1 lb raw meat)' }), undefined);
  assert.equal(usefulPortion(undefined), undefined);
});

// ---------------------------------------------------------------------------
// nutritionFor: what a food on a meal gets

test('a close USDA match wins and is sure', () => {
  const n = nutritionFor(['rice cooked', 'Rice'], 'Rice');
  assert.equal(n.source.kind, 'usda');
  assert.equal(n.sure, true);
  assert.ok(n.per100g.calories > 100);
});

test('queries are tried in order; empty ones are skipped', () => {
  const n = nutritionFor([undefined, '', 'xyzzy', 'banana'], 'Banana');
  assert.equal(n.source.kind, 'usda');
  assert.ok(n.source.kind === 'usda' && /^Banana/.test(n.source.description));
});

test("FoodWatch's own list by exact name beats a loose USDA match", () => {
  // "Brown rice (dry)" is in the food list; USDA's table only loosely knows it.
  const n = nutritionFor(['brown rice (dry)'], 'Brown rice (dry)');
  assert.deepEqual(n.source, { kind: 'manual', from: 'catalog' });
  assert.equal(n.sure, true);
});

test('a loose USDA match is used but not sure', () => {
  const n = nutritionFor(['paneer tikka'], 'Paneer tikka');
  assert.equal(n.source.kind, 'usda');
  assert.equal(n.sure, false);
});

test('a partial food-list name is the last resort, not sure', () => {
  const n = nutritionFor(['xyzzy'], 'xyzzy shrimp');
  assert.deepEqual(n.source, { kind: 'manual', from: 'catalog' });
  assert.equal(n.sure, false);
});

test('nothing known: zeros, marked for the person to fill in', () => {
  const n = nutritionFor(['xyzzy plugh'], 'Xyzzy plugh');
  assert.deepEqual(n.source, { kind: 'ai' });
  assert.equal(n.sure, false);
  assert.equal(n.per100g.calories, 0);
});

// Every dish the photo classifier can name gets real nutrition, so a scanned
// dish is never a silent 0 kcal. These few have nothing close in USDA or the
// food list; the app asks for their nutrition instead.
const NO_NUTRITION = new Set(['takoyaki', 'dabeli', 'dhokla']);

test('every classifier dish gets nutrition (Katori, USDA or the food list)', () => {
  const missing: string[] = [];
  for (const label of classes as string[]) {
    const s = servingFor(label)!;
    if (katoriPer100g(s)) continue;
    const n = nutritionFor([s.usda, prettyDishName(label)], prettyDishName(label));
    if (n.per100g.calories <= 0) missing.push(label);
    else assert.ok(n.per100g.calories < 700, `${label}: ${n.per100g.calories} kcal/100 g`);
  }
  assert.deepEqual(missing.sort(), [...NO_NUTRITION].sort());
});
