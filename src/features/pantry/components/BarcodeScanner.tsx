import { ScreenHeader } from '../../../ui';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { lookupBarcode, type BarcodeFood } from '../openFoodFacts';
import { usePantryStyles } from './theme';

type State =
  | { kind: 'scanning' }
  | { kind: 'looking'; code: string }
  | { kind: 'notFound'; code: string }
  | { kind: 'failed'; message: string };

export function BarcodeScanner({
  visible,
  onFound,
  onClose,
  lookup = lookupBarcode,
  onNotFound,
  onDismiss,
}: {
  visible: boolean;
  onFound: (food: BarcodeFood) => void;
  onClose: () => void;
  /** Where to look the code up. Defaults to Open Food Facts. */
  lookup?: (code: string) => Promise<BarcodeFood | null>;
  /** When set, a not-found code offers "Enter it by hand" and passes the code back. */
  onNotFound?: (code: string) => void;
  /** iOS: called once the sheet has finished closing, the earliest moment another sheet can be shown. */
  onDismiss?: () => void;
}) {
  const { colors, s } = usePantryStyles();
  const [permission, requestPermission] = useCameraPermissions();
  const [state, setState] = useState<State>({ kind: 'scanning' });
  const busy = useRef(false);

  useEffect(() => {
    if (visible) {
      setState({ kind: 'scanning' });
      busy.current = false;
    }
  }, [visible]);

  const onScan = async ({ data }: BarcodeScanningResult) => {
    // The camera reports the same code many times a second; handle one at a time.
    if (busy.current) return;
    busy.current = true;
    setState({ kind: 'looking', code: data });
    let food: BarcodeFood | null;
    try {
      food = await lookup(data);
    } catch (e) {
      // Offline or the lookup broke: say so, instead of "no data" or an endless spinner.
      setState({ kind: 'failed', message: e instanceof Error && e.message ? e.message : 'The lookup failed. Scan again.' });
      return;
    }
    if (food) {
      onFound(food);
    } else {
      setState({ kind: 'notFound', code: data });
    }
  };

  const rescan = () => {
    busy.current = false;
    setState({ kind: 'scanning' });
  };

  let body;
  if (!permission) {
    body = <ActivityIndicator color={colors.muted} />;
  } else if (!permission.granted) {
    body = (
      <View style={{ padding: 24, alignItems: 'center' }}>
        <Text style={[s.title, { textAlign: 'center' }]}>Camera access is needed to scan barcodes</Text>
        <Pressable accessibilityRole="button" onPress={requestPermission} style={[s.button, { marginTop: 16, paddingHorizontal: 24 }]}>
          <Text style={s.buttonText}>Allow camera</Text>
        </Pressable>
      </View>
    );
  } else {
    body = (
      <View style={{ flex: 1 }}>
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
          onBarcodeScanned={state.kind === 'scanning' ? onScan : undefined}
        />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 20, backgroundColor: colors.card }}>
          {state.kind === 'scanning' && <Text style={[s.muted, { textAlign: 'center' }]}>Point the camera at the barcode on the package</Text>}
          {state.kind === 'looking' && <ActivityIndicator color={colors.muted} />}
          {state.kind === 'failed' && (
            <View>
              <Text style={[s.title, { textAlign: 'center' }]}>Lookup failed</Text>
              <Text style={[s.muted, { textAlign: 'center', marginTop: 4 }]}>{state.message}</Text>
              <Pressable accessibilityRole="button" onPress={rescan} style={[s.button, { marginTop: 12 }]}>
                <Text style={s.buttonText}>Scan again</Text>
              </Pressable>
            </View>
          )}
          {state.kind === 'notFound' && (
            <View>
              <Text style={[s.title, { textAlign: 'center' }]}>No nutrition data for {state.code}</Text>
              <Text style={[s.muted, { textAlign: 'center', marginTop: 4 }]}>
                Try again, or close and type the food or its label values.
              </Text>
              <Pressable accessibilityRole="button" onPress={rescan} style={[s.button, { marginTop: 12 }]}>
                <Text style={s.buttonText}>Scan again</Text>
              </Pressable>
              {onNotFound && (
                <Pressable accessibilityRole="button" onPress={() => onNotFound(state.code)} style={{ marginTop: 12, alignItems: 'center' }} hitSlop={8}>
                  <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>Enter it by hand</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      </View>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScreenHeader title="Scan barcode" left={{ label: 'Cancel', onPress: onClose }} />
        <View style={{ flex: 1, justifyContent: 'center' }}>{body}</View>
      </View>
    </Modal>
  );
}
