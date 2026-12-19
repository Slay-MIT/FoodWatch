import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ItemsEditor } from '../components/ItemsEditor';
import { MealPicker } from '../components/MealPicker';
import { TotalsLine } from '../components/TotalsLine';
import { useTheme } from '../components/theme';
import { describeError } from '../lib/analyze';
import { dayKey, mealForTime } from '../lib/dates';
import { addEntry, itemNutrients } from '../lib/logStore';
import { recognizeMeal } from '../lib/recognize';
import { getSettings, loadSettings } from '../lib/settings';
import type { FoodItem, Meal } from '../types/log';
import { sumNutrients } from '../types/nutrition';

type Phase =
  | { kind: 'picking' }
  | { kind: 'working'; stage: string }
  | { kind: 'error'; message: string }
  | { kind: 'review' };

const STAGE_TEXT: Record<string, string> = {
  preparing: 'Preparing photo…',
  analyzing: 'Recognizing food and portions…',
  'looking-up': 'Looking up nutrition values…',
};

export default function AddMealScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ source?: string; date?: string }>();
  const date = params.date || dayKey();
  const [phase, setPhase] = useState<Phase>({ kind: 'picking' });
  const [photoUri, setPhotoUri] = useState<string>();
  const [keptPhotoUri, setKeptPhotoUri] = useState<string>();
  const [note, setNote] = useState('');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<FoodItem[]>([]);
  const [meal, setMeal] = useState<Meal>(mealForTime());
  const [saving, setSaving] = useState(false);
  const started = useRef(false);

  async function pick(source: 'camera' | 'library') {
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, allowsEditing: false };
    let result: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera access needed', 'Allow camera access for Expo Go in iPhone Settings, or choose a photo instead.');
        router.back();
        return;
      }
      result = await ImagePicker.launchCameraAsync(options);
    } else {
      result = await ImagePicker.launchImageLibraryAsync(options);
    }
    if (result.canceled || !result.assets?.[0]) {
      router.back();
      return;
    }
    setPhotoUri(result.assets[0].uri);
    void analyze(result.assets[0].uri, '');
  }

  async function analyze(uri: string, hint: string) {
    setPhase({ kind: 'working', stage: 'preparing' });
    try {
      await loadSettings();
      const { anthropicKey, usdaKey } = getSettings();
      const r = await recognizeMeal({
        photoUri: uri,
        note: hint,
        anthropicKey,
        usdaKey,
        onStage: (stage) => setPhase({ kind: 'working', stage }),
      });
      if (!r.isFood) {
        setPhase({ kind: 'error', message: "That doesn't look like food. Try another photo, or add a note saying what it is." });
        return;
      }
      setKeptPhotoUri(r.photoUri);
      setTitle(r.title);
      setNotes(r.notes);
      setItems(r.items);
      setPhase({ kind: 'review' });
    } catch (e) {
      setPhase({ kind: 'error', message: describeError(e) });
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void pick(params.source === 'library' ? 'library' : 'camera');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    if (!items.length) return;
    setSaving(true);
    try {
      await addEntry({
        date,
        time: new Date().toISOString(),
        meal,
        title: title.trim() || items.map((i) => i.name).join(', '),
        photoUri: keptPhotoUri ?? photoUri,
        items,
      });
      router.back();
    } catch (e) {
      Alert.alert('Could not save', describeError(e));
      setSaving(false);
    }
  }

  const totals = sumNutrients(items.map(itemNutrients));

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <Text style={{ color: t.accent, fontSize: 17 }}>Cancel</Text>
            </Pressable>
          ),
          headerRight: () =>
            phase.kind === 'review' ? (
              <Pressable onPress={save} disabled={saving || !items.length} hitSlop={8}>
                <Text style={{ color: items.length ? t.accent : t.muted, fontSize: 17, fontWeight: '700' }}>Save</Text>
              </Pressable>
            ) : null,
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {photoUri ? <Image source={{ uri: photoUri }} style={styles.photo} contentFit="cover" /> : null}

        {phase.kind === 'picking' ? <ActivityIndicator style={{ marginTop: 40 }} /> : null}

        {phase.kind === 'working' ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" />
            <Text style={{ color: t.muted, fontSize: 16 }}>{STAGE_TEXT[phase.stage] ?? 'Working…'}</Text>
          </View>
        ) : null}

        {phase.kind === 'error' ? (
          <View style={[styles.card, { backgroundColor: t.card }]}>
            <Text style={{ color: t.danger, fontSize: 16 }}>{phase.message}</Text>
            <HintInput value={note} onChange={setNote} />
            <View style={styles.buttons}>
              <Button label="Try again" onPress={() => photoUri && analyze(photoUri, note)} primary />
              <Button label="Retake" onPress={() => pick('camera')} />
            </View>
            <Button label="Enter it by hand instead" onPress={() => router.replace({ pathname: '/log-food', params: { date } })} />
          </View>
        ) : null}

        {phase.kind === 'review' ? (
          <>
            <TextInput value={title} onChangeText={setTitle} style={[styles.title, { color: t.text }]} accessibilityLabel="Meal name" />
            {notes ? <Text style={{ color: t.muted }}>{notes}</Text> : null}
            <TotalsLine n={totals} />
            <MealPicker value={meal} onChange={setMeal} />
            <ItemsEditor items={items} onChange={setItems} />
            <View style={[styles.card, { backgroundColor: t.card }]}>
              <Text style={{ color: t.text, fontWeight: '600' }}>Something off?</Text>
              <HintInput value={note} onChange={setNote} />
              <Button label="Re-analyze with my note" onPress={() => photoUri && analyze(photoUri, note)} disabled={!note.trim()} />
            </View>
            <Button label={saving ? 'Saving…' : 'Save to log'} onPress={save} primary disabled={saving || !items.length} />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function HintInput({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const t = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder='e.g. "large bowl, brown rice, about 200 g chicken"'
      placeholderTextColor={t.muted}
      multiline
      style={[styles.hint, { color: t.text, borderColor: t.border }]}
    />
  );
}

function Button({ label, onPress, primary, disabled }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.button,
        { backgroundColor: primary ? t.accent : t.track, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <Text style={{ color: primary ? t.accentText : t.text, fontWeight: '700', fontSize: 16 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16 },
  center: { alignItems: 'center', gap: 12, marginTop: 24 },
  card: { borderRadius: 14, padding: 14, gap: 10 },
  title: { fontSize: 22, fontWeight: '700', padding: 0 },
  hint: { borderWidth: 1, borderRadius: 10, padding: 10, minHeight: 44, fontSize: 15 },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
