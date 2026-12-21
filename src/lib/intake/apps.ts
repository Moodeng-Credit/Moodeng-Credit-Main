// EVIDENCE apps recording (switch evidence_apps_recording): the small pure pieces the "Record your phone screen" card
// uses on the phone (src/app/screen/intake/AppsBits.tsx, IntakeFlow). The read itself is on the server
// (supabase/functions/_shared/appsRead.ts); the phone only ever learns whether it could be read and how (quality),
// never what was found. Pure: no I/O, no browser (the user agent is passed in).
import type { IntakeRead } from '@/lib/intake/cards';

/** Which phone: the steps say where screen recording is (iPhone: Control Centre; Android: the quick settings). */
export type AppsOs = 'ios' | 'android' | 'other';
export const appsOsOf = (ua: string): AppsOs => (/android/i.test(ua) ? 'android' : /iphone|ipad|ipod/i.test(ua) ? 'ios' : 'other');

/** The steps of the card: record, then (fallbacks) screenshots, then "Show us in your call". */
export type AppsStep = 'record' | 'shots' | 'call';

/** The pre-screenings bucket takes files up to 20 MB (migration 20261116180000) and these video types. */
export const APPS_MAX_VIDEO_BYTES = 20 * 1024 * 1024;
export const APPS_VIDEO_TYPES: readonly string[] = ['video/mp4', 'video/webm', 'video/quicktime'];
export const APPS_IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
export const APPS_MAX_SHOTS = 8;
/** A video read takes longer than a photo: the phone waits this long, then moves on (the server keeps reading). */
export const APPS_WAIT_MS = 75_000;
/** Reads that fail before the next fallback (as every other card: 3); a recording too big twice goes to screenshots. */
export const APPS_MAX_TRIES = 3;
export const APPS_MAX_TOO_BIG = 2;

/** A video's type, from the file name when the phone gives none ("" → video/mp4 for clip.mp4). Null = not one we take. */
export const appsVideoType = (type: string, name: string): string | null => {
   const plain = type.split(';')[0].trim().toLowerCase();
   if (APPS_VIDEO_TYPES.includes(plain)) return plain;
   if (plain && plain !== 'application/octet-stream') return null;
   const ext = name.split('.').pop()?.toLowerCase();
   return ext === 'mp4' || ext === 'm4v' ? 'video/mp4' : ext === 'mov' ? 'video/quicktime' : ext === 'webm' ? 'video/webm' : null;
};

/**
 * What to do after a read of the recording or the screenshots: done (it was read); sent (the phone stopped waiting:
 * the file is on record and the server finishes the read, so they move on); retry with a hint; or next = the next
 * fallback after APPS_MAX_TRIES reads that failed. `fails` = reads that failed before this one. Pure.
 */
export type AppsOutcome =
   | { kind: 'done' }
   | { kind: 'sent' }
   | { kind: 'retry'; why: 'too_fast' | 'not_home' | 'again' }
   | { kind: 'next' };
export const appsOutcome = (read: Pick<IntakeRead, 'status' | 'readable' | 'apps'>, fails: number): AppsOutcome => {
   if (read.status === 'read' && read.readable) return { kind: 'done' };
   if (read.status === 'timeout') return { kind: 'sent' };
   if (fails + 1 >= APPS_MAX_TRIES) return { kind: 'next' };
   const q = read.apps?.quality;
   return { kind: 'retry', why: q === 'too_fast' ? 'too_fast' : q === 'not_home_screen' ? 'not_home' : 'again' };
};
