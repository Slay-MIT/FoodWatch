import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, ScreenHeader, radius, space, useTheme, type Theme } from '../../../ui';
import { describeBarcodeProblem, parseBarcode } from '../barcode';
import { lookupBarcodeOutcome, type BarcodeFood } from '../openFoodFacts';
import { GUIDANCE, ScanSession, type LookupResult } from '../scanSession';

/** What the user asked for after a code was read but no usable product came back. */
export type NotFoundOptions = {
  /** Open the label photo reader straight away. */
  label?: boolean;
  /** The product's name, when the database knew the product but not its nutrition. */
  name?: string;
};

const GUIDE_W = 300;
const GUIDE_H = 120;
const DIM = 'rgba(0,0,0,0.45)';

export function BarcodeScanner({
  visible,
  onFound,
  onClose,
  lookup = lookupBarcodeOutcome,
  onNotFound,
  onScanLabel,
  onDismiss,
}: {
  visible: boolean;
  onFound: (food: BarcodeFood) => void;
  onClose: () => void;
  /** Where to look the code up (saved foods first, then Open Food Facts). Camera and typed codes both use it. */
  lookup?: (code: string) => Promise<LookupResult>;
  /** When set, a code with no usable product offers "Create custom food" and "Photo of label" and passes the code back. */
  onNotFound?: (code: string, options: NotFoundOptions) => void;
  /** Offered while scanning drags on: read the nutrition label instead. No barcode was decoded, so none is passed. */
  onScanLabel?: () => void;
  /** iOS: called once the sheet has finished closing, the earliest moment another sheet can be shown. */
  onDismiss?: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const haptic = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  const session = useRef<ScanSession | null>(null);
  if (!session.current) session.current = new ScanSession({ lookup, onFound, haptic });
  const sc = session.current;
  // Always call the latest callbacks, but keep one session so its timers and guards survive re-renders.
  sc.setDeps({ lookup, onFound, haptic });
  const st = useSyncExternalStore(sc.subscribe, sc.getState, sc.getState);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (visible) sc.open();
    else sc.close();
    return () => sc.close(); // unmount: stop timers, torch and any pending result
  }, [visible, sc]);

  const granted = permission?.granted;
  const canAskAgain = permission?.canAskAgain;
  useEffect(() => {
    sc.setPermission(permission ? { granted: permission.granted, canAskAgain: permission.canAskAgain } : null);
  }, [sc, permission, granted, canAskAgain, st.open]);

  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const phase = st.phase;
  useEffect(() => {
    if (phase.kind === 'manual') {
      setTyped(phase.code ?? '');
      setProblem(null);
    }
  }, [phase.kind, phase.kind === 'manual' ? phase.code : undefined]);

  const typedCode = parseBarcode(typed);
  const submit = (as?: 'ean8' | 'upc_e') => {
    const r = sc.submitManual(typed, as);
    setProblem(r.ok ? null : describeBarcodeProblem(r.reason));
  };

  const cameraVisible = ['starting', 'scanning', 'looking', 'found', 'notFound', 'incomplete', 'unavailable'].includes(phase.kind);
  const cameraLive = phase.kind === 'starting' || phase.kind === 'scanning';
  const scanning = phase.kind === 'scanning' || phase.kind === 'starting';
  const code = 'code' in phase ? phase.code : undefined;
  // The canonical identity, not the printed digits, is what gets saved with a custom food.
  const key = 'key' in phase ? phase.key : undefined;

  const chip = (text: string, icon?: 'checkmark-circle') => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, maxWidth: 340 }}>
      {icon ? <Ionicons name={icon} size={18} color={t.highlight} /> : null}
      <Text accessibilityLiveRegion="polite" style={{ color: '#fff', fontSize: 15, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}>
        {text}
      </Text>
    </View>
  );

  const resultActions = (
    <View style={{ gap: space.sm, marginTop: space.md }}>
      {phase.kind === 'unavailable' ? <Button title="Try lookup again" icon="refresh" onPress={() => sc.retry()} /> : null}
      {phase.kind === 'notFound' || phase.kind === 'incomplete' ? <Button title="Try lookup again" icon="refresh" variant="secondary" onPress={() => sc.retry()} /> : null}
      {onNotFound && (phase.kind === 'notFound' || phase.kind === 'incomplete') && key ? (
        <>
          <Button title="Create custom food" icon="create-outline" onPress={() => onNotFound(key, { name: phase.kind === 'incomplete' ? phase.name : undefined })} />
          <Button title="Scan nutrition label" icon="camera-outline" variant="secondary" onPress={() => onNotFound(key, { label: true, name: phase.kind === 'incomplete' ? phase.name : undefined })} />
        </>
      ) : null}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button title="Scan another" icon="barcode-outline" variant="secondary" onPress={() => sc.scanAnother()} style={{ flex: 1 }} />
        <Button title="Enter code" icon="keypad-outline" variant="secondary" onPress={() => sc.enterManually(code)} style={{ flex: 1 }} />
      </View>
    </View>
  );

  let panel: React.ReactNode = null;
  if (phase.kind === 'looking') {
    panel = (
      <Panel t={t} bottom={insets.bottom}>
        <Text style={{ color: t.text, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>Barcode detected</Text>
        <Text selectable style={{ color: t.text, fontSize: 22, fontWeight: '700', textAlign: 'center', marginTop: 4, fontVariant: ['tabular-nums'], letterSpacing: 1 }}>{phase.code}</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <ActivityIndicator color={t.muted} />
          <Text accessibilityLiveRegion="polite" style={{ color: t.muted, fontSize: 15 }}>Finding product…</Text>
        </View>
      </Panel>
    );
  } else if (phase.kind === 'found') {
    panel = (
      <Panel t={t} bottom={insets.bottom}>
        <Text style={{ color: t.text, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>Product found</Text>
        <Text style={{ color: t.muted, fontSize: 15, textAlign: 'center', marginTop: 4 }}>{phase.name}</Text>
      </Panel>
    );
  } else if (phase.kind === 'notFound' || phase.kind === 'incomplete' || phase.kind === 'unavailable') {
    const title =
      phase.kind === 'notFound' ? 'Barcode read, but no product found' : phase.kind === 'incomplete' ? 'Product found, but its nutrition is incomplete' : "Couldn't look the product up";
    const detail =
      phase.kind === 'notFound'
        ? 'The code was read correctly, but the database has no entry for it.'
        : phase.kind === 'incomplete'
          ? `${phase.name ? `${phase.name}: ` : ''}calories, protein, carbs or fat are missing. You can add them yourself.`
          : phase.message;
    panel = (
      <Panel t={t} bottom={insets.bottom}>
        <Text style={{ color: t.text, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>{title}</Text>
        <Text selectable style={{ color: t.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginTop: 4, fontVariant: ['tabular-nums'] }}>{phase.code}</Text>
        <Text style={{ color: t.muted, fontSize: 14, textAlign: 'center', marginTop: 4 }}>{detail}</Text>
        {resultActions}
      </Panel>
    );
  }

  let body: React.ReactNode;
  if (phase.kind === 'manual') {
    body = (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, padding: space.lg, gap: space.md }}>
          <Text style={{ color: t.text, fontSize: 20, fontWeight: '700' }}>Enter the barcode</Text>
          <Text style={{ color: t.muted, fontSize: 15 }}>Type the digits printed under the barcode. Spaces and hyphens are fine.</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.card, borderRadius: radius.md, borderWidth: 1, borderColor: problem ? t.danger : t.border }}>
            <TextInput
              value={typed}
              onChangeText={(v) => {
                setTyped(v);
                setProblem(null);
              }}
              keyboardType="number-pad"
              autoFocus
              autoCorrect={false}
              maxLength={20}
              placeholder="e.g. 4006381333931"
              placeholderTextColor={t.faint}
              onSubmitEditing={() => submit()}
              accessibilityLabel="Barcode digits"
              style={{ flex: 1, color: t.text, fontSize: 22, padding: 14, fontVariant: ['tabular-nums'], letterSpacing: 1 }}
            />
            {typed ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear barcode" onPress={() => { setTyped(''); setProblem(null); }} hitSlop={10} style={{ paddingHorizontal: 12 }}>
                <Ionicons name="close-circle" size={22} color={t.muted} />
              </Pressable>
            ) : null}
          </View>
          {problem ? (
            <Text accessibilityLiveRegion="polite" style={{ color: t.danger, fontSize: 14 }}>{problem}</Text>
          ) : typed && typedCode.ok && typedCode.ambiguous ? (
            <View style={{ gap: space.sm }}>
              <Text style={{ color: t.text, fontSize: 14 }}>{describeBarcodeProblem('ambiguous')}</Text>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button title="EAN-8" variant="secondary" onPress={() => submit('ean8')} style={{ flex: 1 }} />
                <Button title="UPC-E" variant="secondary" onPress={() => submit('upc_e')} style={{ flex: 1 }} />
              </View>
            </View>
          ) : typed && typedCode.ok ? (
            <Text style={{ color: t.muted, fontSize: 14 }}>Valid {typedCode.format === 'ean13' ? 'EAN-13' : typedCode.format === 'ean8' ? 'EAN-8' : typedCode.format === 'upca' ? 'UPC-A' : 'UPC-E'} barcode</Text>
          ) : (
            <Text style={{ color: t.faint, fontSize: 14 }}>Long-press the field to paste a copied number.</Text>
          )}
          <Button title="Look up" icon="search" onPress={() => submit()} disabled={!typed.trim()} />
          {permission?.granted !== false ? <Button title="Back to camera" icon="camera-outline" variant="secondary" onPress={() => sc.scanAnother()} /> : null}
        </View>
      </KeyboardAvoidingView>
    );
  } else if (phase.kind === 'checkingPermission') {
    body = <Centered><ActivityIndicator color={t.muted} /><Text style={{ color: t.muted, marginTop: 8 }}>Checking camera access…</Text>{manualLink(t, () => sc.enterManually())}</Centered>;
  } else if (phase.kind === 'needsPermission' || phase.kind === 'denied') {
    const denied = phase.kind === 'denied';
    body = (
      <Centered>
        <Ionicons name="camera-outline" size={40} color={t.muted} />
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginTop: 8 }}>Camera access is needed to scan barcodes</Text>
        {denied ? <Text style={{ color: t.muted, fontSize: 15, textAlign: 'center', marginTop: 4 }}>Camera access is turned off for FoodWatch. You can turn it on in Settings.</Text> : null}
        <View style={{ alignSelf: 'stretch', gap: space.sm, marginTop: space.lg }}>
          {denied ? <Button title="Open Settings" icon="settings-outline" onPress={() => void Linking.openSettings()} /> : <Button title="Allow camera" onPress={() => void requestPermission()} />}
          <Button title="Enter barcode manually" icon="keypad-outline" variant="secondary" onPress={() => sc.enterManually()} />
        </View>
      </Centered>
    );
  } else if (phase.kind === 'cameraError') {
    body = (
      <Centered>
        <Ionicons name="alert-circle-outline" size={40} color={t.danger} />
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginTop: 8 }}>The camera couldn't start</Text>
        <Text style={{ color: t.muted, fontSize: 15, textAlign: 'center', marginTop: 4 }}>{phase.message} Close it and open it again, or type the barcode instead.</Text>
        <View style={{ alignSelf: 'stretch', gap: space.sm, marginTop: space.lg }}>
          <Button title="Reopen camera" icon="refresh" onPress={() => sc.reopenCamera()} />
          <Button title="Enter barcode manually" icon="keypad-outline" variant="secondary" onPress={() => sc.enterManually()} />
        </View>
      </Centered>
    );
  } else {
    body = (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {cameraVisible ? (
          // One preview, remounted (new key) only when the session asks. Left on its default autofocus,
          // which on iOS is continuous; `autofocus="on"` would focus once and lock.
          <CameraView
            key={st.cameraKey}
            style={{ flex: 1 }}
            facing="back"
            active={cameraLive || phase.kind === 'looking'}
            zoom={st.zoom}
            enableTorch={st.torch && cameraLive}
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
            onCameraReady={() => sc.cameraReady()}
            onMountError={(e) => sc.mountError(e?.message)}
            onBarcodeScanned={scanning ? (r) => void sc.scanned(r.data, r.type) : undefined}
          />
        ) : null}
        <Viewfinder t={t} reduceMotion={reduceMotion} active={phase.kind === 'scanning'} done={phase.kind === 'looking' || phase.kind === 'found'} />
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end' }}>
          {phase.kind === 'starting' || phase.kind === 'scanning' ? (
            <View style={{ paddingBottom: Math.max(insets.bottom, 12) + 12, paddingHorizontal: space.lg, gap: space.md, alignItems: 'center' }}>
              {phase.kind === 'starting' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator color="#fff" />
                  {chip('Starting camera…')}
                </View>
              ) : (
                chip(GUIDANCE[phase.guidance].text)
              )}
              <CameraControls t={t} torch={st.torch} zoom={st.zoom} onTorch={() => sc.setTorch(!st.torch)} onZoom={(z) => sc.setZoom(z)} />
              <Button title="Enter barcode manually" icon="keypad-outline" variant="secondary" onPress={() => sc.enterManually()} style={{ alignSelf: 'stretch' }} />
              {/* Once the "having trouble" hint is showing, the label is a real alternative; no barcode is implied. */}
              {onScanLabel && phase.kind === 'scanning' && phase.guidance >= GUIDANCE.length - 1 ? (
                <Button title="Scan nutrition label" icon="camera-outline" variant="secondary" onPress={onScanLabel} style={{ alignSelf: 'stretch' }} />
              ) : null}
            </View>
          ) : (
            panel
          )}
        </View>
      </View>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <ScreenHeader title="Scan barcode" left={{ label: 'Cancel', onPress: onClose }} />
        {body}
      </View>
    </Modal>
  );
}

function manualLink(t: Theme, onPress: () => void) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={10} style={{ marginTop: 16 }}>
      <Text style={{ color: t.accent, fontSize: 16, fontWeight: '600' }}>Enter barcode manually</Text>
    </Pressable>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl }}>{children}</View>;
}

function Panel({ t, bottom, children }: { t: Theme; bottom: number; children: React.ReactNode }) {
  return (
    <View style={{ backgroundColor: t.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.lg, paddingBottom: Math.max(bottom, 12) + space.md }}>
      {children}
    </View>
  );
}

/**
 * Framing aid drawn above the preview. It shows where to put a barcode, but the camera reads
 * the whole picture: a code partly outside the frame is still accepted.
 */
function Viewfinder({ t, reduceMotion, active, done }: { t: Theme; reduceMotion: boolean; active: boolean; done: boolean }) {
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || reduceMotion) {
      sweep.setValue(0.5);
      return;
    }
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    sweep.setValue(0);
    loop.start();
    return () => loop.stop();
  }, [active, reduceMotion, sweep]);

  const color = done ? '#4ADE80' : t.highlight;
  const corner = (pos: object) => <View style={[{ position: 'absolute', width: 26, height: 26, borderColor: color }, pos]} />;
  const translateY = sweep.interpolate({ inputRange: [0, 0.5, 1], outputRange: [-GUIDE_H / 2 + 8, 0, GUIDE_H / 2 - 8] });
  const opacity = reduceMotion ? 0.8 : sweep.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.2, 0.9, 0.2] });

  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
      <View style={{ flex: 1, backgroundColor: DIM }} />
      <View style={{ flexDirection: 'row', height: GUIDE_H }}>
        <View style={{ flex: 1, backgroundColor: DIM }} />
        <View style={{ width: GUIDE_W }}>
          {corner({ top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 })}
          {corner({ top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 })}
          {corner({ bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 })}
          {corner({ bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 })}
          {active ? (
            <Animated.View style={{ position: 'absolute', left: 14, right: 14, top: GUIDE_H / 2 - 1, height: 2, borderRadius: 1, backgroundColor: color, opacity, transform: [{ translateY }] }} />
          ) : null}
          {done ? <Ionicons name="checkmark-circle" size={44} color={color} style={{ position: 'absolute', alignSelf: 'center', top: GUIDE_H / 2 - 22 }} /> : null}
        </View>
        <View style={{ flex: 1, backgroundColor: DIM }} />
      </View>
      <View style={{ flex: 1.5, backgroundColor: DIM }} />
    </View>
  );
}

function CameraControls({ t, torch, zoom, onTorch, onZoom }: { t: Theme; torch: boolean; zoom: number; onTorch: () => void; onZoom: (z: number) => void }) {
  const width = useRef(1);
  const setFromX = (x: number) => onZoom(Math.round((x / width.current) * 20) / 20);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'stretch', backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={torch ? 'Turn flashlight off' : 'Turn flashlight on'}
        accessibilityState={{ selected: torch }}
        accessibilityHint="Does nothing on a phone without a flashlight"
        onPress={onTorch}
        hitSlop={6}
        style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: torch ? t.highlight : 'rgba(255,255,255,0.18)' }}
      >
        <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={22} color={torch ? '#111' : '#fff'} />
      </Pressable>
      <Ionicons name="remove" size={16} color="#fff" />
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Zoom"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(zoom * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onZoom(zoom + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))}
        onLayout={(e) => {
          width.current = Math.max(1, e.nativeEvent.layout.width);
        }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => setFromX(e.nativeEvent.locationX)}
        onResponderMove={(e) => setFromX(e.nativeEvent.locationX)}
        style={{ flex: 1, height: 40, justifyContent: 'center' }}
      >
        <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' }}>
          <View style={{ width: `${zoom * 100}%`, height: 4, borderRadius: 2, backgroundColor: t.highlight }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: `${zoom * 100}%`, marginLeft: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff' }} />
      </View>
      <Ionicons name="add" size={16} color="#fff" />
      <Pressable accessibilityRole="button" accessibilityLabel="Reset zoom" onPress={() => onZoom(0)} hitSlop={8} disabled={zoom === 0} style={{ opacity: zoom === 0 ? 0.4 : 1 }}>
        <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600' }}>Reset</Text>
      </Pressable>
    </View>
  );
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setReduce(v)).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}
