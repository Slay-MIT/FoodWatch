import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseNutritionLabel } from '../labelParser';
import { customFoodToItem } from '../../foods/convert';

const lines = (...l: string[]) => l.join('\n');
const FAILING = lines('Serving size 30 g', 'Per 100 g   Per serving', 'Energy 400 kcal 120 kcal', 'Protein 10 g 3 g', 'Carbohydrate 60 g 18 g', 'Total Fat 12 g 3.6 g');

/** Mirrors CustomFoodForm.readLabel -> customFoodToItem for a given eaten amount in grams. */
function kcalEaten(text: string, grams: number): number {
  const p = parseNutritionLabel(text)!;
  const { item } = customFoodToItem({
    name: 'x',
    basis: '100g',
    servingGrams: p.servingGrams,
    amount: grams,
    values: { ...p.per100g, sugar: 0, sodium: 0 },
  });
  return Math.round((item.per100g.calories * item.grams) / 100);
}

test('serving size metadata above the table does not flip the columns', () => {
  const r = parseNutritionLabel(FAILING)!;
  assert.equal(r.basis, 'per100');
  assert.equal(r.servingGrams, 30);
  assert.deepEqual(r.per100g, { calories: 400, protein: 10, carbs: 60, fat: 12, fiber: 0 });
});

test('form path: 30 g -> 120 kcal, 60 g -> 240 kcal, 100 g -> 400 kcal (no double scaling)', () => {
  assert.equal(kcalEaten(FAILING, 30), 120);
  assert.equal(kcalEaten(FAILING, 60), 240);
  assert.equal(kcalEaten(FAILING, 100), 400);
});

test('reversed columns: per serving first', () => {
  const r = parseNutritionLabel(lines('Serving size 30 g', 'Per serving   Per 100 g', 'Energy 120 kcal 400 kcal', 'Protein 3 g 10 g', 'Carbohydrate 18 g 60 g', 'Total Fat 3.6 g 12 g'))!;
  assert.deepEqual(r.per100g, { calories: 400, protein: 10, carbs: 60, fat: 12, fiber: 0 });
  assert.equal(r.servingGrams, 30);
});

test('single per 100 g column', () => {
  const r = parseNutritionLabel(lines('Per 100 g', 'Energy 400 kcal', 'Protein 10 g', 'Carbohydrate 60 g', 'Fat 12 g'))!;
  assert.equal(r.basis, 'per100');
  assert.equal(r.per100g.calories, 400);
});

test('single per serving column with known weight is scaled to 100 g', () => {
  const r = parseNutritionLabel(lines('Serving size 30 g', 'Per serving', 'Energy 120 kcal', 'Protein 3 g', 'Carbohydrate 18 g', 'Fat 3.6 g'))!;
  assert.equal(r.basis, 'serving');
  assert.equal(r.per100g.calories, 400);
  assert.equal(r.per100g.fat, 12);
});

test('single per serving column with no serving weight is rejected, not guessed', () => {
  assert.equal(parseNutritionLabel(lines('Per serving', 'Energy 120 kcal', 'Protein 3 g', 'Carbohydrate 18 g', 'Fat 3.6 g')), null);
});

test('decimal values and explicit zeros are kept', () => {
  const r = parseNutritionLabel(lines('Per 100 g Per serving', 'Energy 52.5 kcal 15.8 kcal', 'Protein 0 g 0 g', 'Carbohydrate 12.4 g 3.7 g', 'Fat 0.2 g 0.1 g', 'Fibre 0 g 0 g'))!;
  assert.deepEqual(r.per100g, { calories: 53, protein: 0, carbs: 12.4, fat: 0.2, fiber: 0 });
});

test('ambiguous headings (interleaved) return null', () => {
  assert.equal(parseNutritionLabel(lines('Per 100 g Per serving Per 100 g', 'Energy 400 kcal 120 kcal', 'Protein 10 g 3 g', 'Carbohydrate 60 g 18 g', 'Fat 12 g 3.6 g')), null);
});

test('two columns without any recognisable headings return null', () => {
  assert.equal(parseNutritionLabel(lines('Serving size 30 g', 'Energy 400 kcal 120 kcal', 'Protein 10 g 3 g', 'Carbohydrate 60 g 18 g', 'Fat 12 g 3.6 g')), null);
});

test('two columns but a row lost a number: not guessed from the other column', () => {
  assert.equal(parseNutritionLabel(lines('Per 100 g Per serving', 'Energy 400 kcal 120 kcal', 'Protein 10 g', 'Carbohydrate 60 g 18 g', 'Fat 12 g 3.6 g')), null);
});

test('extra OCR whitespace and "per 30 g" style heading', () => {
  const r = parseNutritionLabel(lines('  Per   100   g    Per  30 g  ', 'Energy     400   kcal    120  kcal', 'Protein   10  g   3  g', 'Carbohydrate  60 g  18 g', 'Total  Fat 12  g  3.6  g'))!;
  assert.equal(r.per100g.calories, 400);
  assert.equal(r.servingGrams, 30);
});

const MIXED = (energy: string) => lines('Serving size 30 g', 'Per 100 g   Per serving', energy, 'Protein 5 g 1.5 g', 'Carbohydrate 15 g 4.5 g', 'Total Fat 5 g 1.5 g');

test('kJ and kcal for one column only, with two-column macros: rejected, not read as 523 kcal', () => {
  assert.equal(parseNutritionLabel(MIXED('Energy 523 kJ / 125 kcal')), null);
  assert.equal(parseNutritionLabel(MIXED('Energy 523 kJ / 125 kcal 157 kJ')), null);
});

test('complete dual-column kJ and kcal label', () => {
  const r = parseNutritionLabel(MIXED('Energy 523 kJ / 125 kcal 157 kJ / 37.5 kcal'))!;
  assert.equal(r.per100g.calories, 125);
  assert.equal(r.per100g.protein, 5);
  assert.equal(r.servingGrams, 30);
});

test('reversed dual-column kJ and kcal label', () => {
  const r = parseNutritionLabel(lines('Serving size 30 g', 'Per serving   Per 100 g', 'Energy 157 kJ / 37.5 kcal 523 kJ / 125 kcal', 'Protein 1.5 g 5 g', 'Carbohydrate 4.5 g 15 g', 'Fat 1.5 g 5 g'))!;
  assert.equal(r.per100g.calories, 125);
  assert.equal(r.per100g.fat, 5);
});

test('dual-column kJ-only energy converts the right column', () => {
  const r = parseNutritionLabel(MIXED('Energy 523 kJ 157 kJ'))!;
  assert.equal(r.per100g.calories, Math.round(523 / 4.184));
});

test('single-column mixed energy units use kcal', () => {
  const r = parseNutritionLabel(lines('Per 100 g', 'Energy 523 kJ / 125 kcal', 'Protein 5 g', 'Carbohydrate 15 g', 'Fat 5 g'))!;
  assert.equal(r.per100g.calories, 125);
  const s = parseNutritionLabel(lines('Serving size 30 g', 'Per serving', 'Energy 523 kJ / 125 kcal', 'Protein 5 g', 'Carbohydrate 15 g', 'Fat 5 g'))!;
  assert.equal(s.per100g.calories, Math.round((125 * 100) / 30));
});

test('missing headings with inconsistent row counts are rejected', () => {
  assert.equal(parseNutritionLabel(lines('Serving size 30 g', 'Energy 125 kcal', 'Protein 5 g 1.5 g', 'Carbohydrate 15 g', 'Fat 5 g')), null);
  assert.equal(parseNutritionLabel(lines('Per 100 g', 'Energy 400 kcal', 'Protein 10 g 3 g', 'Carbohydrate 60 g', 'Fat 12 g')), null);
  assert.equal(parseNutritionLabel(lines('Serving size 30 g', 'Energy 400 kcal 120 kcal', 'Protein 10 g', 'Carbohydrate 60 g', 'Fat 12 g')), null);
});

const HDR = ['Serving size 30 g', 'Per 100 g   Per serving'];
const MACROS = ['Protein 10 g 3 g', 'Carbohydrate 60 g 18 g', 'Total Fat 12 g 3.6 g'];

test('unit before the numbers: "Energy kJ 1674 502" is converted, never read as kcal', () => {
  const r = parseNutritionLabel(lines(...HDR, 'Energy kJ 1674 502', ...MACROS))!;
  assert.equal(r.per100g.calories, Math.round(1674 / 4.184));
  assert.equal(kcalEaten(lines(...HDR, 'Energy kJ 1674 502', ...MACROS), 30), Math.round((Math.round(1674 / 4.184) * 30) / 100));
});

test('"Energy kcal 400 120" and "Energy 1674 kJ 502 kJ" use the per 100 g column', () => {
  assert.equal(parseNutritionLabel(lines(...HDR, 'Energy kcal 400 120', ...MACROS))!.per100g.calories, 400);
  assert.equal(parseNutritionLabel(lines(...HDR, 'Energy 1674 kJ 502 kJ', ...MACROS))!.per100g.calories, 400);
});

test('prefix-unit energy, reversed columns', () => {
  const r = parseNutritionLabel(lines('Serving size 30 g', 'Per serving   Per 100 g', 'Energy kcal 120 400', 'Protein 3 g 10 g', 'Carbohydrate 18 g 60 g', 'Fat 3.6 g 12 g'))!;
  assert.equal(r.per100g.calories, 400);
});

test('prefix-unit energy with one value for two columns is rejected', () => {
  assert.equal(parseNutritionLabel(lines(...HDR, 'Energy kJ 1674', ...MACROS)), null);
});

test('unitless two-value energy with no headings is rejected', () => {
  assert.equal(parseNutritionLabel(lines('Serving size 30 g', 'Energy 400 120', 'Protein 3 g', 'Carbohydrate 18 g', 'Total Fat 3.6 g')), null);
});

test('single-column prefix-unit energy and unitless single value still work', () => {
  assert.equal(parseNutritionLabel(lines('Per 100 g', 'Energy kJ 1674', 'Protein 10 g', 'Carbohydrate 60 g', 'Fat 12 g'))!.per100g.calories, 400);
  assert.equal(parseNutritionLabel(lines('Serving size 30 g', 'Energy 120', 'Protein 3 g', 'Carbohydrate 18 g', 'Fat 3.6 g'))!.per100g.calories, 400);
});

test('OCR whitespace and explicit zero energy columns', () => {
  const r = parseNutritionLabel(lines('Per 100 g  Per serving', 'Energy   kJ    1674    502', 'Protein 0 g 0 g', 'Carbohydrate 0 g 0 g', 'Fat 0 g 0 g'))!;
  assert.equal(r.per100g.calories, 400);
  assert.equal(r.per100g.protein, 0);
});
