import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AmountUnit } from '../../../lib/amount';
import { kcal } from '../../../lib/format';
import { amountLabel, itemNutrients, withAmount } from '../../../lib/itemNutrition';
import type { FoodItem } from '../../../types/log';
import { Button, Card, NumberField, Segmented, space, Switch, useTheme } from '../../../ui';
import { amountIn, parsePortion, portionOrigin, portionUnits, quickServings, sizeOptions, type PortionInput } from '../portion';

const UNIT_LABEL: Record<AmountUnit, string> = { g: 'g', ml: 'ml', serving: 'servings' };
const fmt = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Compact portion editor for one food: type an amount (in g, ml or servings where the food has a documented
 * serving), step it, or pick Half / 1 / 1.5 / 2 servings or a database Small / Medium / Large. Nothing changes
 * until Confirm; no other item is touched. Confirm on an untouched estimate marks it confirmed by the person.
 */
export function PortionEditor({ visible, item, onClose, onConfirm }: { visible: boolean; item: FoodItem | undefined; onClose: () => void; onConfirm: (next: FoodItem) => void }) {
  const t = useTheme();
  const [unit, setUnit] = useState<AmountUnit>('g');
  const [text, setText] = useState('');
  const [input, setInput] = useState<PortionInput>('none');
  const [weighed, setWeighed] = useState(false);

  // Start from the item's own unit and amount each time it opens.
  useEffect(() => {
    if (!visible || !item) return;
    const u = portionUnits(item)[0];
    setUnit(u);
    setText(fmt(amountIn(item, u)));
    setInput('none');
    setWeighed(item.amountOrigin === 'measured');
  }, [visible, item]);

  if (!item) return null;
  const units = portionUnits(item);
  const parsed = parsePortion(item, unit, text);
  const next = parsed.ok ? withAmount(item, parsed.native, portionOrigin(item, parsed.native, input, unit, weighed)) : undefined;
  const quick = quickServings(item);
  const sizes = sizeOptions(item);
  const set = (native: number, how: PortionInput) => {
    setText(fmt(unit === 'serving' ? native / item.serving!.amount : native));
    setInput(how);
  };
  const stepBy = (dir: 1 | -1) => {
    const cur = parsed.ok ? parsed.native : amountIn(item, units[0]);
    const base = unit === 'serving' ? item.serving!.amount * 0.5 : unit === 'g' || unit === 'ml' ? (cur >= 50 ? 10 : 5) : 0.5;
    set(Math.max(cur + dir * base, 0), 'step');
  };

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
              <Segmented
                options={units.map((u) => ({ value: u, label: u === 'serving' ? 'Servings' : u }))}
                value={unit}
                onChange={(u) => {
                  // Same stored amount, shown in the other unit: nothing is recalculated or rounded away.
                  const native = parsed.ok ? parsed.native : amountIn(item, units[0]);
                  const shown = u === 'serving' ? native / item.serving!.amount : native;
                  setUnit(u);
                  setText(fmt(shown));
                }}
              />
            ) : null}
            <View style={styles.amountRow}>
              <StepBtn label="−" onPress={() => stepBy(-1)} />
              <NumberField
                label="Amount"
                unit={UNIT_LABEL[unit]}
                value={text}
                onChangeText={(s) => {
                  setText(s);
                  setInput('typed');
                }}
                error={!parsed.ok ? parsed.error : undefined}
                accessibilityLabel={`Amount in ${UNIT_LABEL[unit]}`}
              />
              <StepBtn label="+" onPress={() => stepBy(1)} />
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
                  <Chip key={q.servings} label={q.servings === 0.5 ? 'Half' : `${q.servings}×`} sub={`${fmt(q.amount)} ${item.serving!.unit}`} onPress={() => set(q.amount, 'quick')} />
                ))}
              </View>
            ) : null}
            {sizes.length ? (
              <View style={{ gap: space.xs }}>
                <View style={styles.chips} accessibilityLabel="Standard sizes">
                  {sizes.map((s) => (
                    <Chip key={s.size} label={s.size[0].toUpperCase() + s.size.slice(1)} sub={`${s.amount} g`} onPress={() => set(s.amount, 'size')} />
                  ))}
                </View>
                <Text style={{ color: t.muted, fontSize: 12 }}>Standard sizes from the food database, not measured from your photo.</Text>
              </View>
            ) : null}
            <View style={styles.switchRow}>
              <Text style={{ color: t.text, flex: 1 }}>I weighed or measured this</Text>
              <Switch value={weighed} onValueChange={setWeighed} accessibilityLabel="I weighed or measured this" />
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
