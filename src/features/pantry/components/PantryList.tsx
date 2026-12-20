import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { usePantry } from '../pantryStore';
import type { PantryItem } from '../types';
import { ItemEditor } from './ItemEditor';
import { usePantryStyles } from './theme';

function daysLeft(date?: string): number | null {
  if (!date) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((Date.parse(date) - today.getTime()) / 86_400_000);
}

function qtyLabel(p: PantryItem): string {
  if (p.unit === 'pcs') return `${p.quantity} ${p.quantity === 1 ? 'piece' : 'pieces'}`;
  return `${p.quantity} ${p.unit}`;
}

export function PantryList() {
  const { colors, s } = usePantryStyles();
  const { items, loading } = usePantry();
  const [editing, setEditing] = useState<PantryItem | undefined>();
  const [open, setOpen] = useState(false);

  const sorted = [...items].sort((a, b) => (daysLeft(a.expiresOn) ?? 9999) - (daysLeft(b.expiresOn) ?? 9999) || a.name.localeCompare(b.name));

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={sorted}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingTop: 12, paddingBottom: 100 }}
        ListEmptyComponent={
          loading ? undefined : (
            <View style={{ padding: 32, alignItems: 'center' }}>
              <Text style={s.title}>Your pantry is empty</Text>
              <Text style={[s.muted, { textAlign: 'center', marginTop: 6 }]}>
                Add the food you have at home and you'll get meal ideas with calories and macros.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          const d = daysLeft(item.expiresOn);
          const soon = d !== null && d <= 2;
          return (
            <Pressable accessibilityRole="button"
              style={s.card}
              onPress={() => {
                setEditing(item);
                setOpen(true);
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={s.title}>{item.name}</Text>
                <Text style={{ fontSize: 15, color: colors.text }}>{qtyLabel(item)}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                <Text style={s.muted}>
                  {Math.round(item.per100g.calories)} kcal · {item.per100g.protein} g protein / 100 g
                </Text>
                {d !== null && (
                  <Text style={{ fontSize: 12, fontWeight: '600', color: soon ? colors.warn : colors.muted }}>
                    {d < 0 ? 'Past date' : d === 0 ? 'Use today' : `${d} d left`}
                  </Text>
                )}
              </View>
            </Pressable>
          );
        }}
      />
      <Pressable accessibilityRole="button"
        onPress={() => {
          setEditing(undefined);
          setOpen(true);
        }}
        style={[s.button, { position: 'absolute', left: 16, right: 16, bottom: 16 }]}
      >
        <Text style={s.buttonText}>Add food</Text>
      </Pressable>
      <ItemEditor visible={open} item={editing} onClose={() => setOpen(false)} />
    </View>
  );
}
