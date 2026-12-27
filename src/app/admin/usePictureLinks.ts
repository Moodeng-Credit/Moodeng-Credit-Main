import { useEffect, useState } from 'react';

// Links for the small pictures in a list, asked for once per picture.
//
// A list draws again on every live update, and it asked for a new link for every picture each time: with 97 pictures open
// that was thousands of calls in two minutes, enough to use up the database's connections, so scheduled jobs failed.

/** A link works for 10 minutes; after 8 we ask for a new one, so no picture gets a link that is about to end. */
const KEEP_MS = 8 * 60_000;

const kept = new Map<string, { at: number; link: Promise<string> }>();

/** The picture's link: the one we have, or a new one. A link that could not be made is asked for again next time. */
export function pictureLink(key: string, make: () => Promise<string>, now = Date.now()): Promise<string> {
   const had = kept.get(key);
   if (had && now - had.at < KEEP_MS) return had.link;
   const link = make();
   kept.set(key, { at: now, link });
   link.catch(() => {
      if (kept.get(key)?.link === link) kept.delete(key);
   });
   return link;
}

/** Links by path for the photos among `files`. `make` makes one link; it must be the same function on every draw. */
export function usePictureLinks(
   bucket: 'proof-requests' | 'income-docs',
   files: Array<{ path: string; mime?: string | null }>,
   make: (path: string) => Promise<string>
): Record<string, string> {
   const [links, setLinks] = useState<Record<string, string>>({});
   // The paths as text: a new list of the same files is no reason to start over.
   const photos = files
      .filter((f) => (f.mime ?? '').startsWith('image/'))
      .map((f) => f.path)
      .join('\n');
   useEffect(() => {
      let live = true;
      for (const path of photos ? photos.split('\n') : []) {
         void pictureLink(`${bucket}/${path}`, () => make(path))
            .then((link) => live && setLinks((prev) => (prev[path] ? prev : { ...prev, [path]: link })))
            .catch(() => undefined);
      }
      return () => {
         live = false;
      };
   }, [bucket, photos, make]);
   return links;
}
