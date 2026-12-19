import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { getSettings, loadSettings } from '../../../lib/settings';
import { searchUsdaList, type UsdaMatch } from '../../../lib/usda';
import type { FoodItem } from '../../../types/log';
import type { Nutrients, NutritionFacts } from '../../../types/nutrition';
import { radius, space, useTheme } from '../../../ui';
import { searchCatalog } from '../../pantry/foodCatalog';
import { usePantry } from '../../pantry/pantryStore';
import { itemFromFood, searchMyFoods, type MyFood } from '../convert';
import { useMyFoods } from '../myFoods';

type Row = {
  key: string;
  name: string;
  per100g: NutritionFacts | Nutrients;
  servingGrams?: number;
  source: FoodItem['source'];
  myFood?: MyFood;
};

/**
 * Search box over every food source the app has, without a photo:
 * the user's saved foods, the pantry, the built-in list, and USDA FoodData Central.
 * Tapping a result adds it with a default amount the user can then adjust.
 */
export function FoodSearch({
  onPick,
  onEditMyFood,
}: {
  onPick: (item: FoodItem, myFood?: MyFood) => void;
  /** Long-press on a saved food. */
  onEditMyFood: (food: MyFood) => void;
}) {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const myFoods = useMyFoods();
  const { items: pantry } = usePantry();
  const [usda, setUsda] = useState<UsdaMatch[]>([]);
  const [usdaBusy, setUsdaBusy] = useState(false);
  const [usdaFailed, setUsdaFailed] = useState(false);
  const q = query.trim();

  // USDA needs the network; search it only after a pause in typing.
  useEffect(() => {
    if (q.length < 3) {
      setUsda([]);
      setUsdaBusy(false);
      setUsdaFailed(false);
      return;
    }
    let alive = true;
    setUsdaBusy(true);
    const timer = setTimeout(async () => {
      await loadSettings().catch(() => {});
      const found = await searchUsdaList(q, getSettings().usdaKey, 6).catch(() => []);
      if (!alive) return;
      setUsda(found);
      setUsdaFailed(found.length === 0);
      setUsdaBusy(false);
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q]);

  const sections = useMemo(() => {
    const mine: Row[] = searchMyFoods(myFoods, q, q ? 6 : 8).map((f) => ({
      key: `my-${f.id}`,
      name: f.name,
      per100g: f.per100g,
      servingGrams: f.servingGrams,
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
        servingGrams: p.unit === 'pcs' ? p.gramsPerPiece ?? 100 : undefined,
        source: { kind: 'manual', from: 'pantry' },
      }));
    const builtIn: Row[] = searchCatalog(q, 6).map((c) => ({
      key: `cat-${c.id}`,
      name: c.name,
      per100g: c.per100g,
      servingGrams: c.gramsPerPiece,
      source: { kind: 'manual', from: 'catalog' },
    }));
    const fromUsda: Row[] = usda.map((u) => ({
      key: `usda-${u.fdcId}`,
      name: u.description,
      per100g: u.per100g,
      source: { kind: 'usda', fdcId: u.fdcId, description: u.description },
    }));
    return [
      { title: 'My foods', rows: mine },
      { title: 'In your pantry', rows: inPantry },
      { title: 'Common foods', rows: builtIn },
      { title: 'USDA food database', rows: fromUsda },
    ];
  }, [myFoods, pantry, usda, q]);

  const pick = (r: Row) => {
    onPick(itemFromFood(r, r.source), r.myFood);
    setQuery('');
  };

  const nothing = q.length > 0 && sections.every((s) => s.rows.length === 0) && !usdaBusy;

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
                  onLongPress={r.myFood ? () => onEditMyFood(r.myFood!) : undefined}
                  style={({ pressed }) => [
                    styles.row,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border },
                    pressed && { backgroundColor: t.pressed },
                  ]}
                  accessibilityRole="button"
                  accessibilityHint={r.myFood ? 'Adds it to this meal. Long press to edit.' : 'Adds it to this meal'}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={1}>
                      {r.name}
                    </Text>
                    <Text style={{ color: t.muted, fontSize: 13 }}>
                      {Math.round(r.per100g.calories)} kcal · {Math.round(r.per100g.protein * 10) / 10} g protein per 100 g
                      {r.servingGrams ? ` · serving ${Math.round(r.servingGrams)} g` : ''}
                    </Text>
                  </View>
                  <Ionicons name="add-circle" size={24} color={t.accent} />
                </Pressable>
              ))}
            </View>
          </View>
        ) : null,
      )}

      {usdaBusy ? <ActivityIndicator color={t.muted} style={{ marginTop: space.sm }} /> : null}
      {nothing ? (
        <Text style={{ color: t.muted, fontSize: 14, textAlign: 'center', marginTop: space.sm }}>
          {usdaFailed ? 'No matches (or the USDA search is offline). ' : 'No matches. '}Use Custom food to enter it yourself.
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
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.md },
});
