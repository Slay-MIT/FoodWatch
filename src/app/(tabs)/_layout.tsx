import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router/tabs';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useTheme } from '../../ui/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** Outline icon normally, filled when the tab is selected (iOS convention). */
function tabIcon(name: string) {
  return ({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) => (
    <Ionicons name={(focused ? name : `${name}-outline`) as IconName} color={color as string} size={size} />
  );
}

const tapHaptic = { tabPress: () => void Haptics.selectionAsync().catch(() => {}) };

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.muted,
        tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        headerStyle: { backgroundColor: t.bg },
        headerShadowVisible: false,
        headerTitleStyle: { color: t.text, fontWeight: '700' },
        sceneStyle: { backgroundColor: t.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        listeners={tapHaptic}
        options={{ title: 'Today', headerShown: false, tabBarIcon: tabIcon('today') }}
      />
      {/* Pantry tab (pantry thread adds src/app/(tabs)/pantry.tsx). Uncomment when it lands:
      <Tabs.Screen name="pantry" listeners={tapHaptic} options={{ title: 'Pantry', headerShown: false, tabBarIcon: tabIcon('basket') }} />
      */}
      <Tabs.Screen name="settings" listeners={tapHaptic} options={{ title: 'Settings', tabBarIcon: tabIcon('settings') }} />
    </Tabs>
  );
}
