import { useReducer, useState } from 'react';
import { createDraftSaver } from './draftSave';
import { addEntry, findEntry } from './logStore';

/** React wrapper for createDraftSaver: re-renders on state changes; one saver (and Submission) per screen. */
export function useDraftSaver(date: string) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [saver] = useState(() => createDraftSaver({ add: addEntry, find: findEntry }, date, bump));
  return saver;
}
