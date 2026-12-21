import { Text, View } from 'react-native';
import { Button, Card, space } from '../ui';
import { useTheme } from './theme';

/** Shown while a save's result is unknown: the draft is locked until the person checks or discards it. */
export function DraftLockBanner({ onCheck, onDiscard }: { onCheck: () => void; onDiscard: () => void }) {
  const t = useTheme();
  return (
    <Card>
      <Text style={{ color: t.danger, fontSize: 16, fontWeight: '600' }}>Could not confirm this meal was saved.</Text>
      <Text style={{ color: t.muted, marginTop: 4 }}>Editing is paused so it is not added twice. Check first.</Text>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
        <Button title="Check and retry" onPress={onCheck} style={{ flex: 1 }} />
        <Button title="Discard draft" variant="secondary" onPress={onDiscard} style={{ flex: 1 }} />
      </View>
    </Card>
  );
}
