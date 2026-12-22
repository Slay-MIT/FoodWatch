import type { LookupOutcome } from '../pantry/openFoodFacts';
import { quantityKind, type MyFood } from './convert';

/**
 * Barcode lookup shared by every scanner entry (camera or typed digits): a saved food wins, so a
 * corrected or hand-entered package is found offline; otherwise ask the online database.
 * Storage and network are passed in so the rule can be tested without either.
 */
export async function lookupSavedFirst(
  code: string,
  deps: { findMine: (code: string) => Promise<MyFood | undefined>; remote: (code: string) => Promise<LookupOutcome> },
): Promise<LookupOutcome> {
  // Locked or unreadable storage must not hide the online answer.
  const mine = await deps.findMine(code).catch(() => undefined);
  if (mine) {
    const { calories, protein, carbs, fat, fiber } = mine.per100g;
    return {
      kind: 'found',
      food: { id: mine.id, barcode: code, name: mine.name, defaultUnit: mine.basis === 'per100ml' ? 'ml' : 'g', gramsPerPiece: mine.servingGrams, servingMl: mine.servingMl, packageGrams: mine.packageGrams, packageMl: mine.packageMl, servingOnly: quantityKind(mine) === 'serving-unknown' || undefined, per100g: { calories, protein, carbs, fat, fiber }, tags: [] },
    };
  }
  return deps.remote(code);
}
