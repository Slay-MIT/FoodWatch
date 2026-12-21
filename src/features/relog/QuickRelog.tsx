import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { shiftDay } from '../../lib/dates';
import { describeError } from '../../lib/errors';
import { kcal } from '../../lib/format';
import { deleteEntry, logAgain, useDayEntries, useDaysEntries } from '../../lib/logStore';
import type { LogEntry, Meal } from '../../types/log';
import { font, radius, space, useTheme } from '../../ui';
import { quickPicks, RECENT_DAYS, type QuickPick } from './quickPicks';

type Props = {
  /** The day the copies go on. */
  date: string;
  /** The meal slot the copies are filed under. */
  meal: Meal;
  /** Called after a pick is logged, with the new entries. */
  onLogged?: (saved: LogEntry[]) => void;
  /** Show an Undo bar after logging (the Today screen; Add food closes instead). */
  undo?: boolean;
};

/**
 * A row of one-tap re-log chips: yesterday's meal for this slot, then the meals logged
 * most in the last two weeks. Renders nothing until there's history to offer.
 */
export function QuickRelog({ date, meal, onLogged, undo }: Props) {
  const t = useTheme();
  const pastDates = useMemo(() => Array.from({ length: RECENT_DAYS }, (_, i) => shiftDay(date, -(i + 1))), [date]);
  const past = useDaysEntries(pastDates);
  const loggedToday = useDayEntries(date);
  const picks = useMemo(
    () =>
      quickPicks(
        pastDates.map((d, i) => ({ date: d, entries: past[i] ?? [] })),
        { today: date, meal, loggedToday: loggedToday ?? [] },
      ),
    [pastDates, past, date, meal, loggedToday],
  );

  const [busy, setBusy] = useState<string | null>(null);
  const [lastLogged, setLastLogged] = useState<{ label: string; saved: LogEntry[] } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const relog = async (pick: QuickPick) => {
    if (busy) return; // a double tap must not log the meal twice
    setBusy(pick.key);
    const saved: LogEntry[] = [];
    try {
      for (const e of pick.entries) saved.push(await logAgain(e, date, meal));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (undo) {
        clearTimeout(undoTimer.current);
        setLastLogged({ label: pick.label, saved });
        undoTimer.current = setTimeout(() => setLastLogged(null), 8000);
      }
      onLogged?.(saved);
    } catch (e) {
      // Don't leave half of a multi-meal pick behind.
      await Promise.all(saved.map((s) => deleteEntry(s.date, s.id).catch(() => {})));
      Alert.alert('Could not log it again', describeError(e));
    } finally {
      setBusy(null);
    }
  };

  const undoLast = async () => {
    if (!lastLogged) return;
    clearTimeout(undoTimer.current);
    const { saved } = lastLogged;
    setLastLogged(null);
    try {
      for (const s of saved) await deleteEntry(s.date, s.id);
    } catch (e) {
      Alert.alert('Could not undo', describeError(e));
    }
  };

  if (!picks.length && !lastLogged) return null;

  return (
    <View style={{ gap: space.sm }}>
      <Text style={[styles.heading, { color: t.muted }]} accessibilityRole="header">
        Log again
      </Text>
      {lastLogged ? (
        <View style={[styles.undoBar, { backgroundColor: t.accentSoft }]} accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={18} color={t.text} />
          <Text style={[font.footnote, { color: t.text, flex: 1 }]} numberOfLines={1}>
            Logged {lastLogged.label}
          </Text>
          <Pressable onPress={undoLast} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Undo logging ${lastLogged.label}`}>
            <Text style={[font.footnote, { color: t.text, fontWeight: '700' }]}>Undo</Text>
          </Pressable>
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {picks.map((p) => (
          <Pressable
            key={p.key}
            onPress={() => relog(p)}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel={`Log ${p.label} again, ${kcal(p.calories)} calories`}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: t.card, borderColor: t.border },
              pressed && { backgroundColor: t.pressed },
              busy === p.key && { opacity: 0.6 },
            ]}
          >
            <Ionicons name={p.kind === 'yesterday' ? 'repeat' : 'time-outline'} size={16} color={t.muted} />
            <View style={{ maxWidth: 180 }}>
              <Text style={[font.footnote, { color: t.text, fontWeight: '600' }]} numberOfLines={1}>
                {p.label}
              </Text>
              <Text style={[font.caption, { color: t.muted, fontVariant: ['tabular-nums'] }]}>{kcal(p.calories)} kcal</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: space.xs },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, minHeight: 44 },
  undoBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md },
});
