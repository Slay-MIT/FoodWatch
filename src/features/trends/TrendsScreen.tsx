import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { dayKey, dayLabel } from '../../lib/dates';
import { dayNutrients, useDaysEntries } from '../../lib/logStore';
import { useSettings } from '../../lib/settings';
import { Card, MacroBar, ScreenHeader, SectionHeader, Segmented, font, radius, space, useTheme, type Theme } from '../../ui';
import { dayStatus } from '../calendar/goalStatus';
import { BASE_GOAL_NOTE, useHealthStatus } from '../health';
import { BarChart, type Bar } from './BarChart';
import {
  METRIC_LABEL,
  METRIC_UNIT,
  changeFrom,
  macroShare,
  periodDays,
  shiftPeriod,
  summarize,
  type DayPoint,
  type Metric,
  type Range,
} from './trends';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const metricColor = (t: Theme, m: Metric) => t[m];
const fmt = (v: number) => Math.round(v).toLocaleString();
const fmtUnit = (v: number, m: Metric) => `${fmt(v)} ${METRIC_UNIT[m]}`;
const fmtTick = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : `${Math.round(v)}`);

function parse(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function periodTitle(range: Range, days: string[]): string {
  if (range === 'month') return parse(days[0]).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const a = parse(days[0]);
  const b = parse(days[days.length - 1]);
  const short: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  return `${a.toLocaleDateString(undefined, short)} – ${b.toLocaleDateString(undefined, short)}`;
}

/**
 * Weekly and monthly charts of calories and macros. Reads the same per-day log
 * the Today and Calendar screens use; nothing leaves the phone.
 */
export default function TrendsScreen() {
  const t = useTheme();
  const today = dayKey();
  const params = useLocalSearchParams<{ date?: string }>();
  const [range, setRange] = useState<Range>('week');
  const [metric, setMetric] = useState<Metric>('calories');
  const [anchor, setAnchor] = useState(params.date && params.date <= today ? params.date : today);
  const [selected, setSelected] = useState<string | undefined>();
  const { goals, profile } = useSettings();
  const goalKind = profile?.goal ?? 'maintain';
  // History is judged against the stored goal; Apple Health activity isn't added to past
  // days (no goal history is kept). Say so whenever Today's budget can differ from it.
  const health = useHealthStatus();
  const baseGoalOnly = health.status === 'on' && health.adjust;
  const goalWord = baseGoalOnly ? 'Base goal' : 'Goal';

  const days = useMemo(() => periodDays(range, anchor), [range, anchor]);
  const prevDays = useMemo(() => periodDays(range, shiftPeriod(range, anchor, -1)), [range, anchor]);
  const keys = useMemo(() => [...days, ...prevDays], [days, prevDays]);
  const loaded = useDaysEntries(keys);

  const toPoint = (day: string, i: number): DayPoint => {
    const e = loaded[i];
    return { day, totals: dayNutrients(e ?? []), logged: (e?.length ?? 0) > 0 };
  };
  const points = days.map((d, i) => toPoint(d, i));
  const prevPoints = prevDays.map((d, i) => toPoint(d, days.length + i));
  const summary = summarize(points, today);
  const prevSummary = summarize(prevPoints, today);
  const change = changeFrom(summary, prevSummary, metric);
  const isLoading = loaded.slice(0, days.length).some((e, i) => e === undefined && days[i] <= today);

  const metGoals = points.filter(
    (p) => p.logged && p.day < today && dayStatus(p.totals, goals, true, goalKind) === 'met',
  ).length;
  const pastLogged = points.filter((p) => p.logged && p.day < today).length;

  const color = metricColor(t, metric);
  const goal = goals[metric];
  const canGoNext = days[days.length - 1] < today;
  const isCurrent = days.includes(today);
  const isLatest = range === 'week' ? anchor === today : isCurrent;
  const prevName = range === 'week' ? 'the 7 days before' : 'last month';
  const loggedSoFar = points.filter((p) => p.logged && p.day <= today).length;
  const elapsed = points.filter((p) => p.day <= today).length;

  const bars: Bar[] = points.map((p) => {
    const future = p.day > today;
    const n = Number(p.day.slice(8));
    const label = range === 'week' ? WEEKDAY_LETTER[parse(p.day).getDay()] : n === 1 || n % 7 === 1 ? `${n}` : '';
    return {
      key: p.day,
      value: p.logged ? p.totals[metric] : null,
      label,
      partial: p.day === today,
      disabled: future,
      a11y: `${dayLabel(p.day)}, ${future ? 'upcoming' : p.logged ? fmtUnit(p.totals[metric], metric) : 'nothing logged'}`,
    };
  });

  const sel = selected ? points.find((p) => p.day === selected) : undefined;

  const changePeriod = (by: number) => {
    setSelected(undefined);
    setAnchor((a) => {
      const next = shiftPeriod(range, a, by);
      // A month moves to its 1st; land on today rather than a future day.
      if (range === 'month' && next.slice(0, 7) === today.slice(0, 7)) return today;
      return next > today ? today : next;
    });
  };

  const share = macroShare(summary.avg);
  const goalShare = macroShare(goals);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScreenHeader
        title="Trends"
        left={{ icon: 'chevron-back', accessibilityLabel: 'Back', onPress: () => (router.canGoBack() ? router.back() : router.replace('/')) }}
      />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        <Segmented
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
          value={range}
          onChange={(r) => {
            setRange(r);
            setSelected(undefined);
          }}
        />

        <Card style={{ gap: space.md }}>
          <View style={styles.periodRow}>
            <Pressable onPress={() => changePeriod(-1)} hitSlop={12} accessibilityLabel={`Previous ${range}`}>
              <Ionicons name="chevron-back" size={22} color={t.text} />
            </Pressable>
            <Pressable onPress={() => isLatest || (setAnchor(today), setSelected(undefined))} accessibilityLabel="Jump to this period">
              <Text style={[font.headline, { color: t.text }]}>{periodTitle(range, days)}</Text>
            </Pressable>
            <Pressable
              onPress={() => canGoNext && changePeriod(1)}
              hitSlop={12}
              accessibilityLabel={`Next ${range}`}
              disabled={!canGoNext}
              style={{ opacity: canGoNext ? 1 : 0.25 }}
            >
              <Ionicons name="chevron-forward" size={22} color={t.text} />
            </Pressable>
          </View>

          <MetricPicker value={metric} onChange={setMetric} />

          {/* Headline: the tapped day, or the period's daily average. */}
          <View style={{ gap: 2 }}>
            <Text style={[font.footnote, { color: t.muted }]}>
              {sel ? dayLabel(sel.day) : summary.days ? 'Daily average' : 'No days logged'}
            </Text>
            <Text style={[font.number, { color: t.text }]}>
              {sel ? (sel.logged ? fmt(sel.totals[metric]) : '–') : summary.days ? fmt(summary.avg[metric]) : '–'}
              <Text style={[font.callout, { color: t.muted, fontWeight: '400' }]}> {METRIC_UNIT[metric]}</Text>
            </Text>
            <Text style={[font.footnote, { color: t.muted }]}>
              {goalWord} {fmtUnit(goal, metric)}
              {!sel && change !== undefined ? ` · ${change >= 0 ? '+' : '−'}${fmtUnit(Math.abs(change), metric)} vs ${prevName}` : ''}
              {sel && sel.day === today ? ' · today so far' : ''}
            </Text>
          </View>

          <BarChart bars={bars} color={color} goal={goal} selected={selected} onSelect={setSelected} formatTick={fmtTick} />

          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.dash, { borderColor: t.text }]} />
              <Text style={[font.caption, { color: t.muted }]}>{goalWord}</Text>
            </View>
            {isCurrent ? (
              <View style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: color, opacity: 0.55 }]} />
                <Text style={[font.caption, { color: t.muted }]}>Today, in progress</Text>
              </View>
            ) : null}
            <Text style={[font.caption, { color: t.faint }]}>Tap a bar for that day</Text>
          </View>

          {sel && sel.logged ? (
            <Pressable onPress={() => router.dismissTo({ pathname: '/', params: { date: sel.day } })} accessibilityRole="link" style={styles.openDay}>
              <Text style={[font.callout, { color: t.accent, fontWeight: '600' }]}>Open {dayLabel(sel.day)}</Text>
              <Ionicons name="chevron-forward" size={16} color={t.accent} />
            </Pressable>
          ) : null}
        </Card>

        <View style={styles.stats}>
          <Stat label="Days logged" value={`${loggedSoFar}`} hint={`of ${elapsed}`} />
          <Stat label="Goals met" value={pastLogged ? `${metGoals}/${pastLogged}` : '–'} hint="full days" />
          <Stat
            label={`High ${METRIC_LABEL[metric].toLowerCase()}`}
            value={summary.high[metric] ? fmt(summary.high[metric]!.totals[metric]) : '–'}
            hint={summary.high[metric] ? dayLabel(summary.high[metric]!.day) : METRIC_UNIT[metric]}
          />
        </View>
        {baseGoalOnly ? <Text style={[font.footnote, { color: t.muted }]}>{BASE_GOAL_NOTE}</Text> : null}

        <SectionHeader title="Average per day" />
        <Card style={{ gap: space.md }}>
          {summary.days ? (
            <>
              <MacroBar label="Calories" value={summary.avg.calories} goal={goals.calories} unit="kcal" color={t.calories} />
              <MacroBar label="Protein" value={summary.avg.protein} goal={goals.protein} color={t.protein} />
              <MacroBar label="Carbs" value={summary.avg.carbs} goal={goals.carbs} color={t.carbs} />
              <MacroBar label="Fat" value={summary.avg.fat} goal={goals.fat} color={t.fat} />
            </>
          ) : (
            <Text style={[font.callout, { color: t.muted }]}>{isLoading ? 'Loading…' : 'Log food on a few days to see averages here.'}</Text>
          )}
        </Card>

        {summary.days ? (
          <>
            <SectionHeader title="Where calories came from" />
            <Card style={{ gap: space.md }}>
              <SplitBar share={share} />
              {(['protein', 'carbs', 'fat'] as const).map((m) => (
                <View key={m} style={styles.splitRow}>
                  <View style={[styles.swatch, { backgroundColor: metricColor(t, m) }]} />
                  <Text style={[font.callout, { color: t.text, flex: 1 }]}>{METRIC_LABEL[m]}</Text>
                  <Text style={[font.callout, { color: t.text, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>
                    {Math.round(share[m] * 100)}%
                  </Text>
                  <Text style={[font.footnote, { color: t.muted, width: 84, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>
                    goal {Math.round(goalShare[m] * 100)}%
                  </Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function MetricPicker({ value, onChange }: { value: Metric; onChange: (m: Metric) => void }) {
  const t = useTheme();
  return (
    <View style={styles.chips} accessibilityRole="tablist">
      {(['calories', 'protein', 'carbs', 'fat'] as const).map((m) => {
        const on = m === value;
        const c = metricColor(t, m);
        return (
          <Pressable
            key={m}
            onPress={() => onChange(m)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.chip, { borderColor: on ? c : t.border, backgroundColor: on ? t.bg : 'transparent' }]}
          >
            <View style={[styles.dot, { backgroundColor: c }]} />
            <Text style={[font.footnote, { color: t.text, fontWeight: on ? '700' : '500' }]}>{METRIC_LABEL[m]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One stacked bar of the calorie share, with 2 px gaps between segments. */
function SplitBar({ share }: { share: { protein: number; carbs: number; fat: number } }) {
  const t = useTheme();
  const parts = (['protein', 'carbs', 'fat'] as const).filter((m) => share[m] > 0);
  return (
    <View style={styles.split} accessibilityLabel={parts.map((m) => `${METRIC_LABEL[m]} ${Math.round(share[m] * 100)}%`).join(', ')}>
      {parts.map((m) => (
        <View key={m} style={{ flex: share[m], backgroundColor: metricColor(t, m), borderRadius: 4 }} />
      ))}
    </View>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  const t = useTheme();
  return (
    <Card style={styles.stat}>
      <Text style={[font.caption, { color: t.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[font.title, { color: t.text, fontVariant: ['tabular-nums'] }]}>{value}</Text>
      <Text style={[font.caption, { color: t.muted }]} numberOfLines={1}>
        {hint}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1.5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dash: { width: 16, height: 0, borderTopWidth: 1.5, borderStyle: 'dashed' },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  openDay: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  stats: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, gap: 2, alignItems: 'center', paddingVertical: space.md, paddingHorizontal: space.sm },
  split: { flexDirection: 'row', height: 14, gap: 2 },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
