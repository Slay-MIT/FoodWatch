import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { grams as fmtGrams, kcal } from '../../../lib/format';
import type { FoodItem } from '../../../types/log';
import { scaleNutrients } from '../../../types/nutrition';
import { Button, Card, NumberField, radius, space, useTheme } from '../../../ui';
import { buildReplacement, planReplacementAmount, previewReplacement } from '../replace';
import { FoodSearch } from './FoodSearch';

const SOURCE_LABEL = (s: FoodItem['source']) =>
  s.kind === 'usda' ? 'USDA' : s.kind === 'katori' ? 'Katori Indian dishes' : s.kind === 'manual' ? { custom: 'Your food', catalog: 'Common foods', barcode: 'Scanned food', pantry: 'Your pantry' }[s.from] : 'AI estimate';

/** The old food being replaced (replace mode), or nothing (add mode). */
type Props = {
  visible: boolean;
  /** Food being replaced; omit to add a new food. */
  current?: FoodItem;
  onClose: () => void;
  /** Replace: the finished item (keeps the row id). Add: the new item. */
  onConfirm: (item: FoodItem, amountEdited: boolean) => void;
  /** Add mode only: fall back to typing the nutrition by hand. */
  onManual?: () => void;
};

/**
 * One bottom sheet for "Replace food" and "Add food": search the offline foods, pick one, set the
 * amount, see old vs new (replace) and confirm. Nothing is applied until the confirm button; Cancel
 * leaves the meal untouched. The amount starts at the old weight when that weight is real.
 */
export function FoodPickerSheet({ visible, current, onClose, onConfirm, onManual }: Props) {
  const t = useTheme();
  const [picked, setPicked] = useState<FoodItem>();
  const [amount, setAmount] = useState('');
  const [touched, setTouched] = useState(false);
  const replacing = !!current;

  const close = () => {
    setPicked(undefined);
    setTouched(false);
    onClose();
  };
  const choose = (item: FoodItem) => {
    const plan = current ? planReplacementAmount(current, item) : { grams: item.grams, needsConfirm: false };
    setPicked(item);
    setAmount(String(Math.round(plan.grams * 10) / 10));
    setTouched(false);
  };

  const g = parseFloat(amount.replace(',', '.'));
  const needsConfirm = !!(current && picked && planReplacementAmount(current, picked).needsConfirm);
  const valid = !!picked && g > 0 && (!needsConfirm || touched);
  const next = picked && g > 0 ? (current ? buildReplacement(current, picked, g, touched) : { ...picked, grams: g, portion: g === picked.grams ? picked.portion : `${Math.round(g * 10) / 10} g` }) : undefined;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['bottom']}>
        <View style={[styles.header, { borderColor: t.border }]}>
          <Pressable onPress={picked ? () => setPicked(undefined) : close} hitSlop={8} style={styles.headerBtn} accessibilityRole="button">
            <Text style={{ color: t.accent, fontSize: 17 }}>{picked ? 'Back' : 'Cancel'}</Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: t.text }]} accessibilityRole="header">
            {replacing ? 'Replace food' : 'Add food'}
          </Text>
          <View style={styles.headerBtn} />
        </View>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {!picked ? (
              <>
                {current ? (
                  <Card style={{ gap: 2 }}>
                    <Text style={{ color: t.muted, fontSize: 13 }}>Replacing</Text>
                    <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{current.name}</Text>
                    <Text style={{ color: t.muted }}>
                      {fmtGrams(current.grams)} · {kcal(scaleNutrients(current.per100g, current.grams / 100).calories)} kcal
                    </Text>
                  </Card>
                ) : null}
                <FoodSearch
                  onPick={choose}
                  autoFocus
                  usdaLimit={12}
                  pickHint={replacing ? 'Selects this as the replacement' : 'Selects this food to add'}
                  emptyHint={onManual ? 'No matches. Try another word, or enter the nutrition by hand.' : 'No matches. Try another word.'}
                />
                {onManual ? <Button title="Enter nutrition by hand" variant="secondary" onPress={() => { close(); onManual(); }} /> : null}
              </>
            ) : (
              <>
                <Card style={{ gap: 2 }}>
                  <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{picked.name}</Text>
                  <Text style={{ color: t.muted, fontSize: 13 }}>
                    {SOURCE_LABEL(picked.source)} · {kcal(picked.per100g.calories)} kcal · {Math.round(picked.per100g.protein * 10) / 10} g protein per 100 g
                  </Text>
                </Card>
                <NumberField
                  label="Amount"
                  unit="g"
                  value={amount}
                  onChangeText={(s) => {
                    setAmount(s);
                    setTouched(true);
                  }}
                  accessibilityLabel="Amount in grams"
                />
                {needsConfirm ? (
                  <Text style={{ color: t.warn, fontSize: 14 }}>
                    The old amount ({current!.portion || fmtGrams(current!.grams)}) has no reliable weight, so it was not carried over. Enter how many grams you ate.
                  </Text>
                ) : null}
                {current && next ? <Comparison before={current} after={next} /> : null}
                {!current && next ? (
                  <Text style={{ color: t.muted, fontVariant: ['tabular-nums'] }}>
                    {kcal(scaleNutrients(next.per100g, next.grams / 100).calories)} kcal for {fmtGrams(next.grams)}
                  </Text>
                ) : null}
              </>
            )}
          </ScrollView>
          {picked ? (
            <View style={[styles.footer, { borderColor: t.border, backgroundColor: t.bg }]}>
              <Button
                title={replacing ? 'Replace food' : 'Add to meal'}
                disabled={!valid}
                onPress={() => {
                  if (next) onConfirm(next, touched);
                  setPicked(undefined);
                  setTouched(false);
                }}
              />
              <Button title="Cancel" variant="ghost" onPress={close} />
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function Comparison({ before, after }: { before: FoodItem; after: FoodItem }) {
  const t = useTheme();
  const rows = previewReplacement(before, after);
  const fmt = (key: string, n: number) => (key === 'calories' ? `${kcal(n)} kcal` : fmtGrams(n));
  const sign = (key: string, d: number) => {
    const r = key === 'calories' ? Math.round(d) : Math.round(d * 10) / 10;
    return r === 0 ? 'no change' : `${r > 0 ? '+' : '−'}${key === 'calories' ? Math.abs(r) : fmtGrams(Math.abs(r))}`;
  };
  return (
    <Card style={{ gap: space.sm }}>
      <Text style={{ color: t.muted, fontSize: 13 }} accessibilityRole="header">
        {before.name} → {after.name}
      </Text>
      {rows.map((r) => (
        <View key={r.key} style={styles.cmpRow} accessible accessibilityLabel={`${r.label}: ${fmt(r.key, r.before)} to ${fmt(r.key, r.after)}, ${sign(r.key, r.delta)}`}>
          <Text style={{ color: t.text, width: 76 }}>{r.label}</Text>
          <Text style={{ color: t.muted, flex: 1, fontVariant: ['tabular-nums'] }}>
            {fmt(r.key, r.before)} → {fmt(r.key, r.after)}
          </Text>
          <Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>{sign(r.key, r.delta)}</Text>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 52 },
  headerBtn: { minWidth: 64, minHeight: 44, justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '600' },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  footer: { padding: space.lg, gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth },
  cmpRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28, borderRadius: radius.sm },
});
