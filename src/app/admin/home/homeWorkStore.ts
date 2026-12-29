import { useEffect, useSyncExternalStore } from 'react';

import { forgetRequests } from '@/app/admin/adminSupabase';
import { HOME_WORK_LOADERS, type HomeWorkLoader } from '@/app/admin/home/homeData';
import type { HomeWorkGroup } from '@/app/admin/home/homeWorkModel';
import { openTabTalk, type TabTalk, type WorkCopy } from '@/app/admin/home/tabTalk';
import { tryTwice } from '@/app/admin/home/tryTwice';
import { forgetStuckPeople } from '@/app/admin/stuck/stuckApi';
import { type AdminLiveTable, useAdminLiveReload } from '@/app/admin/useAdminLive';
import { store } from '@/store/store';

// Admin → Home, the worklist: one shared copy of the groups. The chips on every page, the sidebar badge and Home
// all read this copy, so the work is read once and every number agrees. Kept while the tab is open, so coming back
// to Home shows the list at once and refreshes it behind. The admin tabs of one browser share it too (tabTalk.ts):
// a new tab starts with what an open one has, and a decision in one is known in all of them at once.

/** A read that failed is tried again on the next look. */
const FAILED_STALE_MS = 5_000;
/** What others change can wait this long: coming back to a tab does not read everything again. */
export const STALE_MS = 60_000;
/** A new tab asks the open ones first, and waits this long for what they have. */
export const ASK_TABS_MS = 150;
/** Dealt with in another tab: that one reads it again and tells us. If it was closed right after, we read it ourselves. */
export const DONE_ELSEWHERE_MS = 3_000;
const SAME_MOMENT_MS = 500;
const LIVE_TABLES: AdminLiveTable[] = ['loans', 'loan_access_requests', 'users'];

export interface HomeWorkStore {
   get: () => HomeWorkGroup[];
   subscribe: (listener: () => void) => () => void;
   /** Reads every source that is older than its limit. */
   refresh: () => Promise<void>;
   /** Something on the live channel changed: reads every source that listens to it. */
   changed: () => Promise<void>;
   /** Something of this group was just dealt with here: reads it now. Nothing when it was never read yet. */
   done: (key: string) => Promise<void>;
   /** "Try again" on one group. */
   retry: (key: string) => Promise<void>;
   /** Shares with the other tabs from now on. `onPressed` = a button was pressed in one of them. */
   connect: (tabs: TabTalk, onPressed?: () => void) => void;
   /** A button was pressed here. */
   pressed: () => void;
   /** Everything on the live channel was asked at this moment or later. -Infinity while something was not. */
   readSince: () => number;
}

/** Built from its loaders so tests can hand in their own. `load` = how one is read: once, unless told otherwise. */
export function createHomeWorkStore(
   loaders: HomeWorkLoader[],
   load: (read: HomeWorkLoader['load']) => ReturnType<HomeWorkLoader['load']> = (read) => read()
): HomeWorkStore {
   let groups: HomeWorkGroup[] = loaders.flatMap((loader) =>
      loader.groups.map((info) => ({ ...info, items: [], total: 0, state: 'loading' as const }))
   );
   const listeners = new Set<() => void>();
   /** The last read of each source: when it was asked (when it ended, for one that failed). */
   const known = new Map<HomeWorkLoader, { at: number; ok: boolean }>();
   const doneAt = new Map<HomeWorkLoader, number>();
   let pressedAt = -Infinity;
   let tabs: TabTalk | null = null;
   let asked: Promise<void> | null = null;
   const running = new Map<HomeWorkLoader, { promise: Promise<void>; again: boolean; startedAt: number }>();

   const put = (next: HomeWorkGroup[]) => {
      const byKey = new Map(next.map((group) => [group.key, group]));
      groups = groups.map((group) => byKey.get(group.key) ?? group);
      listeners.forEach((listener) => listener());
   };

   const loaderOf = (key: string) => loaders.find((entry) => entry.groups.some((info) => info.key === key));
   /** From before somebody dealt with it: never good enough. */
   const isBefore = (loader: HomeWorkLoader, at: number) => at < (doneAt.get(loader) ?? -Infinity);
   const isOld = (loader: HomeWorkLoader): boolean => {
      const last = known.get(loader);
      if (!last || isBefore(loader, last.at)) return true;
      const age = Date.now() - last.at;
      if (loader.live && !last.ok) return age >= FAILED_STALE_MS;
      if (loader.live && pressedAt > last.at) return age >= OWN_GAP_MS;
      return age >= STALE_MS;
   };
   /** Another tab read it after `at`: that answer is on screen already and stays. */
   const hasNewer = (loader: HomeWorkLoader, at: number): boolean => {
      const last = known.get(loader);
      return Boolean(last?.ok && last.at > at);
   };

   const take = (copies: WorkCopy[]) => {
      for (const copy of copies) {
         const loader = loaderOf(copy.groups[0]?.key ?? '');
         if (!loader || isBefore(loader, copy.at)) continue;
         // Every open tab answers a new one: what is on screen already is not drawn again.
         if (hasNewer(loader, copy.at - 1)) continue;
         known.set(loader, { at: copy.at, ok: true });
         put(copy.groups);
      }
   };

   const read = async (loader: HomeWorkLoader) => {
      const keys = new Set(loader.groups.map((info) => info.key));
      const at = Date.now();
      try {
         const next = await load(loader.load);
         if (hasNewer(loader, at)) return;
         known.set(loader, { at, ok: true });
         put(next);
         tabs?.say({ kind: 'copies', copies: [{ at, groups: next }] });
      } catch (error) {
         if (hasNewer(loader, at)) return;
         console.error(`Home: could not load ${[...keys].join(', ')}`, error);
         // What we knew stays on screen, marked as not up to date.
         put(groups.filter((group) => keys.has(group.key)).map((group) => ({ ...group, state: 'failed' as const })));
         known.set(loader, { at: Date.now(), ok: false });
      }
   };

   // One read at a time per source. A change during a read asks for one more after it, but not when the read only
   // just started: two screens that heard of the same change ask at the same moment.
   const run = (loader: HomeWorkLoader, again: boolean): Promise<void> => {
      const current = running.get(loader);
      if (current) {
         current.again ||= again && Date.now() - current.startedAt > SAME_MOMENT_MS;
         return current.promise;
      }
      const entry = { promise: Promise.resolve(), again: false, startedAt: Date.now() };
      entry.promise = (async () => {
         do {
            entry.again = false;
            entry.startedAt = Date.now();
            await read(loader);
         } while (entry.again);
         running.delete(loader);
      })();
      running.set(loader, entry);
      return entry.promise;
   };

   const runAll = async (list: HomeWorkLoader[], again: boolean) => {
      await Promise.all(list.map((loader) => run(loader, again)));
   };

   const refresh = async () => {
      if (tabs && !asked) {
         asked = new Promise((resolve) => setTimeout(resolve, ASK_TABS_MS));
         tabs.say({ kind: 'ask' });
      }
      await asked;
      await runAll(loaders.filter(isOld), false);
   };

   return {
      get: () => groups,
      subscribe: (listener) => {
         listeners.add(listener);
         return () => listeners.delete(listener);
      },
      refresh,
      changed: () =>
         runAll(
            loaders.filter((loader) => loader.live),
            true
         ),
      done: (key) => {
         const loader = loaderOf(key);
         if (!loader) return Promise.resolve();
         const at = Date.now();
         doneAt.set(loader, at);
         tabs?.say({ kind: 'done', key, at });
         return known.has(loader) ? run(loader, true) : Promise.resolve();
      },
      retry: (key) => {
         const loader = loaderOf(key);
         if (!loader) return Promise.resolve();
         put(
            groups
               .filter((group) => loader.groups.some((info) => info.key === group.key))
               .map((group) => ({ ...group, state: 'loading' as const }))
         );
         return run(loader, false);
      },
      connect: (others, onPressed) => {
         tabs = others;
         others.hear((word) => {
            if (word.kind === 'copies') take(word.copies);
            else if (word.kind === 'pressed') {
               pressedAt = Math.max(pressedAt, word.at);
               onPressed?.();
            } else if (word.kind === 'done') {
               const loader = loaderOf(word.key);
               if (!loader) return;
               doneAt.set(loader, Math.max(doneAt.get(loader) ?? -Infinity, word.at));
               // A tab in the background reads it when they come back to it.
               setTimeout(() => {
                  if (document.visibilityState === 'visible') void refresh();
               }, DONE_ELSEWHERE_MS);
            } else {
               const copies = loaders
                  .filter((loader) => known.get(loader)?.ok && !isOld(loader))
                  .map((loader) => ({
                     at: known.get(loader)!.at,
                     groups: groups.filter((group) => loader.groups.some((info) => info.key === group.key))
                  }));
               if (copies.length) others.say({ kind: 'copies', copies });
            }
         });
      },
      pressed: () => {
         pressedAt = Date.now();
         tabs?.say({ kind: 'pressed', at: pressedAt });
      },
      readSince: () =>
         Math.min(
            ...loaders
               .filter((loader) => loader.live)
               .map((loader) => {
                  const at = running.get(loader)?.startedAt ?? known.get(loader)?.at ?? -Infinity;
                  return isBefore(loader, at) ? -Infinity : at;
               })
         )
   };
}

const homeWork = createHomeWorkStore(HOME_WORK_LOADERS, (read) => tryTwice(read));
export const retryHomeWork = homeWork.retry;

/** Call after a decision or a payment is saved, so every count drops at once: the paper tables are not live. */
export const homeWorkDone = (...keys: string[]): void => {
   // That list also says who was asked something, and is kept for a while.
   if (keys.includes('pre-screening') || keys.includes('proof-requests')) forgetStuckPeople();
   if (keys.includes('requests')) forgetRequests();
   keys.forEach((key) => void homeWork.done(key));
};

// People change all day long, and one round of reads costs the database seconds. So at most one round per 2 minutes
// for what others change, and per 20 seconds when a button was just pressed here: that may be their own decision.
export const OTHERS_GAP_MS = 2 * 60_000;
export const OWN_GAP_MS = 20_000;
/** Sending a loan takes a while: a change this long after the press can still be theirs. */
export const OWN_PRESS_MS = 60_000;

/**
 * When to read again after a live change. The first change after a quiet time is read at once. `lastRead` = when it was
 * read last for another reason: the page just opened, or another tab read it and told us.
 */
export function createChangedReader(
   read: () => void,
   lastRead: () => number = () => -Infinity
): { changed: () => void; pressed: () => void } {
   let readAt = -Infinity;
   let heardAt = -Infinity;
   let pressedAt = -Infinity;
   let planned: { due: number; timer: ReturnType<typeof setTimeout> } | null = null;
   const go = () => {
      planned = null;
      // Another tab read it after the change: it is on screen already.
      if (lastRead() > heardAt) return;
      readAt = Date.now();
      read();
   };
   return {
      changed: () => {
         const now = Date.now();
         heardAt = now;
         const due = Math.max(readAt, lastRead()) + (now - pressedAt < OWN_PRESS_MS ? OWN_GAP_MS : OTHERS_GAP_MS);
         if (planned && planned.due <= due) return;
         if (planned) clearTimeout(planned.timer);
         if (due <= now) go();
         else planned = { due, timer: setTimeout(go, due - now) };
      },
      pressed: () => {
         pressedAt = Date.now();
      }
   };
}

const changedReader = createChangedReader(() => {
   forgetRequests();
   void homeWork.changed();
}, homeWork.readSince);
const onPress = (event: MouseEvent): void => {
   if (!(event.target instanceof Element && event.target.closest('button'))) return;
   changedReader.pressed();
   homeWork.pressed();
};

let connected = false;
/** Once per tab, and only when the database said this is an admin: before that nothing is asked or heard. */
const connectTabs = (): void => {
   const adminId = store.getState().auth?.user?.id;
   if (connected || !adminId) return;
   connected = true;
   const tabs = openTabTalk(adminId);
   if (tabs) homeWork.connect(tabs, changedReader.pressed);
};

const REFRESH_EVERY_MS = 5 * 60_000;

/**
 * The worklist's groups, kept fresh while somebody looks. Safe to use in more than one place at once: the reads are
 * shared. `enabled` = false (not known to be an admin yet) reads nothing. Needs AdminLiveProvider above it.
 */
export function useHomeWork(enabled = true): HomeWorkGroup[] {
   const groups = useSyncExternalStore(homeWork.subscribe, homeWork.get, homeWork.get);
   useEffect(() => {
      if (!enabled) return;
      connectTabs();
      const refresh = () => {
         if (document.visibilityState === 'visible') void homeWork.refresh();
      };
      refresh();
      const timer = window.setInterval(refresh, REFRESH_EVERY_MS);
      document.addEventListener('visibilitychange', refresh);
      // The same function each time, so more than one screen adds it once.
      document.addEventListener('click', onPress, true);
      return () => {
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', refresh);
      };
   }, [enabled]);
   useAdminLiveReload(LIVE_TABLES, () => (enabled ? changedReader.changed() : undefined));
   return groups;
}
