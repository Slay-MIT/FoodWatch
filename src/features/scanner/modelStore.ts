import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { assertAllowedUrl } from '../../lib/security/net';
import {
  downloadBytes,
  fileUrl,
  formatBytes,
  hasEnoughSpace,
  MODEL_MANIFEST,
  progressFraction,
  sizeLooksRight,
  storageNeededBytes,
  type ModelManifest,
} from './manifest';

/**
 * One-time download of the food scanner's model files.
 *
 * Files go in the app's documents folder (Documents/models/<version>/), not
 * the web view's cache, because iOS can clear a web view's data but leaves app
 * files alone. Each version lives in its own folder; a new version is fully
 * downloaded before the old folder is removed. Nothing downloads until the
 * person agrees in the heads-up notice (or taps Download in Settings).
 */

export type ScannerPhase = 'unavailable' | 'not-downloaded' | 'downloading' | 'ready' | 'error';

export type ScannerState = {
  loaded: boolean;
  phase: ScannerPhase;
  /** 0 to 1 while downloading. */
  progress: number;
  error?: string;
  /** True once the person has answered the heads-up notice, either way. It is not shown again after that. */
  noticeAnswered: boolean;
  downloadBytes: number;
  storageNeededBytes: number;
};

const PREFS_KEY = 'foodwatch.scanner.v1';
type Prefs = { noticeAnswered?: boolean; installedVersion?: string };

const manifest: ModelManifest = MODEL_MANIFEST;
let state: ScannerState = {
  loaded: false,
  phase: manifest.published ? 'not-downloaded' : 'unavailable',
  progress: 0,
  noticeAnswered: false,
  downloadBytes: downloadBytes(manifest),
  storageNeededBytes: storageNeededBytes(manifest),
};
let prefs: Prefs = {};
const listeners = new Set<() => void>();
let abort: AbortController | null = null;

function set(next: Partial<ScannerState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

async function savePrefs(next: Prefs) {
  prefs = { ...prefs, ...next };
  await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

function modelsRoot(): Directory {
  return new Directory(Paths.document, 'models');
}

function versionDir(): Directory {
  return new Directory(modelsRoot(), manifest.version);
}

/** Folder holding the current version's files, for the scanner's web view to load from. */
export function modelFolderUri(): string {
  return versionDir().uri;
}

function installedOk(): boolean {
  const dir = versionDir();
  if (!dir.exists) return false;
  return manifest.files.every((f) => {
    const file = new File(dir, f.name);
    return file.exists && sizeLooksRight(file.size, f.bytes);
  });
}

let loading: Promise<void> | null = null;
export function loadScannerState(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(PREFS_KEY);
        prefs = raw ? (JSON.parse(raw) as Prefs) : {};
      } catch {
        prefs = {};
      }
      let phase: ScannerPhase = 'unavailable';
      if (manifest.published) {
        try {
          phase = installedOk() ? 'ready' : 'not-downloaded';
        } catch {
          phase = 'not-downloaded';
        }
      }
      set({ loaded: true, phase, noticeAnswered: !!prefs.noticeAnswered });
    })();
  }
  return loading;
}

/** Free space on the phone in bytes, or -1 if it can't be read. */
export function freeSpaceBytes(): number {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return -1;
  }
}

export async function answerNotice() {
  set({ noticeAnswered: true });
  await savePrefs({ noticeAnswered: true });
}

function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/abort|cancel/i.test(msg)) return 'Download stopped.';
  if (/space|ENOSPC|disk full/i.test(msg)) return 'Not enough free storage on this iPhone.';
  if (/network|offline|internet|timed out|connection/i.test(msg)) return 'No internet connection. Try again when you are online.';
  return 'The download did not finish. Try again.';
}

/** Downloads every missing file. Safe to call again after a failure: finished files are kept. */
export async function startDownload(): Promise<void> {
  if (!manifest.published || state.phase === 'downloading') return;

  const free = freeSpaceBytes();
  if (!hasEnoughSpace(free, manifest)) {
    set({
      phase: 'error',
      error: `Not enough free storage. The food scanner needs ${formatBytes(storageNeededBytes(manifest))} free and this iPhone has ${formatBytes(free)}.`,
    });
    return;
  }

  abort = new AbortController();
  const done: Record<string, number> = {};
  set({ phase: 'downloading', progress: 0, error: undefined });

  try {
    const dir = versionDir();
    if (!dir.exists) dir.create({ intermediates: true });

    for (const f of manifest.files) {
      const target = new File(dir, f.name);
      if (target.exists && sizeLooksRight(target.size, f.bytes)) {
        done[f.name] = f.bytes;
        set({ progress: progressFraction(done, manifest) });
        continue;
      }
      const url = fileUrl(manifest, f.name);
      assertAllowedUrl(url);
      // Download to a temporary name so a half-finished file never looks complete.
      const part = new File(dir, `${f.name}.part`);
      await File.downloadFileAsync(url, part, {
        idempotent: true,
        signal: abort.signal,
        onProgress: ({ bytesWritten }) => {
          done[f.name] = bytesWritten;
          set({ progress: progressFraction(done, manifest) });
        },
      });
      if (!sizeLooksRight(part.size, f.bytes)) {
        part.delete();
        throw new Error(`Unexpected size for ${f.name}`);
      }
      if (target.exists) target.delete();
      part.moveSync(target);
      done[f.name] = f.bytes;
      set({ progress: progressFraction(done, manifest) });
    }

    await savePrefs({ installedVersion: manifest.version, noticeAnswered: true });
    removeOtherVersions();
    set({ phase: 'ready', progress: 1, noticeAnswered: true });
  } catch (e) {
    set({ phase: 'error', error: friendlyError(e) });
  } finally {
    abort = null;
  }
}

export function cancelDownload() {
  abort?.abort();
}

function removeOtherVersions() {
  try {
    const root = modelsRoot();
    if (!root.exists) return;
    for (const entry of root.list()) {
      if (entry instanceof Directory && entry.name !== manifest.version) entry.delete();
    }
  } catch {}
}

/** Deletes the downloaded files (Settings > Remove). The person can download again later. */
export async function removeModels() {
  cancelDownload();
  try {
    const root = modelsRoot();
    if (root.exists) root.delete();
  } catch {}
  await savePrefs({ installedVersion: undefined });
  set({ phase: manifest.published ? 'not-downloaded' : 'unavailable', progress: 0, error: undefined });
}

export function useScanner(): ScannerState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
