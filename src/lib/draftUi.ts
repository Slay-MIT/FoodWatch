import { router } from 'expo-router';
import { Alert } from 'react-native';
import type { LogEntry } from '../types/log';
import type { createDraftSaver } from './draftSave';
import { describeError } from './errors';

type Saver = ReturnType<typeof createDraftSaver>;
type Build = Parameters<Saver['save']>[0];

/** Press Save: close on success, keep the draft editable on a confirmed failure, lock it when the result is unknown. */
export async function runDraftSave(saver: Saver, build: Build, afterSaved?: () => Promise<void>): Promise<void> {
  try {
    const r = await saver.save(build);
    if (r.status === 'saved') {
      await afterSaved?.();
      router.back();
    } else if (r.status === 'conflict') {
      Alert.alert('Already saved', r.error.message, [{ text: 'Close', onPress: () => router.back() }]);
    } else if (r.status === 'locked') {
      Alert.alert('Could not confirm the save', 'The meal may or may not be saved. Check before doing anything else, so it is not added twice.');
    }
  } catch (e) {
    Alert.alert('Could not save', describeError(e)); // nothing saved; the draft is unchanged
  }
}

/** "Check and retry" after an unknown result. */
export async function checkDraft(saver: Saver, build: Build): Promise<void> {
  try {
    const r = await saver.check(build);
    if (r.status === 'found') openSaved(r.entry, r.draftDiffers);
    else if (r.status === 'none') Alert.alert('Not saved', 'The meal was not stored. You can edit it and save again.');
  } catch (e) {
    Alert.alert('Still could not check', describeError(e));
  }
}

function openSaved(entry: LogEntry, draftDiffers: boolean) {
  if (!draftDiffers) {
    router.back();
    return;
  }
  Alert.alert('Meal was saved', 'It was saved before your latest edits. Open it to apply them?', [
    { text: 'Not now', style: 'cancel', onPress: () => router.back() },
    { text: 'Open meal', onPress: () => router.replace({ pathname: '/entry', params: { date: entry.date, id: entry.id } }) },
  ]);
}

/** Cancel: ask before throwing away a draft (a locked one may already be saved). */
export function confirmLeave(saver: Saver, hasContent: boolean) {
  const locked = saver.state() === 'locked';
  if (!hasContent && !locked) return router.back();
  Alert.alert(
    locked ? 'Discard draft?' : 'Discard this meal?',
    locked ? 'The meal may already be saved. Discarding only closes this screen.' : 'Nothing has been saved yet.',
    [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          saver.discard();
          router.back();
        },
      },
    ],
  );
}
