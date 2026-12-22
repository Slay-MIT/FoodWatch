import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ItemsEditor } from '../components/ItemsEditor';
import { MealPicker } from '../components/MealPicker';
import { TotalsLine } from '../components/TotalsLine';
import { dayKey, mealForTime } from '../lib/dates';
import { describeError } from '../lib/errors';
import { itemNutrients } from '../lib/logStore';
import { useDraftSaver } from '../lib/useDraftSaver';
import { autoTitle, canEditFoods, type ItemsEvent } from '../lib/mealDraft';
import { checkDraft, confirmLeave, runDraftSave } from '../lib/draftUi';
import { DraftLockBanner } from '../components/DraftLockBanner';
import { cleanText } from '../lib/security/validate';
import { CustomFoodForm, FoodSearch, findMyFoodByBarcode, FoodIdentityConflictError, itemFromFood, saveMyFood, trySaveMyFood, touchMyFoods, type CustomFoodStart, type MyFood } from '../features/foods';
import { BarcodeScanner } from '../features/pantry/components/BarcodeScanner';
import { QuickRelog } from '../features/relog';
import { lookupBarcode, type BarcodeFood } from '../features/pantry/openFoodFacts';
import type { FoodItem, Meal } from '../types/log';
import { sumNutrients, ZERO_NUTRIENTS } from '../types/nutrition';
import { Button, ScreenHeader, font, space, useTheme } from '../ui';

/**
 * Log a meal without a photo: search saved, pantry, built-in and USDA foods,
 * scan a barcode, or type in a custom food. Foods stack up into one meal.
 */
export default function LogFoodScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date || dayKey();
  const [items, setItems] = useState<FoodItem[]>([]);
  const [meal, setMeal] = useState<Meal>(mealForTime());
  const [title, setTitle] = useState('');
  const saver = useDraftSaver(date);
  const saving = saver.state() === 'saving';
  const locked = saver.state() === 'locked';
  const [usedMyFoods, setUsedMyFoods] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [custom, setCustom] = useState<CustomFoodStart | null>(null);
  // iOS can't show a new sheet while another is still sliding away: the new one silently
  // never appears. So the custom-food form waits for the scanner to finish closing.
  const afterScanner = useRef<CustomFoodStart | null>(null);
  const openAfterScanner = () => {
    if (!afterScanner.current) return;
    setCustom(afterScanner.current);
    afterScanner.current = null;
  };

  /** Live: a save that has just started or a locked draft must not change the meal. */
  const canEditNow = () => canEditFoods({ saving: saver.state() === 'saving', locked: saver.state() === 'locked' });
  const onItemsChange = (next: FoodItem[], event?: ItemsEvent) => {
    if (!canEditNow()) return;
    setItems(next);
    void event; // the title here is generated at Save from the foods (empty = automatic), so there is nothing else to update
  };

  const add = (item: FoodItem, myFood?: MyFood) => {
    if (!canEditNow()) return;
    setItems((list) => [...list, item]);
    if (myFood) setUsedMyFoods((ids) => (ids.includes(myFood.id) ? ids : [...ids, myFood.id]));
  };

  // Saved foods win over Open Food Facts, so a corrected or hand-entered package is found offline.
  const lookup = async (code: string): Promise<BarcodeFood | null> => {
    const mine = await findMyFoodByBarcode(code);
    if (mine) {
      const { calories, protein, carbs, fat, fiber } = mine.per100g;
      return { id: mine.id, barcode: code, name: mine.name, defaultUnit: mine.basis === 'per100ml' ? 'ml' : 'g', gramsPerPiece: mine.servingGrams, servingMl: mine.servingMl, per100g: { calories, protein, carbs, fat, fiber }, tags: [] };
    }
    return lookupBarcode(code);
  };

  const onScanned = async (food: BarcodeFood) => {
    setScanning(false);
    const mine = await findMyFoodByBarcode(food.barcode).catch(() => undefined);
    if (mine) {
      add(itemFromFood(mine, { kind: 'manual', from: 'barcode' }), mine);
      return;
    }
    // GUESS: keep scanned packages in My foods so they show in search and scan offline next time.
    const saved: MyFood = {
      id: food.id,
      name: food.name,
      per100g: { ...ZERO_NUTRIENTS, ...food.per100g },
      servingGrams: food.gramsPerPiece,
      servingMl: food.servingMl,
      packageGrams: food.packageGrams,
      packageMl: food.packageMl,
      // Stored with the unit its numbers are per, so a drink is never read back as per 100 g.
      basis: food.defaultUnit === 'ml' ? 'per100ml' : 'per100g',
      barcode: food.barcode,
      from: 'barcode',
      lastUsed: new Date().toISOString(),
    };
    // Use the stored record: if the id was taken by another food it was given a new one.
    const result = await trySaveMyFood(saveMyFood, saved);
    if (result.error instanceof FoodIdentityConflictError) Alert.alert('Not saved to My foods', describeError(result.error));
    // Log the food either way; only a confirmed saved record may be marked as recently used.
    add(itemFromFood(result.food, { kind: 'manual', from: 'barcode' }), result.confirmed);
  };

  async function save() {
    if (!items.length || !canEditNow()) return; // also refuses a second press while saving
    await runDraftSave(saver, build, () => touchMyFoods(usedMyFoods).catch(() => {}));
  }
  // The Submission (id, date, time) is made on the first Save press and reused by every retry.
  const build = () => ({
    meal,
    title: cleanText(title, 200) || autoTitle(items),
    items,
  });

  const totals = sumNutrients(items.map(itemNutrients));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader
        title="Add food"
        left={{ label: 'Cancel', onPress: () => confirmLeave(saver, items.length > 0) }}
        right={{ label: 'Save', primary: true, onPress: save, disabled: saving || locked || !items.length }}
      />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {locked ? <DraftLockBanner onCheck={() => void checkDraft(saver, build)} onDiscard={() => confirmLeave(saver, true)} /> : null}
        <View pointerEvents={locked ? 'none' : 'auto'} style={locked ? { opacity: 0.5 } : undefined}>
        {items.length > 0 ? (
          <>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={autoTitle(items)}
              placeholderTextColor={t.faint}
              style={[styles.title, { color: t.text }]}
              accessibilityLabel="Meal name"
            />
            <TotalsLine n={totals} />
            <MealPicker value={meal} onChange={setMeal} />
            <ItemsEditor items={items} onChange={onItemsChange} allowAdd={false} disabled={saving || locked} canEdit={canEditNow} />
          </>
        ) : (
          <Text style={[font.callout, { color: t.muted }]}>
            Search for a food, scan a package, or enter your own. Add as many foods as the meal had, then save.
          </Text>
        )}

        {items.length === 0 ? <QuickRelog date={date} meal={meal} onLogged={() => router.back()} /> : null}

        <View style={styles.actions}>
          <Button title="Scan barcode" icon="barcode-outline" variant="secondary" onPress={() => setScanning(true)} style={{ flex: 1 }} />
          <Button title="Custom food" icon="create-outline" variant="secondary" onPress={() => setCustom({})} style={{ flex: 1 }} />
        </View>

        <FoodSearch onPick={add} onEditMyFood={(food) => setCustom({ food })} />

        {items.length > 0 ? (
          <Button title={saving ? 'Saving…' : 'Save to log'} onPress={save} loading={saving} disabled={locked} style={{ marginTop: space.md }} />
        ) : null}
        </View>
      </ScrollView>
      </KeyboardAvoidingView>

      <BarcodeScanner
        visible={scanning}
        lookup={lookup}
        onFound={onScanned}
        onClose={() => setScanning(false)}
        onNotFound={(code) => {
          afterScanner.current = { barcode: code };
          setScanning(false);
          if (Platform.OS !== 'ios') openAfterScanner(); // onDismiss is iOS-only
        }}
        onDismiss={openAfterScanner}
      />
      <CustomFoodForm
        visible={custom !== null}
        start={custom ?? undefined}
        onClose={() => setCustom(null)}
        onDone={(item, saved) => {
          setCustom(null);
          if (item) add(item, saved);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: 14, paddingBottom: 48 },
  title: { fontSize: 22, fontWeight: '700', padding: 0 },
  actions: { flexDirection: 'row', gap: space.md },
});
