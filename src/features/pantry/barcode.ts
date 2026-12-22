/**
 * Retail barcode identity: clean up typed codes, check their digits, and give every
 * representation of one product the same key. Pure; no React.
 *
 * Barcodes are identifiers, never numbers: they stay strings so leading zeros survive.
 */

export type BarcodeFormat = 'ean13' | 'ean8' | 'upca' | 'upce';

export type BarcodeProblem = 'empty' | 'nonDigit' | 'length' | 'checkDigit' | 'ambiguous';

export type BarcodeParse =
  | {
      ok: true;
      format: BarcodeFormat;
      /** The digits as the user (or camera) gave them, spaces and hyphens removed. */
      digits: string;
      /** One identity per product: EAN-13 for everything except a real EAN-8. */
      key: string;
      /** An 8-digit code that is valid both as EAN-8 and as UPC-E, with no camera hint to say which. Read as EAN-8. */
      ambiguous?: boolean;
    }
  | { ok: false; reason: BarcodeProblem };

/** Spaces, hyphens and look-alike dashes are print formatting, not part of the code. */
export function stripBarcodeFormatting(raw: string): string {
  return raw.replace(/[\s\u00a0\-\u2010-\u2015\u2212]/g, '');
}

/** GS1 mod-10 check digit for the digits that come before it. */
export function checkDigitOf(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    // The digit next to the check digit is weighted 3, then 1, 3, 1...
    const fromRight = body.length - 1 - i;
    sum += Number(body[i]) * (fromRight % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

const hasValidCheck = (digits: string) => checkDigitOf(digits.slice(0, -1)) === Number(digits.at(-1));

/** The 11 digits of the UPC-A that a UPC-E's number system and six data digits stand for (check digit excluded). */
function expandUpcE(numberSystem: string, six: string): string {
  const [a, b, c, d, e, f] = six;
  let body: string;
  if (f === '0' || f === '1' || f === '2') body = `${a}${b}${f}0000${c}${d}${e}`;
  else if (f === '3') body = `${a}${b}${c}00000${d}${e}`;
  else if (f === '4') body = `${a}${b}${c}${d}00000${e}`;
  else body = `${a}${b}${c}${d}${e}0000${f}`;
  return numberSystem + body;
}

/** UPC-E (8 digits, or the 6 printed on tiny packs) as its full UPC-A, or null when it isn't one. */
function upcEToUpcA(digits: string): string | null {
  let ns: string;
  let six: string;
  let check: number | undefined;
  if (digits.length === 6) {
    ns = '0';
    six = digits;
  } else if (digits.length === 8 && (digits[0] === '0' || digits[0] === '1')) {
    ns = digits[0];
    six = digits.slice(1, 7);
    check = Number(digits[7]);
  } else {
    return null;
  }
  const body = expandUpcE(ns, six);
  const real = checkDigitOf(body);
  if (check !== undefined && check !== real) return null;
  return body + real;
}

/**
 * Check a typed or decoded code and work out which product it names.
 *
 * - 13 digits: EAN-13. 12 digits: UPC-A, which is the same product as the EAN-13 with a 0 in front
 *   (iOS reports UPC-A that way), so both get the same key.
 * - 8 digits: EAN-8, or UPC-E when it only passes as UPC-E. A code that passes both is read as EAN-8
 *   unless `hint` says the camera saw a UPC-E.
 * - 6 digits: a UPC-E printed without its number system and check digit.
 */
export function parseBarcode(raw: string, hint?: 'upc_e' | 'ean8'): BarcodeParse {
  const digits = stripBarcodeFormatting(raw ?? '');
  if (!digits) return { ok: false, reason: 'empty' };
  if (!/^\d+$/.test(digits)) return { ok: false, reason: 'nonDigit' };

  if (digits.length === 13) {
    return hasValidCheck(digits) ? { ok: true, format: 'ean13', digits, key: digits } : { ok: false, reason: 'checkDigit' };
  }
  if (digits.length === 12) {
    return hasValidCheck(digits) ? { ok: true, format: 'upca', digits, key: `0${digits}` } : { ok: false, reason: 'checkDigit' };
  }
  if (digits.length === 8) {
    const ean8 = hasValidCheck(digits);
    const upcA = upcEToUpcA(digits);
    if (ean8 && !(upcA && hint === 'upc_e')) {
      return { ok: true, format: 'ean8', digits, key: digits, ...(upcA && !hint ? { ambiguous: true } : {}) };
    }
    if (upcA) return { ok: true, format: 'upce', digits, key: `0${upcA}` };
    return { ok: false, reason: 'checkDigit' };
  }
  if (digits.length === 6) {
    const upcA = upcEToUpcA(digits);
    return upcA ? { ok: true, format: 'upce', digits, key: `0${upcA}` } : { ok: false, reason: 'checkDigit' };
  }
  return { ok: false, reason: 'length' };
}

/**
 * The identity used to compare two barcodes. Codes that don't parse (old saved data, odd symbologies)
 * keep their trimmed text, so they only ever match themselves.
 */
export function barcodeKey(code: string | undefined | null, hint?: 'upc_e' | 'ean8'): string | undefined {
  const text = typeof code === 'string' ? code.trim() : '';
  if (!text) return undefined;
  const parsed = parseBarcode(text, hint);
  return parsed.ok ? parsed.key : text;
}

export function describeBarcodeProblem(reason: BarcodeProblem): string {
  switch (reason) {
    case 'empty':
      return 'Type the digits printed under the barcode.';
    case 'nonDigit':
      return 'Barcodes only contain digits. Remove any letters or symbols.';
    case 'length':
      return 'Barcodes have 8, 12 or 13 digits. Check that you typed them all.';
    case 'ambiguous':
      return 'This 8-digit code fits both EAN-8 and UPC-E. Choose which one is printed on the pack.';
    case 'checkDigit':
      return "Those digits don't form a valid barcode. Check for a mistyped digit.";
  }
}
