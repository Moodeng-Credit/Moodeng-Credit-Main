// Are the files of a sign-up too big to grade? One grade holds its photos, videos and papers in memory together. Too much and the worker is
// killed (HTTP 546) at every try, so the sign-up never gets a score and the team never gets a card. Measured before anything is downloaded:
// over the limit the big photos are loaded as lighter copies (same width and height, lower JPEG quality, made by the storage server). Only
// when that would not fit either, nothing is loaded, no AI is asked, and the card says why there is no score (preScreening.gradePreScreening).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { StoredFile } from './leftOutPhotos.ts';

/**
 * Measured on live 2027-01-02 (60 days, 203 sign-ups): the biggest load that ever got a score was 19.2 MB, at the first try 16.4 MB; the
 * one that crashes every time is 35.6 MB, and there is nothing in between. So 30% above all that worked, 30% below the one that does not.
 */
export const GRADE_MAX_BYTES = 25 * 1024 * 1024;

/** What is looked at of a sign-up: its questions, the answers and the papers. */
type Sent = {
   questions: ReadonlyArray<{ id: string; kind?: string }>;
   answers: ReadonlyArray<{ q: string; text?: string | null; video?: string | null; audio?: string | null; photo?: string | null; doc?: string | null }>;
   income_files: unknown;
};

/** The stored files one grade loads together, the same choice gradePreScreening makes when it downloads. Pure. */
export const gradePaths = (row: Sent): string[] => {
   const answers = row.questions.map((q) => {
      const a = row.answers.find((x) => x.q === q.id);
      if (q.kind === 'photo') return a?.photo;
      if (q.kind === 'doc') return a?.doc;
      // Typed: the words are already here. The sound only when there is no video.
      return a?.text?.trim() ? null : a?.video || a?.audio;
   });
   const files = (Array.isArray(row.income_files) ? row.income_files : []) as Array<{ path?: unknown; kind?: string } | null>;
   // A bill is never loaded.
   const papers = [...files.filter((f) => !f?.kind || f.kind === 'history'), ...files.filter((f) => f?.kind === 'gcash')].map((f) => f?.path);
   return [...answers, ...papers].filter((p): p is string => typeof p === 'string' && p !== '');
};

/** `light` = the photos to load as a lighter copy, so that the rest fits. */
export type GradeLoad = { bytes: number; files: number; limit: number; light?: string[] };

/** A photo smaller than this is loaded as it is: a lighter copy saves little. */
const LIGHT_FROM_BYTES = 1024 * 1024;
/**
 * Measured on live 2027-01-02 on the five biggest photos of a sign-up that did not fit: 29 MB became 2.4 MB at quality 70, each 7 to 22
 * times smaller. Counted as 4 times, so the sum is never too kind.
 */
const LIGHT_TIMES = 4;
/**
 * Only the quality goes down, and only of a JPEG (a PNG does not get smaller by it). Never a width or height: a money history is often one
 * very long picture, and made smaller nobody can read it.
 */
export const LIGHT = { quality: 70 } as const;
/** The storage server makes no copy of a picture over 25 MB. */
const LIGHT_MAX_BYTES = 25 * 1024 * 1024;

/** A path with no known size counts as 0 bytes, and is still counted in `files`. Pure. */
export const gradeLoadOf = (paths: readonly string[], sizes: ReadonlyMap<string, number>, limit = GRADE_MAX_BYTES): GradeLoad => {
   const size = (p: string) => sizes.get(p) ?? 0;
   const sum = (of: (p: string) => number) => paths.reduce((n, p) => n + of(p), 0);
   const load = { bytes: sum(size), files: paths.length, limit };
   if (load.bytes <= limit) return load;
   const light = new Set(paths.filter((p) => /\.jpe?g$/i.test(p) && size(p) >= LIGHT_FROM_BYTES && size(p) <= LIGHT_MAX_BYTES));
   return sum((p) => (light.has(p) ? size(p) / LIGHT_TIMES : size(p))) <= limit ? { ...load, light: [...light] } : load;
};

/** Exactly at the limit still fits, and so does a load that fits with lighter photos. Pure. */
export const isTooBig = (load: GradeLoad | null | undefined): load is GradeLoad => !!load && load.bytes > load.limit && !load.light?.length;

/** One stored file for the grade, as a lighter copy when the load says so. No copy made = the error, never the big file: it would not fit. */
export const gradeFile = (svc: SupabaseClient, bucket: string, path: string, load: GradeLoad | null) =>
   load?.light?.includes(path) ? svc.storage.from(bucket).download(path, { transform: LIGHT }) : svc.storage.from(bucket).download(path);

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;
/** The one line for the team card and the admin page. Pure. */
export const tooBigLine = (load: GradeLoad): string =>
   `Files too big for the AI: ${mb(load.bytes)} in ${load.files} file${load.files === 1 ? '' : 's'} (it can take ${mb(load.limit)}). No score. Open the files and decide yourself.`;

/** Sizes from the folder's listing; nothing is downloaded. Null = it could not be measured, and the grade goes on as before. Never throws. */
export async function measureGradeLoad(svc: SupabaseClient, bucket: string, row: Sent & { token?: string | null }): Promise<GradeLoad | null> {
   try {
      const paths = gradePaths(row);
      if (!row.token || !paths.length) return gradeLoadOf(paths, new Map());
      const { data, error } = await svc.storage.from(bucket).list(row.token, { limit: 1000 });
      if (error) throw new Error(error.message);
      // Every file of a sign-up sits right in its folder.
      const sizes = new Map<string, number>();
      for (const f of (data ?? []) as StoredFile[]) if (typeof f.metadata?.size === 'number') sizes.set(`${row.token}/${f.name}`, f.metadata.size);
      return gradeLoadOf(paths, sizes);
   } catch (err) {
      console.warn('pre-screening: the size of the files could not be measured', err instanceof Error ? err.message : err);
      return null;
   }
}
