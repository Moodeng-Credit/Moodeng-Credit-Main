import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Sending files on a weak line: one that did not go up is tried once more by itself, and one that did go up is not sent
// again when the borrower taps Send again. The file goes up exactly as they picked it: our checks read the original.

export const UPLOAD_AGAIN_MS = 1000;
/** How long one try may take before it counts as failed: a dead line must not keep a screen locked. A slow phone still gets
 *  a big file through (20 KB a second is enough). */
export const uploadLimitMs = (bytes: number): number => 60_000 + bytes / 20;

type Upload = {
   bucket: 'income-docs' | 'pre-screenings' | 'proof-requests';
   file: Blob;
   /** Asked for every try: a new path each time, because a try whose answer got lost may have left the file there. */
   makePath: () => string;
   contentType: string;
};

/** Two tries, a second apart. The path it is at, or null when both failed. Never throws. */
export const uploadTwice = async ({ bucket, file, makePath, contentType }: Upload): Promise<string | null> => {
   for (let attempt = 1; attempt <= 2; attempt += 1) {
      if (attempt > 1) await new Promise<void>((resolve) => setTimeout(resolve, UPLOAD_AGAIN_MS));
      const path = makePath();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
         const tooLong = new Promise<{ error: unknown }>((resolve) => {
            timer = setTimeout(() => resolve({ error: 'timeout' }), uploadLimitMs(file.size));
         });
         const sent = getSupabaseBrowserClient().storage.from(bucket).upload(path, file, { contentType, upsert: false });
         const { error } = await Promise.race([sent, tooLong]);
         if (!error) return path;
      } catch {
         // no connection: the second try, then null
      } finally {
         clearTimeout(timer);
      }
   }
   return null;
};

// By the picked file itself, never by its name: only the very same file, going to the same place, is known again.
const kept = new WeakMap<Blob, Map<string, string>>();

/**
 * uploadTwice for a file the screen still holds after a send that failed. `place` = whose folder and what it is for
 * (the same file for two things goes up for each). Call forgetKept once the send is recorded.
 */
export const keptUpload = async (place: string, upload: Upload): Promise<string | null> => {
   const key = `${upload.bucket}|${place}`;
   const had = kept.get(upload.file)?.get(key);
   if (had) return had;
   const path = await uploadTwice(upload);
   if (path) kept.set(upload.file, (kept.get(upload.file) ?? new Map<string, string>()).set(key, path));
   return path;
};

/** These files go up fresh the next time. */
export const forgetKept = (files: readonly Blob[]) => files.forEach((file) => kept.delete(file));

/**
 * After a send that failed at its last step: may the files that are up be used for the next try? Only when the database
 * itself said no (its own error code: nothing was saved) and not because it could not find a file. No answer = we can't
 * tell if the send was recorded, and a second record on the same files would mix the two up: they go up fresh.
 * The same for a connection to the database that broke on the way (PGRST00x, 08xxx, 57Pxx).
 */
export const stillUsable = (error: { code?: string; message?: string } | null): boolean =>
   /^(PGRST[1-9]\d\d|(?!08|57P)[0-9A-Z]{5})$/.test(error?.code ?? '') && !/file.not.found/i.test(error?.message ?? '');
