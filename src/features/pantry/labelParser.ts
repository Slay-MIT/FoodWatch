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
  /** What the printed amounts are per: grams, or millilitres for a drink. Never converted between the two. */
  unit: 'g' | 'ml';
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

  // Column order comes from the table's own headings only. "Serving size 30 g" is metadata,
  // not a column heading, so it must not count as one.
  const headers: { kind: 'per100' | 'serving'; idx: number }[] = [];
  const per100Units = new Set<string>();
  for (const m of all.matchAll(/(?:per|\/)\s*100\s*(g|ml)\b/g)) {
    headers.push({ kind: 'per100', idx: m.index ?? 0 });
    per100Units.add(m[1]);
  }
  if (per100Units.size > 1) return null; // a label that mixes per 100 g and per 100 ml is ambiguous
  for (const m of all.matchAll(/per\s+(?:serv(?:ing)?|portion)\b|per\s+(?!100(?!\d))\d+(?:[.,]\d+)?\s*(?:g|ml)\b/g)) headers.push({ kind: 'serving', idx: m.index ?? 0 });
  headers.sort((x, y) => x.idx - y.idx);
  const kinds = headers.map((h) => h.kind).filter((k, i, a) => i === 0 || k !== a[i - 1]);
  const hasPer100 = kinds.includes('per100');
  const twoCol = hasPer100 && kinds.includes('serving');
  // Headings must alternate (per 100 g, per serving, [repeat]); anything else is ambiguous.
  if (twoCol && (kinds.length % 2 !== 0 || kinds.some((k, i) => k !== kinds[i % 2]))) return null;
  const column = twoCol && kinds[0] === 'serving' ? 1 : 0;

  const servingMatch = all.match(/serving\s+size[^\d]*(\d+(?:[.,]\d+)?)\s*(g|ml)\b/) ?? all.match(/\((\d+(?:[.,]\d+)?)\s*(g|ml)\)/);
  const perNMatch = all.match(/per\s+(?!100(?!\d))(\d+(?:[.,]\d+)?)\s*(g|ml)\b/);
  const servingGrams = servingMatch ? toNum(servingMatch[1]) : perNMatch ? toNum(perNMatch[1]) : undefined;
  const servingUnit = (servingMatch ?? perNMatch)?.[2];
  // The basis unit comes from the per-100 heading when there is one, otherwise from the serving size.
  const unit: 'g' | 'ml' = hasPer100 ? (per100Units.has('ml') ? 'ml' : 'g') : servingUnit === 'ml' ? 'ml' : 'g';

  const pick = (line: string | undefined, afterKeyword: RegExp): number | undefined => {
    if (!line) return undefined;
    const m = line.match(afterKeyword);
    const rest = m ? line.slice((m.index ?? 0) + m[0].length) : line;
    const nums = lineNumbers(rest);
    // With two columns a missing number can't be guessed from the other column.
    return twoCol ? (nums.length >= 2 ? nums[column] : undefined) : nums[0];
  };

  // Energy: unit-aware extraction, with the unit either after ("125 kcal") or before ("kJ 1674 502")
  // the numbers. "523 kJ / 125 kcal" is one value in two units, not two columns, and kJ is never
  // read as kcal. The row's value count must match the table structure, otherwise reject.
  let calories: number | undefined;
  let energyAmbiguous = false;
  const energyLine = lines.find((l) => /energy|calories|kcal|\bkj\b/.test(l) && !/from fat/.test(l) && /\d/.test(l));
  if (energyLine) {
    const vals: Record<'kcal' | 'kj', number[]> = { kcal: [], kj: [] };
    const suffix = [...energyLine.matchAll(/(\d+(?:[.,]\d+)?)\s*(kcal|kj)\b/g)];
    if (suffix.length) {
      for (const m of suffix) vals[m[2] as 'kcal' | 'kj'].push(toNum(m[1]));
    } else {
      // Unit first: its numbers run until the next unit word.
      const marks = [...energyLine.matchAll(/\b(kcal|kj)\b/g)];
      marks.forEach((m, i) => {
        const end = i + 1 < marks.length ? marks[i + 1].index : energyLine.length;
        vals[m[1] as 'kcal' | 'kj'].push(...lineNumbers(energyLine.slice((m.index ?? 0) + m[0].length, end)));
      });
      if (!marks.length) {
        // No unit printed ("Calories 230", "Energy 250"): assumed kcal, as before.
        const k = energyLine.search(/calories|energy/);
        vals.kcal = lineNumbers(k >= 0 ? energyLine.slice(k) : energyLine);
      }
    }
    const useKcal = vals.kcal.length > 0;
    const list = useKcal ? vals.kcal : vals.kj;
    if (twoCol ? list.length < 2 : list.length > 1) energyAmbiguous = true;
    else if (list.length) {
      const v = list[twoCol ? column : 0];
      calories = useKcal ? v : v / 4.184;
    }
  }

  const protein = pick(findLine(lines, /protein/), /protein/);
  const carbs = pick(findLine(lines, /carbohydrate|carbs/), /(total\s+)?carbohydrates?|carbs/);
  const fat = pick(findLine(lines, /\bfat\b/, /saturated|trans|mono|poly|from fat/), /(total\s+)?fat/);
  const fiber = pick(findLine(lines, /fib(re|er)/), /(dietary\s+)?fib(re|er)/) ?? 0;

  // Without a recognisable pair of headings, any macro row holding more than one number means a
  // second column we can't place; one lost OCR value elsewhere must not hide that.
  if (!twoCol) {
    const multi = [/protein/, /carbohydrate|carbs/, /\bfat\b/].some((re, i) => {
      const l = findLine(lines, re, i === 2 ? /saturated|trans|mono|poly|from fat/ : undefined);
      const m = l?.match(re);
      return l !== undefined && lineNumbers(l.slice((m?.index ?? 0) + (m?.[0].length ?? 0))).length >= 2;
    });
    if (multi) return null;
  }

  if (energyAmbiguous) return null;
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
    unit,
    // A serving printed in the other unit (250 g with per 100 ml) is dropped: there is no density to convert it.
    servingGrams: servingUnit === unit ? servingGrams : undefined,
  };
}
