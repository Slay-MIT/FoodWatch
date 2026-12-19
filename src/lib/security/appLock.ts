import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

/**
 * App lock with Face ID (or the phone passcode as a fallback).
 * The on/off choice is kept in the keychain, not in plain app storage.
 */
const ENABLED_KEY = 'foodwatch.lock.enabled';
const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
/** Lock again after the app has been in the background this long. */
export const RELOCK_AFTER_MS = 30_000;

type LockState = { ready: boolean; enabled: boolean; locked: boolean };
let state: LockState = { ready: false, enabled: false, locked: true };
const listeners = new Set<() => void>();
function set(next: Partial<LockState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export async function initAppLock() {
  const enabled = (await SecureStore.getItemAsync(ENABLED_KEY, KEYCHAIN)) === '1';
  set({ ready: true, enabled, locked: enabled });
}

export async function canUseBiometrics(): Promise<boolean> {
  const [hw, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
  return hw && enrolled;
}

let authenticating: Promise<boolean> | null = null;
/** Ask for Face ID; falls back to the phone passcode. Returns true when unlocked. */
export function unlock(reason = 'Unlock FoodWatch'): Promise<boolean> {
  if (!authenticating) {
    authenticating = (async () => {
      try {
        const res = await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: 'Cancel' });
        if (res.success) set({ locked: false });
        return res.success;
      } finally {
        authenticating = null;
      }
    })();
  }
  return authenticating;
}

export function lockNow() {
  if (state.enabled) set({ locked: true });
}

/** Turning the lock on or off needs Face ID first, so someone holding an unlocked phone can't switch it off. */
export async function setAppLockEnabled(enabled: boolean): Promise<boolean> {
  if (!(await canUseBiometrics())) {
    // Passcode-only phones still work: authenticateAsync falls back to the passcode.
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level === LocalAuthentication.SecurityLevel.NONE) return false;
  }
  const ok = (await LocalAuthentication.authenticateAsync({ promptMessage: enabled ? 'Turn on app lock' : 'Turn off app lock' })).success;
  if (!ok) return false;
  if (enabled) await SecureStore.setItemAsync(ENABLED_KEY, '1', KEYCHAIN);
  else await SecureStore.deleteItemAsync(ENABLED_KEY, KEYCHAIN);
  set({ enabled, locked: false });
  return true;
}

export function useAppLock(): LockState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
