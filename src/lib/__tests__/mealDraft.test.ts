import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_DISH_GRAMS, mergeAnalysis, type DishGuess } from '../ml/foodModels';
import { canSave, isDraftEdited, NO_NEW_FOODS_MESSAGE, planDishSwitch, planPlateResult, RequestGate, SaveGuard, switchPrimaryDish, type Draft } from '../mealDraft';
import type { FoodItem } from '../../types/log';

const per100g = { calories: 100, protein: 5, carbs: 20, fat: 2, fiber: 1, sugar: 1, sodium: 10 };
const item = (id: string, name: string, grams: number): FoodItem => ({
  id,
  name,
  grams,
  portion: `${grams} g`,
  per100g,
  source: { kind: 'manual', from: 'custom' },
  confidence: 'medium',
});
const totalKcal = (items: FoodItem[]) => items.reduce((s, i) => s + (i.per100g.calories * i.grams) / 100, 0);

const dosa: DishGuess = { name: 'Dosa', prob: 0.91, label: 'dosa' };
/** A scanned dosa the person corrected to 150 g, then added Sambar and Chutney to. */
function editedDosaMeal() {
  const scanned = item('d1', 'Dosa', 200);
  const baseline: Draft = { title: 'Dosa', items: [scanned] };
  const draft: Draft = { title: 'Dosa', items: [{ ...scanned, grams: 150, portion: '150 g' }, item('s1', 'Sambar', 120), item('c1', 'Chutney', 40)] };
  return { baseline, draft };
}
const detection = (items: FoodItem[]) => ({ detected: true, items });

test('1. first scan: the classifier-sure dish merges as before (initial recognition unchanged)', () => {
  const r = mergeAnalysis([dosa], { items: [{ name: 'dosa', grams: 180 }], totalGrams: 180 });
  assert.equal(r.title, 'Dosa');
  assert.equal(r.detected, true);
  assert.deepEqual(r.items.map((i) => [i.name, i.grams]), [['Dosa', 180]]);
});

test('2. empty VLM result: a 300 g classifier fallback, flagged as not detected', () => {
  const r = mergeAnalysis([dosa], { items: [], totalGrams: null });
  assert.deepEqual(r.items.map((i) => [i.name, i.grams]), [['Dosa', DEFAULT_DISH_GRAMS]]);
  assert.equal(r.is_food, true); // still shown on a first scan
  assert.equal(r.detected, false);
  assert.equal(mergeAnalysis([dosa], null).detected, false);
});

test('3. genuine multi-food detection on an unedited meal replaces it without asking', () => {
  const scanned = item('d1', 'Dosa', 300);
  const base: Draft = { title: 'Dosa', items: [scanned] };
  assert.equal(isDraftEdited(base, base), false);
  assert.deepEqual(planPlateResult(base, base, detection([item('a', 'Dosa', 150), item('b', 'Sambar', 100)])), { action: 'replace' });
});

test('4. failed reanalysis (nothing genuine) keeps the edited meal and its totals', () => {
  const { baseline, draft } = editedDosaMeal();
  const before = JSON.stringify(draft.items);
  const kcal = totalKcal(draft.items);
  // The classifier fallback comes back as a 300 g Dosa, but it is not a detection.
  const fallback = mergeAnalysis([dosa], { items: [], totalGrams: null });
  const decision = planPlateResult(draft, baseline, { detected: fallback.detected, items: [item('x', 'Dosa', 300)] });
  assert.deepEqual(decision, { action: 'keep', message: NO_NEW_FOODS_MESSAGE });
  assert.equal(JSON.stringify(draft.items), before);
  assert.equal(totalKcal(draft.items), kcal);
  // An empty result is also a keep, edited or not.
  assert.equal(planPlateResult(baseline, baseline, { detected: true, items: [] }).action, 'keep');
});

test('5. cancelled or failed reanalysis never produces a result to apply (the screen drops it)', () => {
  // add.tsx ignores a result whose request id is stale and keeps the meal on errors;
  // the only way to change the meal is a PlateDecision, and none is made without a result.
  const { baseline, draft } = editedDosaMeal();
  assert.equal(planPlateResult(draft, baseline, { detected: false, items: [] }).action, 'keep');
});

test('6. changing the main dish keeps manually added sides', () => {
  const { baseline, draft } = editedDosaMeal();
  const idli = item('i1', 'Idli', 120);
  const r = switchPrimaryDish(draft, baseline, 'd1', idli);
  assert.deepEqual(r.items.map((i) => i.name), ['Idli', 'Sambar', 'Chutney']);
  assert.deepEqual(r.items.slice(1), draft.items.slice(1));
  assert.deepEqual(r.baseline, { title: 'Idli', items: [idli] });
});

test('7. a corrected main-dish weight carries over; an uncorrected one uses the standard serving', () => {
  const { baseline, draft } = editedDosaMeal();
  const idli = item('i1', 'Idli', 120);
  assert.equal(switchPrimaryDish(draft, baseline, 'd1', idli).items[0].grams, 150);
  const untouched: Draft = { title: 'Dosa', items: baseline.items };
  const r = switchPrimaryDish(untouched, baseline, 'd1', idli);
  assert.deepEqual(r.items, [idli]);
  assert.equal(isDraftEdited({ title: 'Idli', items: r.items }, r.baseline), false);
});

test('8. a result that arrives after a manual edit asks before replacing', () => {
  const scanned = item('d1', 'Dosa', 300);
  const base: Draft = { title: 'Dosa', items: [scanned] };
  const afterEdit: Draft = { title: 'Dosa', items: [{ ...scanned, grams: 250 }] }; // changed while analysis ran
  assert.equal(isDraftEdited(afterEdit, base), true);
  assert.deepEqual(planPlateResult(afterEdit, base, detection([item('a', 'Rice', 100)])), { action: 'confirm' });
});

test('9. a genuine detection that weighs exactly 300 g is still genuine', () => {
  const r = mergeAnalysis([{ name: 'Waffles', prob: 0.2 }], { items: [{ name: 'rice', grams: 300 }], totalGrams: 300 });
  assert.equal(r.items[0].grams, DEFAULT_DISH_GRAMS);
  assert.equal(r.detected, true);
  const { baseline, draft } = editedDosaMeal();
  assert.equal(planPlateResult(draft, baseline, { detected: r.detected, items: [item('a', 'Rice', 300)] }).action, 'confirm');
});

test('10. confirm vs keep: the decision is "confirm" and nothing changes until Replace is chosen', () => {
  const { baseline, draft } = editedDosaMeal();
  const snapshot = JSON.stringify(draft);
  const decision = planPlateResult(draft, baseline, detection([item('a', 'Dosa', 100), item('b', 'Sambar', 80)]));
  assert.equal(decision.action, 'confirm');
  assert.equal(JSON.stringify(draft), snapshot); // Keep current meal: untouched
  // Replace meal: the replacement becomes the new baseline, so the meal reads as unedited again.
  const replacement: Draft = { title: 'Dosa, Sambar', items: [item('a', 'Dosa', 100), item('b', 'Sambar', 80)] };
  assert.equal(isDraftEdited(replacement, replacement), false);
});

test('acceptance: edited Dosa + Sambar + Chutney survives a detection with no genuine results', () => {
  const { baseline, draft } = editedDosaMeal();
  const kcal = totalKcal(draft.items);
  const decision = planPlateResult(draft, baseline, { detected: false, items: [item('x', 'Dosa', 300)] });
  assert.equal(decision.action, 'keep');
  assert.deepEqual(draft.items.map((i) => [i.name, i.grams]), [['Dosa', 150], ['Sambar', 120], ['Chutney', 40]]);
  assert.equal(totalKcal(draft.items), kcal);
});

test('custom title is kept when switching the main dish; an original title follows the dish', () => {
  const { baseline, draft } = editedDosaMeal();
  const idli = item('i1', 'Idli', 120);
  const original = planDishSwitch(draft, baseline, 'd1', 'Idli', () => idli);
  assert.equal(original.action, 'apply');
  assert.equal((original as { title: string }).title, 'Idli');
  const custom = planDishSwitch({ ...draft, title: "Mom's breakfast" }, baseline, 'd1', 'Idli', () => idli);
  assert.equal(custom.action, 'apply');
  assert.equal((custom as { title: string }).title, "Mom's breakfast");
  assert.deepEqual((custom as { items: FoodItem[] }).items.map((i) => i.name), ['Idli', 'Sambar', 'Chutney']);
  // A dish with no standard serving renames only an original title.
  assert.equal((planDishSwitch({ ...draft, title: 'Mine' }, baseline, 'd1', 'Pizza', () => null) as { title: string }).title, 'Mine');
});

test('replacing an edited plate meal needs confirmation and plans no change until accepted', () => {
  const base: Draft = { title: 'Rice, Dal', items: [item('a', 'Rice', 100), item('b', 'Dal', 80)] };
  const edited: Draft = { title: 'My lunch', items: [item('a', 'Rice', 150), item('b', 'Dal', 80)] };
  const snapshot = JSON.stringify([edited, base]);
  const d = planDishSwitch(edited, base, undefined, 'Dosa', () => item('d', 'Dosa', 200));
  assert.equal(d.action, 'confirm'); // cancelling = never applying it: the inputs are untouched
  assert.equal(JSON.stringify([edited, base]), snapshot);
  assert.equal(planDishSwitch(base, base, undefined, 'Dosa', () => item('d', 'Dosa', 200)).action, 'apply');
});

test('a failed dish lookup changes nothing', () => {
  const { baseline, draft } = editedDosaMeal();
  const snapshot = JSON.stringify(draft);
  const d = planDishSwitch(draft, baseline, 'd1', 'Idli', () => {
    throw new Error('lookup failed');
  });
  assert.equal(d.action, 'failed');
  assert.equal(JSON.stringify(draft), snapshot);
});

test('saving is locked while analysis runs, for both Save buttons', () => {
  assert.equal(canSave({ saving: false, analyzing: true, itemCount: 2 }), false);
  assert.equal(canSave({ saving: true, analyzing: false, itemCount: 2 }), false);
  assert.equal(canSave({ saving: false, analyzing: false, itemCount: 0 }), false);
  assert.equal(canSave({ saving: false, analyzing: false, itemCount: 2 }), true);
});

test('a result arriving after a save started is ignored', () => {
  const gate = new RequestGate();
  const request = gate.start();
  assert.equal(gate.isCurrent(request), true);
  gate.invalidate(); // doSave
  assert.equal(gate.isCurrent(request), false);
  const newer = gate.start();
  assert.equal(gate.isCurrent(request), false);
  assert.equal(gate.isCurrent(newer), true);
});

test('rapid repeated Save presses: only the first begins a save', () => {
  const guard = new SaveGuard();
  assert.equal(guard.tryBegin(), true);
  assert.equal(guard.tryBegin(), false);
  assert.equal(guard.tryBegin(), false);
});

test('analysis and dish selection are blocked while a save is held (the screen checks isHeld first)', () => {
  const guard = new SaveGuard();
  guard.tryBegin();
  assert.equal(guard.isHeld(), true); // analyzeAsPlate, pickDish and analyze all return early on this
  assert.equal(canSave({ saving: true, analyzing: false, itemCount: 3 }), false);
});

test('save during analysis, then a late result: the save invalidates the request', () => {
  const guard = new SaveGuard();
  const gate = new RequestGate();
  const request = gate.start(); // analysis running
  assert.equal(canSave({ saving: false, analyzing: true, itemCount: 3 }), false); // Save buttons disabled
  guard.tryBegin(); // a save that starts anyway invalidates the analysis
  gate.invalidate();
  assert.equal(gate.isCurrent(request), false);
});

test('a failed save releases the guard and leaves corrections, sides and title intact', () => {
  const { baseline, draft } = editedDosaMeal();
  const custom: Draft = { ...draft, title: "Mom's breakfast" };
  const snapshot = JSON.stringify(custom);
  const guard = new SaveGuard();
  assert.equal(guard.tryBegin(), true);
  guard.end(); // addEntry threw
  assert.equal(guard.isHeld(), false);
  assert.equal(guard.tryBegin(), true); // retry allowed
  assert.equal(JSON.stringify(custom), snapshot);
  // After the failure, switching dish still keeps title, sides and the 150 g correction.
  const r = planDishSwitch(custom, baseline, 'd1', 'Idli', () => item('i1', 'Idli', 120));
  assert.equal(r.action, 'apply');
  const a = r as { title: string; items: FoodItem[] };
  assert.equal(a.title, "Mom's breakfast");
  assert.deepEqual(a.items.map((i) => [i.name, i.grams]), [['Idli', 150], ['Sambar', 120], ['Chutney', 40]]);
});
