/**
 * Run a storage write whose failure may be ambiguous (the data landed, then the call threw).
 * On failure, read the stored value back: if it is exactly what we meant to write, the write
 * succeeded and we carry on; otherwise (or if the read-back also fails) the original error
 * is raised, and callers keep their in-memory state unchanged so a retry starts from the
 * last confirmed state instead of repeating a change that may already be stored.
 */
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
      throw e;
    }
    if (stored !== expected) throw e;
  }
}
