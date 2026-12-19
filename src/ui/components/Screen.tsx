import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, View, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { space, useTheme } from '../theme';

type Props = {
  children: ReactNode;
  /** Scrolls by default. Pass false for screens that manage their own list. */
  scroll?: boolean;
  /** Safe-area edges. Tab screens skip the bottom edge because the tab bar handles it. */
  edges?: Edge[];
  padded?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: ViewStyle;
  /** Fixed header above the content, usually a ScreenHeader. Doesn't scroll. */
  header?: ReactNode;
};

/** Standard screen wrapper: background, safe area, optional pull-to-refresh. */
export function Screen({ children, scroll = true, edges = ['top'], padded = true, refreshing, onRefresh, contentStyle, header }: Props) {
  const t = useTheme();
  const pad: ViewStyle = padded ? { paddingHorizontal: space.lg } : {};
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: t.bg }}>
      {header}
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={[pad, { paddingBottom: space.xxl }, contentStyle]}
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.accent} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, pad, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}
