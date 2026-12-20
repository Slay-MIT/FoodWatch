import { secureFetch } from '../../lib/security/net';
import type { CatalogFood } from './foodCatalog';
import { guessTags } from './foodCatalog';

/**
 * Packaged-food lookup by barcode in Open Food Facts (free, no key, community data).
 * Nutrition is per 100 g as printed on the label.
 */
const BASE = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'product_name,brands,nutriments,serving_quantity,product_quantity,product_quantity_unit';

type OffNutriments = Record<string, number | string | undefined>;
export type OffResponse = {
  status?: number;
  product?: {
    product_name?: string;
    brands?: string;
    nutriments?: OffNutriments;
    serving_quantity?: number | string;
    product_quantity?: number | string;
    product_quantity_unit?: string;
  };
};

export type BarcodeFood = CatalogFood & {
  barcode: string;
  /** Package size in g or ml, when the database has it. */
  packageGrams?: number;
};

const n = (v: unknown): number | undefined => {
  const x = typeof v === 'string' ? parseFloat(v) : v;
  return typeof x === 'number' && Number.isFinite(x) ? x : undefined;
};

/** Turn an Open Food Facts response into a pantry food, or null if it lacks the basics. */
export function parseOffProduct(code: string, body: OffResponse): BarcodeFood | null {
  const p = body.product;
  if (body.status !== 1 || !p) return null;
  const nm = p.nutriments ?? {};
  let calories = n(nm['energy-kcal_100g']);
  if (calories === undefined) {
    const kj = n(nm['energy-kj_100g']) ?? n(nm['energy_100g']);
    if (kj !== undefined) calories = kj / 4.184;
  }
  const protein = n(nm['proteins_100g']);
  const carbs = n(nm['carbohydrates_100g']);
  const fat = n(nm['fat_100g']);
  if (calories === undefined || protein === undefined || carbs === undefined || fat === undefined) return null;

  const title = (p.product_name ?? '').trim() || 'Scanned product';
  const brand = (p.brands ?? '').split(',')[0]?.trim();
  const name = brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${title} (${brand})` : title;
  const unit = (p.product_quantity_unit ?? 'g').toLowerCase() === 'ml' ? 'ml' : 'g';
  const r1 = (x: number) => Math.round(x * 10) / 10;

  return {
    id: `off-${code}`,
    barcode: code,
    name,
    defaultUnit: unit,
    gramsPerPiece: n(p.serving_quantity),
    packageGrams: n(p.product_quantity),
    per100g: {
      calories: Math.round(calories),
      protein: r1(protein),
      carbs: r1(carbs),
      fat: r1(fat),
      fiber: r1(n(nm['fiber_100g']) ?? 0),
    },
    tags: guessTags(title),
  };
}

/** Open Food Facts couldn't be reached (offline, timeout, server error): not the same as "no such product". */
export class LookupUnavailableError extends Error {
  constructor() {
    super("Couldn't reach Open Food Facts. Check your internet connection and scan again.");
  }
}

/**
 * The product for a barcode, or null when Open Food Facts doesn't have it (or lacks its
 * nutrition). Throws LookupUnavailableError when the lookup itself failed.
 */
export async function lookupBarcode(code: string): Promise<BarcodeFood | null> {
  // Barcodes are digits only (EAN/UPC); refuse anything else before it reaches a URL.
  if (!/^\d{6,14}$/.test(code)) return null;
  let body: OffResponse;
  try {
    const res = await secureFetch(`${BASE}${encodeURIComponent(code)}.json?fields=${FIELDS}`, {
      timeoutMs: 10_000,
      // Open Food Facts asks apps to identify themselves.
      headers: { 'User-Agent': 'FoodWatch/1.0 (iOS app)' },
    });
    if (res.status === 404) return null; // unknown product
    if (!res.ok) throw new LookupUnavailableError();
    body = (await res.json()) as OffResponse;
  } catch (e) {
    throw e instanceof LookupUnavailableError ? e : new LookupUnavailableError();
  }
  return parseOffProduct(code, body);
}
