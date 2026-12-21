import AsyncStorage from '@react-native-async-storage/async-storage';
import { open, seal, SEALED_PREFIX, VaultUnavailableError } from './vault';

/**
 * Drop-in replacement for AsyncStorage get/set that encrypts values at rest.
 * Values written by older versions of the app (plain JSON) are read once and
 * re-saved encrypted.
 */
async function decode(key: string, raw: string | null): Promise<string | null> {
  if (raw == null) return null;
  if (!raw.startsWith(SEALED_PREFIX)) {
    await setSecureItem(key, raw); // migrate legacy plain value
    return raw;
  }
  try {
    return await open(raw, key);
  } catch (e) {
    // Keychain locked or busy: the data is fine, so fail the read instead of
    // returning "nothing", which the next save would write over.
    if (e instanceof VaultUnavailableError) throw e;
    // Tampered, or the keychain key is gone (e.g. restored onto a new phone, or the
    // app signed by another Apple ID). Keep the original so it can still be recovered
    // if the key comes back, then carry on as if it were empty.
    console.warn(`Could not decrypt ${key}; kept a backup and ignoring it.`);
    await backupRaw(key, raw).catch(() => {});
    return null;
  }
}

/** Where an unreadable or damaged value is kept before anything can overwrite it. */
export const BACKUP_PREFIX = 'foodwatch.backup.';

/** Keeps the first copy only, so a later bad value can't replace a good backup. */
async function backupRaw(key: string, raw: string): Promise<void> {
  const backupKey = BACKUP_PREFIX + key;
  if ((await AsyncStorage.getItem(backupKey)) == null) await AsyncStorage.setItem(backupKey, raw);
}

/**
 * Copies a stored value, exactly as it is on disk (still encrypted), to its backup key.
 * Call it before saving over a value that didn't parse cleanly.
 */
export async function backupSecureItem(key: string): Promise<void> {
  const raw = await AsyncStorage.getItem(key);
  if (raw != null) await backupRaw(key, raw);
}

export async function getSecureItem(key: string): Promise<string | null> {
  return decode(key, await AsyncStorage.getItem(key));
}

/**
 * Many keys in one storage read (one trip to native code instead of one per key),
 * e.g. every day of a calendar month. Same order as `keys`.
 */
export async function getSecureItems(keys: string[]): Promise<(string | null)[]> {
  if (!keys.length) return [];
  const pairs = await AsyncStorage.multiGet(keys);
  const raw = new Map(pairs);
  return Promise.all(keys.map((k) => decode(k, raw.get(k) ?? null)));
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  await AsyncStorage.setItem(key, await seal(value, key));
}

export async function removeSecureItem(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}
