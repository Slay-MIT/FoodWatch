import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { newId } from '../lib/id';
import { grams, kcal } from '../lib/format';
import { AMOUNT_LIMITS, MAX_ITEM_GRAMS, parseAmount } from '../lib/amount';
import { itemAmount, itemNutrients, withAmount } from '../lib/itemNutrition';
import type { ItemsEvent } from '../lib/mealDraft';
import type { FoodItem, ManualSource, NutritionSource } from '../types/log';
import { ZERO_NUTRIENTS } from '../types/nutrition';
import { FoodPickerSheet } from '../features/foods/components/FoodPickerSheet';
import { addFoodItem, replaceInList, undoReplacement, type ReplaceUndo } from '../features/foods/replace';
import { useTheme } from './theme';

export { MAX_ITEM_GRAMS };

/**
 * Editable list of foods: change grams, replace a food with another from the offline database,
 * rename (display label only), remove, or add one (search, or by hand as the fallback).
 */
export function ItemsEditor({
  items,
  onChange,
  allowAdd = true,
  disabled = false,
  canEdit,
  restorePrimary,
}: {
  items: FoodItem[];
  /** The new list; `event` says when it came from a replacement or its undo (the screen updates its title and main dish). */
  onChange: (items: FoodItem[], event?: ItemsEvent) => void;
  /** Show the "Add food" button. Off where the screen has its own add controls. */
  allowAdd?: boolean;
  /** A save is running or the draft is locked: foods can't be replaced, added or removed. */
  disabled?: boolean;
  /**
   * Checked at the moment of every change (replace, add, remove, rename, amount, undo), so a sheet that was
   * confirmed just as a save started or the draft locked can't change the meal. `disabled` only dims the screen.
   */
  canEdit?: () => boolean;
  /** Whether replacing this row switched the screen's main dish off (so Undo may switch it back on). */
  restorePrimary?: (id: string) => boolean;
}) {
  const t = useTheme();
  const [adding, setAdding] = useState<'closed' | 'search' | 'manual'>('closed');
  const [replacingId, setReplacingId] = useState<string>();
  const [undo, setUndo] = useState<ReplaceUndo>();
  const replacing = items.find((i) => i.id === replacingId);

  const allowed = () => !disabled && (canEdit ? canEdit() : true);
  /** Every change goes through here, so none can slip past a save or a lock. */
  const commit = (list: FoodItem[], event?: ItemsEvent): boolean => {
    if (!allowed()) return false;
    onChange(list, event);
    return true;
  };
  const update = (id: string, patch: (it: FoodItem) => FoodItem) => commit(items.map((it) => (it.id === id ? patch(it) : it)));

  const replaceWith = (next: FoodItem) => {
    const before = items.find((i) => i.id === next.id);
    const list = before ? replaceInList(items, next.id, next) : null;
    setReplacingId(undefined);
    if (!before || !list) return;
    if (commit(list, { type: 'replace', before, after: next })) setUndo({ before, after: next });
  };
  // Only offered while the replaced row is exactly as the replacement left it: newer edits are never overwritten.
  const undoable = undo && !disabled && undoReplacement(items, undo) ? undo : undefined;

  return (
    <View style={{ gap: 10 }}>
      {undoable ? (
        <View style={[styles.undoBar, { backgroundColor: t.accentSoft }]}>
          <Text style={{ color: t.text, flex: 1 }} numberOfLines={2}>
            Replaced {undoable.before.name} with {undoable.after.name}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo replacement"
            style={styles.undoBtn}
            onPress={() => {
              const list = undoReplacement(items, undoable);
              if (!list) return;
              if (commit(list, { type: 'undo', before: undoable.before, after: undoable.after, restorePrimary: !!restorePrimary?.(undoable.after.id) })) setUndo(undefined);
            }}
          >
            <Text style={{ color: t.accent, fontWeight: '700' }}>Undo</Text>
          </Pressable>
        </View>
      ) : null}
      {items.map((it) => (
        <ItemRow
          key={it.id}
          item={it}
          locked={disabled}
          onChange={(patch) => update(it.id, patch)}
          onReplace={() => allowed() && setReplacingId(it.id)}
          onRemove={() => commit(items.filter((x) => x.id !== it.id))}
        />
      ))}
      {!allowAdd ? null : adding === 'manual' ? (
        <ManualItemForm
          onCancel={() => setAdding('closed')}
          onAdd={(item) => {
            commit([...items, item]);
            setAdding('closed');
          }}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add food"
          disabled={disabled}
          onPress={() => allowed() && setAdding('search')}
          style={[styles.addBtn, { borderColor: t.border, opacity: disabled ? 0.45 : 1 }]}
        >
          <Text style={{ color: t.accent, fontWeight: '600' }}>+ Add food</Text>
        </Pressable>
      )}
      <FoodPickerSheet
        visible={!!replacing && !disabled}
        current={replacing}
        onClose={() => setReplacingId(undefined)}
        onConfirm={replaceWith}
      />
      <FoodPickerSheet
        visible={adding === 'search' && !disabled}
        onClose={() => setAdding('closed')}
        onManual={() => setAdding('manual')}
        onConfirm={(item) => {
          commit(addFoodItem(items, item));
          setAdding('closed');
        }}
      />
    </View>
  );
}

function ItemRow({ item, locked, onChange, onReplace, onRemove }: { item: FoodItem; locked: boolean; onChange: (p: (it: FoodItem) => FoodItem) => void; onReplace: () => void; onRemove: () => void }) {
  const t = useTheme();
  const n = itemNutrients(item);
  const { unit, amount } = itemAmount(item);
  const unitLabel = unit === 'serving' ? 'servings' : unit;
  const [amountText, setAmountText] = useState(String(amount));
  const [error, setError] = useState<string>();
  const [renaming, setRenaming] = useState(false);
  // Follow an amount set from outside this box (e.g. the Small / Medium / Large picker),
  // but leave it alone while the person is typing a value that already matches.
  useEffect(() => {
    setAmountText((text) => {
      const p = parseAmount(text, unit);
      return p.ok && p.value === amount ? text : String(amount);
    });
  }, [amount, unit]);

  const set = (value: number) => {
    setError(undefined);
    setAmountText(String(value));
    onChange((it) => withAmount(it, value));
  };
  const step = (dir: 1 | -1) => {
    const size = unit === 'serving' ? 0.5 : amount >= 50 ? 10 : 5;
    const raw = amount + dir * size;
    const next = unit === 'serving' ? Math.round(raw * 10) / 10 : Math.round(raw);
    const { min, max } = AMOUNT_LIMITS[unit];
    set(Math.min(Math.max(next, min), max));
  };

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.rowTop}>
        {renaming ? (
          <TextInput
            value={item.name}
            onChangeText={(name) => onChange((it) => ({ ...it, name }))}
            onEndEditing={() => setRenaming(false)}
            onBlur={() => setRenaming(false)}
            autoFocus
            maxLength={200}
            style={[styles.name, { color: t.text }]}
            accessibilityLabel="Food name (display label only)"
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.name}. Replace food`}
            accessibilityHint="Choose a different food. Nutrition updates."
            disabled={locked}
            onPress={onReplace}
            style={styles.nameBtn}
          >
            <Text style={[styles.name, { color: t.text, flexShrink: 1 }]} numberOfLines={2}>
              {item.name}
            </Text>
            <Ionicons name="swap-horizontal" size={18} color={t.accent} />
          </Pressable>
        )}
        <Text style={[styles.kcal, { color: t.text }]}>{kcal(n.calories)} kcal</Text>
      </View>
      {item.source.kind === 'ai' && item.per100g.calories <= 0 ? (
        <Text style={{ color: t.danger, fontSize: 13 }}>No nutrition found: replace it with a food from the list</Text>
      ) : (
        <Text style={{ color: t.muted, fontSize: 13 }}>
          {item.portion ? `${item.portion} · ` : ''}
          {sourceLabel(item.source)}
          {item.confidence === 'low' ? ' · check portion' : ''}
        </Text>
      )}
      <View style={styles.rowBottom}>
        <View style={styles.stepper}>
          <StepButton label="−" onPress={() => step(-1)} />
          <TextInput
            value={amountText}
            editable={!locked}
            onEndEditing={() => setAmountText(String(amount))}
            onChangeText={(s) => {
              setAmountText(s);
              const p = parseAmount(s, unit);
              if (p.ok) {
                setError(undefined);
                onChange((it) => withAmount(it, p.value));
              } else {
                setError(`Not changed. ${p.error}`);
              }
            }}
            keyboardType="decimal-pad"
            style={[styles.gramsInput, { color: t.text, borderColor: error ? t.danger : t.border }]}
            accessibilityLabel={unit === 'g' ? 'Grams' : unit === 'ml' ? 'Millilitres' : 'Servings'}
          />
          <Text style={{ color: t.muted }}>{unitLabel === 'servings' ? 'servings' : unitLabel}</Text>
          <StepButton label="+" onPress={() => step(1)} />
        </View>
      </View>
      {error ? (
        <Text style={{ color: t.danger, fontSize: 13 }} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Text style={{ color: t.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>
        Protein {grams(n.protein)} · Carbs {grams(n.carbs)} · Fat {grams(n.fat)}
      </Text>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={onReplace} disabled={locked} style={styles.action}>
          <Text style={{ color: t.accent, fontSize: 14, fontWeight: '600' }}>Replace food</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Rename (label only)" onPress={() => setRenaming(true)} disabled={locked} style={styles.action}>
          <Text style={{ color: t.muted, fontSize: 14 }}>Rename</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onRemove} disabled={locked} style={styles.action}>
          <Text style={{ color: t.danger, fontSize: 14 }}>Remove</Text>
        </Pressable>
      </View>
    </View>
  );
}

const MANUAL_LABELS: Record<ManualSource, string> = {
  custom: 'Entered by you',
  catalog: 'Common foods list',
  barcode: 'Barcode',
  pantry: 'From your pantry',
};

function sourceLabel(source: NutritionSource): string {
  if (source.kind === 'usda') return `USDA: ${source.description}`;
  if (source.kind === 'manual') return MANUAL_LABELS[source.from];
  if (source.kind === 'katori') return `Katori: ${source.dish}`;
  return 'AI estimate';
}

function StepButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.stepBtn, { backgroundColor: t.track }]} accessibilityLabel={label === '+' ? 'More grams' : 'Fewer grams'}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

const FIELDS = [
  { key: 'name', label: 'Food', numeric: false },
  { key: 'grams', label: 'Grams eaten', numeric: true },
  { key: 'calories', label: 'Calories (kcal) for that amount', numeric: true },
  { key: 'protein', label: 'Protein (g)', numeric: true },
  { key: 'carbs', label: 'Carbs (g)', numeric: true },
  { key: 'fat', label: 'Fat (g)', numeric: true },
] as const;

function ManualItemForm({ onAdd, onCancel }: { onAdd: (item: FoodItem) => void; onCancel: () => void }) {
  const t = useTheme();
  const [v, setV] = useState<Record<string, string>>({});
  const num = (k: string) => Math.min(Math.max(parseFloat((v[k] ?? '').replace(',', '.')) || 0, 0), MAX_ITEM_GRAMS * 10);
  const gramsParsed = parseAmount(v.grams ?? '', 'g');
  const valid = (v.name ?? '').trim() && gramsParsed.ok;

  const submit = () => {
    if (!gramsParsed.ok) return;
    const g = gramsParsed.value;
    const f = 100 / g;
    onAdd({
      id: newId(),
      name: v.name!.trim().slice(0, 200),
      grams: g,
      portion: '',
      confidence: 'high',
      source: { kind: 'manual', from: 'custom' },
      per100g: { ...ZERO_NUTRIENTS, calories: num('calories') * f, protein: num('protein') * f, carbs: num('carbs') * f, fat: num('fat') * f },
    });
  };

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      {FIELDS.map((fld) => (
        <View key={fld.key} style={{ gap: 2 }}>
          <Text style={{ color: t.muted, fontSize: 12 }}>{fld.label}</Text>
          <TextInput
            value={v[fld.key] ?? ''}
            onChangeText={(s) => setV({ ...v, [fld.key]: s })}
            keyboardType={fld.numeric ? 'decimal-pad' : 'default'}
            style={[styles.input, { color: t.text, borderColor: fld.key === 'grams' && v.grams && !gramsParsed.ok ? t.danger : t.border }]}
          />
          {fld.key === 'grams' && v.grams && !gramsParsed.ok ? <Text style={{ color: t.danger, fontSize: 13 }}>{gramsParsed.error}</Text> : null}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 16, justifyContent: 'flex-end', marginTop: 4 }}>
        <Pressable accessibilityRole="button" onPress={onCancel}>
          <Text style={{ color: t.muted }}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={submit} disabled={!valid} accessibilityState={{ disabled: !valid }}>
          <Text style={{ color: valid ? t.accent : t.muted, fontWeight: '600' }}>Add</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, padding: 14, gap: 6, borderWidth: 1 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 17, fontWeight: '600', padding: 0 },
  nameBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  actions: { flexDirection: 'row', gap: 4, marginTop: 2 },
  action: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' },
  undoBar: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingLeft: 14 },
  undoBtn: { minHeight: 44, minWidth: 56, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center' },
  kcal: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  rowBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  gramsInput: { minWidth: 56, borderWidth: 1, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 8, textAlign: 'center', fontVariant: ['tabular-nums'] },
  input: { borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, fontSize: 16 },
  addBtn: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, padding: 14, alignItems: 'center' },
});
