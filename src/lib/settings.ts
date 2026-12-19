import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import type { Profile } from '../features/onboarding/goals';
import { DEFAULT_GOALS, type Goals } from '../types/log';

const ANTHROPIC_KEY = 'anthropic_api_key';
const USDA_KEY = 'usda_api_key';
const GOALS_KEY = 'foodwatch.goals.v1';
const ONBOARDED_KEY = 'foodwatch.onboarded.v1';
const PROFILE_KEY = 'foodwatch.profile.v1';

type SettingsState = {
  loaded: boolean;
  anthropicKey: string;
  usdaKey: string;
  goals: Goals;
  /** True once first-launch setup is finished (or skipped). */
  onboarded: boolean;
  /** Body stats from onboarding, used to suggest goals. */
  profile: Profile | null;
};

let state: SettingsState = { loaded: false, anthropicKey: '', usdaKey: '', goals: DEFAULT_GOALS, onboarded: false, profile: null };
const listeners = new Set<() => void>();

function set(next: Partial<SettingsState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

let loading: Promise<void> | null = null;
export function loadSettings(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      const [anthropicKey, usdaKey, goalsJson, onboardedFlag, profileJson] = await Promise.all([
        SecureStore.getItemAsync(ANTHROPIC_KEY).catch(() => null),
        SecureStore.getItemAsync(USDA_KEY).catch(() => null),
        AsyncStorage.getItem(GOALS_KEY),
        AsyncStorage.getItem(ONBOARDED_KEY),
        AsyncStorage.getItem(PROFILE_KEY),
      ]);
      let goals = DEFAULT_GOALS;
      if (goalsJson) {
        try {
          goals = { ...DEFAULT_GOALS, ...JSON.parse(goalsJson) };
        } catch {}
      }
      let profile: Profile | null = null;
      if (profileJson) {
        try {
          profile = JSON.parse(profileJson);
        } catch {}
      }
      // Anyone who saved goals before onboarding existed counts as onboarded.
      const onboarded = onboardedFlag === '1' || !!goalsJson;
      set({ loaded: true, anthropicKey: anthropicKey ?? '', usdaKey: usdaKey ?? '', goals, onboarded, profile });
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

export async function saveProfile(profile: Profile) {
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  set({ profile });
}

export async function completeOnboarding() {
  await AsyncStorage.setItem(ONBOARDED_KEY, '1');
  set({ onboarded: true });
}

/** Shows the first-launch setup again (Settings > Redo setup). */
export async function resetOnboarding() {
  await AsyncStorage.removeItem(ONBOARDED_KEY);
  set({ onboarded: false });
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
