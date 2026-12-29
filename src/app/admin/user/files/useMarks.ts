import { useCallback, useEffect, useRef, useState } from 'react';

import type { SentFile } from '@/app/admin/user/files/filesModel';
import { MARK_LOOK, markFileOf, markKey } from '@/app/admin/user/files/theatreModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { PaperMark } from '../../../../../supabase/functions/_shared/paperMarkKinds';

// The AI's marks for the papers in the big view. The server keeps them (supabase _shared/paperMarks.ts), so a paper is
// looked at once and every later opening is free. The open paper is asked first, then up to AHEAD more of the row's.

type MarkFile = { bucket: string; path: string };
/** `full` = the marks stopped at the limit; `again` = at the first, lower one, so it is worth one more look. */
type Saved = MarkFile & { marks: PaperMark[]; full?: boolean; again?: boolean };
const ask = async (body: { files: MarkFile[]; userId: string; make?: boolean }): Promise<Saved[]> => {
   const { data, error }: { data: unknown; error: unknown } = await getSupabaseBrowserClient().functions.invoke('admin-messenger', {
      body: { action: 'paper_marks', ...body }
   });
   if (error) throw error;
   const saved = (data as { saved?: Saved[] } | null)?.saved;
   // An older server does not know the question.
   if (!Array.isArray(saved)) throw new Error('no marks');
   return saved;
};

export type MarksOf = PaperMark[] | 'looking' | 'failed' | undefined;
/** A row rarely has more papers than this; the rest are looked at when they are opened. */
const AHEAD = 6;
const AT_ONCE = 2;

/** `make` = papers nobody marked yet are marked now (it costs money); without it only what is saved is shown. */
export function useMarks(userId: string, files: SentFile[], current: SentFile | undefined, ahead: boolean, make = true) {
   const [marks, setMarks] = useState<Record<string, MarksOf>>({});
   const known = useRef<Record<string, MarksOf>>({});
   const full = useRef(new Set<string>());
   /** Shown as saved, and looked at once more when marks are made. */
   const redo = useRef(new Set<string>());
   const [ready, setReady] = useState(false);
   const running = useRef(0);
   const queue = useRef<MarkFile[]>([]);
   const live = useRef(true);
   const put = useCallback((key: string, value: MarksOf) => {
      known.current[key] = value;
      if (live.current) setMarks({ ...known.current });
   }, []);

   const keep = useCallback(
      (key: string, s: Saved | undefined) => {
         if (s?.full) full.current.add(key);
         else full.current.delete(key);
         // A kind this page does not know yet (it was opened before an update) is left out.
         put(
            key,
            (s?.marks ?? []).filter((m) => m.kind in MARK_LOOK)
         );
      },
      [put]
   );

   const pump = useCallback(() => {
      while (live.current && running.current < AT_ONCE && queue.current.length) {
         const file = queue.current.shift() as MarkFile;
         const key = markKey(file);
         const had = known.current[key];
         if (had !== undefined && !redo.current.delete(key)) continue;
         running.current += 1;
         // The marks it has stay in view meanwhile, and when the new look fails.
         if (had === undefined) put(key, 'looking');
         void ask({ files: [file], userId, make: true })
            .then(
               (saved) => keep(key, saved[0]),
               () => had === undefined && put(key, 'failed')
            )
            .finally(() => {
               running.current -= 1;
               pump();
            });
      }
   }, [put, keep, userId]);

   const list = files.map(markFileOf).filter((f): f is MarkFile => f !== null);
   const ids = list.map(markKey).join('\n');
   useEffect(() => {
      live.current = true;
      let on = true;
      void (list.length ? ask({ files: list, userId }) : Promise.resolve([]))
         .then((saved) =>
            saved.forEach((s) => {
               if (s.again) redo.current.add(markKey(s));
               keep(markKey(s), s);
            })
         )
         .catch(() => undefined)
         .finally(() => on && setReady(true));
      return () => {
         on = false;
         live.current = false;
         queue.current = [];
      };
      // The files do not change while the view is open.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [ids, userId]);

   const now = current ? markFileOf(current) : null;
   const nowKey = now ? markKey(now) : null;
   useEffect(() => {
      queue.current = [];
      if (!ready || !make) return;
      // The open one first; what is known already is passed over.
      queue.current = [...(now ? [now] : []), ...(ahead ? list.slice(0, AHEAD) : [])];
      pump();
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [ready, make, nowKey, pump]);

   const again = () => {
      if (!now || !nowKey) return;
      known.current[nowKey] = undefined;
      queue.current.unshift(now);
      pump();
   };
   return {
      of: (f: SentFile): MarksOf => {
         const m = markFileOf(f);
         return m ? marks[markKey(m)] : [];
      },
      again,
      /** Its marks stopped at the limit: the rest of the paper may have more. */
      full: (f: SentFile): boolean => {
         const m = markFileOf(f);
         return m !== null && full.current.has(markKey(m));
      },
      /** The marks saved earlier are in (new ones may still be coming). */
      ready,
      markable: now !== null
   };
}
