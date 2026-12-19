import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOffProduct } from '../openFoodFacts';
import { parseNutritionLabel } from '../labelParser';

test('Open Food Facts product with kcal per 100 g', () => {
  const food = parseOffProduct('3017624010701', {
    status: 1,
    product: {
      product_name: 'Nutella',
      brands: 'Ferrero,Nutella',
      product_quantity: '400',
      serving_quantity: 15,
      nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9, fiber_100g: 0 },
    },
  });
  assert.ok(food);
  assert.equal(food!.name, 'Nutella (Ferrero)');
  assert.equal(food!.per100g.calories, 539);
  assert.equal(food!.packageGrams, 400);
  assert.equal(food!.gramsPerPiece, 15);
});

test('Open Food Facts falls back to kJ and rejects missing macros', () => {
  const food = parseOffProduct('1', {
    status: 1,
    product: { product_name: 'Oat drink', nutriments: { energy_100g: 200, proteins_100g: 1, carbohydrates_100g: 6.6, fat_100g: 1.5 } },
  });
  assert.equal(food!.per100g.calories, 48);
  assert.equal(parseOffProduct('2', { status: 0 }), null);
  assert.equal(parseOffProduct('3', { status: 1, product: { product_name: 'x', nutriments: { proteins_100g: 1 } } }), null);
});

test('label with per 100 g and per serving columns', () => {
  const text = `NUTRITION INFORMATION
Typical values  Per 100g  Per 30g serving
Energy 1580kJ / 375kcal  474kJ / 113kcal
Fat 7.5g 2.3g
of which saturates 1.2g 0.4g
Carbohydrate 60.1g 18.0g
of which sugars 1.1g 0.3g
Fibre 9.4g 2.8g
Protein 13.0g 3.9g
Salt 0.02g 0.01g`;
  const r = parseNutritionLabel(text)!;
  assert.equal(r.basis, 'per100');
  assert.deepEqual(r.per100g, { calories: 375, protein: 13, carbs: 60.1, fat: 7.5, fiber: 9.4 });
});

test('US label per serving is scaled to 100 g', () => {
  const text = `Nutrition Facts
8 servings per container
Serving size 2/3 cup (55g)
Amount per serving
Calories 230
% Daily Value*
Total Fat 8g 10%
Saturated Fat 1g 5%
Trans Fat 0g
Total Carbohydrate 37g 13%
Dietary Fiber 4g 14%
Total Sugars 12g
Protein 3g`;
  const r = parseNutritionLabel(text)!;
  assert.equal(r.basis, 'serving');
  assert.equal(r.servingGrams, 55);
  assert.equal(r.per100g.calories, 418);
  assert.equal(r.per100g.fat, 14.5);
  assert.equal(r.per100g.carbs, 67.3);
  assert.equal(r.per100g.fiber, 7.3);
  assert.equal(r.per100g.protein, 5.5);
});

test('unreadable text gives null', () => {
  assert.equal(parseNutritionLabel('blurry photo of a cat'), null);
});
