/**
 * The USDA food table built into the app (usdaFoods.json, made by
 * scripts/usda/build_food_table.py): about 13,000 generic foods and dishes with
 * nutrition per 100 g, from USDA FoodData Central (public domain). Lookups run on
 * the phone: instant, offline, no rate limit, no key, nothing leaves the device.
 *
 * Two uses:
 * - bestMatch(): the single food for a name the food model gave ("white rice",
 *   "chicken curry"). It prefers foods as eaten (cooked over raw, plain over
 *   branded, the short generic name over a long variant).
 * - searchFoods(): a ranked list for a search box, matching as you type.
 *
 * Pure TypeScript, no native code, so it runs in unit tests too.
 */
import { ZERO_NUTRIENTS, type Nutrients } from '../../types/nutrition';

export type TableFood = {
  fdcId: number;
  name: string;
  /** F = Foundation Foods, S = SR Legacy, N = FNDDS (survey foods, as eaten). */
  dataset: 'F' | 'S' | 'N';
  per100g: Nutrients;
  /** One typical portion USDA lists, e.g. 245 g for "1 serving" of biryani. */
  portion?: { grams: number; label: string };
};

export type Match = {
  food: TableFood;
  /** 'high': every word of the name matched. 'low': one word had to be left out. */
  confidence: 'high' | 'low';
};

type Row = [number, string, 'F' | 'S' | 'N', number, number, number, number, number, number, number, number?, string?];
type Indexed = {
  food: TableFood;
  tokens: string[];
  tokenSet: Set<string>;
  /** Words before the first comma: what the food is ("Rice" in "Rice, white, cooked"). */
  head: string[];
  /** Brand or chain words in the name ("mcdonald", "archway"); empty for generic foods. */
  brand: Set<string>;
};

// ---------------------------------------------------------------------------
// Words

const STOP = new Set(['a', 'an', 'and', 'as', 'at', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'w', 'ns', 'nfs']);

/** Simple English stemmer: plurals only, so "tomatoes" finds "tomato" and "berries" finds "berry". Not meant to be readable. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  // "cookie" and "cookies" (-> "cooky") must meet; "berry"/"berries" already do.
  if (w.length > 3 && w.endsWith('ie')) return `${w.slice(0, -2)}y`;
  if (w.length > 4 && w.endsWith('oes')) return w.slice(0, -2);
  if (w.length > 4 && /(ch|sh|ss|x|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
}

/** Lowercase words without punctuation, plurals folded. Keeps stop words (callers drop them). */
export function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .split(/[^a-z0-9%]+/)
    .filter(Boolean)
    .map(stem);
}

/**
 * Names people (and the food model) use that USDA spells differently, mostly
 * Indian and British English. A query word matches the food if the food has the
 * word itself or any of these.
 */
const SYNONYMS: Record<string, string[]> = {
  curd: ['yogurt'],
  dahi: ['yogurt'],
  yoghurt: ['yogurt'],
  aubergine: ['eggplant'],
  brinjal: ['eggplant'],
  baingan: ['eggplant'],
  capsicum: ['pepper'],
  courgette: ['zucchini'],
  coriander: ['cilantro', 'coriander'],
  prawn: ['shrimp'],
  chana: ['chickpea'],
  chole: ['chickpea'],
  garbanzo: ['chickpea'],
  chickpea: ['garbanzo'],
  aloo: ['potato'],
  gobi: ['cauliflower'],
  palak: ['spinach'],
  bhindi: ['okra'],
  ladyfinger: ['okra'],
  mutton: ['mutton', 'lamb', 'goat'],
  maize: ['corn'],
  biscuit: ['biscuit', 'cookie'],
  mince: ['ground'],
  minced: ['ground'],
  porridge: ['oatmeal', 'porridge'],
  spaghetti: ['spaghetti', 'pasta'],
  noodle: ['noodle', 'pasta'],
  oat: ['oat', 'oatmeal'],
  roti: ['roti', 'chapati'],
  chapati: ['chapati', 'roti'],
  chapatti: ['chapati', 'roti'],
  phulka: ['chapati', 'roti'],
  doughnut: ['doughnut', 'donut'],
  donut: ['doughnut', 'donut'],
  chip: ['chip', 'crisp'],
  crisp: ['chip', 'crisp'],
  fry: ['fry', 'fried'],
  fried: ['fried', 'fry'],
  grilled: ['grilled', 'broiled'],
  scrambled: ['scrambled'],
  omelette: ['omelet'],
  omelet: ['omelet'],
  ketchup: ['catsup', 'ketchup'],
  soda: ['soda', 'soft', 'carbonated'],
  cilantro: ['cilantro', 'coriander'],
  scallion: ['scallion', 'onion'],
  spring: ['spring', 'green'],
};

function variants(w: string): string[] {
  const out = [w, ...(SYNONYMS[w] ?? [])];
  // "roast" also finds "roasted", "grill" finds "grilled".
  if (/^(roast|grill|bake|boil|steam|fry|smoke|stew|poach|toast|braise)$/.test(w)) out.push(w.endsWith('e') ? `${w}d` : `${w}ed`);
  return out.map(stem);
}

// ---------------------------------------------------------------------------
// Ranking rules

/**
 * Plain everyday words where the ranking alone picks an odd variant ("tea" -> bubble tea).
 * Each maps to USDA's usual version; unit tests check every name still exists in the table.
 */
export const PREFERRED: Record<string, string> = {
  tea: 'Tea, hot, leaf, black',
  'black tea': 'Tea, hot, leaf, black',
  'green tea': 'Tea, hot, leaf, green',
  coffee: 'Coffee, brewed',
  bread: 'Bread, white',
  'white bread': 'Bread, white',
  cookie: 'Cookie, NFS',
  chip: 'Potato chips, NFS',
  'potato chip': 'Potato chips, NFS',
  cola: 'Soft drink, cola',
  coke: 'Soft drink, cola',
  soda: 'Soft drink, cola',
  'macaroni cheese': 'Macaroni or noodles with cheese',
  'mac cheese': 'Macaroni or noodles with cheese',
  'greek yogurt': 'Yogurt, Greek, plain, whole milk',
  pizza: 'Pizza, cheese, from restaurant or fast food, NS as to type of crust',
  'cheese pizza': 'Pizza, cheese, from restaurant or fast food, NS as to type of crust',
  chocolate: 'Chocolate candy',
  orange: 'Orange, raw',
  pineapple: 'Pineapple, raw',
  toast: 'Bread, white, toasted',
  salad: 'Lettuce, salad with assorted vegetables including tomatoes and/or carrots, no dressing',
  'green salad': 'Lettuce, salad with assorted vegetables including tomatoes and/or carrots, no dressing',
  chicken: 'Chicken, NS as to part, baked, broiled, or roasted, skin not eaten',
  'chicken breast': 'Chicken breast, baked, broiled, or roasted, skin not eaten, from raw',
  'chicken wing': 'Chicken wing, fried, coated, from restaurant',
  burger: 'Hamburger, NFS',
  cake: 'Cake or cupcake, NFS',
  'chocolate cake': 'Cake or cupcake, chocolate with chocolate icing, bakery',
  lasagna: 'Lasagna with meat',
  'onion ring': 'Fried onion rings',
  cornflake: 'Cereal, corn flakes, plain',
  'corn flake': 'Cereal, corn flakes, plain',
  rajma: 'Kidney beans, NFS',
  'clam chowder': 'Soup, New England clam chowder',
  'spaghetti bolognese': 'Pasta with tomato-based sauce and meat, home recipe',
  'spaghetti meat sauce': 'Pasta with tomato-based sauce and meat, home recipe',
  'pasta meat sauce': 'Pasta with tomato-based sauce and meat, home recipe',
  'tea milk': 'Tea, hot, with milk',
};

/**
 * Dishes USDA doesn't list, mapped to the nearest dish it does ("butter chicken" ->
 * Chicken curry). These come back with confidence 'low', so the app shows the USDA
 * name and asks the person to check the amount. Unit tests check every name exists.
 */
export const CLOSEST: Record<string, string> = {
  'butter chicken': 'Chicken curry',
  'chicken tikka masala': 'Chicken curry',
  'chicken makhani': 'Chicken curry',
  'chicken masala': 'Chicken curry',
  'chicken tikka': 'Chicken, NS as to part, baked, broiled, or roasted, skin not eaten',
  'tandoori chicken': 'Chicken, NS as to part, baked, broiled, or roasted, skin not eaten',
  'mutton curry': 'Beef curry',
  'lamb curry': 'Beef curry',
  'goat curry': 'Beef curry',
  'kofta curry': 'Beef curry',
  'egg curry': 'Chicken curry',
  'mixed vegetable curry': 'Vegetable curry',
  'pav bhaji': 'Vegetable curry',
  'masala chai': 'Tea, hot, with milk',
  chai: 'Tea, hot, with milk',
  kheer: 'Pudding, rice',
  'fish and chips': 'Fish, NS as to type, fried',
  'lobster roll': 'Lobster salad',
  'lobster bisque': 'Soup, bisque',
  macaron: 'Cookie, macaroon',
  'panna cotta': 'Custard',
  poutine: 'Potato, french fries, with cheese',
  'pulled pork sandwich': 'Barbecue pork sandwich, on white bun',
  risotto: 'Rice, white, with cheese and/or cream based sauce, NS as to fat',
  'spring roll': 'Egg roll, meatless',
  'seaweed salad': 'Seaweed, cooked, fat added',
  'beet salad': 'Beets, fresh, cooked, fat added',
  sashimi: 'Fish, raw',
  'caprese salad': 'Tomato and cucumber salad made with tomato, cucumber, oil, and vinegar',
  'spaghetti carbonara': 'Pasta with cream sauce and meat, home recipe',
  'pasta carbonara': 'Pasta with cream sauce and meat, home recipe',
  carbonara: 'Pasta with cream sauce and meat, home recipe',
  'shrimp and grits': 'Grits, with cheese, fat added',
  cannoli: 'Cream puff, eclair, custard or cream filled, not iced',
  'raw fish sashimi': 'Fish, raw',
};

/** How a food is cooked. A food named with one of these is "as eaten". */
const COOKED = new Set(
  ['cooked', 'boiled', 'baked', 'roasted', 'grilled', 'broiled', 'steamed', 'fried', 'stewed', 'braised', 'sauteed', 'poached', 'prepared', 'scrambled', 'microwaved', 'toasted', 'pan'].map(stem),
);
/** Not ready to eat as it is. */
/** Cooking that adds fat: only chosen when the name asks for it. */
const ADDS_FAT = new Set(['fried', 'fry', 'deep', 'battered', 'breaded'].map(stem));
/** Words that only qualify a generic entry ("no added fat", "from fresh", "skin not eaten"). They cost little. */
const QUALIFIERS = new Set(
  ['no', 'added', 'fat', 'fresh', 'eaten', 'skin', 'not', 'made', 'home', 'homemade',
    'type', 'part', 'plain', 'regular', 'drained', 'salt', 'without', 'commercially', 'commercial', 'store', 'bought', 'ready', 'eat',
    'heated', 'reheated', 'cooked', 'all', 'variety', 'varieties', 'solid', 'liquid', 'boiled', 'steamed', 'unsalted', 'whole', 'nfs'].map(stem),
);
/**
 * Group names USDA puts first ("Bread, naan", "Cheese, paneer", "Fish, salmon").
 * Such a group word only counts as matching when the query names a member of it, so
 * "salmon" finds "Fish, salmon" but "apple" doesn't find "Pie, apple".
 */
const MEMBER_OF: Record<string, string[]> = {
  cheese: ['paneer', 'mozzarella', 'cheddar', 'feta', 'parmesan', 'ricotta', 'brie', 'gouda', 'swiss', 'cottage', 'halloumi'],
  fish: ['salmon', 'tuna', 'cod', 'tilapia', 'mackerel', 'sardine', 'pomfret', 'catfish', 'trout', 'haddock', 'halibut', 'pollock', 'herring', 'snapper', 'bass', 'anchovy', 'rohu', 'hilsa', 'pomfret', 'swordfish'],
  bread: ['naan', 'chapati', 'roti', 'pita', 'paratha', 'chappatti', 'bagel', 'baguette', 'focaccia', 'brioche', 'sourdough', 'ciabatta', 'cornbread', 'phulka'],
  cereal: ['cornflake', 'muesli', 'granola'],
};
const GROUP_OF = new Map<string, string>(Object.entries(MEMBER_OF).flatMap(([g, ms]) => ms.map((m) => [stem(m), stem(g)])));
const GROUPS = new Set(Object.keys(MEMBER_OF).map(stem));

/** Kept for later: not what is on a plate unless the name says so. */
const PRESERVED = new Set(['canned', 'frozen', 'dehydrated', 'dried', 'pickled', 'jarred', 'bottled'].map(stem));
const UNCOOKED = new Set(['raw', 'uncooked', 'unprepared', 'dry', 'dehydrated', 'powder', 'concentrate', 'mix', 'unenriched', 'flour', 'dough'].map(stem));
/** Foods normally eaten cooked, so a raw entry for them is almost never what was on the plate. */
const USUALLY_COOKED = new Set(
  [
    'rice', 'pasta', 'spaghetti', 'noodle', 'macaroni', 'quinoa', 'oat', 'oatmeal', 'barley', 'couscous', 'bulgur', 'millet',
    'lentil', 'bean', 'chickpea', 'pea', 'dal', 'chicken', 'beef', 'pork', 'lamb', 'mutton', 'goat', 'turkey', 'duck', 'veal',
    'egg', 'potato', 'bacon', 'sausage', 'ham', 'fish', 'salmon', 'cod', 'tilapia', 'shrimp', 'crab', 'lobster', 'tofu', 'spinach',
  ].map(stem),
);

const byWords = (m: Record<string, string>) => new Map(Object.entries(m).map(([k, v]) => [words(k).filter((w) => !STOP.has(w)).join(' '), v]));
let preferredByWords: Map<string, string> | null = null;
let closestByWords: Map<string, string> | null = null;
function preferredNames(): Map<string, string> {
  preferredByWords ??= byWords(PREFERRED);
  return preferredByWords;
}
function closestNames(): Map<string, string> {
  closestByWords ??= byWords(CLOSEST);
  return closestByWords;
}

// ---------------------------------------------------------------------------
// The table, loaded on first use (keeps app start fast).

let index: Indexed[] | null = null;
let byId: Map<number, TableFood> | null = null;
let vocabulary: Set<string> | null = null;

function rowToFood(r: Row): TableFood {
  const [fdcId, name, dataset, calories, protein, carbs, fat, fiber, sugar, sodium, pg, pl] = r;
  return {
    fdcId,
    name,
    dataset,
    per100g: { ...ZERO_NUTRIENTS, calories, protein, carbs, fat, fiber, sugar, sodium },
    portion: pg && pl ? { grams: pg, label: pl } : undefined,
  };
}

/**
 * Brand or chain words of a SR Legacy name ("McDONALD'S, french fries", "Archway Home
 * Style Cookies, Oatmeal"): words in capitals, or several capitalised words before the
 * first comma. Generic names ("Chicken breast, roasted") have none.
 */
export function brandWords(name: string): Set<string> {
  const letters = (w: string) => w.replace(/[^A-Za-z]/g, '');
  const allCaps = name
    .split(/[\s,()/]+/)
    .filter((w) => /[A-Z]{2,}/.test(letters(w)) && letters(w).length >= 3 && !NOT_BRANDS.has(letters(w).toUpperCase()));
  const head = name.split(',')[0].trim().split(/\s+/);
  const capitalised = head.filter((w) => /^[A-Z][a-z]/.test(w));
  const brand = allCaps.length ? allCaps : capitalised.length >= 2 ? capitalised : [];
  return new Set(brand.flatMap(words));
}
const NOT_BRANDS = new Set(['NFS', 'USDA', 'RTE', 'RTF', 'UHT', 'DHA', 'III', 'VEG', 'PRE']);

/** What the food is: the words before the first comma, or the next part if the first is only a group name. */
function headWords(name: string): string[] {
  const parts = name.split(',').map((p) => words(p).filter((w) => !STOP.has(w)));
  const first = parts[0] ?? [];
  if (first.length && first.every((w) => GROUPS.has(w)) && parts[1]?.length) return [...first, ...parts[1]];
  return first;
}

function load(): Indexed[] {
  if (index) return index;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const data = require('./usdaFoods.json') as { foods: Row[] };
  index = data.foods.map((r) => {
    const food = rowToFood(r);
    // Words in brackets are side notes ("(Alaska Native)", "(cape-gooseberries or poha)"), not what the food is.
    const tokens = words(food.name.replace(/\([^)]*\)/g, ' ')).filter((w) => !STOP.has(w));
    return {
      food,
      tokens,
      tokenSet: new Set(tokens),
      head: headWords(food.name),
      brand: brandWords(food.name),
    };
  });
  byId = new Map(index.map((x) => [x.food.fdcId, x.food]));
  vocabulary = new Set(index.flatMap((x) => x.tokens));
  return index;
}

/** Read and index the table now (about a tenth of a second), instead of on the first lookup. */
export function warmFoodTable(): void {
  load();
}

export function tableSize(): number {
  return load().length;
}

export function foodById(fdcId: number): TableFood | undefined {
  load();
  return byId!.get(fdcId);
}

// ---------------------------------------------------------------------------
// Matching

function hasWord(x: Indexed, w: string, prefix: boolean): boolean {
  for (const v of variants(w)) {
    if (x.tokenSet.has(v)) return true;
    if (prefix && v.length >= 2) for (const t of x.tokens) if (t.startsWith(v)) return true;
  }
  return false;
}

/** Higher is better. `q` are the query words (stop words removed). */
function score(x: Indexed, q: string[]): number {
  const qset = new Set(q.flatMap(variants));
  for (const w of [...qset]) {
    const g = GROUP_OF.get(w);
    if (g) qset.add(g); // "salmon" also accepts the group word "fish"
  }
  const queryUncooked = q.some((w) => UNCOOKED.has(w));
  const queryCooked = q.some((w) => COOKED.has(w));
  const usuallyCooked = x.head.some((t) => USUALLY_COOKED.has(t)) || q.some((w) => USUALLY_COOKED.has(w));
  let s = 0;
  // Fewer extra words: "Chicken curry" beats "Chicken curry with rice, from frozen meal".
  // Qualifiers ("no added fat") cost little, and so does "raw" for foods eaten raw (fruit, salad).
  for (const t of x.tokens) {
    if (qset.has(t)) continue;
    const cheap = QUALIFIERS.has(t) || COOKED.has(t) || (!usuallyCooked && t === 'raw');
    s -= cheap ? 0.15 : PRESERVED.has(t) ? 1 : 0.6;
  }
  // The food is what was asked for (its main part is all query words), not just mentions it.
  const headHits = x.head.filter((t) => qset.has(t));
  if (headHits.length && x.head.every((t) => qset.has(t))) s += 3;
  else if (headHits.length) s += 1;
  // ...and the more of the query its main part holds, the better: "egg roll" is
  // "Egg roll, meatless", not "Roll, egg bread".
  s += q.filter((w) => variants(w).some((v) => x.head.includes(v))).length / q.length;
  // As eaten: cooked over raw for foods normally cooked, unless the query says how it was prepared.
  if (usuallyCooked && !queryUncooked) {
    if (x.tokens.some((t) => UNCOOKED.has(t))) s -= 5;
    else if (!queryCooked && x.tokens.some((t) => COOKED.has(t))) s += 1.5;
  }
  // Frying adds a lot of fat: only when asked ("fried rice", "fried egg").
  if (!q.some((w) => ADDS_FAT.has(w)) && x.tokens.some((t) => ADDS_FAT.has(t))) s -= 1.5;
  // "NFS" (not further specified) is USDA's typical version of a food.
  if (/\bNFS\b/.test(x.food.name)) s += 0.5;
  // FNDDS lists foods as people eat them; Foundation is the newest lab data.
  if (x.food.dataset === 'N') s += 1;
  else if (x.food.dataset === 'F') s += 0.5;
  // Chains and brands only when asked for by name.
  if (x.brand.size && !q.some((w) => x.brand.has(w))) s -= 3;
  return s;
}

function queryWords(query: string): string[] {
  return [...new Set(words(query).filter((w) => !STOP.has(w)))].slice(0, 8);
}

/** Words a food must have. "cooked" and similar only steer the ranking ("pork chop cooked"). */
function required(q: string[]): string[] {
  const must = q.filter((w) => !OPTIONAL.has(w));
  return must.length ? must : q;
}
const OPTIONAL = new Set(['cooked', 'prepared', 'fresh', 'plain', 'regular', 'homemade', 'home', 'made', 'with'].map(stem));

/**
 * The best single food for a name, or null when nothing fits. Every word must match;
 * if nothing does, one word may be left out (except the main one) and the match is
 * marked 'low' so the app asks the person to check it.
 */
export function bestMatch(query: string): Match | null {
  const q = queryWords(query);
  if (!q.length) return null;
  const all = load();
  const pick = (words: string[]) => {
    let best: Indexed | null = null;
    let bestScore = -Infinity;
    for (const x of all) {
      if (!required(words).every((w) => hasWord(x, w, false))) continue;
      const sc = score(x, words);
      if (sc > bestScore || (sc === bestScore && best && x.food.name.length < best.food.name.length)) {
        best = x;
        bestScore = sc;
      }
    }
    return best;
  };
  const named = (map: Map<string, string>, ws: string[]) => {
    const name = map.get(ws.join(' '));
    return name ? all.find((f) => f.food.name === name) ?? null : null;
  };
  const preferred = named(preferredNames(), q);
  if (preferred) return { food: preferred.food, confidence: 'high' };
  // A brand or chain is only a match when the name asks for it ("masala chai" is not "SILK Chai").
  const usable = (x: Indexed | null, words: string[]) => (x && (!x.brand.size || words.some((w) => x.brand.has(w))) ? x : null);
  const exact = usable(pick(q), q);
  if (exact) return { food: exact.food, confidence: 'high' };
  const closest = named(closestNames(), q);
  if (closest) return { food: closest.food, confidence: 'low' };
  if (q.length >= 2) {
    // A word USDA never uses ("tikka", "tandoori", "bhature") may be left out: "paneer tikka"
    // becomes paneer. Words USDA does know are never dropped, so "butter chicken" can't
    // turn into butter; with no match the app asks for the nutrition instead.
    const unknown = q.filter((w) => !variants(w).some((v) => vocabulary!.has(v)));
    const rest = q.filter((w) => !unknown.includes(w));
    if (unknown.length && rest.length) {
      const x = named(preferredNames(), rest) ?? usable(pick(rest), rest);
      if (x) return { food: x.food, confidence: 'low' };
    }
  }
  return null;
}

/** Foods for a search box: every word matches, the last one as a prefix (typing "chick" finds chicken). */
export function searchFoods(query: string, limit = 8): TableFood[] {
  const all = words(query).filter((w) => !STOP.has(w));
  if (!all.length) return [];
  const complete = query.trimEnd() !== query || /[\s,]$/.test(query);
  const last = all[all.length - 1];
  const head = all.slice(0, -1);
  const out: { x: Indexed; s: number }[] = [];
  for (const x of load()) {
    if (!head.every((w) => hasWord(x, w, false))) continue;
    if (!hasWord(x, last, !complete)) continue;
    out.push({ x, s: score(x, all) });
  }
  out.sort((a, b) => b.s - a.s || a.x.food.name.length - b.x.food.name.length);
  return out.slice(0, limit).map((o) => o.x.food);
}
