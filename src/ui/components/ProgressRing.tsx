import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../theme';

type Props = {
  /** 0..1. Values over 1 draw a full ring in `overColor`. */
  progress: number;
  size?: number;
  stroke?: number;
  color?: string;
  overColor?: string;
  children?: ReactNode;
};

/** Circular progress, e.g. calories eaten vs goal. Children render in the middle. */
export function ProgressRing({ progress, size = 160, stroke = 14, color, overColor, children }: Props) {
  const t = useTheme();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Number.isFinite(progress) ? progress : 0);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.track} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={p > 1 ? (overColor ?? t.warn) : (color ?? t.accent)}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - Math.min(p, 1))}
          fill="none"
        />
      </Svg>
      {children}
    </View>
  );
}
