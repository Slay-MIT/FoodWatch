import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ItemsEditor } from '../components/ItemsEditor';
import { MealPicker } from '../components/MealPicker';
import { TotalsLine } from '../components/TotalsLine';
import { useTheme } from '../components/theme';
import { dayLabel } from '../lib/dates';
import { deleteEntry, itemNutrients, updateEntry, useDayEntries } from '../lib/logStore';
import type { LogEntry } from '../types/log';
import { sumNutrients } from '../types/nutrition';
import { ScreenHeader } from '../ui';

export default function EntryScreen() {
  const t = useTheme();
  const { date, id } = useLocalSearchParams<{ date: string; id: string }>();
  const entries = useDayEntries(date);
  const original = entries?.find((e) => e.id === id);
  const [draft, setDraft] = useState<LogEntry | undefined>(original);

  useEffect(() => {
    if (original && !draft) setDraft(original);
  }, [original, draft]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!draft) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
        <ScreenHeader title="Meal" left={{ icon: 'chevron-back', onPress: back, accessibilityLabel: 'Back' }} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: t.muted }}>{entries ? 'This meal was deleted.' : 'Loading…'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(original);
  const totals = sumNutrients(draft.items.map(itemNutrients));
  const time = new Date(draft.time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  const save = async () => {
    await updateEntry(draft);
    router.back();
  };

  const remove = () =>
    Alert.alert('Delete this meal?', 'It will be removed from your log.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteEntry(draft.date, draft.id);
          router.back();
        },
      },
    ]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader
        title="Meal"
        subtitle={`${dayLabel(draft.date)}, ${time}`}
        left={{ icon: 'chevron-back', onPress: back, accessibilityLabel: 'Back' }}
        right={dirty ? { label: 'Save', primary: true, onPress: save } : undefined}
      />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {draft.photoUri ? <Image source={{ uri: draft.photoUri }} style={styles.photo} contentFit="cover" /> : null}
        <TextInput
          value={draft.title}
          onChangeText={(title) => setDraft({ ...draft, title })}
          style={[styles.title, { color: t.text }]}
          accessibilityLabel="Meal name"
        />
        <TotalsLine n={totals} />
        <MealPicker value={draft.meal} onChange={(meal) => setDraft({ ...draft, meal })} />
        <ItemsEditor items={draft.items} onChange={(items) => setDraft({ ...draft, items })} />
        {dirty ? (
          <Pressable onPress={save} style={[styles.button, { backgroundColor: t.accent }]}>
            <Text style={{ color: t.accentText, fontWeight: '700', fontSize: 16 }}>Save changes</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={remove} style={[styles.button, { backgroundColor: t.card }]}>
          <Text style={{ color: t.danger, fontWeight: '600', fontSize: 16 }}>Delete meal</Text>
        </Pressable>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16 },
  title: { fontSize: 22, fontWeight: '700', padding: 0 },
  button: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
