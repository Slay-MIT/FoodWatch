import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LookupUnavailableError, lookupBarcode } from '../openFoodFacts';

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
const respond = (fn: () => Response | Promise<Response>) => {
  globalThis.fetch = (async () => fn()) as typeof fetch;
};

const product = {
  status: 1,
  product: { product_name: 'Oat bar', brands: 'Acme', nutriments: { 'energy-kcal_100g': 400, proteins_100g: 8, carbohydrates_100g: 60, fat_100g: 12 } },
};

test('a known product is returned', async () => {
  respond(() => new Response(JSON.stringify(product)));
  assert.equal((await lookupBarcode('4006381333931'))?.name, 'Oat bar (Acme)');
});

test('an unknown product (404) is null, not an error', async () => {
  respond(() => new Response(JSON.stringify({ status: 0 }), { status: 404 }));
  assert.equal(await lookupBarcode('4006381333931'), null);
});

test('offline or a server error throws, so the app can say "couldn\'t reach"', async () => {
  respond(() => {
    throw new TypeError('Network request failed');
  });
  await assert.rejects(lookupBarcode('4006381333931'), LookupUnavailableError);
  respond(() => new Response('oops', { status: 503 }));
  await assert.rejects(lookupBarcode('4006381333931'), LookupUnavailableError);
});

test('a non-numeric code never reaches the network', async () => {
  let called = false;
  respond(() => {
    called = true;
    return new Response('{}');
  });
  assert.equal(await lookupBarcode('../../etc'), null);
  assert.equal(called, false);
});

import { classifyOffProduct, lookupBarcodeOutcome } from '../openFoodFacts';

test('classification: no product, product without nutrition, and a complete product are different', () => {
  assert.equal(classifyOffProduct('4006381333931', { status: 0 }).kind, 'notFound');
  const incomplete = classifyOffProduct('4006381333931', { status: 1, product: { product_name: 'Shake', nutriments: { 'energy-kcal_100g': 60 } } });
  assert.deepEqual(incomplete, { kind: 'incomplete', name: 'Shake' });
  assert.equal(classifyOffProduct('4006381333931', product).kind, 'found');
});

test('lookupBarcodeOutcome reports why a lookup failed', async () => {
  respond(() => {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  });
  await assert.rejects(lookupBarcodeOutcome('4006381333931'), (e: unknown) => e instanceof LookupUnavailableError && e.reason === 'timeout');
  respond(() => {
    throw new TypeError('Network request failed');
  });
  await assert.rejects(lookupBarcodeOutcome('4006381333931'), (e: unknown) => e instanceof LookupUnavailableError && e.reason === 'offline');
  respond(() => new Response('oops', { status: 503 }));
  await assert.rejects(lookupBarcodeOutcome('4006381333931'), (e: unknown) => e instanceof LookupUnavailableError && e.reason === 'server');
});

test('an incomplete product is not reported as not found', async () => {
  respond(() => new Response(JSON.stringify({ status: 1, product: { product_name: 'Shake', nutriments: {} } })));
  assert.equal((await lookupBarcodeOutcome('4006381333931')).kind, 'incomplete');
  assert.equal(await lookupBarcode('4006381333931'), null); // the old contract is unchanged
});
