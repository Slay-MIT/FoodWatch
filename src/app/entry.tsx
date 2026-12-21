import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ItemsEditor } from '../components/ItemsEditor';
import { MealPicker } from '../components/MealPicker';
import { TotalsLine } from '../components/TotalsLine';
import { useTheme } from '../components/theme';
import { dayKey, dayLabel } from '../lib/dates';
import { describeError } from '../lib/errors';
import { deleteEntry, itemNutrients, logAgain, updateEntry, useDayEntries } from '../lib/logStore';
import type { LogEntry } from '../types/log';
import { sumNutrients } from '../types/nutrition';
import { Button, ScreenHeader } from '../ui';

export default function EntryScreen() {
  const t = useTheme();
  const { date, id } = useLocalSearchParams<{ date: string; id: string }>();
  const entries = useDayEntries(date);
  const original = entries?.find((e) => e.id === id);
  const [draft, setDraft] = useState<LogEntry | undefined>(original);

  useEffect(() => {
    if (original && !draft) setDraft(original);
  }, [original, draft]);

  const dirty = !!draft && !!original && JSON.stringify(draft) !== JSON.stringify(original);

  // Leaving with unsaved edits (back button or swipe) asks first instead of dropping them.
  const allowLeave = usePreventRemove(dirty, ({ repeat }) => {
    Alert.alert('Discard changes?', 'Your edits to this meal are not saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: repeat },
    ]);
  });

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

  const totals = sumNutrients(draft.items.map(itemNutrients));
  const time = new Date(draft.time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  const save = async () => {
    try {
      await updateEntry(draft);
    } catch (e) {
      Alert.alert('Could not save', describeError(e));
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    allowLeave();
    back();
  };

  const isToday = draft.date === dayKey();
  const again = async () => {
    try {
      await logAgain(original ?? draft);
    } catch (e) {
      Alert.alert('Could not log it', describeError(e));
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    Alert.alert(isToday ? 'Logged again' : 'Added to today', `${draft.title} is in today's log.`);
  };

  const remove = () =>
    Alert.alert('Delete this meal?', 'It will be removed from your log.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteEntry(draft.date, draft.id);
          } catch (e) {
            Alert.alert('Could not delete', describeError(e));
            return;
          }
          allowLeave();
          back();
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
          maxLength={200}
          style={[styles.title, { color: t.text }]}
          accessibilityLabel="Meal name"
        />
        <TotalsLine n={totals} />
        <MealPicker value={draft.meal} onChange={(meal) => setDraft({ ...draft, meal })} />
        <ItemsEditor items={draft.items} onChange={(items) => setDraft({ ...draft, items })} />
        {dirty ? <Button title="Save changes" onPress={save} /> : null}
        {!dirty ? (
          <Button title={isToday ? 'Log again' : 'Log again today'} icon="repeat-outline" variant="secondary" onPress={again} />
        ) : null}
        <Button title="Delete meal" icon="trash-outline" variant="danger" onPress={remove} />
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16 },
  title: { fontSize: 22, fontWeight: '700', padding: 0 },
});
