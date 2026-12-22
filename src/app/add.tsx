import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ItemsEditor } from '../components/ItemsEditor';
import { MealPicker } from '../components/MealPicker';
import { TotalsLine } from '../components/TotalsLine';
import { useTheme } from '../components/theme';
import { describeError } from '../lib/errors';
import { cleanText } from '../lib/security/validate';
import { dayKey, mealForTime } from '../lib/dates';
import { itemNutrients } from '../lib/logStore';
import { useDraftSaver } from '../lib/useDraftSaver';
import { checkDraft, confirmLeave, runDraftSave } from '../lib/draftUi';
import { DraftLockBanner } from '../components/DraftLockBanner';
import { applyItemsEdit, autoTitle, canEditFoods, canSave, MEAL_KEPT, planDishSwitch, planPlateResult, RequestGate, type Draft, type EditState, type ItemsEvent } from '../lib/mealDraft';
import { stopVlm } from '../lib/ml/runner';
import { analyzePlate, dishItem, recognizeMeal } from '../lib/recognize';
import type { FoodItem, Meal } from '../types/log';
import { sumNutrients } from '../types/nutrition';
import type { DishGuess } from '../lib/ml/foodModels';
import { PORTION_LABEL, PORTION_SIZES, portionGrams, portionText, servingFor, sizeForGrams, type PortionSize } from '../lib/ml/servings';
import { Button, Card, radius, ScreenHeader, Segmented, space } from '../ui';

type Phase =
  | { kind: 'picking'; launched: boolean }
  | { kind: 'working'; stage: string }
  | { kind: 'error'; message: string }
  | { kind: 'review' };

/** Why a food came back without nutrition, in words for the person. */
function missingReason(): string {
  return "Neither USDA's food table nor FoodWatch's food list knows this food.";
}

const STAGE_TEXT: Record<string, string> = {
  preparing: 'Preparing photo…',
  analyzing: 'Recognizing food and portions…',
  'looking-up': 'Looking up nutrition values…',
};

export default function AddMealScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ source?: string; date?: string }>();
  const date = params.date || dayKey();
  const [phase, setPhase] = useState<Phase>({ kind: 'picking', launched: false });
  const [photoUri, setPhotoUri] = useState<string>();
  const [keptPhotoUri, setKeptPhotoUri] = useState<string>();
  const [title, setTitle] = useState('');
  /** Session provenance: the title was generated (recognition, or following the foods) and not typed by the person. */
  const [titleAuto, setTitleAuto] = useState(true);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<FoodItem[]>([]);
  const [dishes, setDishes] = useState<DishGuess[]>([]);
  /** 'dish': one dish at a standard serving (size picker); 'plate': the VLM's list of foods. */
  const [mode, setMode] = useState<'dish' | 'plate'>('plate');
  const [dish, setDish] = useState<DishGuess>();
  /** The main dish's item in 'dish' mode, so side foods the person adds are never mistaken for it. */
  const [primaryId, setPrimaryId] = useState<string>();
  const [switching, setSwitching] = useState(false);
  const [meal, setMeal] = useState<Meal>(mealForTime());
  const saver = useDraftSaver(date);
  const saving = saver.state() === 'saving';
  const locked = saver.state() === 'locked';
  const started = useRef(false);
  // The title and items as recognition last produced them: anything different is the person's correction.
  const baseline = useRef<Draft>({ title: '', items: [] });
  // Latest values for async code (a closure would see the meal as it was when the request started).
  const live = useRef<Draft>({ title: '', items: [] });
  live.current = { title, items };
  const editNow = useRef<EditState>({ title: '', titleAuto: true, items: [], mode: 'plate' });
  editNow.current = { title, titleAuto, items, mode, primaryId };
  /** Whether foods may change right now. Read live (not from a render), so a save that just started is seen. */
  const canEditNow = () => canEditFoods({ saving: saver.state() === 'saving', locked: saver.state() === 'locked' });
  // Bumped when a plate request starts and when the screen closes; an older request is ignored.
  const plateRequest = useRef(new RequestGate());
  const navigation = useNavigation();

  /**
   * `closeOnCancel`: the automatic first launch closes Log a meal when the picker is
   * cancelled. From a button on this screen (Retake, Take photo), cancelling just
   * comes back here, so the meal or error on screen isn't thrown away.
   */
  async function pick(source: 'camera' | 'library', closeOnCancel = false) {
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, allowsEditing: false };
    let result: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera access needed', 'Allow camera access for FoodWatch in iPhone Settings, or choose a photo instead.');
        if (closeOnCancel) router.back();
        return;
      }
      setPhase((p) => (p.kind === 'picking' ? { kind: 'picking', launched: true } : p));
      result = await ImagePicker.launchCameraAsync(options);
    } else {
      setPhase((p) => (p.kind === 'picking' ? { kind: 'picking', launched: true } : p));
      result = await ImagePicker.launchImageLibraryAsync(options);
    }
    if (result.canceled || !result.assets?.[0]) {
      if (closeOnCancel) router.back();
      return;
    }
    setPhotoUri(result.assets[0].uri);
    void analyze(result.assets[0].uri);
  }

  async function analyze(uri: string) {
    if (saver.state() !== 'editing') return;
    setPhase({ kind: 'working', stage: 'analyzing' });
    try {
      const r = await recognizeMeal({
        photoUri: uri,
        onStage: (stage) => setPhase({ kind: 'working', stage }),
      });
      if (!r.isFood) {
        setPhase({ kind: 'error', message: "That doesn't look like food. Try another photo, or enter the meal by hand." });
        return;
      }
      setKeptPhotoUri(r.photoUri);
      setTitle(r.title);
      setTitleAuto(true);
      setNotes(r.notes);
      setItems(r.items);
      setDishes(r.dishes);
      setMode(r.mode);
      setDish(r.mode === 'dish' ? r.dishes[0] : undefined);
      setPrimaryId(r.mode === 'dish' ? r.items[0]?.id : undefined);
      baseline.current = { title: r.title, items: r.items };
      setPhase({ kind: 'review' });
    } catch (e) {
      setPhase({ kind: 'error', message: describeError(e) });
    }
  }

  // Open the camera only once this sheet has finished sliding up. If the camera opens
  // first (it can on a second open, when this screen mounts faster), the navigator then
  // presents this sheet and closes whatever was already on screen: the camera vanishes,
  // its promise never settles, and the screen sits on a spinner.
  useEffect(() => {
    const request = plateRequest;
    const launch = () => {
      if (started.current) return;
      started.current = true;
      void pick(params.source === 'library' ? 'library' : 'camera', true);
    };
    const unsubscribe = navigation.addListener('transitionEnd' as never, (e: { data?: { closing?: boolean } }) => {
      if (!e.data?.closing) launch();
    });
    // Backstop in case the transition event never arrives; well after the sheet animation.
    const timer = setTimeout(launch, 1200);
    return () => {
      unsubscribe();
      clearTimeout(timer);
      request.current.invalidate(); // closed: a plate result that arrives later is dropped
      // Closed mid-analysis: stop the food model so the next photo doesn't wait on (or collide with) this one.
      void stopVlm();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * A dish chip was tapped: that dish at a standard serving becomes the main dish. Foods the
   * person added stay, and a weight they corrected on the main dish carries over. After a
   * plate detection (no single main dish) it replaces the foods, asking first if they were edited.
   */
  function pickDish(d: DishGuess) {
    if (saver.state() !== 'editing') return;
    const decision = planDishSwitch(
      live.current,
      baseline.current,
      primaryId,
      d.name,
      () => (servingFor(d.label ?? d.name) ? dishItem(d, 'medium') : null),
      titleAuto,
    );
    if (decision.action === 'failed') return Alert.alert('Could not look up this dish', describeError(decision.error));
    if (decision.action === 'rename') {
      setTitle(decision.title);
      baseline.current = decision.baseline;
      return;
    }
    const apply = () => {
      if (saver.state() !== 'editing') return; // a save started while the question was open
      setTitle(decision.title);
      // The title is generated again only when it replaced the old generated one; a typed title stays typed.
      if (decision.action === 'confirm' || !primaryId) setTitleAuto(true);
      setItems(decision.items);
      baseline.current = decision.baseline;
      setPrimaryId(decision.items[0].id);
      setDish(d);
      setMode('dish');
      setNotes('Pick the portion size, or type the grams.');
    };
    // Nothing is changed before the person accepts a replacement.
    if (decision.action === 'apply') apply();
    else confirmReplace(apply);
  }

  function pickSize(size: PortionSize) {
    if (!canEditNow()) return;
    const serving = dish && servingFor(dish.label ?? dish.name);
    const primary = items.find((i) => i.id === primaryId);
    if (!serving || !primary) return;
    const grams = portionGrams(serving.grams, size);
    // A database Small / Medium / Large is a standard serving, never the person's own weighing or a photo guess.
    setItems(items.map((i) => (i.id === primary.id ? { ...i, grams, portion: portionText(serving, size, grams), amountOrigin: 'standard' } : i)));
  }

  /** Corrections would be lost: the person decides. */
  function confirmReplace(onReplace: () => void, onKeep?: () => void) {
    Alert.alert('Replace your meal?', 'You changed this meal. Replacing it removes your changes.', [
      { text: 'Keep current meal', style: 'cancel', onPress: onKeep },
      { text: 'Replace meal', style: 'destructive', onPress: onReplace },
    ]);
  }

  /** "Multiple foods on this plate": ask the VLM for every food and its grams. */
  async function analyzeAsPlate() {
    if (!photoUri || saver.state() !== 'editing') return;
    const gate = plateRequest.current;
    const request = gate.start();
    setSwitching(true); // the meal stays on screen (and editable) while the model works
    try {
      const r = await analyzePlate({ photoUri, dishes });
      if (!gate.isCurrent(request)) return; // closed, or a newer request started
      // Judged against the meal as it is now, so edits made while this ran are protected.
      const decision = planPlateResult(live.current, baseline.current, r);
      const replace = () => {
        if (saver.state() !== 'editing') return; // a save started while the question was open
        setTitle(r.title);
        setTitleAuto(true);
        setItems(r.items);
        setNotes(r.notes);
        setMode('plate');
        setDish(undefined);
        setPrimaryId(undefined);
        baseline.current = { title: r.title, items: r.items };
      };
      if (decision.action === 'keep') Alert.alert('Meal unchanged', decision.message);
      else if (decision.action === 'replace') replace();
      else confirmReplace(replace);
    } catch (e) {
      if (gate.isCurrent(request)) Alert.alert('Could not check the plate', `${describeError(e)} ${MEAL_KEPT}`);
    } finally {
      if (gate.isCurrent(request)) setSwitching(false);
    }
  }

  // What the last replacement switched off, so Undo can switch exactly that back on.
  const cleared = useRef<{ id: string; dish?: DishGuess; notes: string }>(undefined);

  /** Foods changed in the editor (replace, add, remove, rename, amount, undo). Never re-runs recognition. */
  function onItemsChange(next: FoodItem[], event?: ItemsEvent) {
    if (!canEditNow()) return;
    const r = applyItemsEdit(editNow.current, next, event);
    setItems(next);
    setTitle(r.state.title);
    setMode(r.state.mode);
    setPrimaryId(r.state.primaryId);
    if (r.primaryCleared) {
      cleared.current = event?.type === 'replace' ? { id: event.before.id, dish, notes } : undefined;
      setDish(undefined); // the old classifier dish no longer describes this food
      setNotes('');
    }
    if (r.primaryRestored && cleared.current) {
      // Only what the replacement switched off, and only where nothing has been set since.
      if (!dish) setDish(cleared.current.dish);
      if (!notes) setNotes(cleared.current.notes);
      cleared.current = undefined;
    }
  }

  /** Foods with no nutrition found (an estimate of 0 kcal; a real 0 like water comes from USDA): never save those silently. */
  const missing = items.filter((i) => i.source.kind === 'ai' && i.per100g.calories <= 0 && i.grams > 0);

  const canSaveNow = canSave({ saving, analyzing: switching, itemCount: items.length }) && !locked;

  function save() {
    if (!canSaveNow) return;
    if (!missing.length) return void doSave();
    Alert.alert(
      missing.length === 1 ? `No nutrition for ${missing[0].name}` : `No nutrition for ${missing.length} foods`,
      `${missingReason()} They would be saved as 0 kcal. Replace them with a food from the list (tap the food name), or save anyway.`,
      [
        { text: 'Edit first', style: 'cancel' },
        { text: 'Save anyway', style: 'destructive', onPress: () => void doSave() },
      ],
    );
  }

  // The Submission (id, date, time) is made on the first Save press and reused by every retry.
  const build = () => ({
    meal,
    title: cleanText(title, 200) || autoTitle(items, primaryId),
    photoUri: keptPhotoUri ?? photoUri,
    items,
  });
  async function doSave() {
    if (saver.state() !== 'editing') return; // a second press while saving or locked
    plateRequest.current.invalidate(); // an analysis still running must not change the meal being saved
    setSwitching(false);
    await runDraftSave(saver, build);
  }

  const totals = sumNutrients(items.map(itemNutrients));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader
        title="Log a meal"
        left={{ label: 'Cancel', onPress: () => confirmLeave(saver, phase.kind === 'review' && items.length > 0) }}
        right={phase.kind === 'review' ? { label: 'Save', primary: true, onPress: save, disabled: !canSaveNow } : undefined}
      />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {locked ? <DraftLockBanner onCheck={() => void checkDraft(saver, build)} onDiscard={() => confirmLeave(saver, true)} /> : null}
        <View pointerEvents={locked ? 'none' : 'auto'} style={locked ? { opacity: 0.5 } : undefined}>
        {photoUri ? <Image source={{ uri: photoUri }} style={styles.photo} contentFit="cover" /> : null}

        {phase.kind === 'picking' && !phase.launched ? <ActivityIndicator style={{ marginTop: 40 }} /> : null}

        {phase.kind === 'picking' && phase.launched ? (
          // Only seen if the camera or library closes without an answer: never leave a dead end.
          <Card style={styles.card}>
            <Text style={{ color: t.muted, fontSize: 16 }}>Take a photo of your meal, or choose one you already have.</Text>
            <View style={styles.buttons}>
              <Button title="Take photo" icon="camera-outline" onPress={() => pick('camera')} style={styles.flex} />
              <Button title="Choose photo" variant="secondary" icon="images-outline" onPress={() => pick('library')} style={styles.flex} />
            </View>
          </Card>
        ) : null}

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
          <View style={styles.reviewBody} pointerEvents={saving ? 'none' : 'auto'}>
            <TextInput value={title} onChangeText={(s) => { setTitle(s); setTitleAuto(!s.trim()); }} maxLength={200} style={[styles.title, { color: t.text }]} accessibilityLabel="Meal name" editable={!saving} />
            <DishChips dishes={dishes} selected={title} onPick={pickDish} disabled={switching || saving} />
            {notes ? <Text style={{ color: t.muted }}>{notes}</Text> : null}
            {missing.length ? (
              <Text style={{ color: t.danger }}>
                No nutrition found for {missing.map((i) => i.name).join(', ')}. {missingReason()}
              </Text>
            ) : null}
            {mode === 'dish' && dish ? <PortionPicker dish={dish} item={items.find((i) => i.id === primaryId)} onPick={pickSize} /> : null}
            {mode === 'dish' ? (
              <Button
                title="Multiple foods on this plate"
                variant="ghost"
                icon="layers-outline"
                onPress={analyzeAsPlate}
                loading={switching}
                disabled={switching || saving}
              />
            ) : null}
            <TotalsLine n={totals} />
            <MealPicker value={meal} onChange={setMeal} />
            <ItemsEditor
              items={items}
              onChange={onItemsChange}
              disabled={!canEditFoods({ saving, locked })}
              canEdit={canEditNow}
              restorePrimary={(id) => cleared.current?.id === id}
            />
            <Button title="Save to log" onPress={save} loading={saving} disabled={!canSaveNow} />
          </View>
        ) : null}
        </View>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Small / Medium / Large of the dish's standard serving; typing other grams below selects none. */
function PortionPicker({ dish, item, onPick }: { dish: DishGuess; item?: FoodItem; onPick: (s: PortionSize) => void }) {
  const t = useTheme();
  const serving = servingFor(dish.label ?? dish.name);
  if (!serving || !item) return null;
  return (
    <View style={{ gap: space.xs }}>
      <Text style={{ color: t.muted }} accessibilityRole="header">
        Portion · standard serving {serving.serving}
      </Text>
      <Segmented
        options={PORTION_SIZES.map((s) => ({ value: s, label: PORTION_LABEL[s], sub: `${portionGrams(serving.grams, s)} g` }))}
        value={sizeForGrams(serving.grams, item.grams)}
        onChange={onPick}
      />
    </View>
  );
}

/** The classifier's top-3 dish guesses; tapping one logs that dish at its standard serving. */
function DishChips({ dishes, selected, onPick, disabled }: { dishes: DishGuess[]; selected: string; onPick: (d: DishGuess) => void; disabled?: boolean }) {
  const t = useTheme();
  if (!dishes.length) return null;
  return (
    <View style={styles.chips} accessibilityLabel="Dish suggestions">
      {dishes.map((d) => {
        const on = d.name === selected;
        return (
          <Pressable
            key={d.name}
            onPress={() => onPick(d)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected: on, disabled }}
            accessibilityHint="Logs this dish at a standard serving"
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
  reviewBody: { gap: 14 },
  flex: { flex: 1 },
  title: { fontSize: 22, fontWeight: '700', padding: 0 },
  buttons: { flexDirection: 'row', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { flexDirection: 'row', gap: 6, alignItems: 'center', borderWidth: 1, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: 12 },
});
