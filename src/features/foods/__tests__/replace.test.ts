import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchUsdaList } from '../../../lib/usda';
import { applyItemsEdit, autoTitle, canEditFoods, isDraftEdited, planDishSwitch, planPlateResult, SaveGuard, type Draft, type EditState } from '../../../lib/mealDraft';
import { parseDayChecked } from '../../../lib/security/validate';
import type { FoodItem, LogEntry } from '../../../types/log';
import { scaleNutrients, ZERO_NUTRIENTS } from '../../../types/nutrition';
import { createDraftSaver } from '../../../lib/draftSave';
import { parseAmount } from '../../../lib/amount';
import { parseMyFoods } from '../../../lib/security/validate';
import { customFoodToItem, itemFromFood, quantityKind, type MyFood } from '../convert';
import { addFoodItem, buildReplacement, hasReliableGrams, planReplacementAmount, previewReplacement, replaceInList, searchKatori, undoReplacement } from '../replace';
import { mergeAnalysis } from '../../../lib/ml/foodModels';
import { itemNutrients, withAmount } from '../../../lib/itemNutrition';

// Synthetic foods with known values (per 100 g).
const FISH = { ...ZERO_NUTRIENTS, calories: 238, protein: 19.3, carbs: 0, fat: 17, fiber: 0, sodium: 90 };
const CHICKEN = { ...ZERO_NUTRIENTS, calories: 165, protein: 27.3, carbs: 0, fat: 7.2, fiber: 0.5, sugar: 0.2, sodium: 74 };
const fish = (over: Partial<FoodItem> = {}): FoodItem => ({ id: 'row-fish', name: 'Fish', grams: 150, portion: '1 fillet', per100g: FISH, source: { kind: 'ai' }, confidence: 'low', ...over });
const eggs: FoodItem = { id: 'row-eggs', name: 'Eggs', grams: 100, portion: '2 eggs', per100g: { ...ZERO_NUTRIENTS, calories: 143, protein: 12.6 }, source: { kind: 'usda', fdcId: 1, description: 'Egg, whole' }, confidence: 'medium' };
const bread: FoodItem = { id: 'row-bread', name: 'Bread', grams: 60, portion: '2 slices', per100g: { ...ZERO_NUTRIENTS, calories: 265, protein: 9, carbs: 49 }, source: { kind: 'ai' }, confidence: 'medium' };
const chickenFood = (): FoodItem =>
  itemFromFood({ name: 'Chicken, roasted', per100g: CHICKEN, servingGrams: 85, servingLabel: '1 serving' }, { kind: 'usda', fdcId: 171477, description: 'Chicken, roasted' });
const kcalOf = (i: FoodItem) => itemNutrients(i).calories;

test('1-3. Fish 150 g -> Chicken keeps 150 g and recalculates every nutrient from chicken per 100 g', () => {
  const next = buildReplacement(fish(), chickenFood(), planReplacementAmount(fish(), chickenFood()).amount);
  assert.equal(next.name, 'Chicken, roasted');
  assert.equal(next.grams, 150);
  assert.equal(kcalOf(next), 247.5);
  const n = scaleNutrients(next.per100g, 1.5);
  assert.ok(Math.abs(n.protein - 40.95) < 1e-9);
  assert.ok(Math.abs(n.fat - 10.8) < 1e-9);
  assert.ok(Math.abs(n.sodium - 111) < 1e-9);
  assert.deepEqual(next.per100g, { ...ZERO_NUTRIENTS, ...CHICKEN }); // nothing from fish
  assert.equal(kcalOf(fish()), 357); // the old item is not touched
});

test('4-6. row id kept, database identity and source replaced', () => {
  const next = buildReplacement(fish(), chickenFood(), 150);
  assert.equal(next.id, 'row-fish');
  assert.notEqual(next.id, chickenFood().id);
  assert.deepEqual(next.source, { kind: 'usda', fdcId: 171477, description: 'Chicken, roasted' });
});

test('7. cancelling changes nothing: replacement only builds a new item, the draft is not mutated', () => {
  const items = [fish(), bread];
  const snapshot = JSON.stringify(items);
  buildReplacement(items[0], chickenFood(), 150); // sheet previews, then Cancel
  assert.equal(JSON.stringify(items), snapshot);
});

test('8. a stale portion description ("1 fillet") is dropped', () => {
  const next = buildReplacement(fish(), chickenFood(), 150);
  assert.ok(!/fillet|fish/i.test(next.portion));
  // derived from the new food's own serving (85 g) and the new amount, so text and quantity always agree
  assert.equal(next.portion, '1.76 servings, 150 g');
  assert.equal(buildReplacement(fish(), chickenFood(), 85).portion, '1 serving, 85 g');
});

test('9. different serving basis: grams are what carries over, never the serving count', () => {
  const twoServings = fish({ grams: 200, portion: '2 servings (200 g)' });
  const plan = planReplacementAmount(twoServings, chickenFood());
  assert.deepEqual(plan, { unit: 'g', amount: 200, needsConfirm: false });
  assert.equal(buildReplacement(twoServings, chickenFood(), plan.amount).portion, '2.35 servings, 200 g');
});

test('10. unknown serving weight: placeholder grams are not carried; the person must confirm', () => {
  const placeholder = fish({ grams: 200, portion: '2 servings', source: { kind: 'manual', from: 'custom' } });
  assert.equal(hasReliableGrams(placeholder), false);
  assert.deepEqual(planReplacementAmount(placeholder, chickenFood()), { unit: 'g', amount: 85, needsConfirm: true });
  assert.equal(hasReliableGrams(fish()), true);
});

test('9b. a low-confidence weight stays "check portion" unless the amount was confirmed', () => {
  assert.equal(buildReplacement(fish(), chickenFood(), 150, false).confidence, 'low');
  assert.equal(buildReplacement(fish(), chickenFood(), 120, true).confidence, 'high');
  // A5: choosing the food confirms what it is, not how much: a medium weight is NOT promoted to high.
  assert.equal(buildReplacement(fish({ confidence: 'medium' }), chickenFood(), 150).confidence, 'medium');
});

const editState = (title: string, titleAuto: boolean, items: FoodItem[], primaryId?: string): EditState => ({ title, titleAuto, items, mode: primaryId ? 'dish' : 'plate', primaryId });

test('11-12. a typed title is kept; an automatic title follows the foods', () => {
  const before = [eggs, fish(), bread];
  const rep = buildReplacement(fish(), chickenFood(), 150);
  const after = replaceInList(before, 'row-fish', rep)!;
  const ev = { type: 'replace', before: fish(), after: rep } as const;
  assert.equal(applyItemsEdit(editState('Breakfast at home', false, before), after, ev).state.title, 'Breakfast at home');
  assert.equal(applyItemsEdit(editState('Eggs, Fish, Bread', true, before), after, ev).state.title, 'Eggs, Chicken, roasted, Bread');
  // a typed title that merely looks like food names is still the person's
  assert.equal(applyItemsEdit(editState('Eggs, Fish, Bread', false, before), after, ev).state.title, 'Eggs, Fish, Bread');
});

test('A2. recognition builds the title from the first three names; replace/add/remove use the same rule', () => {
  const mash = itemFromFood({ name: 'Mashed potatoes', per100g: CHICKEN }, { kind: 'manual', from: 'catalog' });
  const four = [eggs, fish(), bread, mash];
  assert.equal(autoTitle(four), 'Eggs, Fish, Bread');
  const rep = buildReplacement(fish(), chickenFood(), 150);
  const replaced = replaceInList(four, 'row-fish', rep)!;
  const r = applyItemsEdit(editState('Eggs, Fish, Bread', true, four), replaced, { type: 'replace', before: fish(), after: rep });
  assert.equal(r.state.title, 'Eggs, Chicken, roasted, Bread');
  // add a fifth food: the first three are unchanged, so is the title; removing the first one changes it
  assert.equal(applyItemsEdit(r.state, [...replaced, mash]).state.title, 'Eggs, Chicken, roasted, Bread');
  assert.equal(applyItemsEdit(r.state, replaced.slice(1)).state.title, 'Chicken, roasted, Bread, Mashed potatoes');
  // changing only an amount never retitles
  assert.equal(applyItemsEdit(editState('Mine', true, four), four.map((i) => ({ ...i, grams: 1 }))).state.title, 'Mine');
});

test('13-14. replacing one item in a multi-food meal leaves every other item the very same object', () => {
  const items = [eggs, fish(), bread];
  const next = replaceInList(items, 'row-fish', buildReplacement(fish(), chickenFood(), 150))!;
  assert.equal(next.length, 3);
  assert.equal(next[0], eggs);
  assert.equal(next[2], bread);
  assert.equal(next[1].name, 'Chicken, roasted');
  assert.equal(replaceInList(items, 'gone', fish()), null);
});

test('15-16. missing foods are added through search without changing the existing items', () => {
  const mash = itemFromFood({ name: 'Mashed potatoes', per100g: { ...ZERO_NUTRIENTS, calories: 88, protein: 1.9, carbs: 14, fat: 2.9 }, servingGrams: 210, servingLabel: '1 cup' }, { kind: 'usda', fdcId: 170, description: 'Mashed potatoes' });
  const rice = itemFromFood({ name: 'Rice', per100g: { ...ZERO_NUTRIENTS, calories: 130 } }, { kind: 'manual', from: 'catalog' });
  const items = [eggs, fish()];
  const one = addFoodItem(items, mash);
  assert.deepEqual(one.slice(0, 2), items);
  assert.equal(one.length, 3);
  const two = addFoodItem(one, rice);
  assert.equal(two.length, 4);
  assert.equal(new Set(two.map((i) => i.id)).size, 4);
  assert.equal(addFoodItem(one, { ...rice, id: mash.id }).length, 4); // a clashing id gets a fresh one
  assert.equal(new Set(addFoodItem(one, { ...rice, id: mash.id }).map((i) => i.id)).size, 4);
});

test('17. replacing a food that came from My foods: the saved food record is untouched', () => {
  const myFood = Object.freeze({ id: 'mf1', name: 'My shake', per100g: Object.freeze({ ...ZERO_NUTRIENTS, calories: 90 }), from: 'custom', lastUsed: 'x' });
  const logged = itemFromFood({ name: myFood.name, per100g: myFood.per100g }, { kind: 'manual', from: 'custom' });
  const next = buildReplacement(logged, chickenFood(), 150);
  assert.equal(next.source.kind, 'usda');
  assert.equal(myFood.per100g.calories, 90);
});

test('18-19. a corrected meal survives save and reopen; other saved meals are byte-identical', () => {
  const corrected = replaceInList([eggs, fish(), bread], 'row-fish', buildReplacement(fish(), chickenFood(), 150))!;
  const entry = (id: string, items: FoodItem[]): LogEntry => ({ id, date: '2026-12-22', time: '2026-12-22T08:00:00.000Z', meal: 'breakfast', title: id, items });
  const history = entry('old', [fish()]);
  const day = JSON.stringify([history, entry('new', corrected)]);
  const reopened = parseDayChecked(day);
  assert.equal(reopened.damaged, false);
  assert.equal(JSON.stringify(reopened.entries[0]), JSON.stringify(history));
  const item = reopened.entries[1].items[1];
  assert.equal(item.name, 'Chicken, roasted');
  assert.equal(item.grams, 150);
  assert.equal(kcalOf(item), 247.5);
  assert.equal(item.id, 'row-fish');
});

const draft = (title: string, items: FoodItem[]): Draft => ({ title, items });

test('20. AI reanalysis after a replacement asks first instead of overwriting', () => {
  const baseline = draft('Eggs, Fish, Bread', [eggs, fish(), bread]);
  const rep = buildReplacement(fish(), chickenFood(), 150);
  const r = applyItemsEdit(editState(baseline.title, true, baseline.items), replaceInList(baseline.items, 'row-fish', rep)!, { type: 'replace', before: fish(), after: rep });
  assert.equal(isDraftEdited({ title: r.state.title, items: r.state.items }, baseline), true);
  assert.deepEqual(planPlateResult({ title: r.state.title, items: r.state.items }, baseline, { detected: true, items: [eggs, fish(), bread] }), { action: 'confirm' });
});

test('21. replacing the main dish switches the portion picker off; replacing a side keeps it', () => {
  const rep = buildReplacement(fish(), chickenFood(), 150);
  const start = editState('Fish', true, [fish(), bread], 'row-fish');
  const r = applyItemsEdit(start, [rep, bread], { type: 'replace', before: fish(), after: rep });
  assert.equal(r.primaryCleared, true);
  assert.deepEqual([r.state.mode, r.state.primaryId], ['plate', undefined]);
  assert.equal(r.state.title, 'Chicken, roasted, Bread');
  assert.equal(r.state.items[1], bread); // manually added side kept
  const roti = { ...bread, name: 'Roti' };
  const side = applyItemsEdit(start, [fish(), roti], { type: 'replace', before: bread, after: roti });
  assert.deepEqual([side.state.mode, side.state.primaryId, side.primaryCleared], ['dish', 'row-fish', false]);
});

test('22. a locked or saving draft refuses food edits', () => {
  assert.equal(canEditFoods({ saving: false, locked: false }), true);
  assert.equal(canEditFoods({ saving: true, locked: false }), false);
  assert.equal(canEditFoods({ saving: false, locked: true }), false);
});

test('23. undo restores the old food; it refuses once the row changed', () => {
  const after = buildReplacement(fish(), chickenFood(), 150);
  const items = [after, bread];
  const edited = items.map((i) => (i.id === 'row-fish' ? { ...i, grams: 90 } : i));
  assert.equal(undoReplacement(edited, { before: fish(), after }), null);
  const sideEdited = items.map((i) => (i.id === 'row-bread' ? { ...i, grams: 30 } : i));
  const undone = undoReplacement(sideEdited, { before: fish(), after })!;
  assert.equal(undone[0].name, 'Fish');
  assert.equal(undone[1].grams, 30);
});

test('A3. Dosa primary, add Fish, replace Fish, switch primary to Idli, Undo: the old primary is not brought back', () => {
  const dosa: FoodItem = { ...bread, id: 'row-dosa', name: 'Dosa' };
  const idli: FoodItem = { ...bread, id: 'row-idli', name: 'Idli' };
  let st = editState('Dosa', true, [dosa], 'row-dosa');
  st = applyItemsEdit(st, [dosa, fish()]).state; // add Fish
  assert.equal(st.primaryId, 'row-dosa');
  const rep = buildReplacement(fish(), chickenFood(), 150);
  const r = applyItemsEdit(st, [dosa, rep], { type: 'replace', before: fish(), after: rep });
  assert.equal(r.primaryCleared, false); // a side was replaced: the main dish is untouched
  // the person switches the main dish to Idli (what planDishSwitch/switchPrimaryDish produce)
  const switched: EditState = { ...r.state, items: [idli, rep], primaryId: 'row-idli', mode: 'dish', title: 'Idli' };
  const u = applyItemsEdit(switched, [idli, fish()], { type: 'undo', before: fish(), after: rep, restorePrimary: false });
  assert.equal(u.state.primaryId, 'row-idli');
  assert.equal(u.state.title, 'Idli'); // later change kept
  assert.equal(u.primaryRestored, false);
  // and even when Undo is allowed to restore, an id absent from the list is never restored
  const ghost = applyItemsEdit({ ...switched, primaryId: undefined, mode: 'plate' }, [idli, rep], { type: 'undo', before: dosa, after: dosa, restorePrimary: true });
  assert.equal(ghost.state.primaryId, undefined);
  // the plain case: main dish replaced then undone with nothing changed in between -> picker comes back
  const rep2 = buildReplacement(dosa, chickenFood(), 150);
  const solo = applyItemsEdit(editState('Dosa', true, [dosa], 'row-dosa'), [rep2], { type: 'replace', before: dosa, after: rep2 });
  assert.equal(solo.primaryCleared, true);
  const back = applyItemsEdit(solo.state, [dosa], { type: 'undo', before: dosa, after: rep2, restorePrimary: true });
  assert.deepEqual([back.state.primaryId, back.state.mode, back.state.title, back.primaryRestored], ['row-dosa', 'dish', 'Dosa', true]);
});

test('24. a replacement with missing optional nutrients gets zeros, not the old food values', () => {
  const sparse = itemFromFood({ name: 'Mystery', per100g: { calories: 100, protein: 5, carbs: 10, fat: 2 } as never }, { kind: 'manual', from: 'catalog' });
  const next = buildReplacement(fish(), sparse, 100);
  assert.equal(next.per100g.sodium, 0);
  assert.equal(next.per100g.fiber, 0);
  const rows = previewReplacement(fish(), next);
  assert.deepEqual(rows.map((r) => r.key), ['calories', 'protein', 'carbs', 'fat']);
});

test('5. preview: 357 -> 247.5 kcal and 28.95 -> 40.95 g protein, unrounded', () => {
  const rows = previewReplacement(fish(), buildReplacement(fish(), chickenFood(), 150));
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.calories.before, 357);
  assert.equal(by.calories.after, 247.5);
  assert.ok(Math.abs(by.protein.before - 28.95) < 1e-9);
  assert.ok(Math.abs(by.protein.delta - 12) < 1e-9);
});

test('25. search works from the bundled offline data: USDA chicken preparations and Katori dishes', () => {
  const chicken = searchUsdaList('chicken', 12);
  assert.ok(chicken.length >= 6);
  assert.ok(chicken.every((c) => c.description && c.per100g.calories > 0 && c.fdcId > 0));
  assert.ok(new Set(chicken.map((c) => c.description)).size > 5); // distinct real records
  const dal = searchKatori('dal', 5);
  assert.ok(dal.length > 0 && dal.every((d) => d.per100g.calories > 0 && d.servingGrams > 0));
  assert.deepEqual(searchKatori('zzzzqqq'), []);
});

// ---- A1: quantity basis ----
const bar = () => {
  const r = customFoodToItem({ name: 'Protein bar', basis: 'serving', amount: 1, values: { calories: 200, protein: 18 } });
  const saved: MyFood = { id: 'mf-bar', name: 'Protein bar', per100g: r.per100g, servingGrams: r.servingGrams, basis: r.basis, from: 'custom', lastUsed: 'x' };
  return { r, saved };
};

test('A1. unknown-weight food: 1 serving = 200 kcal, 2 servings = 400 kcal, no 100 g serving', () => {
  const { r, saved } = bar();
  assert.equal(saved.basis, 'serving');
  assert.equal(saved.servingGrams, undefined);
  assert.equal(r.item.grams, 0);
  const one = itemFromFood(saved, { kind: 'manual', from: 'custom' }); // saved food converted back to an editor item
  assert.deepEqual([one.grams, one.measure?.unit, one.measure?.amount, one.portion], [0, 'serving', 1, '1 serving']);
  assert.equal(kcalOf(one), 200);
  assert.equal(kcalOf(withAmount(one, 2)), 400);
  assert.equal(quantityKind(saved), 'serving-unknown');
});

test('A1. quantityKind: a missing servingGrams alone never means serving-based; legacy is not guessed', () => {
  assert.equal(quantityKind({}), 'legacy');
  assert.equal(quantityKind({ basis: 'per100g' }), 'gram');
  assert.equal(quantityKind({ basis: 'serving', servingGrams: 60 }), 'gram');
  assert.equal(quantityKind({ basis: 'serving' }), 'serving-unknown');
  assert.equal(quantityKind({ basis: 'per100ml' }), 'per100ml');
  const legacy = itemFromFood({ name: 'Old bar', per100g: { ...ZERO_NUTRIENTS, calories: 350 } }, { kind: 'manual', from: 'custom' });
  assert.equal(legacy.measure, undefined); // unchanged behaviour: per 100 g at the 100 g default
  assert.equal(legacy.grams, 100);
});

test('A1. 150 g Fish -> Protein bar: the weight is NOT carried; 1 serving is 200 kcal, not 300', () => {
  const one = itemFromFood(bar().saved, { kind: 'manual', from: 'custom' });
  const plan = planReplacementAmount(fish(), one);
  assert.deepEqual(plan, { unit: 'serving', amount: 1, needsConfirm: true });
  const next = buildReplacement(fish(), one, plan.amount, true);
  assert.equal(next.grams, 0);
  assert.equal(kcalOf(next), 200);
  assert.equal(next.portion, '1 serving');
  assert.equal(next.id, 'row-fish');
});

test('A1. Protein bar (2 servings) -> Chicken: servings never become grams', () => {
  const two = withAmount(itemFromFood(bar().saved, { kind: 'manual', from: 'custom' }), 2);
  const plan = planReplacementAmount(two, chickenFood());
  assert.deepEqual(plan, { unit: 'g', amount: 85, needsConfirm: true }); // the new food's own serving, to confirm
  const next = buildReplacement(two, chickenFood(), 120, true);
  assert.equal(next.measure, undefined);
  assert.equal(next.grams, 120);
});

test('A1. serving -> serving is not assumed equal; ml carries only to ml', () => {
  const a = itemFromFood(bar().saved, { kind: 'manual', from: 'custom' });
  const b = itemFromFood({ ...bar().saved, name: 'Shake' }, { kind: 'manual', from: 'custom' });
  assert.equal(planReplacementAmount(withAmount(a, 2), b).needsConfirm, true);
  assert.equal(planReplacementAmount(withAmount(a, 2), b).amount, 1);
  const milk = itemFromFood({ name: 'Milk', per100g: { ...ZERO_NUTRIENTS, calories: 60 }, basis: 'per100ml' }, { kind: 'manual', from: 'pantry' });
  const juice = itemFromFood({ name: 'Juice', per100g: { ...ZERO_NUTRIENTS, calories: 45 }, basis: 'per100ml' }, { kind: 'manual', from: 'pantry' });
  const glass = withAmount(milk, 250);
  assert.deepEqual(planReplacementAmount(glass, juice), { unit: 'ml', amount: 250, needsConfirm: false });
  assert.equal(kcalOf(buildReplacement(glass, juice, 250)), 112.5);
  assert.equal(planReplacementAmount(glass, chickenFood()).needsConfirm, true); // ml is never grams
  assert.equal(planReplacementAmount(fish(), juice).needsConfirm, true);
});

test('A1. unknown-weight items survive save and reopen; foods keep their basis', () => {
  const one = withAmount(itemFromFood(bar().saved, { kind: 'manual', from: 'custom' }), 2);
  const entry: LogEntry = { id: 'e', date: '2026-12-22', time: '2026-12-22T08:00:00.000Z', meal: 'snack', title: 'Bar', items: [one] };
  const back = parseDayChecked(JSON.stringify([entry]));
  assert.equal(back.damaged, false);
  assert.deepEqual(back.entries[0].items[0].measure, one.measure);
  assert.equal(kcalOf(back.entries[0].items[0]), 400);
  const foods = parseMyFoods(JSON.stringify([bar().saved]));
  assert.equal(foods[0].basis, 'serving');
  // a stored measure that isn't understood is dropped, not guessed
  const bad = JSON.parse(JSON.stringify([entry]));
  bad[0].items[0].measure.unit = 'cups';
  assert.equal(parseDayChecked(JSON.stringify(bad)).entries[0].items[0].measure, undefined);
});

// ---- A4: save protection (pure parts) ----
test('A4. a second save press is refused; a failed save releases the guard and keeps the corrections', () => {
  const g = new SaveGuard();
  assert.equal(g.tryBegin(), true);
  assert.equal(g.tryBegin(), false);
  g.end(); // confirmed failure
  assert.equal(g.tryBegin(), true);
});

test('A4. no food edit is allowed during saving or after the draft locked', () => {
  for (const s of [{ saving: true, locked: false }, { saving: false, locked: true }, { saving: true, locked: true }]) assert.equal(canEditFoods(s), false);
});

test('A4. the draft saver ignores a rapid second save', async () => {
  let adds = 0;
  const saver = createDraftSaver({ add: async (e) => (adds++, e), find: async () => undefined }, '2026-12-22');
  const build = () => ({ meal: 'breakfast' as const, title: 't', items: [] });
  const [a, b] = await Promise.all([saver.save(build), saver.save(build)]);
  assert.deepEqual([a.status, b.status, adds], ['saved', 'ignored', 1]);
});

// ---- A6: one amount validator ----
test('A6. parseAmount accepts valid decimals as typed and rejects the rest', () => {
  assert.deepEqual(parseAmount('150', 'g'), { ok: true, value: 150 });
  assert.deepEqual(parseAmount('12,5', 'g'), { ok: true, value: 12.5 });
  assert.deepEqual(parseAmount('.5', 'serving'), { ok: true, value: 0.5 });
  assert.deepEqual(parseAmount(' 2.25 ', 'serving'), { ok: true, value: 2.25 });
  for (const bad of ['', '  ', '1.2.3', '1,2,3', '1.2,3', '-5', '+5', '1e3', 'abc', '12g', 'Infinity', 'NaN', '0', '0.0', '.', '0.5']) {
    const r = parseAmount(bad, 'g');
    assert.equal(r.ok, false, `"${bad}" must be rejected`);
    if (!r.ok) assert.ok(r.error.length > 5);
  }
  assert.equal(parseAmount('10001', 'g').ok, false); // existing 10,000 g limit; never clamped
  assert.equal(parseAmount('10000', 'g').ok, true);
  assert.equal(parseAmount('0.05', 'serving').ok, false);
  assert.equal(parseAmount('101', 'serving').ok, false);
  assert.equal(parseAmount('250', 'ml').ok, true);
});

test('A6. buildReplacement refuses an amount the validator would reject (no silent clamp)', () => {
  assert.throws(() => buildReplacement(fish(), chickenFood(), 20_000), RangeError);
  assert.throws(() => buildReplacement(fish(), chickenFood(), 0), RangeError);
  assert.throws(() => buildReplacement(fish(), chickenFood(), NaN), RangeError);
  assert.equal(buildReplacement(fish(), chickenFood(), 12.5).grams, 12.5);
});

test('A2. recognition and autoTitle agree: first three names of a plate', () => {
  const r = mergeAnalysis([], { items: [{ name: 'eggs', grams: 80 }, { name: 'fish', grams: 120 }, { name: 'bread', grams: 40 }, { name: 'mashed potatoes', grams: 150 }], totalGrams: 390 });
  assert.equal(r.title, autoTitle(r.items.map((i) => ({ ...bread, name: i.name }))));
});

test('A2. a dish chip keeps a typed title and replaces a generated one (provenance, not text equality)', () => {
  const base = { title: 'Dosa', items: [bread] };
  const make = () => ({ ...bread, name: 'Idli' });
  const typed = planDishSwitch({ title: 'Dosa', items: [bread] }, base, 'row-bread', 'Idli', make, false);
  const auto = planDishSwitch({ title: 'Eggs', items: [bread] }, base, 'row-bread', 'Idli', make, true);
  assert.equal(typed.action === 'apply' && typed.title, 'Dosa');
  assert.equal(auto.action === 'apply' && auto.title, 'Idli');
});
