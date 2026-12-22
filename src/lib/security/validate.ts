import * as z from 'zod/v4';
import type { Goals, LogEntry } from '../../types/log';

/**
 * Schemas for everything read back from storage or typed by the user.
 * Anything that doesn't match is dropped instead of reaching the UI.
 */
const num = z.number().finite().min(0).max(100_000);
const text = (max: number) => z.string().max(max);

export const NutrientsSchema = z.object({
  calories: num,
  protein: num,
  carbs: num,
  fat: num,
  fiber: num,
  sugar: num,
  sodium: num,
});

const FoodItemSchema = z.object({
  id: text(64),
  name: text(200),
  grams: num,
  portion: text(200),
  per100g: NutrientsSchema,
  source: z.union([
    z.object({ kind: z.literal('usda'), fdcId: z.number().int(), description: text(300) }),
    z.object({ kind: z.literal('ai') }),
    z.object({ kind: z.literal('katori'), dish: text(100) }),
    z.object({ kind: z.literal('manual'), from: z.enum(['custom', 'catalog', 'barcode', 'pantry']) }),
  ]),
  confidence: z.enum(['low', 'medium', 'high']),
  measure: z.object({ unit: z.enum(['serving', 'ml']), amount: num, per: NutrientsSchema }).optional(),
  amountOrigin: z.enum(['ai-photo', 'standard', 'fallback', 'saved', 'package', 'entered', 'confirmed', 'measured', 'converted', 'adjusted', 'carried']).optional(),
  serving: z.object({ label: text(100), amount: num, unit: z.enum(['g', 'ml']), from: z.enum(['usda', 'katori', 'catalog', 'saved', 'package', 'pantry']), sizes: z.boolean().optional() }).optional(),
  package: z.object({ amount: num, unit: z.enum(['g', 'ml']) }).optional(),
});

export const ProfileSchema = z.object({
  sex: z.string().max(20),
  age: z.number().finite().min(1).max(120),
  heightCm: z.number().finite().min(30).max(300),
  weightKg: z.number().finite().min(10).max(500),
  activity: z.string().max(30),
  goal: z.string().max(30),
  units: z.string().max(20),
});

export const LogEntrySchema = z.object({
  id: text(64),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: text(40),
  meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  title: text(200),
  photoUri: z
    .string()
    .max(2048)
    .refine((u) => u.startsWith('file://'), 'Photos must be local files')
    .optional(),
  items: z.array(FoodItemSchema).max(100),
});

/** Largest value any stored number may have (grams, kcal, mg). */
export const MAX_STORED_NUMBER = 100_000;

const clampNum = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, 0), MAX_STORED_NUMBER) : 0;
const cut = (v: unknown, max: number): unknown => (typeof v === 'string' ? v.slice(0, max) : v);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function repairNutrients(n: unknown): unknown {
  if (!isObj(n)) return n;
  const out: Record<string, number> = {};
  for (const k of ['calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium']) out[k] = clampNum(n[k]);
  return out;
}

const KNOWN_SOURCES = new Set(['usda', 'ai', 'katori', 'manual']);
const CONFIDENCE = new Set(['low', 'medium', 'high']);
const SERVING_FROM = new Set(['usda', 'katori', 'catalog', 'saved', 'package', 'pantry']);
const ORIGINS = new Set(['ai-photo', 'standard', 'fallback', 'saved', 'package', 'entered', 'confirmed', 'measured', 'converted', 'adjusted', 'carried']);
const MEALS = new Set(['breakfast', 'lunch', 'dinner', 'snack']);

function repairItem(it: unknown): unknown {
  if (!isObj(it)) return it;
  const badGrams = !(typeof it.grams === 'number' && Number.isFinite(it.grams));
  // An amount in servings or ml is repaired like any number; one that is not understood is dropped, never guessed.
  const m = it.measure;
  const measure = isObj(m) && (m.unit === 'serving' || m.unit === 'ml') && isObj(m.per) ? { unit: m.unit, amount: clampNum(m.amount), per: repairNutrients(m.per) } : undefined;
  const sv = it.serving;
  const serving =
    isObj(sv) && typeof sv.label === 'string' && (sv.unit === 'g' || sv.unit === 'ml') && typeof sv.amount === 'number' && sv.amount > 0 && SERVING_FROM.has(String(sv.from))
      ? { ...sv, label: cut(sv.label, 100), amount: clampNum(sv.amount) }
      : undefined;
  const pk = it.package;
  const pack = isObj(pk) && (pk.unit === 'g' || pk.unit === 'ml') && typeof pk.amount === 'number' && pk.amount > 0 ? { unit: pk.unit, amount: clampNum(pk.amount) } : undefined;
  const amountOrigin = ORIGINS.has(String(it.amountOrigin)) ? it.amountOrigin : undefined;
  const source = !isObj(it.source)
    ? { kind: 'ai' }
    : it.source.kind === 'usda'
      ? { ...it.source, description: cut(it.source.description, 300) }
      : KNOWN_SOURCES.has(String(it.source.kind))
        ? it.source
        : { kind: 'ai' }; // a source this version doesn't know: keep the numbers, call it an estimate
  return {
    ...it,
    name: cut(it.name, 200),
    portion: cut(it.portion ?? '', 200),
    grams: clampNum(it.grams),
    per100g: repairNutrients(it.per100g),
    measure,
    serving,
    package: pack,
    amountOrigin,
    source,
    // A lost amount is shown as 0 g and flagged, rather than dropping the whole meal.
    confidence: badGrams || !CONFIDENCE.has(String(it.confidence)) ? 'low' : it.confidence,
  };
}

/**
 * Fixes what can be fixed in a stored entry: numbers out of range are clamped,
 * text that is too long is cut. Saved data is never thrown away for being a bit off.
 */
function repairEntry(e: unknown): unknown {
  if (!isObj(e)) return e;
  const out: Record<string, unknown> = {
    ...e,
    title: cut(e.title, 200),
    meal: MEALS.has(String(e.meal)) ? e.meal : 'snack',
    items: Array.isArray(e.items) ? e.items.slice(0, 100).map(repairItem) : e.items,
  };
  // A photo path that isn't a local file is dropped; the meal itself is kept.
  const photo = e.photoUri;
  if (photo !== undefined && !(typeof photo === 'string' && photo.startsWith('file://') && photo.length <= 2048)) delete out.photoUri;
  return out;
}

/**
 * Parse a stored day. Entries that are only slightly off are repaired; anything that
 * still doesn't fit is dropped. `damaged` is true when the stored text was not kept
 * exactly, so the caller can back up the original before it is ever overwritten.
 */
export function parseDayChecked(json: string): { entries: LogEntry[]; damaged: boolean } {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { entries: [], damaged: true };
  }
  if (!Array.isArray(data)) return { entries: [], damaged: true };
  const entries: LogEntry[] = [];
  let damaged = false;
  for (const e of data) {
    let r = LogEntrySchema.safeParse(e);
    if (!r.success) {
      damaged = true;
      r = LogEntrySchema.safeParse(repairEntry(e));
    }
    if (r.success) entries.push(r.data as LogEntry);
  }
  return { entries, damaged };
}

/** Parse a stored day; repairs what it can and drops anything still malformed. */
export function parseDay(json: string): LogEntry[] {
  return parseDayChecked(json).entries;
}

/** True when a stored list would lose items on parsing (bad JSON, or entries the schema drops). */
export function listLosesItems(json: string, kept: number): boolean {
  try {
    const data: unknown = JSON.parse(json);
    return !Array.isArray(data) || data.length !== kept;
  } catch {
    return true;
  }
}

export function parseGoals(json: string, fallback: Goals): Goals {
  try {
    const r = NutrientsSchema.partial().safeParse(JSON.parse(json));
    return r.success ? { ...fallback, ...r.data } : fallback;
  } catch {
    return fallback;
  }
}

/** Trim and cap free text the user types (notes, names) before it is stored or sent. */
export function cleanText(s: string, max = 500): string {
  // Drop control characters except newline and tab.
  return s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
}

/** API keys are short single-line tokens; reject anything else before it reaches the keychain. */
export function isPlausibleApiKey(s: string): boolean {
  return s === '' || /^[A-Za-z0-9_\-]{8,256}$/.test(s);
}

const PantryItemSchema = z.object({
  id: text(64),
  name: text(200),
  quantity: num,
  unit: z.enum(['g', 'ml', 'pcs']),
  gramsPerPiece: num.optional(),
  per100g: NutrientsSchema.pick({ calories: true, protein: true, carbs: true, fat: true, fiber: true }),
  tags: z.array(text(40)).max(50),
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  catalogId: text(100).optional(),
});

/** Parse the stored pantry; keeps valid items and drops anything malformed. */
export function parsePantry(json: string): z.infer<typeof PantryItemSchema>[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data.flatMap((d) => {
    const r = PantryItemSchema.safeParse(d);
    return r.success ? [r.data] : [];
  });
}

const MyFoodSchema = z.object({
  id: text(64),
  name: text(200),
  per100g: NutrientsSchema,
  servingGrams: num.optional(),
  /** How the values were entered; absent on foods saved before this field existed (basis unknown). */
  basis: z.enum(['per100g', 'serving', 'per100ml']).optional(),
  /** Serving size in ml, for a food measured by volume. */
  servingMl: num.optional(),
  /** Package size as printed, in the unit its numbers use. Never converted between g and ml. */
  packageGrams: num.optional(),
  packageMl: num.optional(),
  barcode: z.string().regex(/^\d{6,14}$/).optional(),
  from: z.enum(['custom', 'barcode']),
  lastUsed: text(40),
});

/** Parse the stored "My foods" list; keeps valid foods and drops anything malformed. */
export function parseMyFoods(json: string): z.infer<typeof MyFoodSchema>[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data.flatMap((d) => {
    const r = MyFoodSchema.safeParse(d);
    return r.success ? [r.data] : [];
  });
}
