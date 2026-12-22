import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchUsdaList } from '../../../lib/usda';
import { canEditFoods, draftAfterReplace, draftAfterUndo, isDraftEdited, planPlateResult, type Draft, type PrimaryState } from '../../../lib/mealDraft';
import { parseDayChecked } from '../../../lib/security/validate';
import type { FoodItem, LogEntry } from '../../../types/log';
import { scaleNutrients, ZERO_NUTRIENTS } from '../../../types/nutrition';
import { itemFromFood } from '../convert';
import { addFoodItem, buildReplacement, hasReliableGrams, planReplacementAmount, previewReplacement, replaceInList, retitleAfterChange, searchKatori, undoReplacement } from '../replace';

// Synthetic foods with known values (per 100 g).
const FISH = { ...ZERO_NUTRIENTS, calories: 238, protein: 19.3, carbs: 0, fat: 17, fiber: 0, sodium: 90 };
const CHICKEN = { ...ZERO_NUTRIENTS, calories: 165, protein: 27.3, carbs: 0, fat: 7.2, fiber: 0.5, sugar: 0.2, sodium: 74 };
const fish = (over: Partial<FoodItem> = {}): FoodItem => ({ id: 'row-fish', name: 'Fish', grams: 150, portion: '1 fillet', per100g: FISH, source: { kind: 'ai' }, confidence: 'low', ...over });
const eggs: FoodItem = { id: 'row-eggs', name: 'Eggs', grams: 100, portion: '2 eggs', per100g: { ...ZERO_NUTRIENTS, calories: 143, protein: 12.6 }, source: { kind: 'usda', fdcId: 1, description: 'Egg, whole' }, confidence: 'medium' };
const bread: FoodItem = { id: 'row-bread', name: 'Bread', grams: 60, portion: '2 slices', per100g: { ...ZERO_NUTRIENTS, calories: 265, protein: 9, carbs: 49 }, source: { kind: 'ai' }, confidence: 'medium' };
const chickenFood = (): FoodItem =>
  itemFromFood({ name: 'Chicken, roasted', per100g: CHICKEN, servingGrams: 85, servingLabel: '1 serving' }, { kind: 'usda', fdcId: 171477, description: 'Chicken, roasted' });
const kcalOf = (i: FoodItem) => scaleNutrients(i.per100g, i.grams / 100).calories;

test('1-3. Fish 150 g -> Chicken keeps 150 g and recalculates every nutrient from chicken per 100 g', () => {
  const next = buildReplacement(fish(), chickenFood(), planReplacementAmount(fish(), chickenFood()).grams);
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
  assert.equal(next.portion, '150 g');
  assert.ok(!/fillet|fish/i.test(next.portion));
  // at exactly the new food's own serving weight its serving label is accurate
  assert.equal(buildReplacement(fish(), chickenFood(), 85).portion, '1 serving (85 g)');
});

test('9. different serving basis: grams are what carries over, never the serving count', () => {
  const twoServings = fish({ grams: 200, portion: '2 servings (200 g)' });
  const plan = planReplacementAmount(twoServings, chickenFood());
  assert.deepEqual(plan, { grams: 200, needsConfirm: false });
  assert.equal(buildReplacement(twoServings, chickenFood(), plan.grams).portion, '200 g');
});

test('10. unknown serving weight: placeholder grams are not carried; the person must confirm', () => {
  const placeholder = fish({ grams: 200, portion: '2 servings', source: { kind: 'manual', from: 'custom' } });
  assert.equal(hasReliableGrams(placeholder), false);
  assert.deepEqual(planReplacementAmount(placeholder, chickenFood()), { grams: 85, needsConfirm: true });
  assert.equal(hasReliableGrams(fish()), true);
});

test('9b. a low-confidence weight stays "check portion" unless the amount was confirmed', () => {
  assert.equal(buildReplacement(fish(), chickenFood(), 150, false).confidence, 'low');
  assert.equal(buildReplacement(fish(), chickenFood(), 120, true).confidence, 'high');
  assert.equal(buildReplacement(fish({ confidence: 'medium' }), chickenFood(), 150).confidence, 'high');
});

test('11-12. a typed title is kept; an automatic title follows the foods', () => {
  const before = [eggs, fish(), bread];
  const after = replaceInList(before, 'row-fish', buildReplacement(fish(), chickenFood(), 150))!;
  assert.equal(retitleAfterChange('Breakfast at home', before, after, 'Fish', 'Chicken, roasted'), 'Breakfast at home');
  assert.equal(retitleAfterChange('Eggs, Fish, Bread', before, after, 'Fish', 'Chicken, roasted'), 'Eggs, Chicken, roasted, Bread');
  assert.equal(retitleAfterChange('', before, after, 'Fish', 'Chicken, roasted'), 'Eggs, Chicken, roasted, Bread');
  assert.equal(retitleAfterChange('Fish', [fish()], [after[1]], 'Fish', 'Chicken, roasted'), 'Chicken, roasted');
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
  const after = draftAfterReplace(baseline, { mode: 'plate' }, fish(), buildReplacement(fish(), chickenFood(), 150)).draft;
  assert.equal(isDraftEdited(after, baseline), true);
  assert.deepEqual(planPlateResult(after, baseline, { detected: true, items: [eggs, fish(), bread] }), { action: 'confirm' });
});

test('21. replacing the main dish switches the portion picker off; replacing a side keeps it', () => {
  const dish = draft('Fish', [fish(), bread]);
  const primary: PrimaryState = { mode: 'dish', primaryId: 'row-fish' };
  const r = draftAfterReplace(dish, primary, fish(), buildReplacement(fish(), chickenFood(), 150));
  assert.deepEqual(r.primary, { mode: 'plate' });
  assert.equal(r.draft.title, 'Chicken, roasted');
  assert.equal(r.draft.items[1], bread); // manually added side kept
  const side = draftAfterReplace(dish, primary, bread, { ...bread, name: 'Roti' });
  assert.deepEqual(side.primary, primary);
});

test('22. a locked or saving draft refuses food edits', () => {
  assert.equal(canEditFoods({ saving: false, locked: false }), true);
  assert.equal(canEditFoods({ saving: true, locked: false }), false);
  assert.equal(canEditFoods({ saving: false, locked: true }), false);
});

test('23. undo restores the old food, title and picker; it refuses once the row changed', () => {
  const start = draft('Fish', [fish(), bread]);
  const primary: PrimaryState = { mode: 'dish', primaryId: 'row-fish' };
  const after = buildReplacement(fish(), chickenFood(), 150);
  const r = draftAfterReplace(start, primary, fish(), after);
  const back = draftAfterUndo(r.draft, r.primary, primary, fish(), after);
  assert.deepEqual(back.draft, start);
  assert.deepEqual(back.primary, primary);
  // a newer change to the same row blocks undo; other rows' changes do not
  const edited = r.draft.items.map((i) => (i.id === 'row-fish' ? { ...i, grams: 90 } : i));
  assert.equal(undoReplacement(edited, { before: fish(), after }), null);
  const sideEdited = r.draft.items.map((i) => (i.id === 'row-bread' ? { ...i, grams: 30 } : i));
  const undone = undoReplacement(sideEdited, { before: fish(), after })!;
  assert.equal(undone[0].name, 'Fish');
  assert.equal(undone[1].grams, 30);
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
