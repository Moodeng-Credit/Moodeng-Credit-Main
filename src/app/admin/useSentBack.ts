'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { listSentBackSince } from '@/app/admin/adminSupabase';
import { readSheetSeen, type SentBackEvent, sentBackWindowStart, summarizeSentBack } from '@/app/admin/sentBackModel';

/** Re-read at most this often (the DB is small; this is a nice-to-have badge). */
const REFRESH_MS = 2 * 60 * 1000;

/**
 * Calls list: who sent something back since their call, and how much of it is new to this browser.
 * Only people whose call has started are checked.
 */
export function useSentBack(rows: Array<{ userId: string; callStartsAt: string | null }> | null, now: number) {
   const [events, setEvents] = useState<SentBackEvent[]>([]);
   const [seenTick, setSeenTick] = useState(0);
   const lastFetch = useRef<{ key: string; at: number }>({ key: '', at: 0 });

   const windowStart = useMemo(() => {
      const m = new Map<string, number>();
      for (const r of rows ?? []) {
         const call = r.callStartsAt ? Date.parse(r.callStartsAt) : NaN;
         if (Number.isNaN(call) || call > now) continue;
         m.set(r.userId, sentBackWindowStart(r.callStartsAt, now).start);
      }
      return m;
   }, [rows, now]);

   useEffect(() => {
      const ids = [...windowStart.keys()].sort();
      if (!ids.length) return;
      const key = ids.join(',');
      const t = Date.now();
      if (key === lastFetch.current.key && t - lastFetch.current.at < REFRESH_MS) return;
      lastFetch.current = { key, at: t };
      const since = new Date(Math.min(...windowStart.values())).toISOString();
      let cancelled = false;
      listSentBackSince(ids, since)
         .then((next) => !cancelled && setEvents(next))
         .catch(() => {
            lastFetch.current = { key: '', at: 0 };
         });
      return () => {
         cancelled = true;
      };
   }, [windowStart]);

   // seenTick: re-read localStorage after a sheet is opened.
   const summary = useMemo(() => summarizeSentBack(events, windowStart, readSheetSeen), [events, windowStart, seenTick]); // eslint-disable-line react-hooks/exhaustive-deps

   /** The call sheet marks itself seen when it opens; call this when it closes so the badge drops. */
   const refreshSeen = useCallback(() => setSeenTick((n) => n + 1), []);

   return { summary, refreshSeen };
}
