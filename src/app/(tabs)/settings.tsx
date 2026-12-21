import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../components/theme';
import { Button, Card, ScreenHeader, SectionHeader, Switch } from '../../ui';
import { onDeviceAvailable } from '../../lib/ml/runner';
import { KATORI_CREDIT } from '../../lib/ml/servings';
import { setAppLockEnabled, useAppLock } from '../../lib/security/appLock';
import { resetOnboarding, saveGoals, saveUsdaKey, useSettings } from '../../lib/settings';
import { DEFAULT_GOALS, type Goals } from '../../types/log';
import { describeError } from '../../lib/errors';

const GOAL_FIELDS: { key: keyof Goals; label: string; unit: string }[] = [
  { key: 'calories', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fiber', label: 'Fiber', unit: 'g' },
  { key: 'sugar', label: 'Sugar (max)', unit: 'g' },
  { key: 'sodium', label: 'Sodium (max)', unit: 'mg' },
];

export default function SettingsScreen() {
  const t = useTheme();
  const s = useSettings();
  const [usdaKey, setUsdaKey] = useState('');
  const [goals, setGoals] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!s.loaded) return;
    setUsdaKey(s.usdaKey);
  }, [s.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the goal fields in step with saved goals (e.g. after redoing setup).
  useEffect(() => {
    if (s.loaded) setGoals(toText(s.goals));
  }, [s.loaded, s.goals]);

  const [keysSaved, flashKeys] = useFlash();
  const [goalsSaved, flashGoals] = useFlash();

  const saveKeys = async () => {
    try {
      await saveUsdaKey(usdaKey);
    } catch (e) {
      Alert.alert('Not saved', e instanceof Error ? e.message : 'Could not save the keys.');
      return;
    }
    flashKeys();
  };

  const saveGoalValues = async () => {
    const next = { ...DEFAULT_GOALS };
    for (const f of GOAL_FIELDS) {
      const v = parseFloat(goals[f.key] ?? '');
      next[f.key] = v > 0 ? v : s.goals[f.key];
    }
    try {
      await saveGoals(next);
    } catch (e) {
      Alert.alert('Goals not saved', describeError(e));
      return;
    }
    setGoals(toText(next));
    flashGoals();
  };

  // Re-runs the first-launch setup (body stats, activity, goal) to suggest new goals.
  // Your food log, pantry and keys are kept.
  const redoSetup = () =>
    Alert.alert('Redo setup?', 'You will go through the first-launch questions again to get new suggested goals. Your food log and pantry are kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Redo setup', onPress: () => void resetOnboarding() },
    ]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader title="Settings" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <SecuritySection />

        <Section title="Food recognition">
          <Text style={{ color: t.muted }}>
            {onDeviceAvailable()
              ? 'Meal photos are recognized by models built into FoodWatch. Free, works offline, and photos never leave this phone.'
              : 'This build has no built-in food models (for example Expo Go). Install the iPhone app to recognize meal photos.'}
          </Text>
          <Text style={{ color: t.muted, marginTop: 6 }}>
            Nutrition values come from the USDA FoodData Central database. It works without a key at a low rate limit; a free key raises it.
          </Text>
          <Field label="USDA API key (optional)" value={usdaKey} onChange={setUsdaKey} secret placeholder="DEMO_KEY" />
          <Link label="Get a free USDA key" url="https://fdc.nal.usda.gov/api-key-signup" />
          <Button title={keysSaved ? 'Saved' : 'Save key'} icon={keysSaved ? 'checkmark' : undefined} onPress={saveKeys} style={styles.save} />
        </Section>

        <Section title="Daily goals">
          {GOAL_FIELDS.map((f) => (
            <View key={f.key} style={styles.goalRow}>
              <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>{f.label}</Text>
              <TextInput
                value={goals[f.key] ?? ''}
                onChangeText={(v) => setGoals({ ...goals, [f.key]: v })}
                keyboardType="number-pad"
                accessibilityLabel={`${f.label} goal`}
                style={[styles.goalInput, { color: t.text, borderColor: t.border, backgroundColor: t.bg }]}
              />
              <Text style={{ color: t.muted, width: 32 }}>{f.unit}</Text>
            </View>
          ))}
          <Button title={goalsSaved ? 'Saved' : 'Save goals'} icon={goalsSaved ? 'checkmark' : undefined} onPress={saveGoalValues} style={styles.save} />
          <Button title="Work out my goals again" icon="refresh-outline" variant="secondary" onPress={redoSetup} />
        </Section>

        <Section title="About & credits">
          <Text style={{ color: t.muted }}>
            Nutrition per 100 g: USDA FoodData Central (public domain). Packaged foods: Open Food Facts (ODbL).
          </Text>
          <Text style={{ color: t.muted }}>{KATORI_CREDIT}</Text>
          <Link label="Katori Indian Food Dataset" url="https://getkatori.com/data" />
          <Text style={{ color: t.muted }}>
            Other dishes&apos; standard servings are typical single portions, not measurements: pick Small, Medium or Large, or type the grams.
          </Text>
        </Section>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SecuritySection() {
  const t = useTheme();
  const lock = useAppLock();
  const toggle = async (on: boolean) => {
    let ok: boolean;
    try {
      ok = await setAppLockEnabled(on);
    } catch (e) {
      Alert.alert(on ? 'App lock not turned on' : 'App lock not turned off', describeError(e));
      return;
    }
    if (!ok && on) Alert.alert('App lock not turned on', 'Set up Face ID or a passcode in iPhone Settings, then try again.');
  };
  return (
    <Section title="Privacy & security">
      <View style={styles.goalRow}>
        <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>Lock with Face ID</Text>
        <Switch value={lock.enabled} onValueChange={(v) => void toggle(v)} accessibilityLabel="Lock with Face ID" />
      </View>
      <Text style={{ color: t.muted }}>
        Asks for Face ID (or your passcode) when FoodWatch opens and after 30 seconds away. Your food log and goals are always stored
        encrypted on this phone, and the app only talks to USDA and Open Food Facts, over HTTPS.
      </Text>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View>
      <SectionHeader title={title} />
      <Card style={{ gap: 10 }}>{children}</Card>
    </View>
  );
}

const toText = (g: Goals) => Object.fromEntries(GOAL_FIELDS.map((f) => [f.key, String(Math.round(g[f.key]))]));

/** A short "Saved" on the button instead of an alert to dismiss. */
function useFlash(): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const flash = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setOn(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), 1600);
  };
  return [on, flash];
}

function Field(props: { label: string; value: string; onChange: (s: string) => void; secret?: boolean; placeholder?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.text, fontWeight: '600' }}>{props.label}</Text>
      <TextInput
        value={props.value}
        onChangeText={props.onChange}
        secureTextEntry={props.secret}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={props.placeholder}
        placeholderTextColor={t.faint}
        style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.bg }]}
      />
    </View>
  );
}

function Link({ label, url }: { label: string; url: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={() => Linking.openURL(url)}>
      <Text style={{ color: t.accent }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  input: { borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, fontSize: 16 },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  goalInput: { width: 90, borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, textAlign: 'right', fontSize: 16 },
  save: { marginTop: 4 },
});
