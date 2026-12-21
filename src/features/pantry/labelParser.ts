import type { NutritionFacts } from './types';

/**
 * Reads nutrition values out of OCR text from a photo of a nutrition label.
 * Handles "per 100 g" labels (EU/India style, often with a second per-serving column)
 * and per-serving labels (US style) when the serving size in grams is printed.
 * Returns values per 100 g, or null when calories and the three macros can't all be found.
 */
export type LabelParse = {
  per100g: NutritionFacts;
  /** 'per100' when the label had a per-100 g column, 'serving' when we scaled from the serving size. */
  basis: 'per100' | 'serving';
  servingGrams?: number;
};

const NUM = /(\d+(?:[.,]\d+)?)/g;
const toNum = (s: string) => parseFloat(s.replace(',', '.'));

function lineNumbers(line: string): number[] {
  // Drop percentages (%DV) so they aren't read as amounts.
  const cleaned = line.replace(/\d+(?:[.,]\d+)?\s*%/g, ' ');
  return [...cleaned.matchAll(NUM)].map((m) => toNum(m[1]));
}

function findLine(lines: string[], re: RegExp, exclude?: RegExp): string | undefined {
  return lines.find((l) => re.test(l) && !(exclude && exclude.test(l)));
}

export function parseNutritionLabel(text: string): LabelParse | null {
  const lines = text
    .toLowerCase()
    .replace(/[|]/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const all = lines.join('\n');

  const per100Idx = all.search(/(per|\/)\s*100\s*(g|ml)/);
  const servingIdx = all.search(/per\s+serv|serving\s+size|per\s+portion/);
  const hasPer100 = per100Idx >= 0;
  // With both columns, the one whose header comes first is usually the first number on each row.
  const column = hasPer100 && servingIdx >= 0 && servingIdx < per100Idx ? 1 : 0;

  const servingMatch = all.match(/serving\s+size[^\d]*(\d+(?:[.,]\d+)?)\s*(g|ml)\b/) ?? all.match(/\((\d+(?:[.,]\d+)?)\s*(g|ml)\)/);
  const servingGrams = servingMatch ? toNum(servingMatch[1]) : undefined;

  const pick = (line: string | undefined, afterKeyword: RegExp): number | undefined => {
    if (!line) return undefined;
    const m = line.match(afterKeyword);
    const rest = m ? line.slice((m.index ?? 0) + m[0].length) : line;
    const nums = lineNumbers(rest);
    return nums[hasPer100 ? column : 0] ?? nums[0];
  };

  // Energy: prefer a number next to "kcal"; otherwise a "calories" row.
  let calories: number | undefined;
  const kcalLine = findLine(lines, /kcal/);
  if (kcalLine) {
    const kcals = [...kcalLine.matchAll(/(\d+(?:[.,]\d+)?)\s*kcal/g)].map((m) => toNum(m[1]));
    const before = [...kcalLine.matchAll(/kcal\s*(\d+(?:[.,]\d+)?)/g)].map((m) => toNum(m[1]));
    const list = kcals.length ? kcals : before;
    calories = list[hasPer100 ? column : 0] ?? list[0];
  }
  // Energy printed only in kJ (common outside the US): convert, never read kJ as kcal.
  if (calories === undefined) {
    const kjLine = findLine(lines, /\d\s*kj\b/);
    const kjs = kjLine ? [...kjLine.matchAll(/(\d+(?:[.,]\d+)?)\s*kj\b/g)].map((m) => toNum(m[1])) : [];
    const kj = kjs[hasPer100 ? column : 0] ?? kjs[0];
    if (kj !== undefined) calories = kj / 4.184;
  }
  if (calories === undefined) calories = pick(findLine(lines, /calories|energy/, /from fat/), /calories|energy/);

  const protein = pick(findLine(lines, /protein/), /protein/);
  const carbs = pick(findLine(lines, /carbohydrate|carbs/), /(total\s+)?carbohydrates?|carbs/);
  const fat = pick(findLine(lines, /\bfat\b/, /saturated|trans|mono|poly|from fat/), /(total\s+)?fat/);
  const fiber = pick(findLine(lines, /fib(re|er)/), /(dietary\s+)?fib(re|er)/) ?? 0;

  if (calories === undefined || protein === undefined || carbs === undefined || fat === undefined) return null;

  let factor = 1;
  let basis: LabelParse['basis'] = 'per100';
  if (!hasPer100) {
    if (!servingGrams) return null;
    factor = 100 / servingGrams;
    basis = 'serving';
  }
  const r1 = (x: number) => Math.round(x * factor * 10) / 10;
  return {
    per100g: {
      calories: Math.round(calories * factor),
      protein: r1(protein),
      carbs: r1(carbs),
      fat: r1(fat),
      fiber: r1(fiber),
    },
    basis,
    servingGrams,
  };
}
