import AsyncStorage from '@react-native-async-storage/async-storage';
import { open, seal, SEALED_PREFIX } from './vault';

/**
 * Drop-in replacement for AsyncStorage get/set that encrypts values at rest.
 * Values written by older versions of the app (plain JSON) are read once and
 * re-saved encrypted.
 */
export async function getSecureItem(key: string): Promise<string | null> {
  const raw = await AsyncStorage.getItem(key);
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

export async function setSecureItem(key: string, value: string): Promise<void> {
  await AsyncStorage.setItem(key, await seal(value, key));
}

export async function removeSecureItem(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}
