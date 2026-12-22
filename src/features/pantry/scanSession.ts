import { parseBarcode, type BarcodeProblem } from './barcode';
import type { BarcodeFood, LookupFailure, LookupOutcome } from './openFoodFacts';

/**
 * The barcode scanner's brain: what state it is in, which hint to show, and which lookup
 * result is still wanted. No React or camera here, so it runs under `npm test` with fake timers.
 * BarcodeScanner.tsx only renders it and forwards camera callbacks.
 *
 * Expo Camera reports a barcode only after it is decoded; it gives no distance, focus or blur
 * measurements. So the hints below are troubleshooting steps on a timer, never claims about the camera.
 */

/** Seconds after the camera is ready at which each hint appears. */
export const GUIDANCE: { afterMs: number; text: string }[] = [
  { afterMs: 0, text: 'Align the full barcode inside the frame' },
  { afterMs: 3_000, text: 'Try moving slightly closer or further away' },
  { afterMs: 6_000, text: 'Hold steady and avoid reflections' },
  { afterMs: 10_000, text: 'For curved bottles, rotate the package slowly' },
  { afterMs: 15_000, text: 'Having trouble? Enter the barcode manually or scan the nutrition label' },
];

/** The camera never said it was ready or failed: stop waiting and offer a restart. */
export const CAMERA_START_TIMEOUT_MS = 8_000;
/** Backstop above the network's own timeout, so a lookup can never leave the screen busy forever. */
export const LOOKUP_TIMEOUT_MS = 15_000;

export type ScanPhase =
  | { kind: 'checkingPermission' }
  | { kind: 'needsPermission' }
  | { kind: 'denied' }
  | { kind: 'starting' }
  | { kind: 'scanning'; guidance: number }
  // `code` is the digits as read or typed (for display); `key` is the product identity used for every lookup.
  | { kind: 'looking'; code: string; key: string }
  | { kind: 'found'; code: string; key: string; name: string }
  | { kind: 'notFound'; code: string; key: string }
  | { kind: 'incomplete'; code: string; key: string; name?: string }
  | { kind: 'unavailable'; code: string; key: string; reason: LookupFailure; message: string }
  | { kind: 'cameraError'; message: string }
  | { kind: 'manual'; code?: string };

export type ScanState = {
  open: boolean;
  phase: ScanPhase;
  /** Changes to remount the camera view (close and reopen after an error). */
  cameraKey: number;
  torch: boolean;
  /** Expo's normalized zoom, 0 (none) to 1 (the device's maximum). Not a magnification. */
  zoom: number;
};

export type LookupResult = LookupOutcome | BarcodeFood | null;

export type ScanDeps = {
  lookup: (code: string) => Promise<LookupResult>;
  /** A product was found for a scan from the still-open session. */
  onFound: (food: BarcodeFood) => void;
  /** One subtle confirmation per accepted scan. */
  haptic?: () => void;
  lookupTimeoutMs?: number;
};

export type PermissionInfo = { granted: boolean; canAskAgain: boolean } | null;

/** Accept the older lookup contract (a food, or null) as well as a classified outcome. */
export function toOutcome(r: LookupResult): LookupOutcome {
  if (!r) return { kind: 'notFound' };
  if ('kind' in r) return r;
  return { kind: 'found', food: r };
}

export function describeFailure(reason: LookupFailure): string {
  if (reason === 'timeout') return 'The product database took too long to answer.';
  if (reason === 'server') return 'The product database is having problems right now.';
  return "Couldn't reach the product database. Check your internet connection.";
}

const failureOf = (e: unknown): LookupFailure => {
  const r = (e as { reason?: unknown } | null)?.reason;
  return r === 'timeout' || r === 'server' || r === 'offline' ? r : 'offline';
};

const INITIAL: ScanState = { open: false, phase: { kind: 'checkingPermission' }, cameraKey: 0, torch: false, zoom: 0 };

export class ScanSession {
  private state: ScanState = INITIAL;
  private listeners = new Set<() => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private permission: PermissionInfo = null;
  /** Bumped whenever a scan, lookup or the whole session is superseded; late results compare against it. */
  private epoch = 0;
  /** Synchronous guard: the camera reports one barcode many times a second. */
  private busy = false;

  constructor(private deps: ScanDeps) {}

  /** Swap in the latest callbacks (React re-renders create new closures). */
  setDeps(deps: ScanDeps) {
    this.deps = deps;
  }

  getState = (): ScanState => this.state;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  private set(patch: Partial<ScanState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  private later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(fn, ms));
  }

  /** The scanner sheet opened. Starts over from nothing. */
  open() {
    this.clearTimers();
    this.epoch++;
    this.busy = false;
    this.state = { ...INITIAL, open: true, cameraKey: this.state.cameraKey + 1 };
    this.applyPermission();
    this.listeners.forEach((l) => l());
  }

  /** The scanner sheet closed (Cancel, swipe down, or a result). Late lookups are ignored from here on. */
  close() {
    this.clearTimers();
    this.epoch++;
    this.busy = false;
    this.set({ open: false, torch: false, zoom: 0 });
  }

  /** What the permission hook currently reports; null while it is still being checked. */
  setPermission(p: PermissionInfo) {
    this.permission = p;
    if (!this.state.open) return;
    const k = this.state.phase.kind;
    // Only the waiting-for-permission phases react; a scan in progress is left alone.
    if (k === 'checkingPermission' || k === 'needsPermission' || k === 'denied') this.applyPermission();
  }

  private applyPermission() {
    const p = this.permission;
    if (!p) return this.set({ phase: { kind: 'checkingPermission' } });
    if (!p.granted) return this.set({ phase: p.canAskAgain ? { kind: 'needsPermission' } : { kind: 'denied' } });
    this.startCamera();
  }

  private startCamera() {
    this.clearTimers();
    this.set({ phase: { kind: 'starting' }, torch: false });
    this.later(CAMERA_START_TIMEOUT_MS, () => {
      if (this.state.phase.kind === 'starting') {
        this.set({ phase: { kind: 'cameraError', message: "The camera didn't start." } });
      }
    });
  }

  /** The camera preview is live. Guidance timers begin here and not before. */
  cameraReady() {
    if (this.state.phase.kind !== 'starting') return;
    this.clearTimers();
    this.busy = false;
    this.set({ phase: { kind: 'scanning', guidance: 0 } });
    GUIDANCE.forEach((step, i) => {
      if (i === 0) return;
      this.later(step.afterMs, () => {
        if (this.state.phase.kind === 'scanning') this.set({ phase: { kind: 'scanning', guidance: i } });
      });
    });
  }

  /** The camera could not start. */
  mountError(message?: string) {
    if (!this.state.open) return;
    this.clearTimers();
    this.set({ phase: { kind: 'cameraError', message: message?.trim() || "The camera didn't start." }, torch: false });
  }

  /** Close the camera and open it again from scratch. */
  reopenCamera() {
    if (!this.state.open) return;
    this.epoch++;
    this.busy = false;
    this.set({ cameraKey: this.state.cameraKey + 1 });
    this.applyPermission();
  }

  /** The camera decoded a barcode. Returns whether it was accepted (false for duplicates and late callbacks). */
  scanned(code: string, type?: string): boolean {
    const k = this.state.phase.kind;
    if (this.busy || !this.state.open || (k !== 'scanning' && k !== 'starting')) return false;
    this.busy = true;
    this.clearTimers();
    try {
      this.deps.haptic?.();
    } catch {
      // A missing haptic engine must not block the scan.
    }
    // Camera decoders are trusted for check digits; the type tells a UPC-E from an EAN-8, and that
    // reading is carried through the lookup as the canonical key.
    const parsed = parseBarcode(code, type === 'upc_e' ? 'upc_e' : type === 'ean8' ? 'ean8' : undefined);
    const text = code.trim();
    void this.run(parsed.ok ? parsed.digits : text, parsed.ok ? parsed.key : text);
    return true;
  }

  /** The decoded or typed code goes through the same lookup either way. */
  private async run(code: string, key: string) {
    const epoch = ++this.epoch;
    this.busy = true;
    this.clearTimers();
    this.set({ phase: { kind: 'looking', code, key }, torch: false });

    let outcome: LookupOutcome;
    try {
      outcome = toOutcome(await this.withTimeout(this.deps.lookup(key)));
    } catch (e) {
      if (epoch !== this.epoch) return;
      const reason = failureOf(e);
      this.busy = false;
      this.set({ phase: { kind: 'unavailable', code, key, reason, message: describeFailure(reason) } });
      return;
    }
    if (epoch !== this.epoch || !this.state.open) return; // closed, cancelled or superseded: do nothing
    if (outcome.kind === 'found') {
      this.set({ phase: { kind: 'found', code, key, name: outcome.food.name } });
      this.deps.onFound(outcome.food);
      return;
    }
    this.busy = false;
    this.set({ phase: outcome.kind === 'incomplete' ? { kind: 'incomplete', code, key, name: outcome.name } : { kind: 'notFound', code, key } });
  }

  private withTimeout<T>(p: Promise<T>): Promise<T> {
    const ms = this.deps.lookupTimeoutMs ?? LOOKUP_TIMEOUT_MS;
    return new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(Object.assign(new Error('Lookup timed out'), { reason: 'timeout' })), ms);
      p.then(
        (v) => {
          clearTimeout(t);
          resolve(v);
        },
        (e) => {
          clearTimeout(t);
          reject(e);
        },
      );
    });
  }

  /** Look the same code up again without scanning it again. */
  retry() {
    const p = this.state.phase;
    if (p.kind === 'unavailable' || p.kind === 'notFound' || p.kind === 'incomplete') void this.run(p.code, p.key);
  }

  /** Back to the live camera for another barcode. */
  scanAnother() {
    this.epoch++;
    this.busy = false;
    this.clearTimers();
    // A fresh camera view, so onCameraReady fires again.
    this.set({ cameraKey: this.state.cameraKey + 1 });
    if (this.permission?.granted) this.startCamera();
    else this.applyPermission();
  }

  /** Switch to typing the code. Always allowed, camera permission or not. */
  enterManually(prefill?: string) {
    if (!this.state.open) return;
    if (this.state.phase.kind === 'looking' || this.state.phase.kind === 'found') return;
    this.epoch++;
    this.busy = false;
    this.clearTimers();
    this.set({ phase: { kind: 'manual', code: prefill }, torch: false });
  }

  /**
   * Validate a typed code and look it up. The problem is returned so the field can explain it.
   * An 8-digit code valid as both EAN-8 and UPC-E is refused until the caller says which (`as`),
   * so it can't silently become the wrong product.
   */
  submitManual(raw: string, as?: 'ean8' | 'upc_e'): { ok: true } | { ok: false; reason: BarcodeProblem } {
    const parsed = parseBarcode(raw, as);
    if (!parsed.ok) return parsed;
    if (parsed.ambiguous) return { ok: false, reason: 'ambiguous' };
    if (this.state.phase.kind !== 'manual') return { ok: true };
    this.busy = true;
    void this.run(parsed.digits, parsed.key);
    return { ok: true };
  }

  setTorch(on: boolean) {
    const k = this.state.phase.kind;
    this.set({ torch: on && (k === 'scanning' || k === 'starting') });
  }

  setZoom(z: number) {
    this.set({ zoom: Number.isFinite(z) ? Math.min(1, Math.max(0, z)) : 0 });
  }
}
