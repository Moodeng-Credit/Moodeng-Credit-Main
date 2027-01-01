import { inTime, SAVE_LIMIT_MS } from '@/lib/inTime';
import { parseLook, type PictureLook } from '@/lib/pictureSort';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** One look: the upload's own time does not count, the AI is asked twice at most (functions/sort-pictures). */
const LOOK_LIMIT_MS = 70_000;

/** What the picture at `path` is. Null = no answer (no connection, or the server is down). Never throws. */
export async function lookAt(path: string, name: string): Promise<PictureLook | null> {
   for (let n = 0; n < 2; n += 1) {
      try {
         const { data, error } = await inTime(
            getSupabaseBrowserClient().functions.invoke('sort-pictures', { body: { path, name } }),
            LOOK_LIMIT_MS
         );
         const look = error ? null : parseLook((data as { look?: unknown } | null)?.look);
         if (look) return look;
      } catch {
         // once more, then the picture stays unsorted
      }
   }
   return null;
}

/** The pictures they added in the last day and did not send yet: after a reload they are still there. Never throws. */
export async function fetchUnsent(): Promise<PictureLook[]> {
   try {
      const { data, error } = await inTime(getSupabaseBrowserClient().rpc('my_unsent_pictures' as never), SAVE_LIMIT_MS);
      return error || !Array.isArray(data) ? [] : (data as unknown[]).map(parseLook).filter((l) => l !== null);
   } catch {
      return [];
   }
}

/** Takes pictures away again, the files too: the ones left out, or all of them. Never one that was sent. Never throws. */
export async function dropPictures(paths: string[] | 'all'): Promise<void> {
   if (paths !== 'all' && !paths.length) return;
   try {
      await inTime(getSupabaseBrowserClient().functions.invoke('sort-pictures', { body: { drop: paths } }), SAVE_LIMIT_MS);
   } catch {
      // They fall out of the list after a day.
   }
}
