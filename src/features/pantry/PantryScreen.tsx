import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MealIdeas } from './components/MealIdeas';
import { PantryList } from './components/PantryList';
import { usePantryStyles } from './components/theme';

type Tab = 'pantry' | 'ideas';

export default function PantryScreen() {
  const { colors } = usePantryStyles();
  const [tab, setTab] = useState<Tab>('ideas');
  const seg = (value: Tab, label: string) => {
    const on = tab === value;
    return (
      <Pressable
        onPress={() => setTab(value)}
        style={{ flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center', backgroundColor: on ? colors.card : 'transparent' }}
      >
        <Text style={{ fontWeight: on ? '600' : '400', color: colors.text }}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: 'row', margin: 16, marginBottom: 0, padding: 3, borderRadius: 11, backgroundColor: colors.border }}>
        {seg('ideas', 'Meal ideas')}
        {seg('pantry', 'My pantry')}
      </View>
      {tab === 'ideas' ? <MealIdeas /> : <PantryList />}
    </SafeAreaView>
  );
}
