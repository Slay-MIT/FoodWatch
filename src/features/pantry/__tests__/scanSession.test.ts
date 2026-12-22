import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { LookupUnavailableError, type BarcodeFood } from '../openFoodFacts';
import { CAMERA_START_TIMEOUT_MS, GUIDANCE, LOOKUP_TIMEOUT_MS, ScanSession, type LookupResult } from '../scanSession';

const CODE = '4006381333931';
const food = (name = 'Oat bar'): BarcodeFood => ({ id: 'off-1', barcode: CODE, name, defaultUnit: 'g', per100g: { calories: 400, protein: 8, carbs: 60, fat: 12, fiber: 3 }, tags: [] });

const flush = () => new Promise<void>((r) => setImmediate(r));

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());

/** A session wired to fakes. `lookups` records every code looked up; `answer` decides each result. */
function make(answer: (code: string) => Promise<LookupResult> = async () => food()) {
  const found: BarcodeFood[] = [];
  const lookups: string[] = [];
  let haptics = 0;
  const s = new ScanSession({
    lookup: (c) => {
      lookups.push(c);
      return answer(c);
    },
    onFound: (f) => found.push(f),
    haptic: () => haptics++,
  });
  return { s, found, lookups, haptics: () => haptics };
}
const ready = (s: ScanSession) => {
  s.setPermission({ granted: true, canAskAgain: true });
  s.open();
  s.cameraReady();
};
const kind = (s: ScanSession) => s.getState().phase.kind;
const hint = (s: ScanSession) => {
  const p = s.getState().phase;
  return p.kind === 'scanning' ? GUIDANCE[p.guidance].text : p.kind;
};
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};

test('permission: checking, then ready, denied and permanently denied are different phases', () => {
  const { s } = make();
  s.open();
  assert.equal(kind(s), 'checkingPermission');
  s.setPermission({ granted: false, canAskAgain: true });
  assert.equal(kind(s), 'needsPermission');
  s.setPermission({ granted: false, canAskAgain: false });
  assert.equal(kind(s), 'denied');
  s.setPermission({ granted: true, canAskAgain: true });
  assert.equal(kind(s), 'starting');
});

test('manual entry works without camera permission, and a lookup runs', async () => {
  const { s, found, lookups } = make();
  s.setPermission({ granted: false, canAskAgain: false });
  s.open();
  s.enterManually();
  assert.equal(kind(s), 'manual');
  assert.deepEqual(s.submitManual('4006-3813 33931'), { ok: true });
  await flush();
  assert.deepEqual(lookups, [CODE]);
  assert.equal(found.length, 1);
});

test('camera readiness: starting until onCameraReady, then guidance starts', () => {
  const { s } = make();
  s.setPermission({ granted: true, canAskAgain: true });
  s.open();
  assert.equal(kind(s), 'starting');
  s.cameraReady();
  assert.equal(hint(s), GUIDANCE[0].text);
});

test('guidance timers do not run before the camera is ready', () => {
  const { s } = make();
  s.setPermission({ granted: true, canAskAgain: true });
  s.open();
  mock.timers.tick(5_000); // longer than the 3 s hint, but the camera is still starting
  s.cameraReady();
  assert.equal(hint(s), GUIDANCE[0].text);
  mock.timers.tick(2_999);
  assert.equal(hint(s), GUIDANCE[0].text);
});

test('progressive troubleshooting hints at 3, 6, 10 and 15 seconds, scanning continues', () => {
  const { s } = make();
  ready(s);
  // Total ticked so far, so each step only advances to its own time.
  let ticked = 0;
  const elapsed = (target: number) => {
    const before = ticked;
    ticked = target;
    return before;
  };
  for (const step of GUIDANCE.slice(1)) {
    mock.timers.tick(step.afterMs - elapsed(step.afterMs));
    assert.equal(hint(s), step.text);
  }
  assert.equal(kind(s), 'scanning');
  assert.equal(GUIDANCE[1].text, 'Try moving slightly closer or further away');
  assert.equal(GUIDANCE[4].text, 'Having trouble? Enter the barcode manually or scan the nutrition label');
});

test('a scan before any hint changes accepts the code and cancels the hint timers', async () => {
  const { s, found } = make();
  ready(s);
  mock.timers.tick(1_000);
  assert.equal(s.scanned(CODE), true);
  await flush();
  mock.timers.tick(30_000); // the 3 s, 6 s... hints would have fired by now
  assert.equal(found.length, 1);
  assert.notEqual(kind(s), 'scanning');
});

test('duplicate camera callbacks run one lookup and one haptic', async () => {
  const d = deferred<LookupResult>();
  const { s, lookups, haptics } = make(() => d.promise);
  ready(s);
  assert.equal(s.scanned(CODE), true);
  for (let i = 0; i < 5; i++) assert.equal(s.scanned(CODE), false);
  assert.deepEqual(lookups, [CODE]);
  assert.equal(haptics(), 1);
  d.resolve(food());
  await flush();
});

test('cancelling after a scan: the late result adds nothing', async () => {
  const d = deferred<LookupResult>();
  const { s, found } = make(() => d.promise);
  ready(s);
  s.scanned(CODE);
  s.close();
  d.resolve(food());
  await flush();
  assert.equal(found.length, 0);
  assert.equal(s.getState().open, false);
});

test('a result from before a close-and-reopen never reaches the new session', async () => {
  const first = deferred<LookupResult>();
  const second = deferred<LookupResult>();
  const answers = [first, second];
  const { s, found } = make(() => answers.shift()!.promise);
  ready(s);
  s.scanned(CODE);
  s.close();
  s.open(); // reopened: a new session
  s.cameraReady();
  assert.equal(kind(s), 'scanning');
  s.scanned('0036000291452');
  first.resolve(food('Old product'));
  await flush();
  assert.equal(found.length, 0);
  second.resolve(food('New product'));
  await flush();
  assert.deepEqual(found.map((f) => f.name), ['New product']);
});

test('torch and zoom reset when the scanner closes or leaves the camera', () => {
  const { s } = make();
  ready(s);
  s.setTorch(true);
  s.setZoom(0.4);
  assert.equal(s.getState().torch, true);
  s.enterManually();
  assert.equal(s.getState().torch, false);
  s.scanAnother();
  s.cameraReady();
  s.setTorch(true);
  s.setZoom(7); // clamped
  assert.equal(s.getState().zoom, 1);
  s.close();
  assert.deepEqual([s.getState().torch, s.getState().zoom], [false, 0]);
});

test('the torch cannot be switched on while there is no camera', () => {
  const { s } = make();
  s.setPermission({ granted: false, canAskAgain: false });
  s.open();
  s.setTorch(true);
  assert.equal(s.getState().torch, false);
});

test('camera init failure offers reopen, which remounts the camera', () => {
  const { s } = make();
  s.setPermission({ granted: true, canAskAgain: true });
  s.open();
  const key = s.getState().cameraKey;
  s.mountError('Session failed');
  assert.equal(kind(s), 'cameraError');
  s.reopenCamera();
  assert.equal(kind(s), 'starting');
  assert.ok(s.getState().cameraKey > key);
  s.cameraReady();
  assert.equal(kind(s), 'scanning');
});

test('a camera that never answers is not an endless spinner', () => {
  const { s } = make();
  s.setPermission({ granted: true, canAskAgain: true });
  s.open();
  mock.timers.tick(CAMERA_START_TIMEOUT_MS);
  assert.equal(kind(s), 'cameraError');
});

test('offline lookup keeps the code, and retry looks up the same code without a rescan', async () => {
  let calls = 0;
  const { s, found, lookups } = make(async () => {
    if (calls++ === 0) throw new LookupUnavailableError('offline');
    return food();
  });
  ready(s);
  s.scanned(CODE);
  await flush();
  const p = s.getState().phase;
  assert.equal(p.kind, 'unavailable');
  assert.equal(p.kind === 'unavailable' && p.code, CODE);
  assert.equal(p.kind === 'unavailable' && p.reason, 'offline');
  s.retry();
  await flush();
  assert.deepEqual(lookups, [CODE, CODE]);
  assert.equal(found.length, 1);
});

test('a lookup that never answers times out with a retry, not a spinner', async () => {
  const { s } = make(() => new Promise<LookupResult>(() => {}));
  ready(s);
  s.scanned(CODE);
  mock.timers.tick(LOOKUP_TIMEOUT_MS);
  await flush();
  const p = s.getState().phase;
  assert.equal(p.kind === 'unavailable' && p.reason, 'timeout');
});

test('server failures are reported as such', async () => {
  const { s } = make(async () => {
    throw new LookupUnavailableError('server');
  });
  ready(s);
  s.scanned(CODE);
  await flush();
  const p = s.getState().phase;
  assert.equal(p.kind === 'unavailable' && p.reason, 'server');
});

test('not found, and found-but-incomplete, keep the decoded code', async () => {
  const answers: LookupResult[] = [null, { kind: 'incomplete', name: 'Mystery shake' }];
  const { s } = make(async () => answers.shift()!);
  ready(s);
  s.scanned(CODE);
  await flush();
  assert.deepEqual(s.getState().phase, { kind: 'notFound', code: CODE, key: CODE });
  s.retry();
  await flush();
  assert.deepEqual(s.getState().phase, { kind: 'incomplete', code: CODE, key: CODE, name: 'Mystery shake' });
  s.scanAnother();
  s.cameraReady();
  assert.equal(kind(s), 'scanning');
});

test('manual entry validates before looking anything up', () => {
  const { s, lookups } = make();
  s.setPermission({ granted: false, canAskAgain: false });
  s.open();
  s.enterManually();
  assert.deepEqual(s.submitManual('4006381333932'), { ok: false, reason: 'checkDigit' });
  assert.deepEqual(s.submitManual('abc'), { ok: false, reason: 'nonDigit' });
  assert.deepEqual(lookups, []);
  assert.equal(kind(s), 'manual');
});

test('manual entry keeps leading zeros and treats a UPC-A like the camera does', async () => {
  const { s, lookups } = make(async () => null);
  s.setPermission({ granted: false, canAskAgain: false });
  s.open();
  s.enterManually();
  s.submitManual('0-36000-29145-2');
  await flush();
  assert.deepEqual(lookups, ['0036000291452']); // the canonical identity: UPC-A is looked up as its EAN-13 form
});

test('entering manually cancels guidance timers', () => {
  const { s } = make();
  ready(s);
  s.enterManually();
  mock.timers.tick(20_000);
  assert.equal(kind(s), 'manual');
});

test('typing a code while a scan lookup is running is not offered', async () => {
  const d = deferred<LookupResult>();
  const { s } = make(() => d.promise);
  ready(s);
  s.scanned(CODE);
  s.enterManually();
  assert.equal(kind(s), 'looking');
  d.resolve(food());
  await flush();
});

test('a camera scan and a typed code reach the same lookup', async () => {
  const { s, lookups } = make(async () => null);
  ready(s);
  s.scanned(CODE);
  await flush();
  s.enterManually(CODE);
  s.submitManual(CODE);
  await flush();
  assert.deepEqual(lookups, [CODE, CODE]);
});

test('a camera UPC-E carries its canonical identity through the whole lookup, with the printed digits kept for display', async () => {
  const { s, lookups } = make(async () => null);
  ready(s);
  s.scanned('01234558', 'upc_e');
  await flush();
  assert.deepEqual(lookups, ['0012345000058']);
  const p = s.getState().phase;
  assert.equal(p.kind === 'notFound' && p.code, '01234558');
  assert.equal(p.kind === 'notFound' && p.key, '0012345000058');
  s.retry(); // retry reuses the identity, not the digits
  await flush();
  assert.deepEqual(lookups, ['0012345000058', '0012345000058']);
});

test('the same digits scanned as EAN-8 stay an EAN-8', async () => {
  const { s, lookups } = make(async () => null);
  ready(s);
  s.scanned('01234558', 'ean8');
  await flush();
  assert.deepEqual(lookups, ['01234558']);
});

test('typing an 8-digit code that is both EAN-8 and UPC-E asks which, and looks nothing up until told', async () => {
  const { s, lookups } = make(async () => null);
  s.setPermission({ granted: false, canAskAgain: false });
  s.open();
  s.enterManually();
  assert.deepEqual(s.submitManual('01234558'), { ok: false, reason: 'ambiguous' });
  assert.deepEqual(lookups, []);
  assert.deepEqual(s.submitManual('0123-4558', 'upc_e'), { ok: true });
  await flush();
  assert.deepEqual(lookups, ['0012345000058']);
});
