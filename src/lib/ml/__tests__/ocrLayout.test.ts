import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linesToText } from '../ocrLayout';

const box = (text: string, x: number, y: number, h = 0.03) => ({ text, x, y, width: 0.1, height: h });

test('table cells on one row are joined left to right', () => {
  const text = linesToText([
    box('13.0g', 0.5, 0.401),
    box('Protein', 0.05, 0.4),
    box('3.9g', 0.75, 0.399),
    box('Energy', 0.05, 0.3),
    box('375kcal', 0.5, 0.302),
  ]);
  assert.equal(text, 'Energy 375kcal\nProtein 13.0g 3.9g');
});

test('rows a line apart stay separate', () => {
  const text = linesToText([box('Fat 7.5g', 0.05, 0.5), box('Carbohydrate 60g', 0.05, 0.54)]);
  assert.equal(text, 'Fat 7.5g\nCarbohydrate 60g');
});

test('empty input', () => {
  assert.equal(linesToText([]), '');
});
