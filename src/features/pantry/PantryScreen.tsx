import { useState } from 'react';
import { View } from 'react-native';
import { Screen, ScreenHeader, Segmented, space } from '../../ui';
import { MealIdeas } from './components/MealIdeas';
import { PantryList } from './components/PantryList';

type Tab = 'pantry' | 'ideas';

const TABS: { value: Tab; label: string }[] = [
  { value: 'ideas', label: 'Meal ideas' },
  { value: 'pantry', label: 'My pantry' },
];

export default function PantryScreen() {
  const [tab, setTab] = useState<Tab>('ideas');
  return (
    <Screen scroll={false} padded={false} header={<ScreenHeader title="Pantry" />}>
      <View style={{ marginHorizontal: space.lg, marginTop: space.xs }}>
        <Segmented options={TABS} value={tab} onChange={setTab} />
      </View>
      {tab === 'ideas' ? <MealIdeas onAddFood={() => setTab('pantry')} /> : <PantryList />}
    </Screen>
  );
}
