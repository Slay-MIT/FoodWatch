import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { Button, radius, space, useTheme } from '../../../ui';
import { formatBytes, hasEnoughSpace, MODEL_MANIFEST } from '../manifest';
import { answerNotice, freeSpaceBytes, startDownload, useScanner } from '../modelStore';

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * Heads-up before the one-time food scanner download: what it is, how big it
 * is, and how much free storage it needs. Nothing downloads until the person
 * taps Download.
 */
export function DownloadNotice({ visible, onClose }: Props) {
  const t = useTheme();
  const scanner = useScanner();
  const free = visible ? freeSpaceBytes() : -1;
  const enough = hasEnoughSpace(free, MODEL_MANIFEST);

  const close = (download: boolean) => {
    void answerNotice();
    if (download) void startDownload();
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => close(false)}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: t.card }]} accessibilityViewIsModal>
          <View style={[styles.icon, { backgroundColor: t.accentSoft }]}>
            <Ionicons name="cloud-download-outline" size={28} color={t.accent} />
          </View>
          <Text style={[styles.title, { color: t.text }]}>Download the food scanner</Text>
          <Text style={[styles.body, { color: t.muted }]}>
            FoodWatch recognizes food on your iPhone, so your photos never leave it. That needs a one-time download of the scanner.
          </Text>

          <View style={[styles.facts, { borderColor: t.border }]}>
            <Fact label="Download size" value={formatBytes(scanner.downloadBytes)} />
            <Fact label="Free storage needed" value={formatBytes(scanner.storageNeededBytes)} />
            {free >= 0 ? <Fact label="Free on this iPhone" value={formatBytes(free)} warn={!enough} /> : null}
          </View>

          <Text style={[styles.note, { color: enough ? t.muted : t.danger }]}>
            {enough
              ? 'Downloads once, in the background. Use Wi-Fi if your data plan is limited. You can remove it any time in Settings.'
              : 'There isn’t enough free storage right now. Free up some space, then download it from Settings.'}
          </Text>

          <View style={{ gap: space.sm, alignSelf: 'stretch' }}>
            <Button title={`Download ${formatBytes(scanner.downloadBytes)}`} icon="download-outline" onPress={() => close(true)} disabled={!enough} />
            <Button title="Not now" variant="ghost" onPress={() => close(false)} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  const t = useTheme();
  return (
    <View style={styles.fact}>
      <Text style={{ color: t.muted, fontSize: 15 }}>{label}</Text>
      <Text style={{ color: warn ? t.danger : t.text, fontSize: 15, fontWeight: '600' }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: space.xl },
  sheet: { borderRadius: radius.xl, padding: space.xl, alignItems: 'center', gap: space.md },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  facts: { alignSelf: 'stretch', borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: space.sm, gap: 6 },
  fact: { flexDirection: 'row', justifyContent: 'space-between' },
  note: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
});
