import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../components/theme';
import { ScreenHeader } from '../../ui';
import { ScannerSettings } from '../../features/scanner';
import { setAppLockEnabled, useAppLock } from '../../lib/security/appLock';
import { saveAnthropicKey, saveGoals, saveUsdaKey, useSettings } from '../../lib/settings';
import { DEFAULT_GOALS, type Goals } from '../../types/log';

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
  const [anthropicKey, setAnthropicKey] = useState('');
  const [usdaKey, setUsdaKey] = useState('');
  const [goals, setGoals] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!s.loaded) return;
    setAnthropicKey(s.anthropicKey);
    setUsdaKey(s.usdaKey);
    setGoals(Object.fromEntries(GOAL_FIELDS.map((f) => [f.key, String(s.goals[f.key])])));
  }, [s.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveKeys = async () => {
    try {
      await saveAnthropicKey(anthropicKey);
      await saveUsdaKey(usdaKey);
    } catch (e) {
      Alert.alert('Not saved', e instanceof Error ? e.message : 'Could not save the keys.');
      return;
    }
    Alert.alert('Saved', 'Your keys are stored in the iPhone keychain.');
  };

  const saveGoalValues = async () => {
    const next = { ...DEFAULT_GOALS };
    for (const f of GOAL_FIELDS) {
      const v = parseFloat(goals[f.key] ?? '');
      next[f.key] = v > 0 ? v : s.goals[f.key];
    }
    await saveGoals(next);
    Alert.alert('Saved', 'Daily goals updated.');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader title="Settings" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <SecuritySection />

        <Section title="Food scanner">
          <ScannerSettings />
        </Section>

        <Section title="AI food recognition">
          <Text style={{ color: t.muted }}>
            FoodWatch sends each meal photo to Claude to recognize the food. Paste an API key from the Anthropic Console. It stays on this
            phone, in the keychain.
          </Text>
          <Field label="Anthropic API key" value={anthropicKey} onChange={setAnthropicKey} secret placeholder="sk-ant-…" />
          <Link label="Get a key at console.anthropic.com" url="https://console.anthropic.com/settings/keys" />
          <Text style={{ color: t.muted, marginTop: 6 }}>
            Nutrition values come from the USDA FoodData Central database. It works without a key at a low rate limit; a free key raises it.
          </Text>
          <Field label="USDA API key (optional)" value={usdaKey} onChange={setUsdaKey} secret placeholder="DEMO_KEY" />
          <Link label="Get a free USDA key" url="https://fdc.nal.usda.gov/api-key-signup" />
          <PrimaryButton label="Save keys" onPress={saveKeys} />
        </Section>

        <Section title="Daily goals">
          {GOAL_FIELDS.map((f) => (
            <View key={f.key} style={styles.goalRow}>
              <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>{f.label}</Text>
              <TextInput
                value={goals[f.key] ?? ''}
                onChangeText={(v) => setGoals({ ...goals, [f.key]: v })}
                keyboardType="number-pad"
                style={[styles.goalInput, { color: t.text, borderColor: t.border }]}
              />
              <Text style={{ color: t.muted, width: 32 }}>{f.unit}</Text>
            </View>
          ))}
          <PrimaryButton label="Save goals" onPress={saveGoalValues} />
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
    const ok = await setAppLockEnabled(on);
    if (!ok && on) Alert.alert('App lock not turned on', 'Set up Face ID or a passcode in iPhone Settings, then try again.');
  };
  return (
    <Section title="Privacy & security">
      <View style={styles.goalRow}>
        <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>Lock with Face ID</Text>
        <Switch value={lock.enabled} onValueChange={(v) => void toggle(v)} />
      </View>
      <Text style={{ color: t.muted }}>
        Asks for Face ID (or your passcode) when FoodWatch opens and after 30 seconds away. Your food log and goals are always stored
        encrypted on this phone, and the app only talks to Anthropic, USDA, Open Food Facts and Hugging Face (for the food scanner download) over HTTPS.
      </Text>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text style={[styles.sectionTitle, { color: t.muted }]}>{title.toUpperCase()}</Text>
      <View style={[styles.card, { backgroundColor: t.card }]}>{children}</View>
    </View>
  );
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
        placeholderTextColor={t.muted}
        style={[styles.input, { color: t.text, borderColor: t.border }]}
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

function PrimaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={[styles.button, { backgroundColor: t.accent }]}>
      <Text style={{ color: t.accentText, fontWeight: '700', fontSize: 16 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 24, paddingBottom: 48 },
  sectionTitle: { fontSize: 13, fontWeight: '600', paddingHorizontal: 4 },
  card: { borderRadius: 14, padding: 14, gap: 10 },
  input: { borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, fontSize: 16 },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  goalInput: { width: 90, borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, textAlign: 'right', fontSize: 16 },
  button: { height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
});
