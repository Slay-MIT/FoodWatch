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

/** Parse a stored day; keeps the valid entries and drops anything malformed. */
export function parseDay(json: string): LogEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: LogEntry[] = [];
  for (const e of data) {
    const r = LogEntrySchema.safeParse(e);
    if (r.success) out.push(r.data as LogEntry);
  }
  return out;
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
