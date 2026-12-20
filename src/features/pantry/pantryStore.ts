import { useEffect, useState } from 'react';
import { serialQueue } from '../../lib/serialQueue';
import { backupSecureItem, getSecureItem, setSecureItem } from '../../lib/security/secureStorage';
import { listLosesItems, parsePantry } from '../../lib/security/validate';
import type { CatalogFood } from './foodCatalog';
import type { PantryItem } from './types';

const KEY = 'foodwatch.pantry.v1';

let cache: PantryItem[] | null = null;
const listeners = new Set<(items: PantryItem[]) => void>();

let loading: Promise<PantryItem[]> | null = null;

function load(): Promise<PantryItem[]> {
  if (cache) return Promise.resolve(cache);
  if (!loading) {
    loading = (async () => {
      const raw = await getSecureItem(KEY);
      const items = raw ? (parsePantry(raw) as PantryItem[]) : [];
      // Keep the stored original before a save can replace it with fewer items.
      if (raw && listLosesItems(raw, items.length)) await backupSecureItem(KEY).catch(() => {});
      cache = items;
      return items;
    })().finally(() => {
      loading = null;
    });
  }
  return loading;
}

/*
 * Changes run one at a time, each on the latest list, and the list on screen changes
 * only after the encrypted write succeeds. Two quick changes can't undo each other.
 */
const serial = serialQueue();

function mutate<T>(change: (items: PantryItem[]) => { next: PantryItem[]; result: T }): Promise<T> {
  const task = async () => {
    const { next, result } = change(await load());
    await setSecureItem(KEY, JSON.stringify(next));
    cache = next;
    listeners.forEach((l) => l(next));
    return result;
  };
  return serial(KEY, task);
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function getPantry(): Promise<PantryItem[]> {
  return load();
}

export function addPantryItem(item: Omit<PantryItem, 'id'>): Promise<PantryItem> {
  return mutate((items) => {
    // Adding something already in the pantry tops up the quantity instead of making a duplicate.
    const same = items.find((p) => p.name.toLowerCase() === item.name.toLowerCase() && p.unit === item.unit);
    if (same) {
      const merged = { ...same, quantity: same.quantity + item.quantity, expiresOn: item.expiresOn ?? same.expiresOn };
      return { next: items.map((p) => (p.id === same.id ? merged : p)), result: merged };
    }
    const created = { ...item, id: newId() };
    return { next: [...items, created], result: created };
  });
}

export function updatePantryItem(id: string, patch: Partial<Omit<PantryItem, 'id'>>): Promise<void> {
  return mutate((items) => ({ next: items.map((p) => (p.id === id ? { ...p, ...patch } : p)), result: undefined }));
}

export function removePantryItem(id: string): Promise<void> {
  return mutate((items) => ({ next: items.filter((p) => p.id !== id), result: undefined }));
}

/** Take what a meal used out of the pantry. Items that run out are removed. */
export function consumeFromPantry(used: { itemId: string; grams: number }[]): Promise<void> {
  return mutate((items) => {
    const next = items
      .map((p) => {
        const u = used.find((x) => x.itemId === p.id);
        if (!u) return p;
        const perUnit = p.unit === 'pcs' ? p.gramsPerPiece ?? 100 : 1;
        const left = p.quantity - u.grams / perUnit;
        return { ...p, quantity: p.unit === 'pcs' ? Math.round(left * 4) / 4 : Math.round(left) };
      })
      .filter((p) => p.quantity > 0.01);
    return { next, result: undefined };
  });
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
    load().then(
      (i) => {
        if (alive) {
          setItems(i);
          setLoading(false);
        }
      },
      () => alive && setLoading(false), // storage locked: show what we have; opening again retries
    );
    listeners.add(setItems);
    return () => {
      alive = false;
      listeners.delete(setItems);
    };
  }, []);
  return { items, loading };
}
