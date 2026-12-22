import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemAmount, itemNutrients, withAmount } from '../../../lib/itemNutrition';
import { parseDayChecked } from '../../../lib/security/validate';
import type { FoodItem, LogEntry } from '../../../types/log';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';
import { customFoodToItem, itemFromFood } from '../convert';
import { buildReplacement } from '../replace';
import { packageOptions } from '../portion';
import { initPortion, pickAmount, portionResult, setWeighed, stepAmount, switchUnit, typeAmount } from '../portionState';

const N = (calories: number, protein = 0) => ({ ...ZERO_NUTRIENTS, calories, protein });
const bread = (): FoodItem => itemFromFood({ name: 'Bread', per100g: N(265, 9), servingGrams: 28, servingLabel: '1 slice', servingFrom: 'usda' }, { kind: 'usda', fdcId: 2, description: 'Bread' });

test('E1. a serving-only food steps and edits without grams, ml or a conversion record', () => {
  const item = itemFromFood({ name: 'Bar', per100g: N(200, 18), basis: 'serving' }, { kind: 'manual', from: 'custom' });
  assert.equal(item.serving, undefined);
  let s = initPortion(item);
  assert.equal(s.unit, 'serving');
  s = stepAmount(s, item, 1);
  assert.equal(s.native, 1.5);
  s = stepAmount(s, item, -1);
  s = stepAmount(s, item, -1);
  assert.equal(s.native, 0.5);
  s = typeAmount(s, item, '2');
  const next = portionResult(s, item)!;
  assert.equal(itemNutrients(next).calories, 400);
  assert.equal(itemNutrients(next).protein, 36);
  assert.equal(s.error, undefined);
});

test('E2. the serving stepper never goes below the allowed minimum and a bad value keeps the last good amount', () => {
  const item = itemFromFood({ name: 'Bar', per100g: N(200, 18), basis: 'serving' }, { kind: 'manual', from: 'custom' });
  let s = initPortion(item);
  for (let i = 0; i < 10; i++) s = stepAmount(s, item, -1);
  assert.equal(s.native, 0.1);
  const bad = typeAmount(s, item, 'abc');
  assert.ok(bad.error);
  assert.equal(bad.native, 0.1);
  assert.equal(portionResult(bad, item), undefined);
});

test('E3. switching units back and forth never drifts: 50 g and 100 g stay exact for a 28 g serving', () => {
  for (const g of [50, 100, 37.5]) {
    const item = withAmount(bread(), g, 'entered');
    let s = initPortion(item);
    const kcal = itemNutrients(portionResult(s, item)!).calories;
    for (let i = 0; i < 25; i++) s = switchUnit(s, item, i % 2 === 0 ? 'serving' : 'g');
    s = switchUnit(s, item, 'g');
    assert.equal(s.native, g);
    assert.equal(s.text, String(g));
    assert.equal(itemNutrients(portionResult(s, item)!).calories, kcal);
  }
});

test('E4. only an intentional change moves the amount; typed decimals still work in either unit', () => {
  const item = withAmount(bread(), 50, 'entered');
  let s = switchUnit(initPortion(item), item, 'serving');
  assert.equal(s.text, '1.79');
  assert.equal(s.native, 50); // the display was rounded, the amount was not
  s = typeAmount(s, item, '2.5');
  assert.equal(s.native, 70);
  s = switchUnit(s, item, 'g');
  s = typeAmount(s, item, '62.5');
  assert.equal(s.native, 62.5);
  assert.equal(portionResult(s, item)!.amountOrigin, 'entered');
});

test('E5. stepping in servings moves by half a serving of the real serving size', () => {
  const item = withAmount(bread(), 56, 'entered');
  let s = switchUnit(initPortion(item), item, 'serving');
  s = stepAmount(s, item, 1);
  assert.equal(s.native, 70);
  assert.equal(s.text, '2.5');
});

test('G1. a weighed amount that is changed by a chip, a step or typing is no longer called measured', () => {
  const sized = { ...withAmount(bread(), 120, 'measured'), serving: { ...bread().serving!, sizes: true } };
  let s = initPortion(sized);
  assert.equal(portionResult(s, sized)!.amountOrigin, 'measured');
  const large = pickAmount(s, sized, 42, 'size');
  assert.equal(large.weighed, false);
  assert.equal(portionResult(large, sized)!.amountOrigin, 'standard');
  assert.notEqual(portionResult(stepAmount(s, sized, 1), sized)!.amountOrigin, 'measured');
  assert.equal(portionResult(typeAmount(s, sized, '130'), sized)!.amountOrigin, 'entered');
  // Saying so again after the change is the person's own claim.
  assert.equal(portionResult(setWeighed(large, true), sized)!.amountOrigin, 'measured');
});

test('G2. typed servings are a conversion; typed grams after a unit switch are entered', () => {
  const item = bread();
  let s = switchUnit(initPortion(item), item, 'serving');
  assert.equal(portionResult(typeAmount(s, item, '2'), item)!.amountOrigin, 'converted');
  s = typeAmount(switchUnit(s, item, 'g'), item, '60');
  s = switchUnit(s, item, 'serving');
  assert.equal(portionResult(s, item)!.amountOrigin, 'entered');
});

test('G3. replacing a weighed food by another amount does not keep the weighing', () => {
  const weighed = withAmount(bread(), 120, 'measured');
  const picked = itemFromFood({ name: 'Rice', per100g: N(130), servingGrams: 158, servingFrom: 'usda' }, { kind: 'usda', fdcId: 3, description: 'Rice' });
  assert.equal(buildReplacement(weighed, picked, 120, false).amountOrigin, 'measured'); // the same weighed amount carried over
  assert.equal(buildReplacement(weighed, picked, 158, false).amountOrigin, 'standard'); // the database serving
  assert.equal(buildReplacement(weighed, picked, 158, true).amountOrigin, 'entered');
});

const pack = (over: object = {}) => itemFromFood({ name: 'Cola', per100g: N(42), basis: 'per100ml', packageMl: 330, ...over }, { kind: 'manual', from: 'barcode' });

test('F1. a 330 ml bottle offers half and full package in ml, never selected automatically', () => {
  const item = pack();
  assert.deepEqual(item.package, { amount: 330, unit: 'ml' });
  assert.equal(item.measure!.amount, 100); // not the package
  assert.deepEqual(packageOptions(item).map((o) => o.amount), [165, 330]);
  const s = pickAmount(initPortion(item), item, 165, 'package');
  const out = portionResult(s, item)!;
  assert.equal(out.amountOrigin, 'package');
  assert.equal(Math.round(itemNutrients(out).calories * 10) / 10, 69.3);
});

test('F2. package without serving, serving without package, several servings per package', () => {
  const onlyPackage = itemFromFood({ name: 'Crisps', per100g: N(500), packageGrams: 150 }, { kind: 'manual', from: 'barcode' });
  assert.equal(onlyPackage.serving, undefined);
  assert.deepEqual(packageOptions(onlyPackage).map((o) => o.amount), [75, 150]);
  const onlyServing = itemFromFood({ name: 'Bar', per100g: N(400), servingGrams: 40 }, { kind: 'manual', from: 'barcode' });
  assert.equal(onlyServing.package, undefined);
  assert.deepEqual(packageOptions(onlyServing), []);
  const both = itemFromFood({ name: 'Cereal', per100g: N(380), servingGrams: 30, packageGrams: 375 }, { kind: 'manual', from: 'barcode' });
  assert.equal(both.grams, 30); // the serving is the start, never the package
  assert.deepEqual(packageOptions(both).map((o) => o.amount), [187.5, 375]);
});

test('F3. incompatible units: no package for a serving-only food, grams are never offered for a volume food', () => {
  assert.equal(itemFromFood({ name: 'Bar', per100g: N(200), basis: 'serving', packageGrams: 200 }, { kind: 'manual', from: 'barcode' }).package, undefined);
  const wrong = pack({ packageMl: undefined, packageGrams: 330 }); // a g package on an ml food is ignored
  assert.equal(wrong.package, undefined);
  const mismatched: FoodItem = { ...pack(), package: { amount: 500, unit: 'g' } }; // stored data that disagrees
  assert.deepEqual(packageOptions(mismatched), []);
});

test('F4. the package survives save, reopen and a replacement kept offline', () => {
  const item = pack();
  const entry: LogEntry = { id: 'e1', date: '2026-12-22', time: '2026-12-22T10:00:00.000Z', meal: 'snack', title: 'Cola', items: [withAmount(item, 165, 'package')] };
  const list = parseDayChecked(JSON.stringify([entry])).entries;
  assert.deepEqual(list[0].items[0].package, { amount: 330, unit: 'ml' });
  const bad = JSON.parse(JSON.stringify(entry)) as LogEntry;
  (bad.items[0] as { package: unknown }).package = { amount: -5, unit: 'oz' };
  assert.equal(parseDayChecked(JSON.stringify([bad])).entries[0].items[0].package, undefined);
  assert.equal(buildReplacement(entry.items[0], item, 100, true).package?.amount, 330);
});

test('I1. switching "weighed" off or on without changing the amount overrides the origin and keeps the numbers', () => {
  const measured = withAmount(bread(), 120, 'measured');
  const off = setWeighed(initPortion(measured), false);
  const out = portionResult(off, measured)!;
  assert.equal(out.amountOrigin, 'confirmed');
  assert.equal(itemAmount(out).amount, 120);
  assert.equal(itemNutrients(out).calories, itemNutrients(measured).calories);
  // Untouched, it stays measured.
  assert.equal(portionResult(initPortion(measured), measured)!.amountOrigin, 'measured');
  // On again for an unmeasured amount.
  const entered = withAmount(bread(), 120, 'entered');
  const on = portionResult(setWeighed(initPortion(entered), true), entered)!;
  assert.equal(on.amountOrigin, 'measured');
  assert.equal(itemAmount(on).amount, 120);
  // Changed by typing or a preset: no longer measured, even with the switch left alone.
  assert.equal(portionResult(typeAmount(initPortion(measured), measured, '130'), measured)!.amountOrigin, 'entered');
  const sized = { ...measured, serving: { ...bread().serving!, sizes: true } };
  assert.equal(portionResult(pickAmount(initPortion(sized), sized, 42, 'size'), sized)!.amountOrigin, 'standard');
  // Cancel never calls onConfirm: the item passed in is not mutated.
  assert.equal(measured.amountOrigin, 'measured');
});
