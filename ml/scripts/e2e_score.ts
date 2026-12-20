/**
 * Scores runs/e2e/raw.jsonl with the app's own parsing and merge code
 * (src/lib/ml/foodModels.ts on the on-device-food-models branch), so the
 * numbers describe what the app would actually show.
 *
 *   cd D:\Coding\Projects\FoodWatch-models
 *   npx tsx D:\Coding\foodwatch-ml\scripts\e2e_score.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { mergeAnalysis, parseVlmItems, topK } from '../../Projects/FoodWatch-models/src/lib/ml/foodModels';

const RUN = process.env.E2E_RUN ?? 'D:/Coding/foodwatch-ml/runs/e2e';
type Raw = {
  set: string;
  path: string;
  dish?: string;
  food101_label?: string;
  items?: { name: string; g: number }[];
  total_g?: number;
  logits: number[];
  labels: string[] | null;
  vlm_items_text: string;
  vlm_dish_text: string;
  ms: { classifier: number; vlm_items: number; vlm_dish: number };
};

const rows: Raw[] = readFileSync(`${RUN}/raw.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const labels = rows[0].labels!;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Same lenient rule as training: equal, or one name's words are a subset of the other's. */
function namesMatch(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const wx = new Set(x.split(' ')), wy = new Set(y.split(' '));
  return [...wx].every((w) => wy.has(w)) || [...wy].every((w) => wx.has(w));
}
// Synonyms for the wild labels, so "chapati" counts for "roti / chapati" etc.
const SYN: Record<string, string[]> = {
  'roti / chapati': ['roti', 'chapati', 'phulka', 'naan', 'flatbread', 'paratha'],
  'rice with curry': ['curry', 'chicken curry', 'rice and curry', 'thali'],
  'paneer dish': ['paneer', 'palak paneer', 'paneer tikka', 'paneer butter masala', 'shahi paneer'],
  dal: ['dal', 'dhal', 'daal', 'lentil', 'lentils', 'lentil soup'],
  chole: ['chole', 'chana', 'chana masala', 'chickpea curry', 'chickpeas'],
  rajma: ['rajma', 'kidney beans', 'red beans', 'bean curry'],
  sabzi: ['sabzi', 'aloo gobi', 'bhindi', 'okra', 'vegetable curry', 'mixed vegetables'],
  'egg curry / omelette': ['omelette', 'omelet', 'egg curry', 'eggs', 'egg'],
  'fruit plate': ['fruit', 'fruit salad', 'mango', 'banana', 'fruit plate'],
  'french fries': ['french fries', 'fries', 'chips'],
  hamburger: ['hamburger', 'burger', 'cheeseburger'],
};
const dishOk = (truth: string, guess: string) => (SYN[truth] ?? [truth]).some((t) => namesMatch(t, guess));

type Acc = { n: number; [k: string]: number };
const groups = new Map<string, Acc>();
const acc = (g: string) => groups.get(g) ?? (groups.set(g, { n: 0 }), groups.get(g)!);
const add = (a: Acc, k: string, v: number) => (a[k] = (a[k] ?? 0) + v);
const examples: Record<string, unknown[]> = {};
const perDish = new Map<string, { n: number; cls1: number; cls3: number; vlm: number; items: number; samples: string[] }>();

for (const r of rows) {
  const a = acc(r.set);
  a.n++;
  const dishes = topK(r.logits, labels, 3);
  const vlm = parseVlmItems(r.vlm_items_text);
  const merged = mergeAnalysis(dishes, vlm);
  add(a, 'json_valid', vlm ? 1 : 0);
  add(a, 'items', vlm?.items.length ?? 0);
  add(a, 'is_food', merged.is_food ? 1 : 0);
  add(a, 'ms_cls', r.ms.classifier);
  add(a, 'ms_vlm', r.ms.vlm_items);
  add(a, 'top1_prob', dishes[0].prob);
  if (r.food101_label) {
    const want = r.food101_label.replace(/_/g, ' ');
    add(a, 'cls_n', 1);
    add(a, 'cls_top1', namesMatch(dishes[0].name, want) ? 1 : 0);
    add(a, 'cls_top3', dishes.some((d) => namesMatch(d.name, want)) ? 1 : 0);
  }
  if (r.dish) {
    add(a, 'dish_n', 1);
    const anyOk = dishes.some((d) => dishOk(r.dish!, d.name));
    add(a, 'chip_any', anyOk ? 1 : 0);
    add(a, 'vlm_dish', dishOk(r.dish, r.vlm_dish_text) ? 1 : 0);
    add(a, 'title_ok', dishOk(r.dish, merged.title) ? 1 : 0);
    const pd = perDish.get(r.dish) ?? { n: 0, cls1: 0, cls3: 0, vlm: 0, items: 0, samples: [] };
    pd.n++;
    pd.cls1 += dishOk(r.dish, dishes[0].name) ? 1 : 0;
    pd.cls3 += anyOk ? 1 : 0;
    pd.vlm += dishOk(r.dish, r.vlm_dish_text) ? 1 : 0;
    pd.items += vlm?.items.length ?? 0;
    if (pd.samples.length < 3 && r.set.startsWith('wild'))
      pd.samples.push(
        `chips=[${dishes.map((d) => `${d.name} ${Math.round(d.prob * 100)}%`).join(', ')}] vlm_dish="${r.vlm_dish_text.trim()}" items=${JSON.stringify(vlm?.items ?? null)}`,
      );
    perDish.set(r.dish, pd);
  }
  if (r.items && r.total_g) {
    const est = vlm ? (vlm.totalGrams ?? vlm.items.reduce((s, i) => s + i.grams, 0)) : null;
    if (est !== null) {
      add(a, 'mass_n', 1);
      add(a, 'mass_abs', Math.abs(est - r.total_g));
      add(a, 'mass_pct', Math.abs(est - r.total_g) / r.total_g);
    }
    const truth = r.items.map((i) => i.name);
    const pred = vlm?.items.map((i) => i.name) ?? [];
    const used = new Set<number>();
    let tp = 0;
    for (const p of pred) {
      const j = truth.findIndex((t, k) => !used.has(k) && namesMatch(t, p));
      if (j >= 0) { used.add(j); tp++; }
    }
    add(a, 'tp', tp); add(a, 'fp', pred.length - tp); add(a, 'fn', truth.length - tp);
  }
  if (!vlm) (examples[`json_invalid/${r.set}`] ??= []).push({ path: r.path, text: r.vlm_items_text.slice(0, 160) });
}

const pct = (x: number, n: number) => (n ? `${((100 * x) / n).toFixed(1)}%` : 'n/a');
const out: string[] = [];
out.push('| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |');
out.push('|---|---|---|---|---|---|---|---|---|---|---|');
for (const [g, a] of [...groups].sort()) {
  const f1 = a.tp !== undefined ? (2 * a.tp) / Math.max(1, 2 * a.tp + a.fp + a.fn) : null;
  out.push(
    `| ${g} | ${a.n} | ${a.cls_n ? `${pct(a.cls_top1, a.cls_n)} / ${pct(a.cls_top3, a.cls_n)} (n=${a.cls_n})` : 'n/a'} | ${a.dish_n ? pct(a.chip_any, a.dish_n) : 'n/a'} | ${a.dish_n ? pct(a.vlm_dish, a.dish_n) : 'n/a'} | ${pct(a.json_valid, a.n)} | ${(a.items / a.n).toFixed(1)} | ${a.mass_n ? `${(a.mass_abs / a.mass_n).toFixed(0)} g / ${pct(a.mass_pct, a.mass_n)}` : 'n/a'} | ${f1 !== null ? f1.toFixed(2) : 'n/a'} | ${(a.ms_cls / a.n).toFixed(0)} | ${(a.ms_vlm / a.n).toFixed(0)} |`,
  );
}
out.push('\n### Per dish (in-the-wild photos)\n');
out.push('| Dish | Photos | Top chip right | Right dish in chips | VLM dish right | Avg items | Example |');
out.push('|---|---|---|---|---|---|---|');
for (const [d, p] of [...perDish].filter(([, p]) => p.samples.length).sort()) {
  out.push(`| ${d} | ${p.n} | ${pct(p.cls1, p.n)} | ${pct(p.cls3, p.n)} | ${pct(p.vlm, p.n)} | ${(p.items / p.n).toFixed(1)} | ${p.samples[0].replace(/\|/g, '/')} |`);
}
writeFileSync(`${RUN}/score.md`, out.join('\n') + '\n');
writeFileSync(`${RUN}/per_dish_samples.json`, JSON.stringify(Object.fromEntries([...perDish].map(([d, p]) => [d, p.samples])), null, 2));
writeFileSync(`${RUN}/json_invalid.json`, JSON.stringify(examples, null, 2));
console.log(out.join('\n'));
