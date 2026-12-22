import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barcodeKey, checkDigitOf, parseBarcode, stripBarcodeFormatting } from '../barcode';

const EAN13 = '4006381333931';
const UPCA = '036000291452';
const UPCE = '04252614'; // the UPC-E form of UPC-A 042100005264
const EAN8 = '96385074';
const fmt = (code: string, hint?: 'upc_e' | 'ean8') => {
  const r = parseBarcode(code, hint);
  return r.ok ? r.format : r.reason;
};
const keyOf = (code: string, hint?: 'upc_e' | 'ean8') => {
  const r = parseBarcode(code, hint);
  return r.ok ? r.key : undefined;
};

test('check digits follow the GS1 rule', () => {
  assert.equal(checkDigitOf('400638133393'), 1);
  assert.equal(checkDigitOf('03600029145'), 2);
  assert.equal(checkDigitOf('9638507'), 4);
});

test('a valid EAN-13, UPC-A, EAN-8 and UPC-E are all accepted', () => {
  assert.deepEqual(parseBarcode(EAN13), { ok: true, format: 'ean13', digits: EAN13, key: EAN13 });
  assert.equal(fmt(UPCA), 'upca');
  assert.equal(fmt(EAN8), 'ean8');
  assert.equal(fmt(UPCE), 'upce');
});

test('leading zeros survive: the digits stay a string', () => {
  const r = parseBarcode(UPCA);
  assert.ok(r.ok);
  assert.equal(r.digits, '036000291452');
  const zero = parseBarcode('0012345678905');
  assert.ok(zero.ok);
  assert.equal(zero.digits, '0012345678905');
});

test('spaces and hyphens printed in the number are ignored', () => {
  assert.equal(stripBarcodeFormatting(' 4 006381-333931\u00a0'), EAN13);
  const r = parseBarcode('4 006381 333931');
  assert.ok(r.ok);
  assert.equal(r.digits, EAN13);
  assert.ok(parseBarcode('0-36000-29145-2').ok);
});

test('UPC-A and its EAN-13 spelling (leading zero) are the same product', () => {
  assert.equal(barcodeKey(UPCA), '0036000291452');
  assert.equal(barcodeKey('0036000291452'), barcodeKey(UPCA));
});

test('UPC-E expands to the same product as its UPC-A, and is not treated as an EAN-8', () => {
  const e = parseBarcode(UPCE);
  assert.ok(e.ok);
  assert.equal(e.format, 'upce');
  assert.equal(e.key, '0042100005264');
  assert.equal(barcodeKey('042100005264'), e.key);
  // 04252614 fails the EAN-8 check, so an EAN-8 rule alone would have rejected it.
  assert.notEqual(checkDigitOf('0425261'), 4);
});

test('a code valid as both is an EAN-8 unless the camera said UPC-E', () => {
  let both: string | undefined;
  for (let i = 0; i < 100_000 && !both; i++) {
    const c7 = `0${String(i).padStart(6, '0')}`;
    const code = c7 + checkDigitOf(c7);
    const plain = parseBarcode(code);
    const hinted = parseBarcode(code, 'upc_e');
    if (plain.ok && hinted.ok && plain.format === 'ean8' && hinted.format === 'upce') both = c7;
  }
  assert.ok(both, 'an ambiguous 8-digit code exists');
  const code = both + checkDigitOf(both);
  assert.equal(fmt(code), 'ean8');
  assert.equal(keyOf(code, 'upc_e')?.length, 13);
});

test('different products never share a key', () => {
  assert.notEqual(barcodeKey(EAN13), barcodeKey(UPCA));
  assert.notEqual(barcodeKey(EAN8), barcodeKey(UPCE));
  assert.equal(barcodeKey(EAN8), EAN8); // an EAN-8 is not padded into an EAN-13
});

test('invalid input is rejected with a reason', () => {
  assert.deepEqual(parseBarcode('   '), { ok: false, reason: 'empty' });
  assert.deepEqual(parseBarcode('40063813339A1'), { ok: false, reason: 'nonDigit' });
  assert.deepEqual(parseBarcode('12345'), { ok: false, reason: 'length' });
  assert.deepEqual(parseBarcode('12345678901234'), { ok: false, reason: 'length' });
  assert.deepEqual(parseBarcode('4006381333932'), { ok: false, reason: 'checkDigit' });
  assert.deepEqual(parseBarcode('036000291453'), { ok: false, reason: 'checkDigit' });
});

test('an unparseable stored code only matches itself', () => {
  assert.equal(barcodeKey('ABC-1'), 'ABC-1');
  assert.equal(barcodeKey('  '), undefined);
  assert.equal(barcodeKey(undefined), undefined);
});

test('the UPC-E example 01234558 keeps its canonical identity and leading zeros', () => {
  const r = parseBarcode('01234558', 'upc_e');
  assert.ok(r.ok);
  assert.equal(r.format, 'upce');
  assert.equal(r.digits, '01234558');
  assert.equal(r.key, '0012345000058');
  const plain = parseBarcode('01234558');
  assert.ok(plain.ok);
  assert.equal(plain.ambiguous, true);
  assert.equal(plain.key, '01234558');
});
