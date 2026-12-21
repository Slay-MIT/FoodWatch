import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertAllowedUrl, BlockedRequestError, secureFetch } from '../net';

test('allows HTTPS to the listed hosts', () => {
  assert.doesNotThrow(() => assertAllowedUrl('https://world.openfoodfacts.org/api/v2/product/123.json'));
  assert.doesNotThrow(() => assertAllowedUrl('https://WORLD.OPENFOODFACTS.ORG/x'));
  assert.doesNotThrow(() => assertAllowedUrl('https://huggingface.co/x'));
});

test('blocks plain HTTP, other hosts, look-alikes and credentials', () => {
  for (const url of [
    'http://world.openfoodfacts.org/x',
    'https://example.com/x',
    // USDA nutrition is built into the app now; its API is no longer contacted.
    'https://api.nal.usda.gov/fdc/v1/foods/search?query=rice',
    'https://world.openfoodfacts.org.evil.com/x',
    'https://evil.com/?https://world.openfoodfacts.org',
    'https://user:pw@world.openfoodfacts.org/x',
    'not a url',
    'file:///etc/passwd',
  ]) {
    assert.throws(() => assertAllowedUrl(url), BlockedRequestError, url);
  }
});

test('secureFetch refuses a blocked URL before any request', async () => {
  const real = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    return new Response('');
  }) as typeof fetch;
  try {
    await assert.rejects(secureFetch('https://example.com'), BlockedRequestError);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = real;
  }
});

test('secureFetch gives up after its timeout', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) =>
    new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as typeof fetch;
  try {
    await assert.rejects(secureFetch('https://world.openfoodfacts.org/x', { timeoutMs: 20 }), /aborted/);
  } finally {
    globalThis.fetch = real;
  }
});
