import { useEffect, useState } from 'react';
import { getSecureItem, setSecureItem } from '../../lib/security/secureStorage';
import { parsePantry } from '../../lib/security/validate';
import type { CatalogFood } from './foodCatalog';
import type { PantryItem } from './types';

const KEY = 'foodwatch.pantry.v1';

let cache: PantryItem[] | null = null;
const listeners = new Set<(items: PantryItem[]) => void>();

async function load(): Promise<PantryItem[]> {
  if (cache) return cache;
  const raw = await getSecureItem(KEY);
  cache = raw ? (parsePantry(raw) as PantryItem[]) : [];
  return cache;
}

async function save(items: PantryItem[]): Promise<void> {
  cache = items;
  listeners.forEach((l) => l(items));
  await setSecureItem(KEY, JSON.stringify(items));
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function getPantry(): Promise<PantryItem[]> {
  return load();
}

export async function addPantryItem(item: Omit<PantryItem, 'id'>): Promise<PantryItem> {
  const items = await load();
  // Adding something already in the pantry tops up the quantity instead of making a duplicate.
  const same = items.find(
    (p) => p.name.toLowerCase() === item.name.toLowerCase() && p.unit === item.unit,
  );
  if (same) {
    const merged = { ...same, quantity: same.quantity + item.quantity, expiresOn: item.expiresOn ?? same.expiresOn };
    await save(items.map((p) => (p.id === same.id ? merged : p)));
    return merged;
  }
  const created = { ...item, id: newId() };
  await save([...items, created]);
  return created;
}

export async function updatePantryItem(id: string, patch: Partial<Omit<PantryItem, 'id'>>): Promise<void> {
  const items = await load();
  await save(items.map((p) => (p.id === id ? { ...p, ...patch } : p)));
}

export async function removePantryItem(id: string): Promise<void> {
  const items = await load();
  await save(items.filter((p) => p.id !== id));
}

/** Take what a meal used out of the pantry. Items that run out are removed. */
export async function consumeFromPantry(used: { itemId: string; grams: number }[]): Promise<void> {
  const items = await load();
  const next = items
    .map((p) => {
      const u = used.find((x) => x.itemId === p.id);
      if (!u) return p;
      const perUnit = p.unit === 'pcs' ? p.gramsPerPiece ?? 100 : 1;
      const left = p.quantity - u.grams / perUnit;
      return { ...p, quantity: p.unit === 'pcs' ? Math.round(left * 4) / 4 : Math.round(left) };
    })
    .filter((p) => p.quantity > 0.01);
  await save(next);
}

export function itemFromCatalog(food: CatalogFood, quantity: number, expiresOn?: string): Omit<PantryItem, 'id'> {
  return {
    name: food.name,
    quantity,
    unit: food.defaultUnit,
    gramsPerPiece: food.gramsPerPiece,
    per100g: food.per100g,
    tags: food.tags,
    expiresOn,
    catalogId: food.id,
  };
}

/** Live pantry list for screens. */
export function usePantry(): { items: PantryItem[]; loading: boolean } {
  const [items, setItems] = useState<PantryItem[]>(cache ?? []);
  const [loading, setLoading] = useState(cache === null);
  useEffect(() => {
    let alive = true;
    load().then((i) => {
      if (alive) {
        setItems(i);
        setLoading(false);
      }
    });
    listeners.add(setItems);
    return () => {
      alive = false;
      listeners.delete(setItems);
    };
  }, []);
  return { items, loading };
}
