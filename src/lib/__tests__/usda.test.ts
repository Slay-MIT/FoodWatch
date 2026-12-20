import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { clearUsdaCache, plausible, searchUsda, searchUsdaList, setUsdaCacheStore, usdaProblem } from '../usda';
import { ZERO_NUTRIENTS } from '../../types/nutrition';

type Fdc = { nutrientNumber: string; value: number };
const food = (fdcId: number, description: string, nutrients: Fdc[]) => ({ fdcId, description, dataType: 'SR Legacy', foodNutrients: nutrients });
const macros = (kcalNumber: string, kcal: number): Fdc[] => [
  { nutrientNumber: kcalNumber, value: kcal },
  { nutrientNumber: '203', value: 2.7 },
  { nutrientNumber: '204', value: 0.3 },
  { nutrientNumber: '205', value: 28 },
];

const realFetch = globalThis.fetch;
let calls: string[] = [];
function mockFetch(respond: (url: string) => Response | Promise<Response>) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    return respond(url);
  }) as typeof fetch;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('uses Energy (208) and the macros of the first complete food', async () => {
  mockFetch(() => json({ foods: [food(1, 'no macros', [{ nutrientNumber: '208', value: 10 }]), food(2, 'Rice, cooked', macros('208', 130))] }));
  const m = await searchUsda('rice usda-208', '');
  assert.equal(m?.fdcId, 2);
  assert.equal(m?.per100g.calories, 130);
  assert.equal(m?.per100g.carbs, 28);
});

test('falls back to Atwater energy (958) and to kJ (268)', async () => {
  mockFetch(() => json({ foods: [food(3, 'Lentils', macros('958', 116))] }));
  assert.equal((await searchUsda('lentils atwater', ''))?.per100g.calories, 116);
  mockFetch(() => json({ foods: [food(4, 'Beans', macros('268', 418.4))] }));
  assert.equal(Math.round((await searchUsda('beans kj', ''))!.per100g.calories), 100);
});

test('sends DEMO_KEY without a key and the personal key with one', async () => {
  mockFetch(() => json({ foods: [] }));
  await searchUsda('demo key check', '');
  assert.match(calls[0], /api_key=DEMO_KEY/);
  await searchUsda('own key check', 'abcDEF123456');
  assert.match(calls[1], /api_key=abcDEF123456/);
});

test('a rate limit (429) is not cached, so the next try asks again', async () => {
  mockFetch(() => json({ error: { code: 'OVER_RATE_LIMIT' } }, 429));
  assert.equal(await searchUsda('apple rate limited', ''), null);
  mockFetch(() => json({ foods: [food(5, 'Apple', macros('208', 52))] }));
  assert.equal((await searchUsda('apple rate limited', ''))?.fdcId, 5);
});

test('a found match is cached: no second request', async () => {
  mockFetch(() => json({ foods: [food(6, 'Banana', macros('208', 89))] }));
  await searchUsda('banana cached', '');
  await searchUsda('Banana Cached', '');
  assert.equal(calls.length, 1);
});

test('network failure gives null, not a throw', async () => {
  mockFetch(() => {
    throw new TypeError('Network request failed');
  });
  assert.equal(await searchUsda('offline food', ''), null);
  assert.deepEqual(await searchUsdaList('offline food', ''), []);
});

test('an empty or control-character query makes no request', async () => {
  mockFetch(() => json({ foods: [] }));
  assert.equal(await searchUsda('  \u0000 ', ''), null);
  assert.equal(calls.length, 0);
});

test('list search returns up to the limit, skipping incomplete foods', async () => {
  const foods = Array.from({ length: 10 }, (_, i) => food(100 + i, `Food ${i}`, i % 2 ? macros('208', 100 + i) : []));
  mockFetch(() => json({ foods }));
  const list = await searchUsdaList('anything', '', 3);
  assert.deepEqual(
    list.map((m) => m.fdcId),
    [101, 103, 105],
  );
});

test('plausible: within half to double of the estimate', () => {
  const n = (calories: number) => ({ ...ZERO_NUTRIENTS, calories });
  assert.equal(plausible(n(150), n(100)), true);
  assert.equal(plausible(n(250), n(100)), false);
  assert.equal(plausible(n(20), n(0)), true);
  assert.equal(plausible(n(40), n(0)), false);
});

test('the last failure reason is kept: rate limit vs offline, cleared on success', async () => {
  mockFetch(() => json({}, 429));
  await searchUsda('problem rate', '');
  assert.equal(usdaProblem(), 'rate-limit');
  mockFetch(() => {
    throw new TypeError('Network request failed');
  });
  await searchUsda('problem offline', '');
  assert.equal(usdaProblem(), 'offline');
  mockFetch(() => json({ foods: [] }));
  await searchUsda('problem fixed', '');
  assert.equal(usdaProblem(), null);
});

test('answers are saved to the store and come back after a restart', async () => {
  let saved: string | null = null;
  const store = { load: async () => saved, save: async (s: string) => void (saved = s) };
  setUsdaCacheStore(store);
  try {
    mockFetch(() => json({ foods: [food(7, 'Mango', macros('208', 60))] }));
    await searchUsda('mango persisted', '');
    await new Promise((r) => setTimeout(r, 1100)); // the save is debounced
    assert.ok(String(saved as string | null).includes('Mango'));

    clearUsdaCache(); // like a fresh launch
    mockFetch(() => json({}, 429));
    assert.equal((await searchUsda('mango persisted', ''))?.fdcId, 7);
    assert.equal(calls.length, 0);
  } finally {
    setUsdaCacheStore(null);
  }
});

test('a corrupt saved cache is ignored, not trusted', async () => {
  setUsdaCacheStore({ load: async () => JSON.stringify([['bad food', { fdcId: 'x', per100g: {} }], 'nonsense']), save: async () => {} });
  try {
    clearUsdaCache();
    mockFetch(() => json({ foods: [food(8, 'Good', macros('208', 10))] }));
    assert.equal((await searchUsda('bad food', ''))?.fdcId, 8);
  } finally {
    setUsdaCacheStore(null);
  }
});
