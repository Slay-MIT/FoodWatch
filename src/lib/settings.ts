import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import type { Profile } from '../features/onboarding/goals';
import { DEFAULT_GOALS, type Goals } from '../types/log';
import { getSecureItem, setSecureItem } from './security/secureStorage';
import { parseGoals, ProfileSchema } from './security/validate';

const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/**
 * Keychain entries of removed options, deleted on load so no old key is left behind:
 * the Claude API key, and the USDA key (the USDA food table is built into the app now).
 */
const LEGACY_KEYS = ['anthropic_api_key', 'usda_api_key'];
const GOALS_KEY = 'foodwatch.goals.v1';
const ONBOARDED_KEY = 'foodwatch.onboarded.v1';
const PROFILE_KEY = 'foodwatch.profile.v1';

type SettingsState = {
  loaded: boolean;
  goals: Goals;
  /** True once first-launch setup is finished (or skipped). */
  onboarded: boolean;
  /** Body stats from onboarding, used to suggest goals. */
  profile: Profile | null;
};

let state: SettingsState = { loaded: false, goals: DEFAULT_GOALS, onboarded: false, profile: null };
const listeners = new Set<() => void>();

function set(next: Partial<SettingsState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

let loading: Promise<void> | null = null;
export function loadSettings(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      const [goalsJson, onboardedFlag, profileJson] = await Promise.all([
        getSecureItem(GOALS_KEY).catch(() => null),
        AsyncStorage.getItem(ONBOARDED_KEY).catch(() => null),
        getSecureItem(PROFILE_KEY).catch(() => null),
      ]);
      const goals = goalsJson ? parseGoals(goalsJson, DEFAULT_GOALS) : DEFAULT_GOALS;
      let profile: Profile | null = null;
      if (profileJson) {
        try {
          profile = parseProfile(JSON.parse(profileJson));
        } catch {}
      }
      // Anyone who saved goals before onboarding existed counts as onboarded.
      const onboarded = onboardedFlag === '1' || !!goalsJson;
      set({ loaded: true, goals, onboarded, profile });
      for (const k of LEGACY_KEYS) SecureStore.deleteItemAsync(k, KEYCHAIN).catch(() => {});
    })();
  }
  return loading;
}

/** Body stats are checked for sane ranges; anything off is treated as missing. */
function parseProfile(p: unknown): Profile | null {
  const r = ProfileSchema.safeParse(p);
  return r.success ? (r.data as Profile) : null;
}

export function getSettings(): SettingsState {
  return state;
}

export async function saveGoals(goals: Goals) {
  await setSecureItem(GOALS_KEY, JSON.stringify(goals));
  set({ goals });
}

export async function saveProfile(profile: Profile) {
  await setSecureItem(PROFILE_KEY, JSON.stringify(profile));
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
