import { Pressable, ScrollView, Text } from 'react-native';
import { usePantryStyles } from './theme';

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { s } = usePantryStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable accessibilityRole="button" key={o.value} onPress={() => onChange(o.value)} style={[s.chip, on && s.chipOn]} accessibilityState={{ selected: on }}>
            <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
