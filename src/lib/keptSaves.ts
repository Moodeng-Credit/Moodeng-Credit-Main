import { useSyncExternalStore } from 'react';

import { isNetworkError } from '@/lib/otpErrors';

// Answers saved in the background while the person goes on. They were sent twice, 3 seconds apart, and then let go without
// a word: with the signal gone a little longer, an answer was lost and the screen looked as if it was saved. Now an answer
// that never reached the server is kept (in memory) and sent again until it arrives: after a while, when the phone is
// online again, and when they come back to the page. What the server itself refuses is tried once more, as before.

type Reply = { error?: unknown } | null | undefined;
type Kept = { send: () => PromiseLike<Reply>; tries: number; sending: boolean; again: boolean; timer: number | null };

const WAITS_MS = [3000, 6000, 12_000, 30_000];
const kept = new Map<string, Kept>();
/** Keys that did not get through on their last try. */
let waiting: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

const mark = (key: string, on: boolean) => {
   if (waiting.has(key) === on) return;
   const next = new Set(waiting);
   if (on) next.add(key);
   else next.delete(key);
   waiting = next;
   listeners.forEach((tell) => tell());
};

const run = async (key: string) => {
   const item = kept.get(key);
   if (!item) return;
   // One at a time for a key: an old answer can never land after the newer one.
   if (item.sending) {
      item.again = true;
      return;
   }
   if (item.timer !== null) window.clearTimeout(item.timer);
   item.timer = null;
   item.sending = true;
   item.again = false;
   const { send } = item;
   let error: unknown = null;
   try {
      error = (await send())?.error ?? null;
   } catch (thrown) {
      error = thrown ?? new Error('failed');
   }
   item.sending = false;
   if (kept.get(key) !== item) return;
   if (item.again) return void run(key);
   const lost = error !== null && isNetworkError(error);
   if (error === null || (!lost && item.tries >= 1)) {
      kept.delete(key);
      mark(key, false);
      return;
   }
   item.tries += 1;
   if (lost) mark(key, true);
   item.timer = window.setTimeout(() => void run(key), WAITS_MS[Math.min(item.tries, WAITS_MS.length) - 1]);
};

/** Saves it now, and again until it arrives. The newest value for the same key takes the place of an older one. */
export const keepSaving = (key: string, send: () => PromiseLike<Reply>): void => {
   const old = kept.get(key);
   if (old) {
      old.send = send;
      old.tries = 0;
   } else kept.set(key, { send, tries: 0, sending: false, again: false, timer: null });
   void run(key);
};

const sendAllNow = () => {
   if (document.visibilityState === 'hidden') return;
   for (const key of waiting) void run(key);
};
if (typeof window !== 'undefined') {
   window.addEventListener('online', sendAllNow);
   document.addEventListener('visibilitychange', sendAllNow);
}

/** Before something that reads the saved answers: gives what did not get through one more chance. At once when nothing waits. */
export const savesSettled = async (forMs = 5000): Promise<void> => {
   if (!waiting.size) return;
   sendAllNow();
   await new Promise<void>((resolve) => {
      const done = () => {
         if (waiting.size) return;
         window.clearTimeout(timer);
         listeners.delete(done);
         resolve();
      };
      const timer = window.setTimeout(() => {
         listeners.delete(done);
         resolve();
      }, forMs);
      listeners.add(done);
   });
};

const subscribe = (tell: () => void) => {
   listeners.add(tell);
   return () => void listeners.delete(tell);
};
/** True while an answer has not reached us. */
export const useUnsaved = (): boolean =>
   useSyncExternalStore(
      subscribe,
      () => waiting.size > 0,
      () => false
   );

/** Tests only: nothing kept from the test before. */
export const forgetKeptSaves = () => {
   for (const item of kept.values()) if (item.timer !== null) window.clearTimeout(item.timer);
   kept.clear();
   waiting = new Set();
   listeners.forEach((tell) => tell());
};
