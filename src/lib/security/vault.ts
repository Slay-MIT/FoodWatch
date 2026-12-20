import { AESEncryptionKey, AESKeySize, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { utf8Decode, utf8Encode } from './utf8';

/**
 * Encryption for data the app keeps on the phone.
 *
 * A random AES-256 key is created on first use and kept in the iOS keychain,
 * readable only while the phone is unlocked and never synced or restored to
 * another device. Values are sealed with AES-GCM, which also detects tampering:
 * a modified value fails to decrypt instead of loading wrong data.
 */
const KEY_NAME = 'foodwatch.vault.key.v1';
const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Marks a stored value as encrypted, so older plain values can be migrated. */
export const SEALED_PREFIX = 'fw1:';

/**
 * The keychain couldn't be used right now (e.g. the phone is locked). Different from
 * a value that doesn't decrypt: nothing is wrong with the data, so callers must not
 * treat it as empty and overwrite it.
 */
export class VaultUnavailableError extends Error {
  constructor(cause: unknown) {
    super('Secure storage is not available right now.');
    this.cause = cause;
  }
}

let keyPromise: Promise<AESEncryptionKey> | null = null;

function getKey(): Promise<AESEncryptionKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      try {
        const stored = await SecureStore.getItemAsync(KEY_NAME, KEYCHAIN);
        if (stored) return AESEncryptionKey.import(stored, 'base64');
        const key = await AESEncryptionKey.generate(AESKeySize.AES256);
        await SecureStore.setItemAsync(KEY_NAME, await key.encoded('base64'), KEYCHAIN);
        return key;
      } catch (e) {
        throw new VaultUnavailableError(e);
      }
    })();
    keyPromise.catch(() => {
      keyPromise = null; // e.g. keychain locked; try again next time
    });
  }
  return keyPromise;
}

/** `context` is bound to the ciphertext, so a value copied to another storage key won't decrypt. */
export async function seal(plain: string, context: string): Promise<string> {
  const key = await getKey();
  const sealed = await aesEncryptAsync(utf8Encode(plain), key, { additionalData: utf8Encode(context) });
  return SEALED_PREFIX + (await sealed.combined('base64'));
}

export async function open(stored: string, context: string): Promise<string> {
  if (!stored.startsWith(SEALED_PREFIX)) throw new Error('Value is not sealed');
  const key = await getKey();
  const sealed = AESSealedData.fromCombined(stored.slice(SEALED_PREFIX.length));
  const bytes = await aesDecryptAsync(sealed, key, { additionalData: utf8Encode(context) });
  return utf8Decode(bytes);
}
