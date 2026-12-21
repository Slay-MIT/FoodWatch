/**
 * Storage writes can fail in two very different ways: the data was NOT stored (safe to
 * try again), or it WAS stored but the call still threw (trying again would repeat it).
 * `writeConfirmed` tells them apart by reading the key back:
 *
 *   write ok                                  -> resolves (confirmed success)
 *   write threw, read-back equals `expected`  -> resolves (confirmed success)
 *   write threw, read-back differs            -> rethrows the write error (confirmed failure)
 *   write threw, read-back also threw         -> throws UncertainWriteError (unknown)
 *
 * On UncertainWriteError the caller must stop trusting its cached copy of that record
 * until `Reconciler.reconcile` has re-read storage; see below.
 */
export class UncertainWriteError extends Error {
  constructor(public readonly cause: unknown) {
    super(`Could not confirm whether the save was stored: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'UncertainWriteError';
  }
}

/**
 * A deduction's earlier attempt had an unknown result and storage now matches neither the
 * before nor the after state, so it can't be said whether it was applied. It is NOT repeated.
 */
export class UnverifiedDeductionError extends Error {
  constructor() {
    super('Pantry quantities could not be verified. Please check your pantry.');
    this.name = 'UnverifiedDeductionError';
  }
}

export async function writeConfirmed(
  write: () => Promise<void>,
  read: () => Promise<string | null>,
  expected: string,
): Promise<void> {
  try {
    await write();
  } catch (e) {
    let stored: string | null;
    try {
      stored = await read();
    } catch {
      throw new UncertainWriteError(e);
    }
    if (stored !== expected) throw e;
  }
}

export type Landed = 'landed' | 'not-landed' | 'unknown';

type Unsure = { before: string | null; after: string; opId?: string };

/**
 * Remembers, per storage key, writes whose result is unknown. While a key is unsure a
 * store must not mutate it from its cache (that cache may be stale, and writing it back
 * would erase the write that did land). `reconcile` re-reads storage; only when that
 * read succeeds is the key released, and it reports whether the original write landed.
 *
 * Nothing here is persisted: after an app restart the cache is rebuilt from storage
 * anyway, but the knowledge "this operation may have landed" is lost.
 */
export class Reconciler {
  private unsure = new Map<string, Unsure>();
  private resolved = new Map<string, Landed>();

  mark(key: string, state: Unsure) {
    this.unsure.set(key, state);
  }
  isUnsure(key: string): boolean {
    return this.unsure.has(key);
  }
  /** How an earlier uncertain operation turned out, once its key has been reconciled. */
  outcomeOf(opId: string): Landed | undefined {
    return this.resolved.get(opId);
  }
  forget(opId: string) {
    this.resolved.delete(opId);
  }

  /**
   * If `key` is unsure, re-read it. Returns the raw stored value to rebuild the cache from,
   * or `undefined` when there was nothing to reconcile. Rejects (key stays unsure) when
   * storage can't be read: unavailable storage is never treated as empty.
   */
  async reconcile(key: string, read: () => Promise<string | null>): Promise<{ raw: string | null } | undefined> {
    const u = this.unsure.get(key);
    if (!u) return undefined;
    const raw = await read();
    const landed: Landed = raw === u.after ? 'landed' : raw === u.before ? 'not-landed' : 'unknown';
    if (u.opId) this.resolved.set(u.opId, landed);
    this.unsure.delete(key);
    return { raw };
  }
}
