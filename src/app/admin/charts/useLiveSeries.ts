import { useCallback, useEffect, useRef, useState } from 'react';

import { useNewDay } from '@/app/admin/collect/useNewDay';
import { type AdminLiveTable, useAdminLiveReload } from '@/app/admin/useAdminLive';

// The numbers behind a live card, without the chart library, so Home can use it before any chart is loaded.

export interface LiveSeries<T> {
   data: T | null;
   state: 'loading' | 'ready' | 'failed';
   updatedAt: number | null;
   reload: () => void;
   /** The last reload failed; `data` is still the last good read, from `updatedAt`. */
   stale: boolean;
   /** A reload the person asked for is running (not a quiet one in the background). */
   busy: boolean;
}

/**
 * Loads, reloads live when one of the tables changes, and never shows a failed read as empty.
 * `data` is null until the first good read; if that read fails the state is 'failed', not 'ready' with nothing in
 * it. Once there are numbers, a failed reload keeps them and sets `stale`. Change `key` to load again for another
 * question (another person, another range); the old numbers stay up, dimmed, until the new ones arrive.
 */
export function useLiveSeries<T>(tables: AdminLiveTable[], load: () => Promise<T>, key: string | number = ''): LiveSeries<T> {
   const [snap, setSnap] = useState<Omit<LiveSeries<T>, 'reload'>>({
      data: null,
      state: 'loading',
      updatedAt: null,
      stale: false,
      busy: false
   });
   const loadRef = useRef(load);
   loadRef.current = load;
   const serial = useRef(0);
   const mounted = useRef(false);

   const run = useCallback(async (asked: boolean) => {
      serial.current += 1;
      const mine = serial.current;
      if (asked) setSnap((prev) => (prev.state === 'ready' ? { ...prev, busy: true } : { ...prev, state: 'loading' }));
      try {
         const data = await loadRef.current();
         if (!mounted.current || mine !== serial.current) return;
         setSnap({ data, state: 'ready', updatedAt: Date.now(), stale: false, busy: false });
      } catch (error) {
         console.error('Chart numbers failed to load', error);
         if (!mounted.current || mine !== serial.current) return;
         setSnap((prev) =>
            prev.state === 'ready'
               ? { ...prev, stale: true, busy: false }
               : { data: null, state: 'failed', updatedAt: null, stale: false, busy: false }
         );
      }
   }, []);

   useEffect(() => {
      mounted.current = true;
      // The first time the state is already 'loading'; after that a new `key` dims the old numbers.
      void run(true);
      return () => {
         mounted.current = false;
      };
   }, [run, key]);
   // Quiet: the picture stays as it is until the new numbers are in.
   useAdminLiveReload(tables, () => run(false));
   useNewDay(() => run(false));

   const reload = useCallback(() => void run(true), [run]);
   return { ...snap, reload };
}
