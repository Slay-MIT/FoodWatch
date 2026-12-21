import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCatalogFood, guessTags, searchCatalog, FOOD_CATALOG } from '../foodCatalog';

test('exact names and aliases are found', () => {
  assert.equal(findCatalogFood('Soy sauce')?.id, 'soy-sauce');
  assert.equal(findCatalogFood('marinara')?.id, 'tomato-sauce');
});

test('a food is not matched by a short name hidden inside another word', () => {
  // "eggplant" is not egg, "pineapple" is not apple, "peanut" is not pea.
  for (const q of ['eggplant', 'eggplant curry', 'pineapple', 'peanut butter']) {
    const hit = findCatalogFood(q);
    const words = q.split(' ');
    assert.ok(
      !hit || [hit.name.toLowerCase(), ...(hit.aliases ?? [])].some((n) => n.split(' ').every((w) => words.some((q2) => q2.startsWith(w)))),
      `${q} -> ${hit?.name}`,
    );
    if (hit) assert.notEqual(hit.id, 'egg', q);
  }
});

test('guessTags: eggplant is a vegetable, not an egg', () => {
  assert.deepEqual(guessTags('Eggplant'), ['vegetable']);
  assert.deepEqual(guessTags('Eggs, scrambled'), ['egg', 'protein']);
  assert.deepEqual(guessTags('Chicken breast'), ['leanProtein', 'protein']);
  assert.deepEqual(guessTags('Mystery'), []);
});

test('search is case-insensitive and capped', () => {
  assert.ok(searchCatalog('RICE').length > 0);
  assert.equal(searchCatalog('a', 3).length, 3);
  assert.deepEqual(searchCatalog('   '), []);
});

test('catalog data is sane: unique ids, macros fit the calories', () => {
  const ids = new Set<string>();
  for (const c of FOOD_CATALOG) {
    assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
    ids.add(c.id);
    const { calories, protein, carbs, fat } = c.per100g;
    for (const v of [calories, protein, carbs, fat]) assert.ok(v >= 0 && Number.isFinite(v), c.id);
    assert.ok(protein + carbs + fat <= 100.5, `${c.id}: more than 100 g of macros per 100 g`);
    const fromMacros = protein * 4 + carbs * 4 + fat * 9;
    // Fiber and alcohol make labels differ a little; a big gap means a typo.
    assert.ok(Math.abs(fromMacros - calories) <= Math.max(40, calories * 0.25), `${c.id}: ${calories} kcal vs ${Math.round(fromMacros)} from macros`);
  }
});
