import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';
import { DEFAULT_MEAL_CAPS, saveMealCaps, type MealCaps } from '../pantrySettings';
import type { MealType } from '../types';
import { usePantryStyles } from './theme';

const ROWS: { key: MealType; label: string }[] = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'snack', label: 'Snack' },
];

export function MealCapsEditor({ visible, caps, onClose }: { visible: boolean; caps: MealCaps; onClose: () => void }) {
  const { colors, s } = usePantryStyles();
  const [draft, setDraft] = useState<Record<MealType, string>>({ breakfast: '', lunch: '', dinner: '', snack: '' });

  useEffect(() => {
    if (visible) {
      setDraft({
        breakfast: String(caps.breakfast),
        lunch: String(caps.lunch),
        dinner: String(caps.dinner),
        snack: String(caps.snack),
      });
    }
  }, [visible, caps]);

  const save = async () => {
    const next = { ...caps };
    for (const r of ROWS) {
      const n = parseInt(draft[r.key], 10);
      if (Number.isFinite(n) && n >= 50 && n <= 3000) next[r.key] = n;
    }
    await saveMealCaps(next);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 16 }}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ fontSize: 16, color: colors.accent }}>Cancel</Text>
          </Pressable>
          <Text style={s.title}>Meal size limits</Text>
          <Pressable onPress={save} hitSlop={10}>
            <Text style={{ fontSize: 16, color: colors.accent, fontWeight: '600' }}>Save</Text>
          </Pressable>
        </View>
        <Text style={[s.muted, { marginHorizontal: 16, marginBottom: 8 }]}>
          The most calories a suggested meal can have. Meals are also kept within what's left of today's goal.
        </Text>
        {ROWS.map((r) => (
          <View key={r.key} style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
            <Text style={[s.title, { flex: 1 }]}>{r.label}</Text>
            <TextInput
              style={[s.input, { width: 100, textAlign: 'right' }]}
              keyboardType="number-pad"
              value={draft[r.key]}
              onChangeText={(t) => setDraft((d) => ({ ...d, [r.key]: t }))}
            />
            <Text style={[s.muted, { marginLeft: 8 }]}>kcal</Text>
          </View>
        ))}
        <Pressable onPress={() => saveMealCaps(DEFAULT_MEAL_CAPS).then(onClose)} style={{ alignItems: 'center', marginTop: 16 }}>
          <Text style={{ color: colors.muted }}>Reset to defaults</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
