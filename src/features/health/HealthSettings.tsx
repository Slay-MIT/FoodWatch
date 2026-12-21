import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { kcal } from '../../lib/format';
import { useSettings } from '../../lib/settings';
import { Card, SectionHeader, Switch, font, space, useTheme } from '../../ui';
import { activityBaseline } from './budget';
import { setHealthAdjust, setHealthEnabled, useHealthStatus } from './healthStore';

/**
 * Settings > Apple Health. Two separate choices: show activity and workouts, and (off
 * until turned on) add extra activity to the calorie budget.
 */
export function HealthSettings() {
  const t = useTheme();
  const health = useHealthStatus();
  const { profile, goals } = useSettings();
  const [busy, setBusy] = useState(false);
  const connected = health.status === 'on';

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Apple Health', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleConnect = (on: boolean) =>
    run(async () => {
      const status = await setHealthEnabled(on);
      if (on && status === 'unsupported') {
        Alert.alert('Apple Health not available', 'Apple Health works in the installed iPhone app, not in Expo Go.');
      }
    });

  const baseline = activityBaseline(profile, goals.calories);
  return (
    <View>
      <SectionHeader title="Apple Health" />
      <Card style={{ gap: 10 }}>
        <View style={styles.row}>
          <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>Show activity from Apple Health</Text>
          <Switch value={connected} onValueChange={(v) => void toggleConnect(v)} disabled={busy} accessibilityLabel="Show activity from Apple Health" />
        </View>
        <Text style={{ color: t.muted }}>
          Shows the active calories you burn and your workouts (including ones from Hevy) on Today. FoodWatch only reads; it never writes to
          Apple Health and doesn&apos;t keep a copy.
        </Text>

        {health.status === 'no-entitlement' ? (
          <View style={[styles.notice, { backgroundColor: t.warnSoft }]}>
            <Text style={[font.footnote, { color: t.text }]}>
              This install of FoodWatch wasn&apos;t given Apple Health access. Sideloading with a free Apple ID can remove it. The rest of the
              app works as normal.
            </Text>
          </View>
        ) : null}

        {connected ? (
          <>
            <View style={[styles.row, styles.divider, { borderTopColor: t.border }]}>
              <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>Add extra activity to my calorie budget</Text>
              <Switch
                value={health.adjust}
                onValueChange={(v) => void run(() => setHealthAdjust(v))}
                disabled={busy || !baseline.ok}
                accessibilityLabel="Add extra activity to my calorie budget"
              />
            </View>
            <Text style={{ color: t.muted }}>
              {baseline.ok
                ? `Your goal from setup already allows for about ${kcal(baseline.kcal)} kcal of everyday activity. Only activity above that is added, and a quiet day never lowers your budget.`
                : baseline.reason === 'manual-goal'
                  ? "Not available: your calorie goal was set by hand, so FoodWatch can't tell how much activity it already includes. Settings > Work out my goals again turns this on."
                  : "Not available: it needs your body stats and activity level from setup. Settings > Work out my goals again turns this on."}
            </Text>
            <Text style={[font.footnote, { color: t.muted }]}>This is an estimate, not medical advice. To change what FoodWatch can read, use the Health app: your profile, Apps, FoodWatch.</Text>
          </>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.md },
  notice: { borderRadius: 10, padding: space.md },
});
