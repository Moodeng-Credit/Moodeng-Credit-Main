import { useSyncExternalStore } from 'react';

import type { WaitLang } from '@/lib/waiting/copy';

// "Play while you wait": one game window for every screen that waits for a paper to be read (WaitGameHost draws it, over
// the page). It lives outside those screens on purpose: the read goes on underneath, the screen may even move to its next
// card, and the game only closes when THEY close it. It never starts, stops or repeats a read.

/** reading = still being read; ready = read, the result is on the screen below; back = over, but it needs them. */
export type WaitStage = 'reading' | 'ready' | 'back';
type Snapshot = { open: boolean; stage: WaitStage; lang: WaitLang };

let open = false;
let lang: WaitLang = 'en';
let waits = 0;
let result: 'ready' | 'back' | null = null;
let snapshot: Snapshot = { open: false, stage: 'back', lang: 'en' };
const listeners = new Set<() => void>();

const changed = () => {
   const stage: WaitStage = result ?? (waits > 0 ? 'reading' : 'back');
   if (snapshot.open === open && snapshot.stage === stage && snapshot.lang === lang) return;
   snapshot = { open, stage, lang };
   listeners.forEach((tell) => tell());
};

/** A screen starts to wait. Call what it gives back when that wait is off the screen. */
export const startWait = (): (() => void) => {
   waits += 1;
   result = null;
   changed();
   let over = false;
   return () => {
      if (over) return;
      over = true;
      waits -= 1;
      changed();
   };
};

/** How the read ended. Only a paper that was really read is "ready"; without a word from the screen it is "back". */
export const waitEnded = (ready: boolean) => {
   result = ready ? 'ready' : 'back';
   changed();
};

export const openWaitGame = (inLang: WaitLang = 'en') => {
   open = true;
   lang = inLang;
   changed();
};
export const closeWaitGame = () => {
   open = false;
   changed();
};

const subscribe = (tell: () => void) => {
   listeners.add(tell);
   return () => void listeners.delete(tell);
};
export const waitGameNow = () => snapshot;
export const useWaitGame = () => useSyncExternalStore(subscribe, waitGameNow, waitGameNow);
