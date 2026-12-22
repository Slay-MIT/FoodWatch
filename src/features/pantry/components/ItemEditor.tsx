import { ScreenHeader } from '../../../ui';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { searchFoodDatabase } from '../appBridge';
import { guessTags, searchCatalog, type CatalogFood } from '../foodCatalog';
import { addPantryItem, itemFromCatalog, removePantryItem, updatePantryItem } from '../pantryStore';
import type { FoodTag, NutritionFacts, PantryItem, Unit } from '../types';
import { lookupBarcodeOutcome, type BarcodeFood } from '../openFoodFacts';
import { lookupSavedFirst } from '../../foods/barcodeLookup';
import { saveMyFood, findMyFoodByBarcode } from '../../foods/myFoods';
import { trySaveMyFood } from '../../foods/convert';
import { newId } from '../../../lib/id';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';
import { BarcodeScanner } from './BarcodeScanner';
import * as ImagePicker from 'expo-image-picker';
import { canRecognizeText, recognizeText } from '../../../lib/ml/runner';
import { parseNutritionLabel } from '../labelParser';
import { Chips } from './Chips';
import { usePantryStyles } from './theme';
import { dayKey, shiftDay } from '../../../lib/dates';
import { describeError } from '../../../lib/errors';

const UNITS: { value: Unit; label: string }[] = [
  { value: 'g', label: 'grams' },
  { value: 'ml', label: 'ml' },
  { value: 'pcs', label: 'pieces' },
];

type Expiry = 'keep' | 'none' | '2' | '5' | '7' | '14';
const EXPIRY: { value: Expiry; label: string }[] = [
  { value: 'none', label: 'No date' },
  { value: '2', label: '2 days' },
  { value: '5', label: '5 days' },
  { value: '7', label: '1 week' },
  { value: '14', label: '2 weeks' },
];

/** GUESS: role for a food typed by hand, so it can still appear in meal ideas. */
const CUSTOM_ROLES: { value: FoodTag; label: string }[] = [
  { value: 'protein', label: 'Protein' },
  { value: 'grain', label: 'Grain / carb' },
  { value: 'vegetable', label: 'Vegetable' },
  { value: 'fruit', label: 'Fruit' },
  { value: 'dairy', label: 'Dairy' },
  { value: 'fat', label: 'Fat / oil' },
  { value: 'sauce', label: 'Sauce' },
];

/** The local date `days` from today. (toISOString would give the UTC date: a day off around midnight.) */
function addDays(days: number): string {
  return shiftDay(dayKey(), days);
}

function shortDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const num = (t: string) => {
  const n = parseFloat(t.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

export function ItemEditor({ visible, item, onClose }: { visible: boolean; item?: PantryItem; onClose: () => void }) {
  const { colors, s } = usePantryStyles();
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<CatalogFood | null>(null);
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<Unit>('g');
  const [expiry, setExpiry] = useState<Expiry>('none');
  const [role, setRole] = useState<FoodTag>('protein');
  const [manual, setManual] = useState({ calories: '', protein: '', carbs: '', fat: '', fiber: '' });
  const [labelNote, setLabelNote] = useState<string | null>(null);
  const [readingLabel, setReadingLabel] = useState(false);

  // Photo of the nutrition label, read on the phone with Apple Vision (no network, no cost).
  const readLabel = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera access is needed to photograph the label');
      return;
    }
    const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
    if (shot.canceled || !shot.assets?.[0]) return;
    setReadingLabel(true);
    try {
      const parsed = parseNutritionLabel(await recognizeText(shot.assets[0].uri));
      if (!parsed) {
        Alert.alert("Couldn't read the label", 'Try again closer and straight on, or type the values.');
        return;
      }
      setPicked(null);
      setUnit(parsed.unit); // a label per 100 ml is a drink stocked in ml, never grams
      setManual({
        calories: String(parsed.per100g.calories),
        protein: String(parsed.per100g.protein),
        carbs: String(parsed.per100g.carbs),
        fat: String(parsed.per100g.fat),
        fiber: String(parsed.per100g.fiber),
      });
      setLabelNote(
        parsed.basis === 'serving'
          ? `Read from the label and converted from a ${parsed.servingGrams} ${parsed.unit} serving to per 100 ${parsed.unit}. Check the numbers.`
          : `Read from the label (per 100 ${parsed.unit}). Check the numbers.`,
      );
    } catch {
      Alert.alert("Couldn't read the label", 'Type the values instead.');
    } finally {
      setReadingLabel(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    setName(item?.name ?? '');
    setPicked(null);
    setQuantity(item ? String(item.quantity) : '');
    setUnit(item?.unit ?? 'g');
    setExpiry(item?.expiresOn ? 'keep' : 'none');
    setManual({ calories: '', protein: '', carbs: '', fat: '', fiber: '' });
    setLabelNote(null);
    setPendingBarcode(null);
  }, [visible, item]);

  const matches = useMemo(() => (picked || item ? [] : searchCatalog(name, 6)), [name, picked, item]);
  // USDA foods beyond the built-in list, from the table built into the app (instant, offline).
  const usda = useMemo<CatalogFood[]>(() => {
    const q = name.trim();
    if (picked || item || q.length < 3) return [];
    // Skip foods the built-in list already shows under the same name.
    const shown = new Set(matches.map((m) => m.name.toLowerCase()));
    return searchFoodDatabase(q)
      .filter((f) => !shown.has(f.name.toLowerCase()))
      .map((f) => ({ ...f, defaultUnit: 'g' as Unit, tags: guessTags(f.name) }));
  }, [name, picked, item, matches]);

  const isCustom = !item && !picked && (name.trim().length > 1 || labelNote !== null);
  const needsRole = isCustom || (picked !== null && picked.tags.length === 0);

  const pick = (food: CatalogFood) => {
    setPicked(food);
    setName(food.name);
    setUnit(food.defaultUnit);
  };

  const [scanning, setScanning] = useState(false);
  // A barcode that no database knew: saved with the typed food, so scanning it next time finds it.
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null);
  const lookup = (code: string) => lookupSavedFirst(code, { findMine: findMyFoodByBarcode, remote: lookupBarcodeOutcome });
  const onScanned = (food: BarcodeFood) => {
    setScanning(false);
    setPendingBarcode(null);
    if (food.servingOnly) {
      // Its numbers are per serving of unknown weight; a pantry stock is counted by weight or volume.
      Alert.alert('Not stocked by weight', `${food.name} is saved per serving, with no weight or volume, so it can't be tracked in the pantry. You can still log it in a meal.`);
      return;
    }
    pick(food);
    // The package is only used in the unit the food's numbers use: ml for a drink, g otherwise.
    const pack = food.defaultUnit === 'ml' ? food.packageMl : food.packageGrams;
    if (pack) setQuantity(String(pack));
    if (food.tags.length === 0) setRole('protein');
  };

  const save = async () => {
    const qty = num(quantity);
    if (!name.trim() || qty <= 0) {
      Alert.alert('Add a name and an amount');
      return;
    }
    try {
      await savePantryChange(qty);
    } catch (e) {
      Alert.alert('Could not save', describeError(e));
      return;
    }
    onClose();
  };

  const savePantryChange = async (qty: number) => {
    const expiresOn = expiry === 'keep' ? item?.expiresOn : expiry === 'none' ? undefined : addDays(Number(expiry));
    if (item) {
      // expiresOn is always passed, so "No date" really removes an existing date.
      await updatePantryItem(item.id, { quantity: qty, unit, expiresOn });
    } else if (picked) {
      const base = itemFromCatalog(picked, qty, expiresOn);
      await addPantryItem({
        ...base,
        unit,
        gramsPerPiece: unit === 'pcs' ? base.gramsPerPiece ?? 100 : base.gramsPerPiece,
        tags: picked.tags.length ? picked.tags : [role],
      });
    } else {
      const per100g: NutritionFacts = {
        calories: num(manual.calories),
        protein: num(manual.protein),
        carbs: num(manual.carbs),
        fat: num(manual.fat),
        fiber: num(manual.fiber),
      };
      await addPantryItem({
        name: name.trim(),
        quantity: qty,
        unit,
        gramsPerPiece: unit === 'pcs' ? 100 : undefined,
        per100g,
        tags: [role],
        expiresOn,
      });
      if (pendingBarcode) {
        // Best effort: the pantry item is already saved, and a saved-food conflict must not undo it.
        await trySaveMyFood(saveMyFood, {
          id: newId(),
          name: name.trim(),
          per100g: { ...ZERO_NUTRIENTS, ...per100g },
          // Typed per 100 g or per 100 ml, as the pantry unit says; saved with that basis so it scans back correctly.
          basis: unit === 'ml' ? 'per100ml' : 'per100g',
          barcode: pendingBarcode,
          from: 'barcode',
          lastUsed: new Date().toISOString(),
        }).catch(() => {});
      }
    }
  };

  const remove = () => {
    if (!item) return;
    Alert.alert(`Remove ${item.name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await removePantryItem(item.id);
          } catch (e) {
            Alert.alert('Could not remove', describeError(e));
            return;
          }
          onClose();
        },
      },
    ]);
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScreenHeader
          title={item ? 'Edit item' : 'Add to pantry'}
          left={{ label: 'Cancel', onPress: onClose }}
          right={{ label: 'Save', primary: true, onPress: save }}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
          <View style={{ paddingHorizontal: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <Text style={s.label}>Food</Text>
              {!item && (
                <View style={{ flexDirection: 'row', marginBottom: 6 }}>
                  {canRecognizeText && (
                    <Pressable accessibilityRole="button" onPress={readLabel} hitSlop={8} disabled={readingLabel} accessibilityLabel="Photo of label" accessibilityState={{ busy: readingLabel }} style={{ marginRight: 16 }}>
                      {readingLabel ? (
                        <ActivityIndicator color={colors.accent} />
                      ) : (
                        <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}>Photo of label</Text>
                      )}
                    </Pressable>
                  )}
                  <Pressable accessibilityRole="button" onPress={() => setScanning(true)} hitSlop={8}>
                    <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}>Scan barcode</Text>
                  </Pressable>
                </View>
              )}
            </View>
            <TextInput
              style={s.input}
              value={name}
              editable={!item}
              autoFocus={!item}
              placeholder="e.g. chicken breast, rice, eggs"
              onChangeText={(t) => {
                setName(t);
                setPicked(null);
              }}
            />
            {matches.map((m) => (
              <Pressable accessibilityRole="button" key={m.id} onPress={() => pick(m)} style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontSize: 15, color: colors.text }}>{m.name}</Text>
                <Text style={s.muted}>
                  {m.per100g.calories} kcal · {m.per100g.protein} g protein per 100 g
                </Text>
              </Pressable>
            ))}
            {usda.length > 0 && (
              <Text style={[s.label, { marginTop: 12 }]}>USDA foods</Text>
            )}
            {usda.map((m) => (
              <Pressable accessibilityRole="button" key={m.id} onPress={() => pick(m)} style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontSize: 15, color: colors.text }}>{m.name}</Text>
                <Text style={s.muted}>
                  {m.per100g.calories} kcal · {m.per100g.protein} g protein per 100 g
                </Text>
              </Pressable>
            ))}
            {picked && (
              <Text style={[s.muted, { marginTop: 6 }]}>
                Per 100 g: {picked.per100g.calories} kcal, {picked.per100g.protein} g protein, {picked.per100g.carbs} g carbs,{' '}
                {picked.per100g.fat} g fat
              </Text>
            )}
          </View>

          <Text style={[s.label, { marginHorizontal: 16 }]}>Amount</Text>
          <View style={{ paddingHorizontal: 16 }}>
            <TextInput style={s.input} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" placeholder="500" />
          </View>
          <View style={{ marginTop: 10 }}>
            <Chips options={UNITS} value={unit} onChange={setUnit} />
          </View>

          <Text style={[s.label, { marginHorizontal: 16 }]}>Use within</Text>
          <Chips
            options={item?.expiresOn ? [{ value: 'keep' as Expiry, label: `Keep ${shortDate(item.expiresOn)}` }, ...EXPIRY] : EXPIRY}
            value={expiry}
            onChange={setExpiry}
          />

          {needsRole && (
            <View style={{ paddingHorizontal: 16 }}>
              <Text style={s.label}>What is it? (used to build meals)</Text>
              <View style={{ marginHorizontal: -16 }}>
                <Chips options={CUSTOM_ROLES} value={role} onChange={setRole} />
              </View>
            </View>
          )}

          {isCustom && (
            <View style={{ paddingHorizontal: 16 }}>
              <Text style={[s.muted, { marginTop: 16 }, labelNote ? { color: colors.accent } : null]}>
                {labelNote ?? 'Not found? Pick a match above, photograph the label, or enter nutrition per 100 g.'}
              </Text>
              {(['calories', 'protein', 'carbs', 'fat', 'fiber'] as const).map((k) => (
                <View key={k} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                  <Text style={{ width: 90, color: colors.text }}>{k === 'calories' ? 'kcal' : `${k} (g)`}</Text>
                  <TextInput
                    style={[s.input, { flex: 1 }]}
                    keyboardType="decimal-pad"
                    value={manual[k]}
                    onChangeText={(t) => setManual((m) => ({ ...m, [k]: t }))}
                  />
                </View>
              ))}
            </View>
          )}

          {item && (
            <Pressable accessibilityRole="button" onPress={remove} style={{ marginTop: 32, alignItems: 'center' }}>
              <Text style={{ color: colors.danger, fontSize: 16 }}>Remove from pantry</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <BarcodeScanner
        visible={scanning}
        lookup={lookup}
        onFound={onScanned}
        onClose={() => setScanning(false)}
        onScanLabel={() => {
          // No barcode was read, so none is kept.
          setScanning(false);
          setPendingBarcode(null);
          setLabelNote('Tap "Photo of label" to read the nutrition label, or type the values.');
        }}
        onNotFound={(code, options) => {
          // This form is the custom entry: keep the code, prefill what is known, and let the user type or photograph the label.
          setScanning(false);
          setPendingBarcode(code);
          if (options.name) setName(options.name);
          setLabelNote(options.label ? 'Tap "Photo of label" to read the nutrition label, or type the values.' : `Barcode ${code} has no usable nutrition data. Type the values.`);
        }}
      />
    </Modal>
  );
}
