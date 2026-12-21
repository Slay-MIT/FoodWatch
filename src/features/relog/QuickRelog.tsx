import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { shiftDay } from '../../lib/dates';
import { describeError } from '../../lib/errors';
import { kcal } from '../../lib/format';
import { addEntries, deleteEntries, findEntry, useDayEntries, useDaysEntries } from '../../lib/logStore';
import type { LogEntry, Meal } from '../../types/log';
import { font, radius, space, useTheme } from '../../ui';
import { quickPicks, RECENT_DAYS, type QuickPick } from './quickPicks';
import { createRelogger, prepareRelog, type RelogAttempt } from './relogAction';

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

  // One relogger per screen: its lock is synchronous, so two taps in the same frame
  // can't both start a save (React state would update too late to stop the second).
  const relogger = useRef(createRelogger({ addEntries, deleteEntries, findEntry })).current;
  const [busy, setBusy] = useState<string | null>(null);
  const [lastLogged, setLastLogged] = useState<{ label: string; saved: LogEntry[] } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const save = async (attempt: RelogAttempt, key: string) => {
    setBusy(key);
    try {
      const saved = await relogger.save(attempt);
      if (!saved) return; // another save is still running: this tap is ignored
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (undo) {
        clearTimeout(undoTimer.current);
        setLastLogged({ label: attempt.label, saved });
        undoTimer.current = setTimeout(() => setLastLogged(null), 8000);
      }
      onLogged?.(saved);
    } catch (e) {
      // The whole group is one write, so nothing was half-saved. "Try again" reuses the same
      // Submission: if the first try did land after all, the retry finds it instead of adding it twice.
      Alert.alert('Could not log it again', describeError(e), [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Try again', onPress: () => void save(attempt, key) },
      ]);
    } finally {
      setBusy(null);
    }
  };

  const relog = (pick: QuickPick) => {
    if (relogger.busy) return;
    void save(prepareRelog(pick, date, meal), pick.key);
  };

  const undoLast = async () => {
    if (!lastLogged) return;
    clearTimeout(undoTimer.current);
    const { saved, label } = lastLogged;
    setLastLogged(null);
    try {
      const r = await relogger.undo(saved);
      if (r === 'unknown') confirmUndo(saved);
    } catch (e) {
      // A CONFIRMED failure of the one write for the whole group: it all stayed, and the
      // entries are still listed on Today. (An unknown result is handled above, never here.)
      Alert.alert(
        'Could not undo',
        `${label} is still in your log. Long-press ${saved.length > 1 ? 'each of its meals' : 'it'} on Today to delete it.\n\n${describeError(e)}`,
      );
    }
  };

  /** The delete may or may not have landed: say so neutrally and offer a safe check. */
  const confirmUndo = (saved: LogEntry[]) =>
    Alert.alert('Could not confirm whether Undo completed', 'Check your log before making further changes.', [
      { text: 'Close', style: 'cancel' },
      {
        text: 'Check and retry',
        onPress: async () => {
          try {
            const r = await relogger.settleUndo(saved);
            if (r === 'unknown') confirmUndo(saved);
            else Alert.alert('Undone', 'Those meals are no longer in your log.');
          } catch (e) {
            Alert.alert('Could not check', `Check your log before making further changes.\n\n${describeError(e)}`);
          }
        },
      },
    ]);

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
        {picks.map((p) => {
          // What a tap adds, so "Rest of yesterday's breakfast" says which foods are left.
          const foods = p.foods.join(', ');
          const detail = foods && foods !== p.label ? `${foods} · ${kcal(p.calories)} kcal` : `${kcal(p.calories)} kcal`;
          return (
          <Pressable
            key={p.key}
            onPress={() => relog(p)}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel={`Log ${p.label} again: ${foods}, ${kcal(p.calories)} calories`}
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
              <Text style={[font.caption, { color: t.muted, fontVariant: ['tabular-nums'] }]} numberOfLines={1}>
                {detail}
              </Text>
            </View>
          </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: space.xs },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, minHeight: 44 },
  undoBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md },
});
