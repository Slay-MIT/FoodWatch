import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DaySummary } from '../../components/DaySummary';
import { DownloadNotice, loadScannerState, useScanner } from '../../features/scanner';
import { useTheme } from '../../components/theme';
import { dayKey, dayLabel, shiftDay } from '../../lib/dates';
import { grams, kcal } from '../../lib/format';
import { dayNutrients, entryNutrients, useDayEntries } from '../../lib/logStore';
import { useSettings } from '../../lib/settings';
import { MEAL_LABELS, MEALS, type LogEntry } from '../../types/log';
import { EmptyState, SkeletonCard } from '../../ui';

export default function TodayScreen() {
  const t = useTheme();
  const [date, setDate] = useState(dayKey());
  // The calendar's "Open day" jumps here with ?date=YYYY-MM-DD.
  const params = useLocalSearchParams<{ date?: string }>();
  useEffect(() => {
    if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.date <= dayKey()) setDate(params.date);
  }, [params.date]);
  const entries = useDayEntries(date);
  const { goals, loaded, anthropicKey } = useSettings();
  const totals = dayNutrients(entries ?? []);
  const isToday = date === dayKey();

  const scanner = useScanner();
  const [notice, setNotice] = useState(false);

  // One-time heads-up about the food scanner download. Read its state after the
  // first screen is up, and wait a moment so the notice doesn't cover the app
  // the instant it opens. Shown once; after that it lives in Settings.
  useEffect(() => {
    void loadScannerState();
  }, []);
  useEffect(() => {
    if (!scanner.loaded || scanner.noticeAnswered || scanner.phase !== 'not-downloaded') return;
    const timer = setTimeout(() => setNotice(true), 1200);
    return () => clearTimeout(timer);
  }, [scanner.loaded, scanner.noticeAnswered, scanner.phase]);

  const openAdd = (source: 'camera' | 'library') => router.push({ pathname: '/add', params: { source, date } });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => setDate(shiftDay(date, -1))} hitSlop={12} accessibilityLabel="Previous day">
          <Ionicons name="chevron-back" size={24} color={t.text} />
        </Pressable>
        <Pressable onPress={() => setDate(dayKey())} style={{ flex: 1, alignItems: 'center' }}>
          <Text style={[styles.title, { color: t.text }]}>{dayLabel(date)}</Text>
        </Pressable>
        <Pressable
          onPress={() => !isToday && setDate(shiftDay(date, 1))}
          hitSlop={12}
          accessibilityLabel="Next day"
          style={{ opacity: isToday ? 0.25 : 1 }}
        >
          <Ionicons name="chevron-forward" size={24} color={t.text} />
        </Pressable>
        <Pressable
          onPress={() => router.push({ pathname: '/calendar', params: { date } })}
          hitSlop={12}
          accessibilityLabel="Open calendar"
          style={[styles.calButton, { backgroundColor: t.card }]}
        >
          <Ionicons name="calendar-outline" size={20} color={t.accent} />
        </Pressable>
        <Pressable
          onPress={() => router.push({ pathname: '/trends', params: { date } })}
          hitSlop={12}
          accessibilityLabel="Open trends"
          style={[styles.calButton, { backgroundColor: t.card, marginLeft: 8 }]}
        >
          <Ionicons name="stats-chart-outline" size={18} color={t.accent} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loaded && !anthropicKey ? (
          <Pressable onPress={() => router.push('/settings')} style={[styles.banner, { backgroundColor: t.card, borderColor: t.accent }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Add your Anthropic API key</Text>
            <Text style={{ color: t.muted }}>FoodWatch needs it to recognize food in photos. Tap to open Settings.</Text>
          </Pressable>
        ) : null}

        <DaySummary totals={totals} goals={goals} />

        {MEALS.map((meal) => {
          const list = (entries ?? []).filter((e) => e.meal === meal);
          if (!list.length) return null;
          const mealCal = list.reduce((s, e) => s + entryNutrients(e).calories, 0);
          return (
            <View key={meal} style={{ gap: 8 }}>
              <View style={styles.mealHeader}>
                <Text style={[styles.mealTitle, { color: t.text }]}>{MEAL_LABELS[meal]}</Text>
                <Text style={{ color: t.muted, fontVariant: ['tabular-nums'] }}>{kcal(mealCal)} kcal</Text>
              </View>
              {list.map((e) => (
                <EntryRow key={e.id} entry={e} />
              ))}
            </View>
          );
        })}

        {entries === undefined ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : null}

        {entries && entries.length === 0 ? (
          <EmptyState
            icon={isToday ? 'camera-outline' : 'calendar-outline'}
            title={isToday ? 'Nothing logged yet today' : 'Nothing logged on this day'}
            message={
              isToday
                ? 'Tap Snap meal to photograph your food, or the pencil to search for a food or enter one yourself.'
                : 'Tap the pencil to add a food to this day.'
            }
          />
        ) : null}
        <View style={{ height: 96 }} />
      </ScrollView>

      <View style={styles.fabRow}>
        <Pressable
          onPress={() => router.push({ pathname: '/log-food', params: { date } })}
          style={[styles.fabSmall, { backgroundColor: t.card }]}
          accessibilityLabel="Add food without a photo"
        >
          <Ionicons name="create-outline" size={22} color={t.text} />
        </Pressable>
        <Pressable onPress={() => openAdd('library')} style={[styles.fabSmall, { backgroundColor: t.card }]} accessibilityLabel="Choose a photo">
          <Ionicons name="images-outline" size={22} color={t.text} />
        </Pressable>
        <Pressable onPress={() => openAdd('camera')} style={[styles.fab, { backgroundColor: t.accent }]} accessibilityLabel="Take a photo of a meal">
          <Ionicons name="camera" size={22} color={t.accentText} />
          <Text style={{ color: t.accentText, fontWeight: '700', fontSize: 16 }}>Snap meal</Text>
        </Pressable>
      </View>
      <DownloadNotice visible={notice} onClose={() => setNotice(false)} />
    </SafeAreaView>
  );
}

function EntryRow({ entry }: { entry: LogEntry }) {
  const t = useTheme();
  const n = entryNutrients(entry);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/entry', params: { date: entry.date, id: entry.id } })}
      style={[styles.entry, { backgroundColor: t.card }]}
    >
      {entry.photoUri ? (
        <Image source={{ uri: entry.photoUri }} style={styles.thumb} contentFit="cover" />
      ) : (
        <View style={[styles.thumb, { backgroundColor: t.track, alignItems: 'center', justifyContent: 'center' }]}>
          <Ionicons name="restaurant-outline" size={22} color={t.muted} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>
          {entry.title}
        </Text>
        <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={1}>
          {entry.items.map((i) => i.name).join(', ')}
        </Text>
        <Text style={{ color: t.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>
          P {grams(n.protein)} · C {grams(n.carbs)} · F {grams(n.fat)}
        </Text>
      </View>
      <Text style={{ color: t.text, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{kcal(n.calories)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  calButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginLeft: 14 },
  content: { padding: 16, gap: 18 },
  banner: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 4 },
  mealHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  mealTitle: { fontSize: 18, fontWeight: '700' },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14 },
  thumb: { width: 56, height: 56, borderRadius: 10 },
  fabRow: { position: 'absolute', right: 16, bottom: 16, flexDirection: 'row', gap: 10, alignItems: 'center' },
  fab: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 20, height: 52, borderRadius: 26 },
  fabSmall: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
