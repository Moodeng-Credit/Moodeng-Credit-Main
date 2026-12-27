import { type RefObject, useEffect, useRef, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Links for the small pictures in the admin lists. On 2026-12-26 a list signed every photo again on each redraw, about
// 42 times in 10 seconds, and the database ran out of connections. So a photo's link is asked for once, all the photos
// that come on screen together go in one request, and rows nobody scrolled to ask for nothing.

export type TileBucket = 'income-docs' | 'pre-screenings' | 'proof-requests';

/** A history sent at sign-up lives with the pre-screening files (a 32-hex folder), not with the income documents. */
export const incomeDocBucket = (path: string): 'income-docs' | 'pre-screenings' =>
   /^[0-9a-f]{32}\//.test(path) ? 'pre-screenings' : 'income-docs';

const LINK_SECONDS = 600;
/** A link is handed out again for this long: shorter than it lasts, so the picture still has time to load. */
const REUSE_MS = 8 * 60_000;
/** Rows drawn together are asked for together. */
const GATHER_MS = 30;

type Waiting = { resolve: (url: string) => void; reject: (why: unknown) => void };
const links = new Map<string, { at: number; url: Promise<string> }>();
const waiting = new Map<TileBucket, Map<string, Waiting>>();

async function signWaiting(bucket: TileBucket): Promise<void> {
   const asked = waiting.get(bucket);
   waiting.delete(bucket);
   if (!asked) return;
   try {
      const { data, error } = await getSupabaseBrowserClient()
         .storage.from(bucket)
         .createSignedUrls([...asked.keys()], LINK_SECONDS);
      if (error) throw error;
      for (const d of data ?? []) if (d.path && d.signedUrl) asked.get(d.path)?.resolve(d.signedUrl);
   } catch {
      // Those photos keep their icon; a tap still opens them.
   }
   // Does nothing for the ones that got a link.
   for (const w of asked.values()) w.reject(new Error('No link'));
}

/** The link to one photo: the one we already have, or one asked for together with the others wanted right now. */
function tileLink(bucket: TileBucket, path: string): Promise<string> {
   const key = `${bucket}/${path}`;
   const have = links.get(key);
   if (have && Date.now() - have.at < REUSE_MS) return have.url;
   const url = new Promise<string>((resolve, reject) => {
      const asked = waiting.get(bucket) ?? new Map<string, Waiting>();
      if (!asked.size) {
         waiting.set(bucket, asked);
         setTimeout(() => void signWaiting(bucket), GATHER_MS);
      }
      asked.set(path, { resolve, reject });
   });
   const entry = { at: Date.now(), url };
   links.set(key, entry);
   // A failed one may be asked for again when the row is opened again.
   url.catch(() => links.get(key) === entry && links.delete(key));
   return url;
}

/**
 * Links for one row of photos, by path. Put `ref` on the row: nothing is asked for until it is near the screen.
 * `paths` may be a new array on every redraw.
 */
export function useTileLinks<T extends HTMLElement>(
   paths: string[],
   bucketOf: (path: string) => TileBucket
): { ref: RefObject<T | null>; urls: Record<string, string> } {
   const ref = useRef<T>(null);
   const [near, setNear] = useState(false);
   const [urls, setUrls] = useState<Record<string, string>>({});
   const wanted = paths.join('\n');

   useEffect(() => {
      const row = ref.current;
      if (!row || typeof IntersectionObserver === 'undefined') {
         setNear(true);
         return undefined;
      }
      const observer = new IntersectionObserver(
         (entries) => {
            if (!entries.some((e) => e.isIntersecting)) return;
            setNear(true);
            observer.disconnect();
         },
         { rootMargin: '400px 0px' }
      );
      observer.observe(row);
      return () => observer.disconnect();
   }, []);

   useEffect(() => {
      if (!near || !wanted) return undefined;
      let live = true;
      for (const path of wanted.split('\n')) {
         void tileLink(bucketOf(path), path).then(
            (url) => live && setUrls((prev) => (prev[path] === url ? prev : { ...prev, [path]: url })),
            () => undefined
         );
      }
      return () => {
         live = false;
      };
      // The paths decide which links are needed, not the array or function they came in.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [near, wanted]);

   return { ref, urls };
}
