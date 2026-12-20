import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { space, useTheme } from '../theme';

type Props<T extends string> = {
  /** `sub` is an optional second, smaller line (e.g. "150 g"). */
  options: { value: T; label: string; sub?: string }[];
  /** A value that matches no option selects none. */
  value: T | undefined;
  onChange: (v: T) => void;
};

/** iOS-style segmented control. Same look as the pantry screen's toggle. */
export function Segmented<T extends string>({ options, value, onChange }: Props<T>) {
  const t = useTheme();
  return (
    <View style={[styles.wrap, { backgroundColor: t.track }]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (!on) Haptics.selectionAsync().catch(() => {});
              onChange(o.value);
            }}
            style={[styles.seg, on && { backgroundColor: t.card }]}
          >
            <Text style={{ fontWeight: on ? '600' : '400', color: t.text }}>{o.label}</Text>
            {o.sub ? <Text style={{ color: t.muted, fontSize: 13 }}>{o.sub}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', padding: 3, borderRadius: 11 },
  seg: { flex: 1, paddingVertical: space.sm, borderRadius: 9, alignItems: 'center' },
});
