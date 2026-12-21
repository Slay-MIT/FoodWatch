import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, AppState, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DaySummary } from '../../components/DaySummary';
import { activityText, useDayBudget, WorkoutsCard } from '../../features/health';
import { DownloadNotice, loadScannerState, useScanner } from '../../features/scanner';
import { useTheme } from '../../components/theme';
import { QuickRelog } from '../../features/relog';
import { dayKey, dayLabel, longDate, mealForTime, shiftDay } from '../../lib/dates';
import { grams, kcal } from '../../lib/format';
import { dayNutrients, deleteEntry, entryNutrients, useDayEntries } from '../../lib/logStore';
import { logMealAgain } from '../../lib/logAgainUi';
import { describeError } from '../../lib/errors';
import { MEAL_LABELS, MEALS, type LogEntry } from '../../types/log';
import { EmptyState, ScreenHeader, SkeletonCard } from '../../ui';

export default function TodayScreen() {
  const t = useTheme();
  const [date, setDate] = useState(dayKey());
  // The calendar's "Open day" jumps here with ?date=YYYY-MM-DD.
  const params = useLocalSearchParams<{ date?: string }>();
  useEffect(() => {
    if (!params.date) return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.date <= dayKey()) setDate(params.date);
    // Clear it once used: otherwise opening the same day again from the calendar or
    // trends doesn't change the param, the effect doesn't run, and Today stays put.
    router.setParams({ date: undefined });
  }, [params.date]);
  // Left open overnight, the screen moves on to the new day instead of staying on
  // yesterday (only if it was showing today; a past day you picked stays put).
  const shownToday = useRef(dayKey());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      const now = dayKey();
      if (now !== shownToday.current) {
        setDate((d) => (d === shownToday.current ? now : d));
        shownToday.current = now;
      }
    });
    return () => sub.remove();
  }, []);
  const entries = useDayEntries(date);
  // The calorie goal here is the day's budget, with any Apple Health adjustment already in it.
  const { goals, budget, reading, health } = useDayBudget(date);
  const activityNote = activityText(health, reading, budget);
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

  // A quick double tap would push the screen twice (two Log a meal sheets on top of each other).
  const lastNav = useRef(0);
  const go = (open: () => void) => {
    const now = Date.now();
    if (now - lastNav.current < 800) return;
    lastNav.current = now;
    open();
  };
  const openAdd = (source: 'camera' | 'library') => go(() => router.push({ pathname: '/add', params: { source, date } }));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader
        title={dayLabel(date)}
        subtitle={longDate(date)}
        onTitlePress={isToday ? undefined : () => setDate(dayKey())}
        titleAccessibilityHint="Goes back to today"
        // Places on the left, the day stepper as a pair on the right, so the arrows
        // aren't wedged between unrelated buttons.
        left={[
          { icon: 'calendar-outline', onPress: () => go(() => router.push({ pathname: '/calendar', params: { date } })), accessibilityLabel: 'Open calendar' },
          { icon: 'stats-chart-outline', onPress: () => go(() => router.push({ pathname: '/trends', params: { date } })), accessibilityLabel: 'Open trends' },
        ]}
        right={[
          { icon: 'chevron-back', onPress: () => setDate(shiftDay(date, -1)), accessibilityLabel: 'Previous day' },
          { icon: 'chevron-forward', onPress: () => setDate(shiftDay(date, 1)), accessibilityLabel: 'Next day', disabled: isToday },
        ]}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <DaySummary totals={totals} goals={goals} activityNote={activityNote} />

        {reading ? <WorkoutsCard workouts={reading.workouts} /> : null}

        {isToday ? <QuickRelog date={date} meal={mealForTime()} undo /> : null}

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
          onPress={() => go(() => router.push({ pathname: '/log-food', params: { date } }))}
          style={[styles.fabSmall, { backgroundColor: t.card, borderColor: t.border }]}
          accessibilityLabel="Add food without a photo"
        >
          <Ionicons name="create-outline" size={22} color={t.text} />
        </Pressable>
        <Pressable onPress={() => openAdd('library')} style={[styles.fabSmall, { backgroundColor: t.card, borderColor: t.border }]} accessibilityLabel="Choose a photo">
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

/** Long press on a meal: log it again or delete it, without opening it. */
function entryActions(entry: LogEntry) {
  const today = entry.date === dayKey();
  const again = today ? 'Log again' : 'Log again today';
  const run = async (choice: 'again' | 'delete') => {
    if (choice === 'again') return void (await logMealAgain(entry));
    try {
      await deleteEntry(entry.date, entry.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      Alert.alert('Could not delete', describeError(e));
    }
  };
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      { title: entry.title, options: [again, 'Delete', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) void run('again');
        if (i === 1) void run('delete');
      },
    );
  } else {
    Alert.alert(entry.title, undefined, [
      { text: again, onPress: () => void run('again') },
      { text: 'Delete', style: 'destructive', onPress: () => void run('delete') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }
}

function EntryRow({ entry }: { entry: LogEntry }) {
  const t = useTheme();
  const n = entryNutrients(entry);
  const itemNames = entry.items.map((i) => i.name).join(', ');
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/entry', params: { date: entry.date, id: entry.id } })}
      onLongPress={() => entryActions(entry)}
      accessibilityHint="Opens the meal. Long press to log it again or delete it."
      style={({ pressed }) => [styles.entry, { backgroundColor: t.card, borderColor: t.border }, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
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
        {itemNames && itemNames !== entry.title ? (
          <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={1}>
            {itemNames}
          </Text>
        ) : null}
        <Text style={{ color: t.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>
          P {grams(n.protein)} · C {grams(n.carbs)} · F {grams(n.fat)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={{ color: t.text, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{kcal(n.calories)}</Text>
        <Text style={{ color: t.muted, fontSize: 12 }}>kcal</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 18 },
  mealHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  mealTitle: { fontSize: 18, fontWeight: '700' },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, borderWidth: 1 },
  thumb: { width: 56, height: 56, borderRadius: 10 },
  fabRow: { position: 'absolute', right: 16, bottom: 16, flexDirection: 'row', gap: 10, alignItems: 'center' },
  fab: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 20, height: 52, borderRadius: 26 },
  fabSmall: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
});
