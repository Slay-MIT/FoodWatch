import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { ProgressBar } from '../../../components/ProgressBar';
import { Button, space, useTheme } from '../../../ui';
import { formatBytes } from '../manifest';
import { cancelDownload, loadScannerState, removeModels, useScanner } from '../modelStore';
import { DownloadNotice } from './DownloadNotice';

/** Settings card: scanner download status, with Download, Stop, Try again and Remove. */
export function ScannerSettings() {
  const t = useTheme();
  const s = useScanner();
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    void loadScannerState();
  }, []);
  const size = formatBytes(s.downloadBytes);

  const confirmRemove = () =>
    Alert.alert('Remove the food scanner?', `This frees about ${size}. You can download it again any time.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void removeModels() },
    ]);

  let status: string;
  switch (s.phase) {
    case 'unavailable':
      status = `The on-phone food scanner isn't released yet. When it is, it will be a one-time download of about ${size}.`;
      break;
    case 'not-downloaded':
      status = `Recognizes food on this iPhone, so photos never leave it. One-time download of ${size}, needs ${formatBytes(s.storageNeededBytes)} free.`;
      break;
    case 'downloading':
      status = `Downloading… ${Math.round(s.progress * 100)}% of ${size}`;
      break;
    case 'ready':
      status = `Downloaded and ready. Using ${size} of storage.`;
      break;
    case 'error':
      status = s.error ?? 'The download did not finish.';
      break;
  }

  return (
    <View style={{ gap: space.sm }}>
      <Text style={{ color: s.phase === 'error' ? t.danger : t.muted }}>{status}</Text>
      {s.phase === 'downloading' ? <ProgressBar value={s.progress} max={1} color={t.accent} /> : null}

      {s.phase === 'not-downloaded' ? <Button title={`Download ${size}`} icon="download-outline" onPress={() => setNotice(true)} /> : null}
      {s.phase === 'error' ? <Button title="Try again" icon="refresh" onPress={() => setNotice(true)} /> : null}
      {s.phase === 'downloading' ? <Button title="Stop download" variant="secondary" onPress={cancelDownload} /> : null}
      {s.phase === 'ready' ? <Button title="Remove scanner" variant="danger" onPress={confirmRemove} /> : null}
      {s.phase === 'unavailable' && __DEV__ ? (
        <Button title="Preview download notice (dev only)" variant="ghost" onPress={() => setNotice(true)} />
      ) : null}

      <DownloadNotice visible={notice} onClose={() => setNotice(false)} />
    </View>
  );
}
