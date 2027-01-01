import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';

// What someone typed, picked or set on a screen and did not send yet, kept for THIS tab. The page can reload by itself (a new
// version went live and an old file is gone: staleChunkReload.ts; or the phone dropped the page while they were in another
// app), and everything held only in memory went with it. sessionStorage: it survives a reload of the tab, never shows up in
// another tab or for another person later, and is gone when the tab closes. It can be blocked: then a reload forgets, as before.

const PREFIX = 'mdk:';
const DAY_MS = 24 * 60 * 60 * 1000;

export function readKept<T>(key: string | null): T | null {
   if (!key) return null;
   try {
      const raw = window.sessionStorage.getItem(PREFIX + key);
      const saved = raw ? (JSON.parse(raw) as { at?: number; v?: T }) : null;
      return saved && typeof saved.at === 'number' && Date.now() - saved.at < DAY_MS ? (saved.v ?? null) : null;
   } catch {
      return null;
   }
}

/** null / undefined = forget it. */
export function writeKept(key: string | null, value: unknown): void {
   if (!key) return;
   try {
      if (value === null || value === undefined) window.sessionStorage.removeItem(PREFIX + key);
      else window.sessionStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v: value }));
   } catch {
      // Storage blocked: nothing is kept.
   }
}

/** Forgets every key that starts like this (the form was closed or sent). */
export function dropKept(start: string): void {
   try {
      for (const key of Object.keys(window.sessionStorage)) if (key.startsWith(PREFIX + start)) window.sessionStorage.removeItem(key);
   } catch {
      // ignore
   }
}

/** useState that is still there after a reload of this tab. `key` null = an ordinary useState. */
export function useKept<T>(key: string | null, start: T): [T, Dispatch<SetStateAction<T>>] {
   const [value, setValue] = useState<T>(() => readKept<T>(key) ?? start);
   const first = useRef(true);
   useEffect(() => {
      // Nothing is written until they change something: an untouched field keeps its own start value.
      if (first.current) {
         first.current = false;
         return;
      }
      writeKept(key, value);
   }, [key, value]);
   return [value, setValue];
}

/**
 * A chosen file or a recording cannot be kept over a reload. `held` = there is one on the screen that is not sent. After a
 * reload that took it, `lost` is true until they pick again (or `clear`): the screen then says so in one line.
 */
export function useLostFile(key: string | null, held: boolean): { lost: boolean; clear: () => void } {
   const [lost, setLost] = useState(() => readKept<boolean>(key) === true);
   useEffect(() => {
      if (!held) {
         writeKept(key, null);
         return undefined;
      }
      setLost(false);
      writeKept(key, true);
      // Sent, taken away or gone to another screen: only a reload leaves the mark behind.
      return () => writeKept(key, null);
   }, [key, held]);
   const clear = useCallback(() => setLost(false), []);
   return { lost, clear };
}
