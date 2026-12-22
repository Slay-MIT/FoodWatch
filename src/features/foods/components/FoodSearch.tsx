import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { searchUsdaList } from '../../../lib/usda';
import type { FoodItem, ServingRef } from '../../../types/log';
import type { Nutrients, NutritionFacts } from '../../../types/nutrition';
import { radius, space, useTheme } from '../../../ui';
import { searchCatalog } from '../../pantry/foodCatalog';
import { usePantry } from '../../pantry/pantryStore';
import { itemFromFood, quantityKind, searchMyFoods, type FoodBasis, type MyFood } from '../convert';
import { useMyFoods } from '../myFoods';
import { searchKatori } from '../replace';

const PER = { gram: 'per 100 g', legacy: 'per 100 g', 'serving-unknown': 'per serving', per100ml: 'per 100 ml' } as const;

type Row = {
  key: string;
  name: string;
  per100g: NutritionFacts | Nutrients;
  servingGrams?: number;
  servingLabel?: string;
  basis?: FoodBasis;
  servingMl?: number;
  packageGrams?: number;
  packageMl?: number;
  servingFrom?: ServingRef['from'];
  sizes?: boolean;
  source: FoodItem['source'];
  myFood?: MyFood;
};

/**
 * Search box over every food source the app has, without a photo:
 * the user's saved foods, the pantry, the built-in list, and the USDA FoodData
 * Central table built into the app (all on the phone, so results show as you type).
 * Tapping a result adds it with a default amount the user can then adjust.
 */
export function FoodSearch({
  onPick,
  onEditMyFood,
  pickHint = 'Adds it to this meal',
  autoFocus,
  usdaLimit = 6,
  emptyHint = 'No matches. Use Custom food to enter it yourself.',
}: {
  onPick: (item: FoodItem, myFood?: MyFood) => void;
  /** Long-press on a saved food. Without it, saved foods have no long-press. */
  onEditMyFood?: (food: MyFood) => void;
  /** Spoken hint for a result (the replace sheet says it picks the replacement). */
  pickHint?: string;
  autoFocus?: boolean;
  /** How many USDA results to show (the replace sheet shows more preparations). */
  usdaLimit?: number;
  emptyHint?: string;
}) {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const myFoods = useMyFoods();
  const { items: pantry } = usePantry();
  const q = query.trim();

  const sections = useMemo(() => {
    const mine: Row[] = searchMyFoods(myFoods, q, q ? 6 : 8).map((f) => ({
      key: `my-${f.id}`,
      name: f.name,
      per100g: f.per100g,
      servingGrams: f.servingGrams,
      basis: f.basis,
      servingMl: f.servingMl,
      packageGrams: f.packageGrams,
      packageMl: f.packageMl,
      servingFrom: f.from === 'barcode' ? 'package' : 'saved',
      source: { kind: 'manual', from: f.from },
      myFood: f,
    }));
    if (!q) return [{ title: 'Recent', rows: mine }];
    const lower = q.toLowerCase();
    const inPantry: Row[] = pantry
      .filter((p) => p.name.toLowerCase().includes(lower))
      .slice(0, 4)
      .map((p) => ({
        key: `pantry-${p.id}`,
        name: p.name,
        per100g: p.per100g,
        // A piece weight is used only when the pantry item has one; no weight is assumed.
        servingGrams: p.unit === 'pcs' ? p.gramsPerPiece : undefined,
        servingLabel: '1 piece',
        basis: p.unit === 'ml' ? 'per100ml' : undefined,
        servingFrom: 'pantry',
        source: { kind: 'manual', from: 'pantry' },
      }));
    const builtIn: Row[] = searchCatalog(q, 6).map((c) => ({
      key: `cat-${c.id}`,
      name: c.name,
      per100g: c.per100g,
      servingGrams: c.gramsPerPiece,
      servingLabel: '1 piece',
      servingFrom: 'catalog',
      source: { kind: 'manual', from: 'catalog' },
    }));
    // USDA's table is searched from two letters on; one letter matches thousands of foods.
    const fromUsda: Row[] = (q.length >= 2 ? searchUsdaList(query, usdaLimit) : []).map((u) => ({
      key: `usda-${u.fdcId}`,
      name: u.description,
      per100g: u.per100g,
      servingGrams: u.portion?.grams,
      servingLabel: u.portion?.label,
      servingFrom: 'usda',
      source: { kind: 'usda', fdcId: u.fdcId, description: u.description },
    }));
    const indian: Row[] = searchKatori(q, 4).map((k) => ({
      key: `katori-${k.dish}`,
      name: k.name,
      per100g: k.per100g,
      servingGrams: k.servingGrams,
      servingLabel: k.servingLabel.replace(/\s*\(.*\)\s*$/, ''),
      servingFrom: 'katori',
      sizes: true,
      source: { kind: 'katori', dish: k.dish },
    }));
    return [
      { title: 'My foods', rows: mine },
      { title: 'In your pantry', rows: inPantry },
      { title: 'Common foods', rows: builtIn },
      { title: 'Indian dishes (Katori)', rows: indian },
      { title: 'USDA foods', rows: fromUsda },
    ];
  }, [myFoods, pantry, q, query, usdaLimit]);

  const pick = (r: Row) => {
    onPick(itemFromFood(r, r.source), r.myFood);
    setQuery('');
  };

  const nothing = q.length > 0 && sections.every((s) => s.rows.length === 0);

  return (
    <View style={{ gap: space.sm }}>
      <View style={[styles.box, { backgroundColor: t.card, borderColor: t.border }]}>
        <Ionicons name="search" size={18} color={t.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search foods"
          placeholderTextColor={t.faint}
          style={[styles.input, { color: t.text }]}
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          accessibilityLabel="Search foods"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={t.faint} />
          </Pressable>
        ) : null}
      </View>

      {sections.map((s) =>
        s.rows.length ? (
          <View key={s.title} style={{ gap: 2 }}>
            <Text style={[styles.section, { color: t.muted }]}>{s.title}</Text>
            <View style={[styles.list, { backgroundColor: t.card, borderColor: t.border }]}>
              {s.rows.map((r, i) => (
                <Pressable
                  key={r.key}
                  onPress={() => pick(r)}
                  onLongPress={r.myFood && onEditMyFood ? () => onEditMyFood(r.myFood!) : undefined}
                  style={({ pressed }) => [
                    styles.row,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border },
                    pressed && { backgroundColor: t.pressed },
                  ]}
                  accessibilityRole="button"
                  accessibilityHint={r.myFood && onEditMyFood ? `${pickHint}. Long press to edit.` : pickHint}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={2}>
                      {r.name}
                    </Text>
                    <Text style={{ color: t.muted, fontSize: 13 }}>
                      {Math.round(r.per100g.calories)} kcal · {Math.round(r.per100g.protein * 10) / 10} g protein {PER[quantityKind(r)]}
                      {r.servingGrams ? ` · ${r.servingLabel ?? 'serving'} (${Math.round(r.servingGrams)} g)` : ''}
                    </Text>
                  </View>
                  <Ionicons name="add-circle" size={24} color={t.accent} />
                </Pressable>
              ))}
            </View>
          </View>
        ) : null,
      )}

      {nothing ? (
        <Text style={{ color: t.muted, fontSize: 14, textAlign: 'center', marginTop: space.sm }}>
          {emptyHint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md },
  input: { flex: 1, fontSize: 17, paddingVertical: 12 },
  section: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: space.md, marginBottom: 4, paddingHorizontal: space.xs },
  list: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: 10, paddingHorizontal: space.md },
});
