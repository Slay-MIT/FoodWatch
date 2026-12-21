import * as Haptics from 'expo-haptics';
import { Alert } from 'react-native';
import type { LogEntry } from '../types/log';
import { describeError } from './errors';
import { createLogAgain } from './logAgainFlow';
import { findEntry, logAgain } from './logStore';

const flow = createLogAgain({ again: logAgain, find: findEntry });

/** Shared by Today's meal menu and the meal editor, so both use one Submission per intentional tap. Returns true once the meal is logged. */
export async function logMealAgain(entry: LogEntry, onLogged?: () => void): Promise<boolean> {
  try {
    const r = await flow.run(entry);
    if (r.status === 'saved') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onLogged?.();
      return true;
    }
    if (r.status === 'unknown') {
      Alert.alert('Could not confirm it was logged', 'It may or may not be in your log. Check first, so it is not added twice.', [
        { text: 'Close', style: 'cancel' },
        { text: 'Check and retry', onPress: () => void checkAndRetry(entry, onLogged) },
      ]);
    }
  } catch (e) {
    Alert.alert('Could not log it again', describeError(e)); // nothing was saved
  }
  return false;
}

async function checkAndRetry(entry: LogEntry, onLogged?: () => void) {
  try {
    const found = await flow.check(entry.id);
    if (found === 'found') {
      onLogged?.();
      Alert.alert('Already logged', 'The meal was saved. It was not added again.');
    } else if (found === 'none') await logMealAgain(entry, onLogged); // not stored: retry under the SAME Submission (original day and time)
  } catch (e) {
    Alert.alert('Still could not check', describeError(e));
  }
}
