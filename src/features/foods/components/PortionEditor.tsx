import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AmountUnit } from '../../../lib/amount';
import { kcal } from '../../../lib/format';
import { amountLabel, itemNutrients } from '../../../lib/itemNutrition';
import type { FoodItem } from '../../../types/log';
import { Button, Card, NumberField, Segmented, space, Switch, useTheme } from '../../../ui';
import { packageOptions, portionUnits, quickServings, sizeOptions } from '../portion';
import { fmtAmount, initPortion, pickAmount, portionResult, setWeighed, stepAmount, switchUnit, typeAmount, type PortionState } from '../portionState';

const UNIT_LABEL: Record<AmountUnit, string> = { g: 'g', ml: 'ml', serving: 'servings' };
const fmt = fmtAmount;

/**
 * Compact portion editor for one food: type an amount (in g, ml or servings where the food has a documented
 * serving), step it, or pick Half / 1 / 1.5 / 2 servings or a database Small / Medium / Large. Nothing changes
 * until Confirm; no other item is touched. Confirm on an untouched estimate marks it confirmed by the person.
 */
export function PortionEditor({ visible, item, onClose, onConfirm }: { visible: boolean; item: FoodItem | undefined; onClose: () => void; onConfirm: (next: FoodItem) => void }) {
  const t = useTheme();
  const [state, setState] = useState<PortionState | undefined>();

  // Start from the item's own unit and amount each time it opens.
  useEffect(() => {
    if (visible && item) setState(initPortion(item));
  }, [visible, item]);

  if (!item || !state) return null;
  const units = portionUnits(item);
  const unit = state.unit;
  const next = portionResult(state, item);
  const quick = quickServings(item);
  const sizes = sizeOptions(item);
  const packages = packageOptions(item);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['bottom']}>
        <View style={[styles.header, { borderColor: t.border }]}>
          <Pressable onPress={onClose} hitSlop={8} style={styles.headerBtn} accessibilityRole="button">
            <Text style={{ color: t.accent, fontSize: 17 }}>Cancel</Text>
          </Pressable>
          <Text style={[styles.title, { color: t.text }]} accessibilityRole="header" numberOfLines={1}>
            {item.name}
          </Text>
          <View style={styles.headerBtn} />
        </View>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={{ color: t.muted }}>{amountLabel(item)}</Text>
            {units.length > 1 ? (
              <Segmented options={units.map((u) => ({ value: u, label: u === 'serving' ? 'Servings' : u }))} value={unit} onChange={(u) => setState(switchUnit(state, item, u))} />
            ) : null}
            <View style={styles.amountRow}>
              <StepBtn label="−" onPress={() => setState(stepAmount(state, item, -1))} />
              <NumberField
                label="Amount"
                unit={UNIT_LABEL[unit]}
                value={state.text}
                onChangeText={(s) => setState(typeAmount(state, item, s))}
                error={state.error}
                accessibilityLabel={`Amount in ${UNIT_LABEL[unit]}`}
              />
              <StepBtn label="+" onPress={() => setState(stepAmount(state, item, 1))} />
            </View>
            {item.serving ? (
              <Text style={{ color: t.muted, fontSize: 13 }}>
                Serving: {item.serving.label.replace(/\s*\(.*\)\s*$/, '')}, {fmt(item.serving.amount)} {item.serving.unit} ({{ usda: 'USDA', katori: 'Katori', catalog: 'built-in list', saved: 'your saved food', package: 'package label', pantry: 'your pantry' }[item.serving.from]})
              </Text>
            ) : (
              <Text style={{ color: t.muted, fontSize: 13 }}>
                {item.measure?.unit === 'serving' ? 'This food has no known weight, so it is counted in servings only.' : 'No serving size is known for this food, so enter an amount.'}
              </Text>
            )}
            {quick.length ? (
              <View style={styles.chips} accessibilityLabel="Servings">
                {quick.map((q) => (
                  <Chip key={q.servings} label={q.servings === 0.5 ? 'Half' : `${q.servings}×`} sub={`${fmt(q.amount)} ${item.serving!.unit}`} onPress={() => setState(pickAmount(state, item, q.amount, 'quick'))} />
                ))}
              </View>
            ) : null}
            {sizes.length ? (
              <View style={{ gap: space.xs }}>
                <View style={styles.chips} accessibilityLabel="Standard sizes">
                  {sizes.map((s) => (
                    <Chip key={s.size} label={s.size[0].toUpperCase() + s.size.slice(1)} sub={`${s.amount} g`} onPress={() => setState(pickAmount(state, item, s.amount, 'size'))} />
                  ))}
                </View>
                <Text style={{ color: t.muted, fontSize: 12 }}>Standard sizes from the food database, not measured from your photo.</Text>
              </View>
            ) : null}
            {packages.length ? (
              <View style={styles.chips} accessibilityLabel="Package">
                {packages.map((p) => (
                  <Chip key={p.label} label={p.label} sub={`${fmt(p.amount)} ${item.package!.unit}`} onPress={() => setState(pickAmount(state, item, p.amount, 'package'))} />
                ))}
              </View>
            ) : null}
            <View style={styles.switchRow}>
              <Text style={{ color: t.text, flex: 1 }}>I weighed or measured this</Text>
              <Switch value={state.weighed} onValueChange={(v) => setState(setWeighed(state, v))} accessibilityLabel="I weighed or measured this" />
            </View>
            {next ? (
              <Card>
                <Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>
                  {kcal(itemNutrients(next).calories)} kcal · {amountLabel(next)}
                </Text>
              </Card>
            ) : null}
          </ScrollView>
          <View style={[styles.footer, { borderColor: t.border, backgroundColor: t.bg }]}>
            <Button
              title="Confirm"
              disabled={!next}
              onPress={() => {
                if (next) onConfirm(next);
              }}
            />
            <Button title="Cancel" variant="ghost" onPress={onClose} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function StepBtn({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label === '+' ? 'More' : 'Less'} onPress={onPress} style={[styles.step, { backgroundColor: t.track }]}>
      <Text style={{ color: t.text, fontSize: 20, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

function Chip({ label, sub, onPress }: { label: string; sub: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${sub}`} onPress={onPress} style={[styles.chip, { backgroundColor: t.card, borderColor: t.border }]}>
      <Text style={{ color: t.text, fontWeight: '600' }}>{label}</Text>
      <Text style={{ color: t.muted, fontSize: 12 }}>{sub}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 52 },
  headerBtn: { minWidth: 64, minHeight: 44, justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '600', flexShrink: 1 },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  amountRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 44, minWidth: 64, borderWidth: 1, borderRadius: 12, paddingHorizontal: space.md, paddingVertical: 6, alignItems: 'center', justifyContent: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  footer: { padding: space.lg, gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth },
});
