import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { describeError } from '../../../lib/errors';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { newId } from '../../../lib/id';
import { canRecognizeText, recognizeText } from '../../../lib/ml/runner';
import { cleanText } from '../../../lib/security/validate';
import type { FoodItem } from '../../../types/log';
import type { Nutrients } from '../../../types/nutrition';
import { Button, NumberField, ScreenHeader, Segmented, Switch, font, radius, space, useTheme } from '../../../ui';
import { parseNutritionLabel } from '../../pantry/labelParser';
import { customFoodToItem, kcalFromMacros, looksImplausible, quantityKind, type MyFood } from '../convert';
import { saveMyFood } from '../myFoods';

type Basis = 'serving' | '100g' | '100ml';
type Field = keyof Nutrients;

const MAIN: { key: Field; label: string; unit: string }[] = [
  { key: 'calories', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
];
const MORE: { key: Field; label: string; unit: string }[] = [
  { key: 'fiber', label: 'Fiber', unit: 'g' },
  { key: 'sugar', label: 'Sugar', unit: 'g' },
  { key: 'sodium', label: 'Sodium', unit: 'mg' },
];

const toNum = (s: string | undefined) => {
  const n = parseFloat((s ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const show = (n: number) => (n ? String(Math.round(n * 10) / 10) : '');

export type CustomFoodStart = {
  /** Edit a saved food. */
  food?: MyFood;
  /** A barcode that wasn't found online, so the saved food can be found by scanning next time. */
  barcode?: string;
  name?: string;
  /** Opened from "Scan nutrition label": point the user at the label photo button. */
  labelHint?: boolean;
};

/**
 * Form for a food that isn't in any list: name, nutrition (per serving or per 100 g),
 * how much was eaten, and whether to keep it in My foods. Can read a label photo on the phone.
 */
export function CustomFoodForm({
  visible,
  start,
  onClose,
  onDone,
}: {
  visible: boolean;
  start?: CustomFoodStart;
  onClose: () => void;
  /** Called with the item to log, or null when only a saved food was edited. */
  onDone: (item: FoodItem | null, saved?: MyFood) => void;
}) {
  const t = useTheme();
  const editing = !!start?.food;
  const [name, setName] = useState('');
  const [basis, setBasis] = useState<Basis>('serving');
  const [servingGrams, setServingGrams] = useState('');
  const [amount, setAmount] = useState('1');
  const [vals, setVals] = useState<Partial<Record<Field, string>>>({});
  const [more, setMore] = useState(false);
  const [keep, setKeep] = useState(true);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const f = start?.food;
    setName(f?.name ?? start?.name ?? '');
    setNote(start?.labelHint ? 'Tap "Photo of label" to read the nutrition label, or type the values.' : null);
    setKeep(true);
    if (f && quantityKind(f) === 'serving-unknown') {
      // Values for one serving of unknown weight: show them per serving so no weight is invented.
      setBasis('serving');
      setServingGrams('');
      setAmount('1');
      setVals(Object.fromEntries(Object.entries(f.per100g).map(([k, v]) => [k, show(v)])));
      setMore(f.per100g.fiber > 0 || f.per100g.sugar > 0 || f.per100g.sodium > 0);
    } else if (f && quantityKind(f) === 'per100ml') {
      // A drink stays per 100 ml: it is never shown or saved as per 100 g.
      setBasis('100ml');
      setServingGrams(f.servingMl ? show(f.servingMl) : '');
      setAmount(f.servingMl ? show(f.servingMl) : '100');
      setVals(Object.fromEntries(Object.entries(f.per100g).map(([k, v]) => [k, show(v)])));
      setMore(f.per100g.fiber > 0 || f.per100g.sugar > 0 || f.per100g.sodium > 0);
    } else if (f) {
      // Saved foods are stored per 100 g; show them that way so nothing is re-scaled.
      setBasis('100g');
      setServingGrams(f.servingGrams ? show(f.servingGrams) : '');
      setAmount(f.servingGrams ? show(f.servingGrams) : '100');
      setVals(Object.fromEntries(Object.entries(f.per100g).map(([k, v]) => [k, show(v)])));
      setMore(f.per100g.fiber > 0 || f.per100g.sugar > 0 || f.per100g.sodium > 0);
    } else {
      setBasis('serving');
      setServingGrams('');
      setAmount('1');
      setVals({});
      setMore(false);
    }
  }, [visible, start]);

  const switchBasis = (b: Basis) => {
    if (b === basis) return;
    // The serving size is in grams or in ml, never both: switching between them clears it rather than reinterpret it.
    const keepSize = (b === '100ml') === (basis === '100ml');
    if (!keepSize) setServingGrams('');
    setBasis(b);
    // Sensible default amount for the new basis: one serving, or the serving's size.
    setAmount(b === 'serving' ? '1' : keepSize ? servingGrams || '100' : '100');
  };

  const readLabel = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera access is needed to photograph the label');
      return;
    }
    const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
    if (shot.canceled || !shot.assets?.[0]) return;
    setReading(true);
    try {
      const parsed = parseNutritionLabel(await recognizeText(shot.assets[0].uri));
      if (!parsed) {
        Alert.alert("Couldn't read the label", 'Try again closer and straight on, or type the values.');
        return;
      }
      setBasis(parsed.unit === 'ml' ? '100ml' : '100g');
      const p = parsed.per100g;
      setVals((v) => ({ ...v, calories: show(p.calories), protein: show(p.protein), carbs: show(p.carbs), fat: show(p.fat), fiber: show(p.fiber) }));
      if (parsed.servingGrams) {
        setServingGrams(show(parsed.servingGrams));
        setAmount(show(parsed.servingGrams));
      } else {
        // No serving in the basis unit: nothing from a previous label or food stays behind.
        setServingGrams('');
        setAmount('100');
      }
      setNote(
        parsed.basis === 'serving'
          ? `Read from the label and converted from a ${parsed.servingGrams} ${parsed.unit} serving to per 100 ${parsed.unit}. Check the numbers.`
          : `Read from the label (per 100 ${parsed.unit}). Check the numbers.`,
      );
    } catch {
      Alert.alert("Couldn't read the label", 'Type the values instead.');
    } finally {
      setReading(false);
    }
  };

  const values: Partial<Nutrients> = Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, toNum(v)]));
  const sg = toNum(servingGrams);
  const amt = toNum(amount);
  const result = customFoodToItem({ name: cleanText(name, 200), basis, servingGrams: basis === '100ml' ? undefined : sg || undefined, servingMl: basis === '100ml' ? sg || undefined : undefined, amount: amt, values });
  // Only warn when we know the weight; per-serving values without grams can't be checked.
  const implausible = (basis !== 'serving' || sg > 0) && looksImplausible(result.per100g);
  const macroKcal = kcalFromMacros(values);
  const valid = name.trim().length > 0 && amt > 0 && (toNum(vals.calories) > 0 || macroKcal > 0);

  // One save at a time: a double tap on Add would otherwise add the food twice.
  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await doSubmit();
    } finally {
      setSubmitting(false);
    }
  };

  const doSubmit = async () => {
    if (!valid) {
      Alert.alert('Add a name, an amount and at least the calories');
      return;
    }
    const item = result.item;
    // No calories typed but macros given: fill calories from them (4/4/9).
    if (!toNum(vals.calories) && macroKcal > 0) {
      const own = item.measure?.per ?? item.per100g;
      const filled = { ...own, calories: own.protein * 4 + own.carbs * 4 + own.fat * 9 };
      if (item.measure) item.measure = { ...item.measure, per: filled };
      else item.per100g = filled;
      result.per100g = filled;
    }
    let saved: MyFood | undefined;
    if (keep || editing) {
      saved = {
        id: start?.food?.id ?? newId(),
        name: item.name,
        per100g: result.per100g,
        servingGrams: result.servingGrams,
        servingMl: result.servingMl,
        basis: result.basis,
        // The package size belongs to the product, so an edit of the name or numbers keeps it.
        packageGrams: start?.food?.packageGrams,
        packageMl: start?.food?.packageMl,
        barcode: start?.food?.barcode ?? start?.barcode,
        from: start?.barcode || start?.food?.barcode ? 'barcode' : 'custom',
        lastUsed: new Date().toISOString(),
      };
      try {
        saved = await saveMyFood(saved);
      } catch (e) {
        Alert.alert('Could not save this food', describeError(e));
        return;
      }
    }
    if (start?.barcode || start?.food?.barcode) item.source = { kind: 'manual', from: 'barcode' };
    onDone(editing ? null : item, saved);
  };

  const amountLabel = basis === 'serving' ? 'Servings eaten' : 'Amount eaten';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScreenHeader
          title={editing ? 'Edit food' : 'Custom food'}
          left={{ label: 'Cancel', onPress: onClose }}
          right={{ label: editing ? 'Save' : 'Add', primary: true, onPress: submit, disabled: !valid || submitting }}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: t.muted }]}>Food name</Text>
              {canRecognizeText && (
                <Pressable accessibilityRole="button" onPress={readLabel} disabled={reading} hitSlop={8} accessibilityLabel="Photo of label" accessibilityState={{ busy: reading }}>
                  {reading ? (
                    <ActivityIndicator color={t.accent} />
                  ) : (
                    <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>Photo of label</Text>
                  )}
                </Pressable>
              )}
            </View>
            <TextInput
              value={name}
              onChangeText={setName}
              autoFocus={!editing && !start?.name}
              placeholder="e.g. Mum's dal, protein bar, burrito"
              placeholderTextColor={t.faint}
              style={[styles.input, { color: t.text, backgroundColor: t.card, borderColor: t.border }]}
              accessibilityLabel="Food name"
            />
            {start?.barcode ? (
              <Text style={[font.footnote, { color: t.muted, marginTop: 6 }]}>
                Barcode {start.barcode} has no usable nutrition data online. Saved foods are found by scanning next time.
              </Text>
            ) : null}
          </View>

          {note ? <Text style={[font.footnote, { color: t.accent }]}>{note}</Text> : null}

          <View style={{ gap: space.sm }}>
            <Text style={[styles.label, { color: t.muted }]}>The numbers below are for</Text>
            <Segmented
              options={[
                { value: 'serving', label: 'One serving' },
                { value: '100g', label: '100 g' },
                { value: '100ml', label: '100 ml' },
              ]}
              value={basis}
              onChange={switchBasis}
            />
          </View>

          <View style={styles.row}>
            <NumberField
              label="Serving size (optional)"
              value={servingGrams}
              onChangeText={setServingGrams}
              unit={basis === '100ml' ? 'ml' : 'g'}
              placeholder={basis === 'serving' ? 'e.g. 60' : '—'}
            />
            <NumberField label={amountLabel} value={amount} onChangeText={setAmount} unit={basis === 'serving' ? '×' : basis === '100ml' ? 'ml' : 'g'} />
          </View>

          <View style={styles.grid}>
            {MAIN.map((f) => (
              <View key={f.key} style={styles.cell}>
                <NumberField
                  label={f.label}
                  value={vals[f.key] ?? ''}
                  onChangeText={(s) => setVals((v) => ({ ...v, [f.key]: s }))}
                  unit={f.unit}
                  placeholder={f.key === 'calories' && macroKcal > 0 ? String(macroKcal) : '0'}
                />
              </View>
            ))}
            {more &&
              MORE.map((f) => (
                <View key={f.key} style={styles.cell}>
                  <NumberField label={f.label} value={vals[f.key] ?? ''} onChangeText={(s) => setVals((v) => ({ ...v, [f.key]: s }))} unit={f.unit} placeholder="0" />
                </View>
              ))}
          </View>
          {!more && (
            <Pressable accessibilityRole="button" onPress={() => setMore(true)} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
              <Text style={{ color: t.accent, fontWeight: '600' }}>+ Fiber, sugar, sodium</Text>
            </Pressable>
          )}

          {implausible ? (
            <Text style={[font.footnote, { color: t.warn }]}>
              That works out to more than 900 kcal per 100 g, which is unusual. Check the serving size.
            </Text>
          ) : null}

          {!editing && (
            <View style={[styles.switchRow, { backgroundColor: t.card, borderColor: t.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[font.body, { color: t.text }]}>Save to My foods</Text>
                <Text style={[font.footnote, { color: t.muted }]}>Find it in search next time</Text>
              </View>
              <Switch value={keep} onValueChange={setKeep} accessibilityLabel="Save to My foods" />
            </View>
          )}

          <Button title={editing ? 'Save changes' : 'Add to meal'} onPress={submit} disabled={!valid || submitting} loading={submitting} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.lg, paddingBottom: 48 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 6 },
  label: { fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 12, fontSize: 17 },
  row: { flexDirection: 'row', gap: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space.sm / 2, rowGap: space.md },
  cell: { width: '50%', paddingHorizontal: space.sm / 2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space.md },
});
