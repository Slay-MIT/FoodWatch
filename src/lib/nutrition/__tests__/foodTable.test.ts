import assert from 'node:assert/strict';
import { test } from 'node:test';
import table from '../usdaFoods.json';
import { NutrientsSchema } from '../../security/validate';
import { bestMatch, brandWords, CLOSEST, foodById, PREFERRED, searchFoods, stem, tableSize, words } from '../foodTable';

type Row = [number, string, string, number, number, number, number, number, number, number, number?, string?];
const rows = (table as unknown as { foods: Row[] }).foods;

// ---------------------------------------------------------------------------
// The data file

test('the table has the generic USDA foods, each id once', () => {
  assert.ok(tableSize() > 12_000, `only ${tableSize()} foods`);
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length);
  for (const ds of ['F', 'S', 'N']) assert.ok(rows.filter((r) => r[2] === ds).length > 300, ds);
});

test('every food has sane values per 100 g that the log will accept', () => {
  for (const r of rows) {
    const food = foodById(r[0])!;
    const n = food.per100g;
    assert.ok(food.name.trim().length > 0, String(r[0]));
    assert.ok(NutrientsSchema.safeParse(n).success, food.name);
    for (const [k, v] of Object.entries(n)) assert.ok(Number.isFinite(v) && v >= 0, `${food.name}: ${k}=${v}`);
    assert.ok(n.calories <= 902, `${food.name}: ${n.calories} kcal`); // pure fat is ~900
    assert.ok(n.protein + n.carbs + n.fat <= 101, `${food.name}: macros over 100 g`);
    if (food.portion) assert.ok(food.portion.grams > 0 && food.portion.label.length > 0, food.name);
  }
});

test('baby foods, toddler meals and formula are left out (baby carrots stay)', () => {
  assert.deepEqual(
    rows.filter((r) => /\b(baby ?food|infant|toddler)\b|infant formula|^Water, baby/i.test(r[1])).map((r) => r[1]),
    [],
  );
  assert.ok(rows.some((r) => r[1] === 'Carrots, baby, raw'));
});

test('every name in PREFERRED and CLOSEST exists in the table', () => {
  const names = new Set(rows.map((r) => r[1]));
  for (const [q, name] of [...Object.entries(PREFERRED), ...Object.entries(CLOSEST)]) assert.ok(names.has(name), `${q} -> ${name}`);
});

// ---------------------------------------------------------------------------
// Words

test('stem folds plurals so both forms meet', () => {
  for (const [a, b] of [
    ['tomatoes', 'tomato'],
    ['berries', 'berry'],
    ['cookies', 'cookie'],
    ['peaches', 'peach'],
    ['eggs', 'egg'],
  ])
    assert.equal(stem(a), stem(b), `${a} / ${b}`);
  assert.equal(stem('hummus'), 'hummus');
  assert.equal(stem('glass'), 'glass');
});

test('words: lowercase, no punctuation, & is and', () => {
  assert.deepEqual(words("Mac & Cheese, Kraft's"), ['mac', 'and', 'cheese', 'kraft']);
});

test('brandWords finds chains and brands, not generic names', () => {
  assert.ok(brandWords("McDONALD'S, french fries").has('mcdonald'));
  assert.ok(brandWords('SILK Chai, soymilk').has('silk'));
  assert.equal(brandWords('Chicken breast, roasted').size, 0);
  assert.equal(brandWords('Rice, cooked, NFS').size, 0);
});

// ---------------------------------------------------------------------------
// bestMatch: what a food name from the scanner becomes

const expect: [string, RegExp][] = [
  // Foods as eaten: cooked, not raw or dry.
  ['rice', /^Rice, cooked/],
  ['white rice', /^Rice, white, cooked/],
  ['pasta', /^Pasta, cooked/],
  ['egg', /^Egg, whole, boiled/],
  ['lentils', /^Lentils/],
  ['chicken breast', /^Chicken breast, baked, broiled, or roasted/],
  // Foods eaten raw stay raw.
  ['apple', /^Apple, raw/],
  ['banana', /^Banana, raw/],
  ['tomato', /^Tomatoes, raw/],
  // Indian and British names.
  ['curd', /^Yogurt/],
  ['paneer', /^Cheese, paneer/],
  ['roti', /chapati or roti/],
  ['naan', /^Bread, naan/],
  ['aubergine', /^Eggplant/],
  ['prawns', /^Shrimp/],
  ['rajma', /^Kidney beans/],
  ['chicken biryani', /^Biryani with chicken/],
  ['dal', /^Dal/],
  ['idli', /^Idli/],
  ['samosa', /^Samosa/],
  ['palak paneer', /^Palak Paneer/],
  // The everyday version, not an odd variant.
  ['tea', /^Tea, hot, leaf, black/],
  ['coffee', /^Coffee, brewed/],
  ['bread', /^Bread, white$/],
  ['toast', /^Bread, white, toasted/],
  ['burger', /^Hamburger/],
  ['pizza', /^Pizza, cheese/],
  ['egg roll', /^Egg roll/],
  ['onion rings', /^Fried onion rings/],
  ['clam chowder', /New England/],
  ['salmon', /^Fish, salmon/],
  ['macaroni and cheese', /^Macaroni or noodles with cheese/],
  ['scrambled eggs', /scrambled/],
  ['fried egg', /fried/],
];

for (const [q, re] of expect) {
  test(`bestMatch("${q}")`, () => {
    const m = bestMatch(q);
    assert.ok(m, `${q}: no match`);
    assert.match(m.food.name, re);
    assert.equal(m.confidence, 'high', q);
  });
}

test('a word inside another word is not a match', () => {
  assert.doesNotMatch(bestMatch('eggplant')!.food.name, /^Egg,/);
  assert.match(bestMatch('pineapple')!.food.name, /^Pineapple/);
  assert.doesNotMatch(bestMatch('apple')!.food.name, /^Pie/);
});

test('brands only when the name asks for them', () => {
  assert.notEqual(bestMatch('masala chai')?.food.name, 'SILK Chai, soymilk');
  assert.equal(bestMatch('chai')?.food.name.includes('SILK'), false);
  assert.ok(brandWords(bestMatch('french fries')!.food.name).size === 0);
});

test('dishes USDA lacks map to the nearest dish, marked low', () => {
  for (const q of ['butter chicken', 'chicken tikka masala', 'mutton curry', 'masala chai', 'kheer', 'spring rolls']) {
    const m = bestMatch(q);
    assert.ok(m, q);
    assert.equal(m.confidence, 'low', q);
  }
  assert.equal(bestMatch('butter chicken')!.food.name, 'Chicken curry');
});

test('an unknown word may be left out (low), a known one never', () => {
  const m = bestMatch('paneer tikka');
  assert.equal(m?.food.name, 'Cheese, paneer');
  assert.equal(m?.confidence, 'low');
  // "butter" is a USDA word, so "butter X" never becomes butter.
  assert.notEqual(bestMatch('butter naan xyzzy')?.food.name, 'Butter, NFS');
});

test('nothing for nonsense, empty input or only stop words', () => {
  assert.equal(bestMatch('xyzzy plugh'), null);
  assert.equal(bestMatch(''), null);
  assert.equal(bestMatch('   '), null);
  assert.equal(bestMatch('the and of'), null);
  assert.equal(bestMatch('poha'), null);
});

test('case, plurals and extra spaces do not matter', () => {
  assert.equal(bestMatch('  BANANAS ')?.food.fdcId, bestMatch('banana')?.food.fdcId);
  assert.equal(bestMatch('Tomatoes')?.food.fdcId, bestMatch('tomato')?.food.fdcId);
});

test('a long query is handled quickly', () => {
  const t = performance.now();
  bestMatch('grilled chicken breast with rice and beans and salad and cheese and sauce');
  assert.ok(performance.now() - t < 500);
});

// ---------------------------------------------------------------------------
// searchFoods: the search box

test('search matches the last word as you type', () => {
  assert.ok(searchFoods('chick').some((f) => /^Chicken/.test(f.name)));
  assert.ok(searchFoods('brown ri').some((f) => /^Rice, brown/.test(f.name)));
});

test('search: whole words once typed, limit, empty', () => {
  assert.ok(searchFoods('egg ').every((f) => !/^Eggplant/.test(f.name)));
  assert.equal(searchFoods('chicken', 3).length, 3);
  assert.deepEqual(searchFoods(''), []);
  assert.deepEqual(searchFoods('  '), []);
  assert.deepEqual(searchFoods('xyzzyq'), []);
});

test('search puts the plain cooked food first', () => {
  assert.match(searchFoods('rice ')[0].name, /^Rice, cooked/);
});
