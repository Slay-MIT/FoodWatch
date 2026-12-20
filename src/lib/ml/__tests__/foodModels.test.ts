import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  centerCropPlan,
  DEFAULT_DISH_GRAMS,
  mergeAnalysis,
  parseVlmItems,
  prettyDishName,
  rgbaToNchw,
  softmax,
  topK,
} from '../foodModels';

// Real answers recorded from the 4-bit model (llama.cpp) on Nutrition5k test plates.
const RECORDED = {
  twoItems: '{"items":[{"name":"cauliflower","g":126},{"name":"onions","g":35}],"total_g":161}',
  oneItem: '{"items":[{"name":"white rice","g":71}],"total_g":71}',
};

test('parses the model answer as trained', () => {
  assert.deepEqual(parseVlmItems(RECORDED.twoItems), {
    items: [
      { name: 'cauliflower', grams: 126 },
      { name: 'onions', grams: 35 },
    ],
    totalGrams: 161,
  });
});

test('ignores text around the JSON', () => {
  const r = parseVlmItems(`Sure! ${RECORDED.oneItem} Enjoy.`);
  assert.deepEqual(r?.items, [{ name: 'white rice', grams: 71 }]);
});

test('recovers complete items from an answer cut off mid-JSON', () => {
  const r = parseVlmItems('{"items":[{"name":"rice","g":120},{"name":"dal","g":90},{"name":"pick');
  assert.deepEqual(r?.items, [
    { name: 'rice', grams: 120 },
    { name: 'dal', grams: 90 },
  ]);
  assert.equal(r?.totalGrams, null);
});

test('merges repeated foods and drops unusable weights', () => {
  const r = parseVlmItems(
    '{"items":[{"name":"Rice","g":50},{"name":"rice","g":30},{"name":"salt","g":0},{"name":"","g":10},{"name":"egg","g":"55"}],"total_g":135}',
  );
  assert.deepEqual(r?.items, [
    { name: 'Rice', grams: 80 },
    { name: 'egg', grams: 55 },
  ]);
});

test('a plain dish name is not an item list', () => {
  assert.equal(parseVlmItems('waffles'), null);
  assert.equal(parseVlmItems(''), null);
});

test('softmax and top-3 order dishes by probability', () => {
  const p = softmax([1, 2, 3]);
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  const top = topK([0.1, 5, 2, 4], ['apple_pie', 'chicken_curry', 'waffles', 'fried_rice'], 3);
  assert.deepEqual(top.map((t) => t.name), ['Chicken curry', 'Fried rice', 'Waffles']);
  assert.equal(prettyDishName('spaghetti_bolognese'), 'Spaghetti bolognese');
});

test('pixels become normalized NCHW planes', () => {
  // 2x2 image: every pixel pure red.
  const rgba = new Uint8Array(16);
  for (let i = 0; i < 4; i++) rgba.set([255, 0, 0, 255], i * 4);
  const t = rgbaToNchw(rgba, 2);
  assert.equal(t.length, 12);
  assert.ok(Math.abs(t[0] - (1 - 0.485) / 0.229) < 1e-6); // R plane
  assert.ok(Math.abs(t[4] - (0 - 0.456) / 0.224) < 1e-6); // G plane
  assert.throws(() => rgbaToNchw(new Uint8Array(4), 2));
});

test('crop plan: short side to 329, centered 288 crop', () => {
  const p = centerCropPlan(4032, 3024);
  assert.equal(p.resize.height, 329);
  assert.equal(p.resize.width, 439);
  assert.deepEqual(p.crop, { originX: 75, originY: 20, width: 288, height: 288 });
});

test('merge: confident dish names the meal, VLM gives the items', () => {
  const r = mergeAnalysis(
    [
      { name: 'Fried rice', prob: 0.8 },
      { name: 'Paella', prob: 0.1 },
    ],
    parseVlmItems(RECORDED.twoItems),
  );
  assert.equal(r.is_food, true);
  assert.equal(r.title, 'Fried rice');
  assert.deepEqual(r.items.map((i) => [i.name, i.grams, i.usda_query]), [
    ['Cauliflower', 126, 'cauliflower'],
    ['Onions', 35, 'onions'],
  ]);
  assert.equal(r.dishes.length, 2);
});

test('merge: unsure dish -> title lists the foods', () => {
  const r = mergeAnalysis([{ name: 'Waffles', prob: 0.2 }], parseVlmItems(RECORDED.oneItem));
  assert.equal(r.title, 'White rice');
});

test('merge: no VLM items -> one item of the top dish', () => {
  const r = mergeAnalysis([{ name: 'Pizza', prob: 0.9 }], parseVlmItems('pizza'));
  assert.deepEqual(r.items.map((i) => [i.name, i.grams, i.confidence]), [['Pizza', DEFAULT_DISH_GRAMS, 'low']]);
});

test('merge: nothing recognized -> not food', () => {
  const r = mergeAnalysis([{ name: 'Pizza', prob: 0.05 }], null);
  assert.equal(r.is_food, false);
  assert.equal(r.items.length, 0);
});

