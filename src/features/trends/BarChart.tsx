import { useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Path, Text as SvgText } from 'react-native-svg';
import { useTheme } from '../../ui';
import { niceAxis } from './trends';

export type Bar = {
  key: string;
  /** null = nothing logged that day (drawn as an empty slot). */
  value: number | null;
  /** Axis label under the bar; empty string to skip. */
  label: string;
  /** Spoken by VoiceOver, e.g. "Tue, Dec 16, 1,850 kcal". */
  a11y: string;
  /** Lighter bar, e.g. today while it's still in progress. */
  partial?: boolean;
  /** Not reachable yet (a future day). */
  disabled?: boolean;
};

type Props = {
  bars: Bar[];
  color: string;
  goal?: number;
  selected?: string;
  onSelect: (key: string | undefined) => void;
  height?: number;
  formatTick: (v: number) => string;
};

const AXIS_W = 40;
const LABEL_H = 18;
const TOP_PAD = 8;

/** Path for a bar with 4 px rounded top corners and a square base on the axis. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

/**
 * Daily bar chart with a dashed goal line, drawn with react-native-svg (already in
 * the app, so no new dependency). Tap a bar to select it, tap again to clear.
 */
export function BarChart({ bars, color, goal, selected, onSelect, height = 200, formatTick }: Props) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const max = Math.max(0, goal ?? 0, ...bars.map((b) => b.value ?? 0));
  const axis = niceAxis(max * 1.05);
  const plotW = Math.max(0, width - AXIS_W);
  const plotH = height - LABEL_H - TOP_PAD;
  const slot = bars.length ? plotW / bars.length : 0;
  // Thin bars with a surface gap: at most 60% of the slot, never wider than 28 px.
  const barW = Math.max(2, Math.min(28, slot * 0.6));
  const y = (v: number) => TOP_PAD + plotH - (v / axis.top) * plotH;
  const hasSel = selected !== undefined;

  return (
    <View onLayout={onLayout} style={{ height }}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {axis.ticks.map((v) => (
            <Line key={`g${v}`} x1={0} x2={plotW} y1={y(v)} y2={y(v)} stroke={t.border} strokeWidth={1} />
          ))}
          {axis.ticks.map((v) => (
            <SvgText key={`t${v}`} x={width - 2} y={y(v) + 4} fontSize={11} fill={t.muted} textAnchor="end">
              {formatTick(v)}
            </SvgText>
          ))}
          {bars.map((b, i) => {
            const cx = slot * i + slot / 2;
            const label = b.label ? (
              <SvgText key={`l${b.key}`} x={cx} y={height - 4} fontSize={11} fill={b.key === selected ? t.text : t.muted} fontWeight={b.key === selected ? '700' : '400'} textAnchor="middle">
                {b.label}
              </SvgText>
            ) : null;
            if (b.value === null || b.value <= 0) return label;
            const top = y(b.value);
            const dim = hasSel && b.key !== selected;
            return [
              <Path
                key={`b${b.key}`}
                d={barPath(cx - barW / 2, top, barW, TOP_PAD + plotH - top)}
                fill={color}
                opacity={dim ? 0.35 : b.partial ? 0.55 : 1}
              />,
              label,
            ];
          })}
          {goal && goal > 0 ? (
            <Line x1={0} x2={plotW} y1={y(goal)} y2={y(goal)} stroke={t.text} strokeWidth={1.5} strokeDasharray="5,4" opacity={0.7} />
          ) : null}
        </Svg>
      ) : null}
      {/* Tap targets: the whole column, much bigger than the bar itself. */}
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', right: AXIS_W }]}>
        {bars.map((b) => (
          <Pressable
            key={b.key}
            disabled={b.disabled}
            style={{ flex: 1 }}
            onPress={() => onSelect(b.key === selected ? undefined : b.key)}
            accessibilityRole="button"
            accessibilityLabel={b.a11y}
            accessibilityState={{ selected: b.key === selected, disabled: b.disabled }}
          />
        ))}
      </View>
    </View>
  );
}
