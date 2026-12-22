import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { useCallFaces } from '@/app/admin/CallFaces';

// Admin → Users: people's pictures, asked for only when their row is on or near the screen, a few at a time. The
// list can be hundreds of people long, and each picture is a signed link to a video or photo.

const WAIT_MS = 200;
const BATCH = 20;

export type Faces = Record<string, AdminCallFace>;

/** One batch keeps its own list, so a new batch never cancels or repeats an earlier one. */
function FaceBatch({ ids, onFaces }: { ids: string[]; onFaces: (faces: Faces) => void }) {
   const faces = useCallFaces(ids);
   useEffect(() => onFaces(faces), [faces, onFaces]);
   return null;
}

/** Watches the rows ([data-person]) inside `list`. `ids` = the rows shown now. Render `loader` anywhere. */
export function useNearFaces(list: RefObject<HTMLElement | null>, ids: readonly string[]) {
   const [faces, setFaces] = useState<Faces>({});
   const [batches, setBatches] = useState<string[][]>([]);
   const asked = useRef(new Set<string>());
   const near = useRef(new Set<string>());
   const timer = useRef<number | null>(null);
   const key = ids.join(',');

   const onFaces = useCallback((next: Faces) => {
      if (Object.keys(next).length) setFaces((prev) => ({ ...prev, ...next }));
   }, []);

   useEffect(
      () => () => {
         if (timer.current) window.clearTimeout(timer.current);
         timer.current = null;
      },
      []
   );

   useEffect(() => {
      if (!list.current || typeof IntersectionObserver === 'undefined') return;
      const flush = () => {
         timer.current = null;
         const next = [...near.current].filter((id) => !asked.current.has(id));
         near.current.clear();
         if (!next.length) return;
         next.forEach((id) => asked.current.add(id));
         const parts: string[][] = [];
         for (let i = 0; i < next.length; i += BATCH) parts.push(next.slice(i, i + BATCH));
         setBatches((all) => [...all, ...parts]);
      };
      const observer = new IntersectionObserver(
         (entries) => {
            for (const entry of entries) {
               const id = (entry.target as HTMLElement).dataset.person;
               if (!id || asked.current.has(id)) continue;
               // Scrolled past before we asked: leave them out.
               if (entry.isIntersecting) near.current.add(id);
               else near.current.delete(id);
            }
            if (near.current.size && !timer.current) timer.current = window.setTimeout(flush, WAIT_MS);
         },
         { rootMargin: '300px 0px' }
      );
      near.current.clear();
      list.current.querySelectorAll<HTMLElement>('[data-person]').forEach((row) => observer.observe(row));
      return () => observer.disconnect();
   }, [key, list]);

   // The batches never move or change, so their place is a good key.
   return { faces, loader: batches.map((batch, i) => <FaceBatch ids={batch} key={i} onFaces={onFaces} />) };
}
