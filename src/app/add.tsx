import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ItemsEditor } from '../components/ItemsEditor';
import { MealPicker } from '../components/MealPicker';
import { TotalsLine } from '../components/TotalsLine';
import { useTheme } from '../components/theme';
import { describeError } from '../lib/errors';
import { dayKey, mealForTime } from '../lib/dates';
import { addEntry, itemNutrients } from '../lib/logStore';
import { recognizeMeal } from '../lib/recognize';
import { getSettings, loadSettings } from '../lib/settings';
import type { FoodItem, Meal } from '../types/log';
import { sumNutrients } from '../types/nutrition';
import type { DishGuess } from '../lib/ml/foodModels';
import { Button, Card, radius, ScreenHeader, space } from '../ui';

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
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<FoodItem[]>([]);
  const [dishes, setDishes] = useState<DishGuess[]>([]);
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
    void analyze(result.assets[0].uri);
  }

  async function analyze(uri: string) {
    setPhase({ kind: 'working', stage: 'analyzing' });
    try {
      await loadSettings();
      const r = await recognizeMeal({
        photoUri: uri,
        usdaKey: getSettings().usdaKey,
        onStage: (stage) => setPhase({ kind: 'working', stage }),
      });
      if (!r.isFood) {
        setPhase({ kind: 'error', message: "That doesn't look like food. Try another photo, or enter the meal by hand." });
        return;
      }
      setKeptPhotoUri(r.photoUri);
      setTitle(r.title);
      setNotes(r.notes);
      setItems(r.items);
      setDishes(r.dishes);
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
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader
        title="Log a meal"
        left={{ label: 'Cancel', onPress: () => router.back() }}
        right={phase.kind === 'review' ? { label: 'Save', primary: true, onPress: save, disabled: saving || !items.length } : undefined}
      />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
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
          <Card style={styles.card}>
            <Text style={{ color: t.danger, fontSize: 16 }}>{phase.message}</Text>
            <View style={styles.buttons}>
              <Button title="Try again" onPress={() => photoUri && analyze(photoUri)} style={styles.flex} />
              <Button title="Retake" variant="secondary" icon="camera-outline" onPress={() => pick('camera')} style={styles.flex} />
            </View>
            <Button title="Enter it by hand instead" variant="ghost" onPress={() => router.replace({ pathname: '/log-food', params: { date } })} />
          </Card>
        ) : null}

        {phase.kind === 'review' ? (
          <>
            <TextInput value={title} onChangeText={setTitle} style={[styles.title, { color: t.text }]} accessibilityLabel="Meal name" />
            <DishChips dishes={dishes} selected={title} onPick={setTitle} />
            {notes ? <Text style={{ color: t.muted }}>{notes}</Text> : null}
            <TotalsLine n={totals} />
            <MealPicker value={meal} onChange={setMeal} />
            <ItemsEditor items={items} onChange={setItems} />
            <Button title="Save to log" onPress={save} loading={saving} disabled={!items.length} />
          </>
        ) : null}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The classifier's top-3 dish guesses; tapping one renames the meal. */
function DishChips({ dishes, selected, onPick }: { dishes: DishGuess[]; selected: string; onPick: (name: string) => void }) {
  const t = useTheme();
  if (!dishes.length) return null;
  return (
    <View style={styles.chips} accessibilityLabel="Dish suggestions">
      {dishes.map((d) => {
        const on = d.name === selected;
        return (
          <Pressable
            key={d.name}
            onPress={() => onPick(d.name)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityHint="Uses this as the meal name"
            style={[styles.chip, { backgroundColor: on ? t.accent : t.card, borderColor: on ? t.accent : t.border }]}
          >
            <Text style={{ color: on ? t.accentText : t.text, fontWeight: '600' }}>{d.name}</Text>
            <Text style={{ color: on ? t.accentText : t.muted }}>{Math.round(d.prob * 100)}%</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16 },
  center: { alignItems: 'center', gap: 12, marginTop: 24 },
  card: { gap: space.md },
  flex: { flex: 1 },
  title: { fontSize: 22, fontWeight: '700', padding: 0 },
  buttons: { flexDirection: 'row', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { flexDirection: 'row', gap: 6, alignItems: 'center', borderWidth: 1, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: 12 },
});
