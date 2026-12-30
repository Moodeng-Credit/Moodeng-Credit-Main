// Tries the drawn-picture look (pictureKind.ts) on files we already have, on the real server: what it says, and how long it
// takes there. Opened by kyc-cross-check {"picture_look_try": ["income-docs/<path>"]}.
import { pictureLook } from './pictureKind.ts';

const BUCKETS = ['income-docs', 'pre-screenings', 'proof-requests', 'messenger-attachments'];
/** An edge worker has 2 s of processor time for everything. */
const MAX_FILES = 12;

type Storage = {
   storage: { from: (bucket: string) => { download: (path: string) => PromiseLike<{ data: Blob | null; error: { message: string } | null }> } };
};
export type PictureTry = { file: string; bytes?: number; kind?: string; bytesPerPixel?: number | null; smooth?: unknown; ms?: number; error?: string };

const tryOne = async (svc: Storage, file: string): Promise<PictureTry> => {
   const slash = file.indexOf('/');
   const bucket = file.slice(0, Math.max(0, slash));
   if (!BUCKETS.includes(bucket)) return { file, error: 'bucket' };
   try {
      const { data, error } = await svc.storage.from(bucket).download(file.slice(slash + 1));
      if (error || !data) return { file, error: error?.message || 'not found' };
      const b = new Uint8Array(await data.arrayBuffer());
      const start = performance.now();
      const look = await pictureLook(b);
      const ms = Math.round((performance.now() - start) * 10) / 10;
      return { file, bytes: b.length, ...look, ms };
   } catch (err) {
      return { file, error: err instanceof Error ? err.message : String(err) };
   }
};

/** Looks at saved files with pictureLook and says what it found and how long it took. Reads only: saves, sends and decides nothing. */
export const tryPictureLook = async (svc: Storage, files: readonly string[]): Promise<PictureTry[]> => {
   const out: PictureTry[] = [];
   for (const file of files.slice(0, MAX_FILES)) out.push(await tryOne(svc, file));
   return out;
};
