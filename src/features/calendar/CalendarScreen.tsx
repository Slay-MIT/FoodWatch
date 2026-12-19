import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DaySummary } from '../../components/DaySummary';
import { dayKey, dayLabel, shiftDay } from '../../lib/dates';
import { kcal } from '../../lib/format';
import { dayNutrients, entryNutrients, useDaysEntries } from '../../lib/logStore';
import { useSettings } from '../../lib/settings';
import { MEAL_LABELS, type LogEntry } from '../../types/log';
import { Card, EmptyState, SectionHeader, font, radius, space, useTheme, type Theme } from '../../ui';
import { currentStreak, dayStatus, daysInMonth, monthGrid, monthOf, shiftMonth, type DayStatus } from './goalStatus';

// GUESS: weeks start on Sunday, like the iOS Calendar app in the US.
const WEEK_START = 0 as const;
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const STATUS_LABEL: Record<DayStatus, string> = {
  met: 'Goals met',
  close: 'Close',
  missed: 'Missed',
  empty: 'Nothing logged',
};

function statusColor(t: Theme, s: DayStatus): string {
  if (s === 'met') return t.accent;
  if (s === 'close') return t.carbs;
  if (s === 'missed') return t.danger;
  return t.track;
}

/**
 * Month overview: each day is colored by whether that day's goals were met,
 * and tapping a day shows its totals and meals underneath.
 */
export default function CalendarScreen() {
  const t = useTheme();
  const dark = useColorScheme() === 'dark';
  const today = dayKey();
  const params = useLocalSearchParams<{ date?: string }>();
  const start = params.date && params.date <= today ? params.date : today;
  const [month, setMonth] = useState(monthOf(start));
  const [selected, setSelected] = useState(start);
  const { goals, profile } = useSettings();
  const goalKind = profile?.goal ?? 'maintain';

  // Load the shown month plus the days before it, so a streak can run back
  // across the month boundary. Capped at 60 days of lookback.
  const monthDays = useMemo(() => daysInMonth(month), [month]);
  const thisMonth = monthOf(today);
  const lookback = useMemo(() => Array.from({ length: 60 }, (_, i) => shiftDay(today, -i)), [today]);
  const keys = useMemo(() => Array.from(new Set([...monthDays, ...lookback, selected])), [monthDays, lookback, selected]);
  const loaded = useDaysEntries(keys);
  const byDay = new Map<string, LogEntry[] | undefined>(keys.map((k, i) => [k, loaded[i]]));

  const statusOf = (d: string): DayStatus | undefined => {
    const e = byDay.get(d);
    if (!e) return undefined;
    return dayStatus(dayNutrients(e), goals, e.length > 0, goalKind);
  };

  const pastDays = monthDays.filter((d) => d <= today);
  const logged = pastDays.filter((d) => (byDay.get(d)?.length ?? 0) > 0);
  const met = logged.filter((d) => statusOf(d) === 'met').length;
  const avg = logged.length ? logged.reduce((s, d) => s + dayNutrients(byDay.get(d)!).calories, 0) / logged.length : 0;
  const streak = currentStreak(statusOf, today, (d) => shiftDay(d, -1));

  const selectedEntries = byDay.get(selected);
  const selectedTotals = dayNutrients(selectedEntries ?? []);
  const selectedStatus = statusOf(selected) ?? 'empty';
  const onColor = dark ? '#000000' : '#FFFFFF';

  const [y, m] = month.split('-').map(Number);
  const monthTitle = new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const canGoNext = month < thisMonth;

  const pick = (d: string) => {
    void Haptics.selectionAsync().catch(() => {});
    setSelected(d);
  };

  const changeMonth = (by: number) => {
    const next = shiftMonth(month, by);
    setMonth(next);
    // Keep a day selected inside the visible month: today if it's there, else the last day.
    const days = daysInMonth(next);
    setSelected(next === thisMonth ? today : days[days.length - 1]);
  };

  // Own header inside the safe area (like Today) instead of the native stack
  // header, so the calendar can never slide underneath a translucent bar.
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back to Today"
          style={styles.headerSide}
        >
          <Ionicons name="chevron-back" size={24} color={t.accent} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: t.text }]} accessibilityRole="header">
          Calendar
        </Text>
        <View style={styles.headerSide} />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        <Card style={{ gap: space.md }}>
          <View style={styles.monthRow}>
            <Pressable onPress={() => changeMonth(-1)} hitSlop={12} accessibilityLabel="Previous month">
              <Ionicons name="chevron-back" size={22} color={t.text} />
            </Pressable>
            <Text style={[font.headline, { color: t.text }]}>{monthTitle}</Text>
            <Pressable
              onPress={() => canGoNext && changeMonth(1)}
              hitSlop={12}
              accessibilityLabel="Next month"
              disabled={!canGoNext}
              style={{ opacity: canGoNext ? 1 : 0.25 }}
            >
              <Ionicons name="chevron-forward" size={22} color={t.text} />
            </Pressable>
          </View>

          <View style={styles.week}>
            {WEEKDAYS.map((w, i) => (
              <Text key={i} style={[styles.weekday, { color: t.muted }]}>
                {w}
              </Text>
            ))}
          </View>

          {monthGrid(month, WEEK_START).map((week, wi) => (
            <View key={wi} style={styles.week}>
              {week.map((d, di) => {
                if (!d) return <View key={di} style={styles.cell} />;
                const future = d > today;
                const isToday = d === today;
                const s = future ? 'empty' : (statusOf(d) ?? 'empty');
                // Today is still in progress: only fill it once it's met.
                const shown: DayStatus = isToday && s !== 'met' ? 'empty' : s;
                const filled = shown !== 'empty';
                const isSel = d === selected;
                return (
                  <Pressable
                    key={di}
                    disabled={future}
                    onPress={() => pick(d)}
                    accessibilityRole="button"
                    accessibilityLabel={`${dayLabel(d)}, ${future ? 'upcoming' : STATUS_LABEL[s]}`}
                    accessibilityState={{ selected: isSel, disabled: future }}
                    style={styles.cell}
                  >
                    <View
                      style={[
                        styles.box,
                        { backgroundColor: future ? 'transparent' : statusColor(t, shown) },
                        isToday && { borderWidth: 2, borderColor: t.accent },
                        isSel && { borderWidth: 2.5, borderColor: t.text },
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayNum,
                          { color: future ? t.faint : filled ? onColor : t.text },
                          isToday && { fontWeight: '800' },
                        ]}
                      >
                        {Number(d.slice(8))}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}

          <View style={styles.legend}>
            {(['met', 'close', 'missed', 'empty'] as const).map((s) => (
              <View key={s} style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: statusColor(t, s) }]} />
                <Text style={[font.caption, { color: t.muted }]}>{STATUS_LABEL[s]}</Text>
              </View>
            ))}
          </View>
        </Card>

        <View style={styles.stats}>
          <Stat label="Goals met" value={`${met}/${logged.length}`} hint="logged days" />
          <Stat label="Avg calories" value={logged.length ? kcal(avg) : '–'} hint={`goal ${kcal(goals.calories)}`} />
          <Stat label="Streak" value={`${streak}`} hint={streak === 1 ? 'day' : 'days'} />
        </View>

        <SectionHeader
          title={`${dayLabel(selected)} · ${selected === today && selectedStatus !== 'met' ? 'In progress' : STATUS_LABEL[selectedStatus]}`}
          actionTitle="Open day"
          onAction={() => router.dismissTo({ pathname: '/', params: { date: selected } })}
        />
        {selectedEntries && selectedEntries.length > 0 ? (
          <View style={{ gap: space.md }}>
            <DaySummary totals={selectedTotals} goals={goals} />
            {selectedEntries.map((e) => {
              const n = entryNutrients(e);
              return (
                <Card key={e.id} onPress={() => router.push({ pathname: '/entry', params: { date: e.date, id: e.id } })} style={styles.entry}>
                  <View style={{ flex: 1 }}>
                    <Text style={[font.callout, { color: t.text, fontWeight: '600' }]} numberOfLines={1}>
                      {e.title}
                    </Text>
                    <Text style={[font.footnote, { color: t.muted }]}>{MEAL_LABELS[e.meal]}</Text>
                  </View>
                  <Text style={[font.callout, { color: t.text, fontVariant: ['tabular-nums'] }]}>{kcal(n.calories)} kcal</Text>
                  <Ionicons name="chevron-forward" size={16} color={t.faint} />
                </Card>
              );
            })}
          </View>
        ) : selectedEntries ? (
          <EmptyState icon="calendar-outline" title="Nothing logged on this day" />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  const t = useTheme();
  return (
    <Card style={styles.stat}>
      <Text style={[font.caption, { color: t.muted }]}>{label}</Text>
      <Text style={[font.title, { color: t.text, fontVariant: ['tabular-nums'] }]}>{value}</Text>
      <Text style={[font.caption, { color: t.muted }]}>{hint}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: 10 },
  headerSide: { width: 32 },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 22, fontWeight: '700' },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600' },
  cell: { flex: 1, aspectRatio: 1, padding: 3 },
  box: { flex: 1, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  dayNum: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  stats: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, gap: 2, alignItems: 'center', paddingVertical: space.md, paddingHorizontal: space.sm },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
});
