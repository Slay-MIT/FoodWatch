import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  downloadBytes,
  fileUrl,
  formatBytes,
  hasEnoughSpace,
  MODEL_MANIFEST,
  progressFraction,
  resizeForModel,
  SEGMENT_INPUT_SIZE,
  sizeLooksRight,
  storageNeededBytes,
} from '../manifest';

const m = {
  files: [
    { id: 'segment' as const, name: 'a.onnx', bytes: 10_000_000 },
    { id: 'portion' as const, name: 'b.onnx', bytes: 30_000_000 },
  ],
};

test('download size adds up every file', () => {
  assert.equal(downloadBytes(m), 40_000_000);
  assert.ok(downloadBytes(MODEL_MANIFEST) > 0);
});

test('storage needed adds at least 50 MB of headroom, or 20% for big downloads', () => {
  assert.equal(storageNeededBytes(m), 90_000_000);
  const big = { files: [{ id: 'segment' as const, name: 'x', bytes: 500_000_000 }] };
  assert.equal(storageNeededBytes(big), 600_000_000);
});

test('space check blocks only when the phone clearly has too little', () => {
  assert.equal(hasEnoughSpace(89_999_999, m), false);
  assert.equal(hasEnoughSpace(90_000_000, m), true);
  assert.equal(hasEnoughSpace(-1, m), true); // unknown: don't block
  assert.equal(hasEnoughSpace(NaN, m), true);
});

test('sizes read like iOS Settings', () => {
  assert.equal(formatBytes(43_000_000), '43 MB');
  assert.equal(formatBytes(4_250_000), '4.3 MB');
  assert.equal(formatBytes(1_500_000_000), '1.5 GB');
  assert.equal(formatBytes(512_000), '512 KB');
  assert.equal(formatBytes(0), '0 MB');
});

test('progress is weighted by file size and capped at 1', () => {
  assert.equal(progressFraction({}, m), 0);
  assert.equal(progressFraction({ 'a.onnx': 10_000_000 }, m), 0.25);
  assert.equal(progressFraction({ 'a.onnx': 99_000_000, 'b.onnx': 30_000_000 }, m), 1);
});

test('photos shrink to the model size along the long edge, never grow', () => {
  assert.deepEqual(resizeForModel(4032, 3024, SEGMENT_INPUT_SIZE), { width: 512 });
  assert.deepEqual(resizeForModel(3024, 4032, SEGMENT_INPUT_SIZE), { height: 512 });
  assert.equal(resizeForModel(400, 300, SEGMENT_INPUT_SIZE), null);
});

test('downloads are pinned to a revision and go to Hugging Face over HTTPS', () => {
  const url = fileUrl({ repo: 'me/models', revision: 'abc123' }, 'food-segment-v1.int8.onnx');
  assert.equal(url, 'https://huggingface.co/me/models/resolve/abc123/food-segment-v1.int8.onnx');
});

test('a file only counts as downloaded when its size matches', () => {
  assert.equal(sizeLooksRight(10_000_000, 10_000_000), true);
  assert.equal(sizeLooksRight(9_950_000, 10_000_000), true);
  assert.equal(sizeLooksRight(5_000_000, 10_000_000), false);
  assert.equal(sizeLooksRight(0, 10_000_000), false);
  assert.equal(sizeLooksRight(null, 10_000_000), false);
});

test('the scanner is not offered until the models are published', () => {
  assert.equal(MODEL_MANIFEST.published, false);
  assert.equal(MODEL_MANIFEST.runtime.numThreads, 1);
  assert.equal(MODEL_MANIFEST.runtime.precision, 'int8');
});
