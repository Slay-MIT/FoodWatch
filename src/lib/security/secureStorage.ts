import AsyncStorage from '@react-native-async-storage/async-storage';
import { open, seal, SEALED_PREFIX } from './vault';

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
    // Tampered, or the keychain key is gone (e.g. restored onto a new phone).
    console.warn(`Could not decrypt ${key}; ignoring it.`);
    return null;
  }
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
