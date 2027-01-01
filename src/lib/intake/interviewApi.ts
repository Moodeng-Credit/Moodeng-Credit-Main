// Income interview: the calls the cards make. Each raw answer is saved as it is given
// (pre_screening_interview_save, migration 20261130100000); the AI is only reached through
// check-loan-input (kinds prescreen_interview_*; supabase/functions/_shared/intakeInterviewWire.ts), and
// every call has a time limit after which the cards simply go on (never a dead end).
import { type AiRead, ENGINE, type ExplainRead, type VideoRead } from '@/lib/intake/interview';
import { interviewClipPath, type StartReply } from '@/lib/intake/interviewUi';
import { savesSettled } from '@/lib/keptSaves';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { wavFromMediaFile } from '@/lib/wavAudio';

type Res = { data?: unknown; error?: unknown };
/** The call's result, or null when it threw or took longer than `ms`. */
const within = (p: unknown, ms: number): Promise<Res | null> =>
   Promise.race([
      Promise.resolve(p as PromiseLike<Res>).then(
         (r) => r ?? null,
         () => null
      ),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms))
   ]);

/** How long each try waits before the next one starts (a slow first call may still answer meanwhile, and counts). */
export const START_TRIES_MS = [8000, 12_000];
/** After a try that failed at once: a short breath before the next. */
export const START_PAUSE_MS = 1500;
/** The first real reply of these calls, or null once every one of them has failed. */
const firstReply = (calls: Array<Promise<StartReply>>) =>
   new Promise<StartReply>((resolve) => {
      let open = calls.length;
      for (const call of calls)
         void call.then((r) => {
            open -= 1;
            if (r || open === 0) resolve(r);
         });
   });
/**
 * Is the interview on for this pre-screening, and what did they already answer? Asked twice by itself. Null = no
 * answer from the server (weak connection): NOT the same as off, which the server says with { on: false }.
 */
export const startInterview = async (token: string): Promise<StartReply> => {
   // It starts from the cards' saved answers: one that is still on this phone goes first.
   await savesSettled();
   const call = async (): Promise<StartReply> => {
      try {
         const res = (await getSupabaseBrowserClient().rpc('pre_screening_interview_start', { p_token: token, p_engine: ENGINE })) as Res;
         return res && !res.error ? ((res.data as StartReply) ?? null) : null;
      } catch {
         return null;
      }
   };
   const wait = (ms: number) => new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms));
   const calls: Array<Promise<StartReply>> = [];
   for (const ms of START_TRIES_MS) {
      if (calls.length) await wait(START_PAUSE_MS);
      calls.push(call());
      const reply = await Promise.race([firstReply(calls), wait(ms)]);
      if (reply) return reply;
   }
   return null;
};

export type StepSave = {
   seq: number;
   qid: string;
   kind: string;
   fact: string | null;
   level: number;
   raw: string | null;
   option: string | null;
   ms: number | null;
   videoPath?: string | null;
   retakes?: number | null;
};
/** Saves one raw answer. Awaited (the server reads it right after), with one retry. True when saved. */
export const saveStep = async (token: string, s: StepSave): Promise<boolean> => {
   const send = () =>
      within(
         getSupabaseBrowserClient().rpc('pre_screening_interview_save', {
            p_token: token,
            p_seq: s.seq,
            p_qid: s.qid,
            p_kind: s.kind,
            p_fact: s.fact,
            p_level: s.level,
            p_raw: s.raw?.slice(0, 500) ?? null,
            p_option: s.option,
            p_ms: s.ms == null ? null : Math.min(Math.max(0, Math.round(s.ms)), 86_400_000),
            p_revised: false,
            p_video_path: s.videoPath ?? null,
            p_retakes: s.retakes ?? null
         }),
         6000
      );
   const first = await send();
   if (first && !first.error) return true;
   const second = await send();
   return Boolean(second && !second.error);
};

const invoke = async <T>(body: Record<string, unknown>, ms: number): Promise<T | null> => {
   const res = await within(getSupabaseBrowserClient().functions.invoke('check-loan-input', { body }), ms);
   return res && !res.error ? ((res.data as T) ?? null) : null;
};
/** The AI's classification of the typed answer just saved. Slow or broken → failed (the next wording shows). */
export const classifySaved = async (token: string, seq: number): Promise<AiRead> =>
   (await invoke<{ ok?: boolean; ai?: AiRead }>({ kind: 'prescreen_interview_read', token, seq }, 9000))?.ai ?? { failed: true };
/** The read of the recorded answer just saved. Null = it could not be processed ("Type it instead" then shows). */
export const readSavedVideo = async (token: string, seq: number): Promise<VideoRead | null> =>
   (await invoke<{ ok?: boolean; read?: VideoRead | null }>({ kind: 'prescreen_interview_video', token, seq, hears: true }, 35_000))
      ?.read ?? null;
/** The wording of the follow-up now on screen (the rule-written one stays when this is slow). `open` = our AI picks the question itself. */
export const followWording = async (token: string, locale: string, open = false) =>
   invoke<{ ok?: boolean; question?: string; options?: Array<{ id: string; label: string }>; skip?: boolean }>(
      { kind: 'prescreen_interview_follow', token, locale },
      open ? 14_000 : 6000
   );
/**
 * Engine 2: our AI's look at the follow-up answer just saved (what they mean, and the next question if it is not clear yet).
 * Asked twice when the first try gets lost: the server reads it once and gives the same read back. Null = nothing usable.
 */
export const explainSaved = async (token: string, seq: number, locale: string): Promise<ExplainRead | null> => {
   const send = (ms: number) =>
      invoke<{ ok?: boolean; explain?: ExplainRead }>({ kind: 'prescreen_interview_explain', token, seq, locale }, ms);
   return ((await send(15_000)) ?? (await send(8000)))?.explain ?? null;
};
/** Tells the server the interview is over, so it works out and saves its (team-only) summary. */
export const finishInterview = async (token: string) => {
   await invoke<{ ok?: boolean }>({ kind: 'prescreen_interview_finish', token }, 8000);
};

export type HelpTurn =
   | {
        ok: true;
        done: false;
        item: string;
        alt: string | null;
        round: number;
        text: string;
        card: 'proof' | 'gcash' | 'bill' | 'extra';
        multiple: boolean;
        options: Array<{ id: string; label: string }>;
        /** The help step's number (101–106) and whether it is a minor flag to explain (picture, words or a short video). */
        seq?: number;
        explain?: boolean;
     }
   | { ok: true; done: true; outcome: string; text: string | null; link: string | null; retry_on?: string | null; would?: string[] };
/**
 * One turn of the help rounds ("Almost there"): what to ask now, or how it ends. With `input`, what they did
 * with the last ask. Null when the call failed or there is nothing to show (the page then just goes on).
 */
export const helpTurn = async (
   token: string,
   locale: string,
   input: { item: string; result: 'given' | 'cant' | 'later' } | null = null
): Promise<HelpTurn | null> => {
   const res = await invoke<HelpTurn | { ok: false }>({ kind: 'prescreen_interview_help', token, locale, ...(input ?? {}) }, 12_000);
   return res && res.ok ? res : null;
};

/** The longest the sound file may take (reading the voice out of the clip + sending it): never holds the answer up for longer. */
export const SOUND_FILE_MS = 10_000;
/** The first half minute of voice is enough to tell whether they can be heard (under 1 MB to send). */
export const SOUND_FILE_SECONDS = 30;
/** The sound file's place: next to the clip, the same name ending .wav (the server looks for exactly this). Pure. */
export const interviewSoundPath = (clipPath: string) => clipPath.replace(/\.[a-z0-9]+$/i, '.wav');
/**
 * Uploads one recorded answer into this link's folder. Null when it failed.
 * `sound` = also keep its voice as a small sound file for the sound check; that never fails or slows the answer.
 */
export const uploadInterviewClip = async (token: string, video: string, clip: Blob, sound = false): Promise<string | null> => {
   const type = clip.type.split(';')[0].trim().toLowerCase() || 'video/mp4';
   const path = interviewClipPath(token, video, type, crypto.randomUUID());
   const bucket = getSupabaseBrowserClient().storage.from('pre-screenings');
   const voice = sound
      ? within(
           wavFromMediaFile(clip, SOUND_FILE_SECONDS)
              .then((s) => (s ? bucket.upload(interviewSoundPath(path), s.wav, { contentType: 'audio/wav', upsert: false }) : null))
              .catch(() => null),
           SOUND_FILE_MS
        )
      : null;
   const [res] = await Promise.all([within(bucket.upload(path, clip, { contentType: type, upsert: false }), 60_000), voice]);
   return res && !res.error ? path : null;
};
