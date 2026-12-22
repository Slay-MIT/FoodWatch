import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LookupOutcome } from '../../pantry/openFoodFacts';
import { ScanSession } from '../../pantry/scanSession';
import { LookupUnavailableError } from '../../pantry/openFoodFacts';
import { lookupSavedFirst } from '../barcodeLookup';
import { findFoodByBarcode, FoodIdentityConflictError, planMyFoodSave, type MyFood } from '../convert';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';

const saved = (over: Partial<MyFood> = {}): MyFood => ({
  id: 'mine-1',
  name: 'My protein shake',
  per100g: { ...ZERO_NUTRIENTS, calories: 60, protein: 10 },
  barcode: '036000291452',
  from: 'barcode',
  lastUsed: '2026-12-01T00:00:00.000Z',
  ...over,
});
const never = async (): Promise<LookupOutcome> => {
  throw new LookupUnavailableError('offline');
};

test('a saved product is found offline, without touching the network', async () => {
  let remoteCalls = 0;
  const r = await lookupSavedFirst('036000291452', {
    findMine: async () => saved(),
    remote: async () => {
      remoteCalls++;
      return never();
    },
  });
  assert.equal(r.kind, 'found');
  assert.equal(r.kind === 'found' && r.food.name, 'My protein shake');
  assert.equal(remoteCalls, 0);
});

test('with nothing saved, offline stays an error the scanner can retry', async () => {
  await assert.rejects(lookupSavedFirst('4006381333931', { findMine: async () => undefined, remote: never }), LookupUnavailableError);
});

test('unreadable saved-food storage does not hide the online answer', async () => {
  const r = await lookupSavedFirst('4006381333931', {
    findMine: async () => {
      throw new Error('locked');
    },
    remote: async () => ({ kind: 'notFound' }),
  });
  assert.equal(r.kind, 'notFound');
});

test('a saved food is found by a rescan in either UPC-A or EAN-13 spelling, and only that product', () => {
  const list = [saved({ id: 'a', barcode: '036000291452' }), saved({ id: 'b', barcode: '4006381333931', name: 'Other' })];
  assert.equal(findFoodByBarcode(list, '036000291452')?.id, 'a');
  assert.equal(findFoodByBarcode(list, '0036000291452')?.id, 'a'); // iOS: UPC-A reported as EAN-13
  assert.equal(findFoodByBarcode(list, '4006381333931')?.id, 'b');
  assert.equal(findFoodByBarcode(list, '4006381333948'), undefined);
  assert.equal(findFoodByBarcode(list, ''), undefined);
});

test('a custom food saved with the scanned code is stored once and keeps its barcode text', () => {
  const first = planMyFoodSave([], saved({ id: 'a', barcode: ' 036000291452 ' }));
  assert.equal(first.saved.barcode, '036000291452');
  const again = planMyFoodSave(first.list, saved({ id: 'a2', barcode: '036000291452', name: 'Renamed' }));
  assert.equal(again.list.length, 1);
  assert.equal(again.saved.id, 'a');
});

test('different barcodes with the same name stay separate foods', () => {
  const first = planMyFoodSave([], saved({ id: 'a', barcode: '036000291452' }));
  const other = planMyFoodSave(first.list, saved({ id: 'b', barcode: '4006381333931' }));
  assert.equal(other.list.length, 2);
});

test('a food id and a barcode that belong to two saved foods still raise the identity conflict', () => {
  const a = saved({ id: 'a', barcode: '036000291452' });
  const b = saved({ id: 'b', barcode: '4006381333931' });
  assert.throws(() => planMyFoodSave([a, b], { ...b, id: 'b', barcode: '036000291452' }), FoodIdentityConflictError);
});

test('scanner session + saved-food lookup: a camera UPC-E finds its UPC-A record, never the EAN-8 with the same digits', async () => {
  const upcA = saved({ id: 'upc', name: 'UPC-E product', barcode: '012345000058' }); // the UPC-A form
  const ean8 = saved({ id: 'ean8', name: 'EAN-8 product', barcode: '01234558' });
  const list = [ean8, upcA];
  const lookup = (c: string) =>
    lookupSavedFirst(c, { findMine: async (code) => findFoodByBarcode(list, code), remote: async () => ({ kind: 'notFound' }) });
  const found: string[] = [];
  const s = new ScanSession({ lookup, onFound: (f) => found.push(f.name) });
  s.setPermission({ granted: true, canAskAgain: true });
  s.open();
  s.cameraReady();
  s.scanned('01234558', 'upc_e');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(found, ['UPC-E product']);

  const t = new ScanSession({ lookup, onFound: (f) => found.push(f.name) });
  t.setPermission({ granted: true, canAskAgain: true });
  t.open();
  t.cameraReady();
  t.scanned('01234558', 'ean8');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(found, ['UPC-E product', 'EAN-8 product']);
  s.close();
  t.close();
});
