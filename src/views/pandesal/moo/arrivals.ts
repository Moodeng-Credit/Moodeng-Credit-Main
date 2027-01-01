// A thing bought away from her room (the bakery, the purse sheet) drops into its place the next time the room is seen, once.
// Remembered for this visit only (sessionStorage; the page's own memory where that is closed).
import { useSyncExternalStore } from 'react';

import { ROOM_IDS, type RoomId } from '@/views/pandesal/types';

const KEY = 'moodeng-arrivals';
let kept: string | null = null;
const listeners = new Set<() => void>();

const raw = (): string => {
   try {
      return window.sessionStorage.getItem(KEY) ?? kept ?? '';
   } catch {
      return kept ?? '';
   }
};
const save = (ids: RoomId[]) => {
   const v = ids.join();
   kept = v || null;
   try {
      if (v) window.sessionStorage.setItem(KEY, v);
      else window.sessionStorage.removeItem(KEY);
      kept = null;
   } catch {
      // the page's own memory has it
   }
   listeners.forEach((f) => f());
};
const read = (v: string) => v.split(',').filter((x): x is RoomId => (ROOM_IDS as readonly string[]).includes(x));

export const addArrival = (id: RoomId) => save([...read(raw()).filter((x) => x !== id), id]);
/** What waits to arrive, and then nothing does. */
export const takeArrivals = (): RoomId[] => {
   const ids = read(raw());
   if (ids.length) save([]);
   return ids;
};
const subscribe = (f: () => void) => {
   listeners.add(f);
   return () => void listeners.delete(f);
};
export const useArrivals = (): RoomId[] => read(useSyncExternalStore(subscribe, raw, () => ''));
