import { useEffect, useState } from 'react';
import { serialQueue } from '../../lib/serialQueue';
import { backupSecureItem, getSecureItem, setSecureItem } from '../../lib/security/secureStorage';
import { listLosesItems, parsePantry } from '../../lib/security/validate';
import { Reconciler, UncertainWriteError, UnverifiedDeductionError, writeConfirmed } from '../../lib/ambiguousWrite';
import { applyConsumption } from './consume';
import type { CatalogFood } from './foodCatalog';
import type { PantryItem } from './types';

const KEY = 'foodwatch.pantry.v1';

let cache: PantryItem[] | null = null;
/** The exact stored text the cache was built from or last written as (null: nothing stored). */
let cacheRaw: string | null = null;
const uncertain = new Reconciler();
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
      cacheRaw = raw;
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

/**
 * `opId` names an operation that must not be applied twice (e.g. a meal's deduction). If
 * a write for it was left uncertain, the next change first re-reads storage and, when the
 * original landed it is skipped (success); if it can't be told whether it landed, it is skipped
 * and UnverifiedDeductionError is thrown.
 */
function mutate<T>(
  change: (items: PantryItem[]) => { next: PantryItem[]; result: T },
  opId?: string,
): Promise<T> {
  const task = async () => {
    // An unconfirmed write may have landed: rebuild from storage before changing anything.
    const rec = await uncertain.reconcile(KEY, () => getSecureItem(KEY));
    if (rec) {
      cache = rec.raw ? (parsePantry(rec.raw) as PantryItem[]) : [];
      cacheRaw = rec.raw;
      listeners.forEach((l) => l(cache!));
    }
    const items = await load();
    const { next, result } = change(items);
    const prior = opId ? uncertain.outcomeOf(opId) : undefined;
    if (prior === 'landed') return result; // already applied: report success, never repeat
    if (prior === 'unknown') throw new UnverifiedDeductionError(); // can't tell: never repeat, never claim success
    const json = JSON.stringify(next);
    try {
      await writeConfirmed(() => setSecureItem(KEY, json), () => getSecureItem(KEY), json);
    } catch (e) {
      if (e instanceof UncertainWriteError) uncertain.mark(KEY, { before: cacheRaw, after: json, opId });
      throw e;
    }
    if (opId) uncertain.forget(opId);
    cache = next;
    cacheRaw = json;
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

/** Take what a meal used out of the pantry. Items that run out are removed. One write covers every ingredient. */
export function consumeFromPantry(used: { itemId: string; grams: number }[], opId?: string): Promise<void> {
  return mutate((items) => ({ next: applyConsumption(items, used), result: undefined }), opId);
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
