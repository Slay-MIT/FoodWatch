import { Switch as RNSwitch, type SwitchProps } from 'react-native';
import { useTheme } from '../theme';

/**
 * The app's on/off switch. React Native's Switch is iOS system green when on;
 * this one uses the graphite accent so it matches the rest of the UI in light and dark.
 */
export function Switch({ value, ...rest }: SwitchProps) {
  const t = useTheme();
  return (
    <RNSwitch
      value={value}
      trackColor={{ false: t.track, true: t.accent }}
      // In dark mode the accent is near-white, so a white thumb would vanish on it.
      thumbColor={value ? t.accentText : undefined}
      ios_backgroundColor={t.track}
      {...rest}
    />
  );
}
