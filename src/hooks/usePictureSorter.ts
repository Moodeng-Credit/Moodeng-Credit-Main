import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { MAX_BYTES, uploadPaper } from '@/app/documents/incomeDocUpload';
import { HISTORY_MAX_FILES } from '@/lib/paperBatches';
import type { Paper } from '@/lib/papersStep';
import { type Picture, type PictureLook, sortPictures } from '@/lib/pictureSort';
import { dropPictures, fetchUnsent, lookAt } from '@/lib/pictureSortApi';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { forgetKept } from '@/lib/upload/keptUpload';

/** Uploads and looks side by side: one look takes about 5 seconds, 64 pictures about a minute. */
const AT_ONCE = 6;
const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
let count = 0;

/** Dev preview: the file's name says what it is ("money_history maribank 2026-12-01 2026-12-02.png"). */
const pretend = async (file: File): Promise<PictureLook> => {
   await new Promise((r) => setTimeout(r, 40));
   const [kind = 'other', app, from, to] = file.name
      .replace(/\.\w+$/, '')
      .replace(/ \(\d+\)$/, '')
      .split(' ');
   return { path: file.name, name: file.name, mime: file.type, size: file.size, hash: file.name, kind: kind as PictureLook['kind'], app: app ?? null, from: from ?? null, to: to ?? from ?? null, have: false }; // prettier-ignore
};

/**
 * The pictures they add on the papers step: each goes up and is looked at in the background, a few at a time, while they add more. They stay
 * here until they are sent, also after a reload.
 */
export function usePictureSorter({ papers, park, preview }: { papers: readonly Paper[]; park?: boolean; preview: boolean }) {
   const [pictures, setPictures] = useState<Picture[]>([]);
   const [refused, setRefused] = useState<'full' | 'big' | null>(null);
   const alive = useRef(true);
   const running = useRef(new Set<string>());
   const user = useRef<string | null>(null);
   const all = useRef<Picture[]>([]);
   all.current = pictures;

   useEffect(() => {
      alive.current = true;
      if (!preview)
         void fetchUnsent().then((looks) => {
            if (!alive.current || !looks.length) return;
            setPictures((had) => {
               const known = new Set(had.map((p) => p.look?.path));
               return [
                  ...looks.filter((l) => !known.has(l.path)).map((look) => ({ id: look.path, stage: 'looked' as const, look })),
                  ...had
               ];
            });
         });
      return () => {
         alive.current = false;
      };
   }, [preview]);

   const change = useCallback((id: string, next: Partial<Picture>) => {
      if (alive.current) setPictures((had) => had.map((p) => (p.id === id ? { ...p, ...next } : p)));
   }, []);

   const work = useCallback(
      async (id: string, file: File) => {
         if (preview) return change(id, { stage: 'looked', look: await pretend(file) });
         user.current ??=
            (
               await getSupabaseBrowserClient()
                  .auth.getUser()
                  .catch(() => null)
            )?.data?.user?.id ?? null;
         const up = user.current ? await uploadPaper(user.current, file).catch(() => null) : null;
         if (!up) return change(id, { stage: 'failed' });
         // No answer: it is up and goes along unsorted, never left out.
         const look = (await lookAt(up.path, up.name)) ?? {
            ...up,
            hash: up.path,
            kind: 'unknown' as const,
            app: null,
            from: null,
            to: null,
            have: false
         };
         forgetKept([file]);
         // Taken off the list while it was on its way.
         if (alive.current && !all.current.some((p) => p.id === id)) return dropPictures([up.path]);
         change(id, { stage: 'looked', look });
      },
      [change, preview]
   );

   // The next ones start as soon as there is room.
   useEffect(() => {
      const free = AT_ONCE - running.current.size;
      const next = pictures.filter((p) => p.stage === 'waiting' && p.file && !running.current.has(p.id)).slice(0, Math.max(0, free));
      if (!next.length) return;
      for (const p of next) {
         running.current.add(p.id);
         void work(p.id, p.file as File)
            .catch(() => change(p.id, { stage: 'failed' }))
            .finally(() => {
               running.current.delete(p.id);
               // A new array: the effect looks for the next one.
               if (alive.current) setPictures((had) => [...had]);
            });
      }
      const ids = new Set(next.map((p) => p.id));
      setPictures((had) => had.map((p) => (ids.has(p.id) ? { ...p, stage: 'working' as const } : p)));
   }, [pictures, work, change]);

   const add = useCallback((files: readonly File[]) => {
      const fits = files.filter((f) => f.size <= MAX_BYTES);
      const had = all.current;
      const fresh = fits.filter((f, i) => !had.some((p) => p.file && sameFile(p.file, f)) && !fits.slice(0, i).some((g) => sameFile(f, g)));
      const room = Math.max(0, HISTORY_MAX_FILES - had.length);
      setRefused(fresh.length > room ? 'full' : fits.length < files.length ? 'big' : null);
      const more = fresh.slice(0, room).map((file) => ({ id: `new-${(count += 1)}`, file, stage: 'waiting' as const }));
      if (more.length) setPictures((p) => [...p, ...more]);
      return more.length;
   }, []);

   const again = useCallback(
      () => setPictures((had) => had.map((p) => (p.stage === 'failed' ? { ...p, stage: 'waiting' as const } : p))),
      []
   );
   const keepOther = useCallback(
      (ids: readonly string[]) => setPictures((had) => had.map((p) => (ids.includes(p.id) ? { ...p, keep: true as const } : p))),
      []
   );
   /** Sent, or handed to another way of sending: off the list. The files stay. */
   const done = useCallback((ids: readonly string[]) => setPictures((had) => had.filter((p) => !ids.includes(p.id))), []);
   /** Off the list and out of our storage. */
   const drop = useCallback(
      (which: readonly Picture[] | 'all') => {
         const ids = which === 'all' ? null : new Set(which.map((p) => p.id));
         setPictures((had) => (ids ? had.filter((p) => !ids.has(p.id)) : []));
         setRefused(null);
         if (!preview) void dropPictures(which === 'all' ? 'all' : which.flatMap((p) => p.look?.path ?? []));
      },
      [preview]
   );

   const sorted = useMemo(() => sortPictures(pictures, papers, park), [pictures, papers, park]);
   const looked = pictures.filter((p) => p.stage === 'looked').length;
   const failed = pictures.filter((p) => p.stage === 'failed').length;
   return { pictures, sorted, looked, failed, busy: looked + failed < pictures.length, refused, add, again, keepOther, done, drop };
}
export type PictureSorter = ReturnType<typeof usePictureSorter>;
