import { useCallback, useEffect, useRef, useState } from 'react';

import type { SentFile } from '@/app/admin/user/files/filesModel';
import { markFileOf, markKey } from '@/app/admin/user/files/theatreModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { PaperMark } from '../../../../../supabase/functions/_shared/paperMarkKinds';

// The AI's marks for the papers in the big view. The server keeps them (supabase _shared/paperMarks.ts), so a paper is
// looked at once and every later opening is free. The open paper is asked first, then up to AHEAD more of the row's.

type MarkFile = { bucket: string; path: string };
const ask = async (body: { files: MarkFile[]; userId: string; make?: boolean }): Promise<Array<MarkFile & { marks: PaperMark[] }>> => {
   const { data, error }: { data: unknown; error: unknown } = await getSupabaseBrowserClient().functions.invoke('admin-messenger', {
      body: { action: 'paper_marks', ...body }
   });
   if (error) throw error;
   const saved = (data as { saved?: Array<MarkFile & { marks: PaperMark[] }> } | null)?.saved;
   // An older server does not know the question.
   if (!Array.isArray(saved)) throw new Error('no marks');
   return saved;
};

export type MarksOf = PaperMark[] | 'looking' | 'failed' | undefined;
/** A row rarely has more papers than this; the rest are looked at when they are opened. */
const AHEAD = 6;
const AT_ONCE = 2;

export function useMarks(userId: string, files: SentFile[], current: SentFile | undefined, ahead: boolean) {
   const [marks, setMarks] = useState<Record<string, MarksOf>>({});
   const known = useRef<Record<string, MarksOf>>({});
   const [ready, setReady] = useState(false);
   const running = useRef(0);
   const queue = useRef<MarkFile[]>([]);
   const live = useRef(true);
   const put = useCallback((key: string, value: MarksOf) => {
      known.current[key] = value;
      if (live.current) setMarks({ ...known.current });
   }, []);

   const pump = useCallback(() => {
      while (live.current && running.current < AT_ONCE && queue.current.length) {
         const file = queue.current.shift() as MarkFile;
         const key = markKey(file);
         if (known.current[key] !== undefined) continue;
         running.current += 1;
         put(key, 'looking');
         void ask({ files: [file], userId, make: true })
            .then(
               (saved) => put(key, saved[0]?.marks ?? []),
               () => put(key, 'failed')
            )
            .finally(() => {
               running.current -= 1;
               pump();
            });
      }
   }, [put, userId]);

   const list = files.map(markFileOf).filter((f): f is MarkFile => f !== null);
   const ids = list.map(markKey).join('\n');
   useEffect(() => {
      live.current = true;
      let on = true;
      void (list.length ? ask({ files: list, userId }) : Promise.resolve([]))
         .then((saved) => saved.forEach((s) => put(markKey(s), s.marks)))
         .catch(() => undefined)
         .finally(() => {
            if (!on) return;
            if (ahead) queue.current.push(...list.slice(0, AHEAD));
            setReady(true);
         });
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
      if (!ready) return;
      if (now) queue.current.unshift(now);
      pump();
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [ready, nowKey, pump]);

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
      /** The marks saved earlier are in (new ones may still be coming). */
      ready,
      markable: now !== null
   };
}
