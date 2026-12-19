import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { DEFAULT_GOALS, type Goals } from '../types/log';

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
        SecureStore.getItemAsync(ANTHROPIC_KEY),
        SecureStore.getItemAsync(USDA_KEY),
        AsyncStorage.getItem(GOALS_KEY),
      ]);
      let goals = DEFAULT_GOALS;
      if (goalsJson) {
        try {
          goals = { ...DEFAULT_GOALS, ...JSON.parse(goalsJson) };
        } catch {}
      }
      set({ loaded: true, anthropicKey: anthropicKey ?? '', usdaKey: usdaKey ?? '', goals });
    })();
  }
  return loading;
}

export function getSettings(): SettingsState {
  return state;
}

export async function saveAnthropicKey(key: string) {
  const v = key.trim();
  if (v) await SecureStore.setItemAsync(ANTHROPIC_KEY, v);
  else await SecureStore.deleteItemAsync(ANTHROPIC_KEY);
  set({ anthropicKey: v });
}

export async function saveUsdaKey(key: string) {
  const v = key.trim();
  if (v) await SecureStore.setItemAsync(USDA_KEY, v);
  else await SecureStore.deleteItemAsync(USDA_KEY);
  set({ usdaKey: v });
}

export async function saveGoals(goals: Goals) {
  await AsyncStorage.setItem(GOALS_KEY, JSON.stringify(goals));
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
