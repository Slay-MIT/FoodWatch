import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { DEFAULT_GOALS, type Goals } from '../types/log';
import { getSecureItem, setSecureItem } from './security/secureStorage';
import { isPlausibleApiKey, parseGoals } from './security/validate';

const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const ANTHROPIC_KEY = 'anthropic_api_key';
const USDA_KEY = 'usda_api_key';
const GOALS_KEY = 'foodwatch.goals.v1';

type SettingsState = {
  loaded: boolean;
  anthropicKey: string;
  usdaKey: string;
  goals: Goals;
};

let state: SettingsState = { loaded: false, anthropicKey: '', usdaKey: '', goals: DEFAULT_GOALS };
const listeners = new Set<() => void>();

function set(next: Partial<SettingsState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

let loading: Promise<void> | null = null;
export function loadSettings(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      const [anthropicKey, usdaKey, goalsJson] = await Promise.all([
        SecureStore.getItemAsync(ANTHROPIC_KEY, KEYCHAIN),
        SecureStore.getItemAsync(USDA_KEY, KEYCHAIN),
        getSecureItem(GOALS_KEY),
      ]);
      const goals = goalsJson ? parseGoals(goalsJson, DEFAULT_GOALS) : DEFAULT_GOALS;
      set({ loaded: true, anthropicKey: anthropicKey ?? '', usdaKey: usdaKey ?? '', goals });
    })();
  }
  return loading;
}

export class InvalidKeyError extends Error {
  constructor() {
    super('That key has unexpected characters. Paste just the key, with no spaces or quotes.');
  }
}

export function getSettings(): SettingsState {
  return state;
}

export async function saveAnthropicKey(key: string) {
  const v = key.trim();
  if (!isPlausibleApiKey(v)) throw new InvalidKeyError();
  if (v) await SecureStore.setItemAsync(ANTHROPIC_KEY, v, KEYCHAIN);
  else await SecureStore.deleteItemAsync(ANTHROPIC_KEY, KEYCHAIN);
  set({ anthropicKey: v });
}

export async function saveUsdaKey(key: string) {
  const v = key.trim();
  if (!isPlausibleApiKey(v)) throw new InvalidKeyError();
  if (v) await SecureStore.setItemAsync(USDA_KEY, v, KEYCHAIN);
  else await SecureStore.deleteItemAsync(USDA_KEY, KEYCHAIN);
  set({ usdaKey: v });
}

export async function saveGoals(goals: Goals) {
  await setSecureItem(GOALS_KEY, JSON.stringify(goals));
  set({ goals });
}

export function useSettings(): SettingsState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
