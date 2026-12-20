import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseNutritionLabel } from '../labelParser';

test('energy printed only in kJ is converted, not read as kcal', () => {
  const r = parseNutritionLabel(['Nutrition information per 100 g', 'Energy 2000 kJ', 'Protein 10 g', 'Carbohydrate 60 g', 'Fat 20 g'].join('\n'));
  assert.ok(r);
  assert.equal(r.per100g.calories, Math.round(2000 / 4.184));
});

test('kJ and kcal on one row: the kcal value is used', () => {
  const r = parseNutritionLabel(['Per 100g', 'Energy 1950 kJ / 466 kcal', 'Protein 8 g', 'Carbohydrate 60 g', 'of which sugars 20 g', 'Fat 21 g', 'of which saturates 9 g'].join('\n'));
  assert.equal(r?.per100g.calories, 466);
  assert.equal(r?.per100g.fat, 21);
  assert.equal(r?.per100g.carbs, 60);
});

test('"Energy (kcal) 250" style row', () => {
  const r = parseNutritionLabel(['Per 100 g', 'Energy (kcal) 250', 'Protein 5 g', 'Total Carbohydrate 30 g', 'Total Fat 12 g'].join('\n'));
  assert.equal(r?.per100g.calories, 250);
});

test('US label: serving size with a fraction in cups and grams in brackets', () => {
  const r = parseNutritionLabel(['Serving size 2/3 cup (55g)', 'Calories 230', 'Total Fat 8g 10%', 'Saturated Fat 1g 5%', 'Total Carbohydrate 37g 13%', 'Protein 3g'].join('\n'));
  assert.equal(r?.basis, 'serving');
  assert.equal(r?.servingGrams, 55);
  assert.equal(r?.per100g.calories, Math.round((230 * 100) / 55));
  assert.equal(r?.per100g.fat, Math.round(((8 * 100) / 55) * 10) / 10);
});

test('decimal commas', () => {
  const r = parseNutritionLabel(['pro 100 g', 'Energie 1600 kJ / 380 kcal', 'Fett 3,5 g', 'Kohlenhydrate 70,2 g', 'Eiweiß 12,1 g'].join('\n'));
  // German words aren't supported; it must not invent numbers.
  assert.equal(r, null);
});
