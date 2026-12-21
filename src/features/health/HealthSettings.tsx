import { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { kcal } from '../../lib/format';
import { useSettings } from '../../lib/settings';
import { Card, SectionHeader, Switch, font, space, useTheme } from '../../ui';
import { expectedActiveKcal } from './budget';
import { setHealthEnabled, useHealthStatus } from './healthStore';

/** Settings > Apple Health: the on/off switch and what it does to the calorie budget. */
export function HealthSettings() {
  const t = useTheme();
  const { status } = useHealthStatus();
  const { profile } = useSettings();
  const [busy, setBusy] = useState(false);

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      const result = await setHealthEnabled(on);
      if (on && result === 'unavailable') {
        Alert.alert('Apple Health not available', 'Apple Health works in the installed iPhone app, not in Expo Go.');
      }
    } catch (e) {
      Alert.alert('Apple Health', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const usual = expectedActiveKcal(profile);
  return (
    <View>
      <SectionHeader title="Apple Health" />
      <Card style={{ gap: 10 }}>
        <View style={styles.row}>
          <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>Use activity from Apple Health</Text>
          <Switch
            value={status === 'on'}
            onValueChange={(v) => void toggle(v)}
            disabled={busy}
            accessibilityLabel="Use activity from Apple Health"
          />
        </View>
        <Text style={{ color: t.muted }}>
          Reads the calories you burn and your workouts (including ones from Hevy) from Apple Health. Your goal already counts
          about {kcal(usual)} kcal of everyday activity{profile ? '' : ' (set up your profile for a closer number)'}, so only
          activity beyond that is added to the day. FoodWatch only reads; it never writes to Apple Health.
        </Text>
        {status === 'no-entitlement' ? (
          <View style={[styles.notice, { backgroundColor: t.warnSoft }]}>
            <Text style={[font.footnote, { color: t.text }]}>
              This install of FoodWatch wasn't given Apple Health access. Sideloading with a free Apple ID can remove it. The rest of
              the app works as normal.
            </Text>
          </View>
        ) : null}
        {status === 'on' ? (
          <Pressable onPress={() => Linking.openURL('x-apple-health://')} accessibilityRole="link" hitSlop={6}>
            <Text style={[font.footnote, { color: t.muted }]}>
              To change what FoodWatch can read, open the Health app, then your profile, Apps, FoodWatch.
            </Text>
          </Pressable>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  notice: { borderRadius: 10, padding: space.md },
});
