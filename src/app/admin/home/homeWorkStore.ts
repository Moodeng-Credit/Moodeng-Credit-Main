import { useEffect, useSyncExternalStore } from 'react';

import { HOME_WORK_LOADERS, type HomeWorkLoader } from '@/app/admin/home/homeData';
import type { HomeWorkGroup } from '@/app/admin/home/homeWorkModel';
import { tryTwice } from '@/app/admin/home/tryTwice';
import { type AdminLiveTable, useAdminLiveReload } from '@/app/admin/useAdminLive';

// Admin → Home, the worklist: one shared copy of the groups. The chips on every page, the sidebar badge and Home
// all read this copy, so the work is read once and every number agrees. Kept while the tab is open, so coming back
// to Home shows the list at once and refreshes it behind.

// Short, so a decision made on another page is gone from the list when they come back to Home.
const STALE_MS = 5_000;
/** Sources with no live channel (bills, refunds) change rarely. */
const SLOW_STALE_MS = 60_000;
const SAME_MOMENT_MS = 500;
const LIVE_TABLES: AdminLiveTable[] = ['loans', 'loan_access_requests', 'users'];

export interface HomeWorkStore {
   get: () => HomeWorkGroup[];
   subscribe: (listener: () => void) => () => void;
   /** Reads every source that is older than its limit. */
   refresh: (now?: number) => Promise<void>;
   /** Something on the live channel changed: reads every source that listens to it. */
   changed: () => Promise<void>;
   /** Something of this group was just dealt with here: reads it now. Nothing when it was never read yet. */
   done: (key: string) => Promise<void>;
   /** "Try again" on one group. */
   retry: (key: string) => Promise<void>;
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
   const readAt = new Map<HomeWorkLoader, number>();
   const running = new Map<HomeWorkLoader, { promise: Promise<void>; again: boolean; startedAt: number }>();

   const put = (next: HomeWorkGroup[]) => {
      const byKey = new Map(next.map((group) => [group.key, group]));
      groups = groups.map((group) => byKey.get(group.key) ?? group);
      listeners.forEach((listener) => listener());
   };

   const read = async (loader: HomeWorkLoader) => {
      const keys = new Set(loader.groups.map((info) => info.key));
      try {
         put(await load(loader.load));
      } catch (error) {
         console.error(`Home: could not load ${[...keys].join(', ')}`, error);
         // What we knew stays on screen, marked as not up to date.
         put(groups.filter((group) => keys.has(group.key)).map((group) => ({ ...group, state: 'failed' as const })));
      }
      readAt.set(loader, Date.now());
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

   return {
      get: () => groups,
      subscribe: (listener) => {
         listeners.add(listener);
         return () => listeners.delete(listener);
      },
      refresh: (now = Date.now()) =>
         runAll(
            loaders.filter((loader) => now - (readAt.get(loader) ?? -Infinity) >= (loader.live ? STALE_MS : SLOW_STALE_MS)),
            false
         ),
      changed: () =>
         runAll(
            loaders.filter((loader) => loader.live),
            true
         ),
      done: (key) => {
         const loader = loaders.find((entry) => entry.groups.some((info) => info.key === key));
         return loader && readAt.has(loader) ? run(loader, true) : Promise.resolve();
      },
      retry: (key) => {
         const loader = loaders.find((entry) => entry.groups.some((info) => info.key === key));
         if (!loader) return Promise.resolve();
         put(
            groups
               .filter((group) => loader.groups.some((info) => info.key === group.key))
               .map((group) => ({ ...group, state: 'loading' as const }))
         );
         return run(loader, false);
      }
   };
}

const homeWork = createHomeWorkStore(HOME_WORK_LOADERS, (read) => tryTwice(read));
export const retryHomeWork = homeWork.retry;

/** Call after a decision or a payment is saved, so every count drops at once: the paper tables are not live. */
export const homeWorkDone = (...keys: string[]): void => keys.forEach((key) => void homeWork.done(key));

// People change all day long. At most one round of reads per 20 seconds for that; what is decided here is read at once.
const CHANGED_GAP_MS = 20_000;
let changedAt = 0;
let changedLater: number | null = null;
function readChanged(): void {
   if (changedLater != null) return;
   const wait = changedAt + CHANGED_GAP_MS - Date.now();
   const go = () => {
      changedLater = null;
      changedAt = Date.now();
      void homeWork.changed();
   };
   if (wait <= 0) go();
   else changedLater = window.setTimeout(go, wait);
}

const REFRESH_EVERY_MS = 5 * 60_000;

/**
 * The worklist's groups, kept fresh while somebody looks. Safe to use in more than one place at once: the reads are
 * shared. `enabled` = false (not known to be an admin yet) reads nothing. Needs AdminLiveProvider above it.
 */
export function useHomeWork(enabled = true): HomeWorkGroup[] {
   const groups = useSyncExternalStore(homeWork.subscribe, homeWork.get, homeWork.get);
   useEffect(() => {
      if (!enabled) return;
      const refresh = () => {
         if (document.visibilityState === 'visible') void homeWork.refresh();
      };
      refresh();
      const timer = window.setInterval(refresh, REFRESH_EVERY_MS);
      document.addEventListener('visibilitychange', refresh);
      return () => {
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', refresh);
      };
   }, [enabled]);
   useAdminLiveReload(LIVE_TABLES, () => (enabled ? readChanged() : undefined));
   return groups;
}
