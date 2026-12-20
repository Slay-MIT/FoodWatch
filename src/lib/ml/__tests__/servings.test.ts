import { test } from 'node:test';
import assert from 'node:assert/strict';
import classes from '../../../../scripts/servings/classes.json';
import { prettyDishName } from '../foodModels';
import {
  allServingLabels,
  dishLabel,
  katoriPer100g,
  portionGrams,
  portionText,
  servingFor,
  sizeForGrams,
} from '../servings';

test('every classifier dish has a standard serving', () => {
  const missing = (classes as string[]).filter((c) => !servingFor(c));
  assert.deepEqual(missing, []);
  assert.equal(allServingLabels().length, (classes as string[]).length);
});

test('display names map back to classifier labels', () => {
  for (const c of classes as string[]) assert.equal(dishLabel(prettyDishName(c)), c);
  assert.equal(dishLabel('Chole Bhature'), 'chole_bhature');
  assert.equal(servingFor('Paneer tikka')?.source, 'katori');
  assert.equal(servingFor('Pizza')?.source, 'curated');
  assert.equal(servingFor('Not a dish'), undefined);
});

test('servings are plausible', () => {
  for (const label of allServingLabels()) {
    const s = servingFor(label)!;
    assert.ok(s.grams >= 30 && s.grams <= 700, `${label}: ${s.grams} g`);
    assert.ok(s.usda.length > 0, label);
    if (s.source === 'katori') {
      const n = katoriPer100g(s)!;
      assert.ok(n.calories > 20 && n.calories < 700, `${label}: ${n.calories} kcal/100 g`);
      // Energy from macros should be near the stated calories (4/4/9 kcal per g).
      const fromMacros = 4 * n.protein + 4 * n.carbs + 9 * n.fat;
      assert.ok(Math.abs(fromMacros - n.calories) / n.calories < 0.2, `${label}: ${fromMacros} vs ${n.calories}`);
    }
  }
});

test('Katori values come through exactly (dal tadka: 1 katori, 150 g, 121 kcal/100 g)', () => {
  const dal = servingFor('dal')!;
  assert.equal(dal.grams, 150);
  assert.equal(dal.katori, 'Dal tadka');
  assert.deepEqual(katoriPer100g(dal), { calories: 121, protein: 5.6, carbs: 17, fat: 3.7, fiber: 0, sugar: 0, sodium: 0 });
  assert.equal(katoriPer100g(servingFor('pizza')!), undefined);
});

test('small / medium / large are 0.6x / 1x / 1.5x, rounded', () => {
  assert.equal(portionGrams(150, 'small'), 90);
  assert.equal(portionGrams(150, 'medium'), 150);
  assert.equal(portionGrams(150, 'large'), 225);
  assert.equal(portionGrams(125, 'small'), 75);
  assert.equal(portionGrams(45, 'large'), 68); // 67.5 rounds up
  assert.equal(portionGrams(1, 'small'), 1); // never 0 g
});

test('grams map back to a size only when they match one exactly', () => {
  assert.equal(sizeForGrams(150, 225), 'large');
  assert.equal(sizeForGrams(150, 90), 'small');
  assert.equal(sizeForGrams(150, 200), undefined);
});

test('portion text', () => {
  const dal = servingFor('dal')!;
  assert.equal(portionText(dal, 'medium', 150), 'Medium · 1 katori (150 g)');
  assert.equal(portionText(dal, 'large', 225), 'Large (225 g)');
  assert.equal(portionText(dal, undefined, 200), '200 g');
});
