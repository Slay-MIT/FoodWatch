import type { PantryItem } from './types';

/** Pantry list after taking `used` out. Pure: one call computes every ingredient, so it is all-or-nothing. */
export function applyConsumption(items: PantryItem[], used: { itemId: string; grams: number }[]): PantryItem[] {
  return items
    .map((p) => {
      const u = used.find((x) => x.itemId === p.id);
      if (!u) return p;
      const perUnit = p.unit === 'pcs' ? p.gramsPerPiece ?? 100 : 1;
      const left = p.quantity - u.grams / perUnit;
      return { ...p, quantity: p.unit === 'pcs' ? Math.round(left * 4) / 4 : Math.round(left) };
    })
    .filter((p) => p.quantity > 0.01);
}
