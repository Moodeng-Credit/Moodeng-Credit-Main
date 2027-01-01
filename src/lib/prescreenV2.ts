// Pre-screening v2 on moodeng.app/screen (migration 20261120170500_prescreen_v2.sql): the job questions,
// live job photos, the optional certificate of employment, the medical question and answer coaching.
// The AI calls ride on check-loan-input (supabase/functions/_shared/prescreenV2.ts). Everything here
// fails open: a slow or broken AI never blocks anyone.
import { keepSaving } from '@/lib/keptSaves';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** The page says it can show v2 questions; the server only adds them when its switch is on too. */
// 'intake': this page can show the income questions (only used while prescreen_config.intake is on).
export const PRESCREEN_CAPS = ['v2', 'intake'];

/** Seconds from the photo ask to the upload before it counts as late (the server decides; this is the clock shown). */
export const PHOTO_SECONDS = 300;
/** A camera-app file older than this before the ask is an old photo (gallery), not one taken now. */
export const OLD_FILE_MS = 2 * 60_000;
/** A photo picked from the gallery counts if it was taken in the last 2 months (farmers already have crop and harvest photos). */
export const GALLERY_MAX_AGE_MS = 60 * 86_400_000;

/** The selfie after a typed intro is saved as `<token>/intro-selfie-<id>.jpg` (pre_screening_submit checks the name). */
export const INTRO_SELFIE_FILE = 'intro-selfie';
/**
 * The intro was TYPED (camera would not record here), so nobody has seen their face: ask for one selfie.
 * Only the `intro` video question, only while the typed answer has no selfie and they have not said
 * they can't take one. A recorded intro (video or sound) never gets this step. Pure.
 */
export const introSelfieDue = (
   q: { id: string; kind?: string } | null | undefined,
   a:
      | { text?: string | null; video?: string | null; audio?: string | null; photo?: string | null; skip?: boolean | null }
      | null
      | undefined
): boolean => {
   if (!q || !a) return false;
   if (q.id !== 'intro' || (q.kind && q.kind !== 'video')) return false;
   return Boolean(a.text?.trim()) && !a.video && !a.audio && !a.photo && !a.skip;
};

export type MedicalChoice = 'none' | 'paid' | 'future' | 'ongoing';
export const MEDICAL_CHOICES: Array<{ id: MedicalChoice; label: string }> = [
   { id: 'none', label: 'No, the loan is for something else' },
   { id: 'paid', label: 'For a bill I already paid' },
   { id: 'future', label: 'For a cost coming up' },
   { id: 'ongoing', label: 'For a cost every month' }
];

const NO_WORDS = /^(no+|none|nope|nah|wala( po| naman| pa)?|hindi( po)?|tidak( ada)?|nothing|n\/?a|wala po kami|no po|nothing po)[.!\s]*$/i;
/** "No" / "wala" / "tidak": no medical problem (same words as the server's saidNoMedical). */
export const saidNo = (text: string | null | undefined) => NO_WORDS.test((text ?? '').trim());

export type PlannedQuestion = { id: string; text: string; hint?: string; kind?: string; min?: number; alt?: string; optional?: boolean };

/** After "What is your job?": the AI's follow-ups + photo asks, written into the row. Null = try again. */
export const planJobQuestions = async (token: string, job: string, locale = 'en'): Promise<PlannedQuestion[] | null> => {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('check-loan-input', {
      body: { kind: 'prescreen_job', token, job, locale: ['fil', 'id'].includes(locale) ? locale : 'en' }
   });
   const res = data as { ok?: boolean; questions?: PlannedQuestion[] } | null;
   if (error || !res?.ok || !Array.isArray(res.questions) || !res.questions.length) return null;
   return res.questions;
};

/**
 * Right before the proof of income: 2 money questions (work vs family money, then debts / last loan /
 * back-up plan), picked from what they typed so far and written into the row before 'medical'.
 * Null = off, slow or failed: carry on without them (never blocks anyone).
 */
export const planMoneyQuestions = async (
   token: string,
   answers: Record<string, string>,
   locale = 'en'
): Promise<PlannedQuestion[] | null> => {
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: { kind: 'prescreen_money', token, answers, locale: ['fil', 'id'].includes(locale) ? locale : 'en' }
      });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 14000));
      const result = (await Promise.race([call, timeout])) as {
         data?: { ok?: boolean; off?: boolean; questions?: PlannedQuestion[] } | null;
         error?: unknown;
      } | null;
      const res = result?.data;
      if (!result || result.error || !res?.ok || res.off || !Array.isArray(res.questions)) return null;
      return res.questions.some((q) => /^money_q/.test(q.id)) ? res.questions : null;
   } catch {
      return null;
   }
};

/** One gentle hint when a typed answer is too vague for its question; '' = fine (or the AI was slow). */
export const coachHint = async (token: string, q: string, answer: string, locale: string): Promise<string> => {
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: { kind: 'prescreen_coach', token, q, answer, locale: ['fil', 'id'].includes(locale) ? locale : 'en' }
      });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 9000));
      const result = (await Promise.race([call, timeout])) as { data?: { ok?: boolean; hint?: string } | null } | null;
      const verdict = result?.data;
      return verdict?.ok === false && typeof verdict.hint === 'string' ? verdict.hint.slice(0, 200) : '';
   } catch {
      return '';
   }
};

/**
 * The AI's look at a file they just uploaded: a document for a 'doc' question (COE, work permit) or a job
 * photo (`alt` = the "not at work right now?" ask). One sentence on what to send or take instead when it
 * doesn't fit, or '' (fine, or the AI was slow). Advice only.
 */
export const docHint = async (token: string, q: string, path: string, locale: string, alt = false): Promise<string> => {
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: { kind: 'prescreen_doc', token, q, path, alt, locale: ['fil', 'id'].includes(locale) ? locale : 'en' }
      });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 8000));
      const result = (await Promise.race([call, timeout])) as { data?: { ok?: boolean; hint?: string } | null } | null;
      const verdict = result?.data;
      return verdict?.ok === false && typeof verdict.hint === 'string' ? verdict.hint.slice(0, 220) : '';
   } catch {
      return '';
   }
};

/**
 * The AI's look and listen at an answer they just recorded (prescreen_clip): one warm sentence on what
 * would help (face not visible, hard to hear, didn't answer), or '' (fine, too big, or the AI was slow).
 * Advice only — they can always use the clip. `unheard` (the intro only) = it made out no words at all: the page asks again.
 */
export const clipHint = async (
   token: string,
   q: string,
   path: string,
   locale: string,
   sound?: { audio: string | null; seconds: number }
): Promise<{ hint: string; unheard: boolean; hard?: boolean }> => {
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: {
            kind: 'prescreen_clip',
            token,
            q,
            path,
            ...(q === 'intro' ? { hears: true } : {}),
            // The sound file next to the video: a speech AI listens to that one (never the video).
            ...(sound?.audio ? { audio: sound.audio, seconds: sound.seconds } : {}),
            locale: ['fil', 'id'].includes(locale) ? locale : 'en'
         }
      });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 11000));
      const result = (await Promise.race([call, timeout])) as {
         data?: { ok?: boolean; hint?: string; heard?: boolean; why?: string } | null;
      } | null;
      const verdict = result?.data;
      return {
         hint: verdict?.ok === false && typeof verdict.hint === 'string' ? verdict.hint.slice(0, 220) : '',
         unheard: q === 'intro' && verdict?.heard === false,
         // Words came through, but nobody could use them (far from the phone, a noisy room).
         ...(q === 'intro' && verdict?.heard === false && verdict.why === 'hard' ? { hard: true } : {})
      };
   } catch {
      return { hint: '', unheard: false };
   }
};

/** We heard a voice but could not make out what it said: what to change, then record again (asked once; a second unclear one is kept). */
export const unclearText = (locale: string): string =>
   locale === 'fil'
      ? 'Naririnig kita, pero hindi malinaw. Pumunta sa tahimik na lugar, ilapit ang phone sa bibig, lakasan ang boses, at mag-record ulit.'
      : locale === 'id'
        ? 'Suaramu terdengar, tapi kurang jelas. Cari tempat yang tenang, dekatkan HP ke mulut, bicara lebih keras, lalu rekam lagi.'
        : 'I can hear you, but not clearly. Go somewhere quiet, hold the phone close to your mouth, speak up, and record again.';

/** Our AI made out no words in their recording: once = record again, twice = type it. The interview says the same (strings.ts). */
export const unheardText = (times: number, locale: string, hard = false): string => {
   if (hard && times <= 1) return unclearText(locale);
   const [again, type] =
      locale === 'fil'
         ? [
              'Hindi kita narinig. Patayin ang TV, ilapit ang phone at mag-record ulit.',
              'Hindi pa rin kita marinig. Okay lang! I-type na lang ang sagot mo.'
           ]
         : locale === 'id'
           ? [
                'Suaramu tidak terdengar. Matikan TV, dekatkan HP, lalu rekam lagi.',
                'Suaramu masih tidak terdengar. Tidak apa-apa! Ketik saja jawabanmu.'
             ]
           : [
                'I couldn’t hear you. Turn off the TV, hold the phone close and record again.',
                'I still can’t hear you. No problem! Type your answer.'
             ];
   return times > 1 ? type : again;
};

export type SendProblem = 'missing_answer' | 'file_not_found' | 'bad_docs' | 'network' | 'other';

/**
 * Proof required (migration 20261202070000): the send was refused because no readable income proof is in yet.
 * The server says bad_docs / proof (what older apps already route back to the income cards) with hint no_proof.
 */
export const isNoProof = (err: { message?: string; details?: string | null; hint?: string | null } | null) =>
   Boolean(err && (err.message ?? '').includes('bad_docs') && err.hint === 'no_proof');

/**
 * Why pre_screening_submit stopped: the server's message is the code and its DETAIL ('q:<id>' or 'proof')
 * says which answer. No code at all = the request never got there (a real connection problem).
 */
export const sendProblemOf = (
   err: { message?: string; details?: string | null; code?: string } | null
): { problem: SendProblem; q: string | null } => {
   const msg = err?.message ?? '';
   const details = err?.details ?? '';
   const q = details === 'proof' ? 'proof' : /^q:/.test(details) ? details.slice(2) : null;
   for (const code of ['missing_answer', 'file_not_found', 'bad_docs'] as const) if (msg.includes(code)) return { problem: code, q };
   if (!err?.code || /fetch|network|load failed|timed? ?out|abort/i.test(msg)) return { problem: 'network', q: null };
   return { problem: 'other', q: null };
};

/**
 * After a stopped send: the row's latest questions + one plain sentence (AI, else ours) on what happened
 * and what to do. Null = slow or failed: the page uses its own words.
 */
export const sendHelp = async (
   token: string,
   problem: SendProblem,
   q: string | null,
   locale: string
): Promise<{ message: string; q: string | null; questions: PlannedQuestion[] | null } | null> => {
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: { kind: 'prescreen_send_help', token, problem, q, locale: ['fil', 'id'].includes(locale) ? locale : 'en' }
      });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 10000));
      const result = (await Promise.race([call, timeout])) as {
         data?: { ok?: boolean; message?: string; q?: string | null; questions?: PlannedQuestion[] } | null;
      } | null;
      const res = result?.data;
      if (!res?.ok || typeof res.message !== 'string' || !res.message.trim()) return null;
      return {
         message: res.message.trim().slice(0, 240),
         q: typeof res.q === 'string' ? res.q : null,
         questions: Array.isArray(res.questions) && res.questions.length ? res.questions : null
      };
   } catch {
      return null;
   }
};

/**
 * Saves one answer (or the proof files, videos watched, or drops one answer) on the server as they go,
 * so a reload, a second copy of the page or a new phone loses nothing (pre_screening_save). Fire and
 * forget, one retry: the final send still carries everything the phone has.
 */
/** One key for each thing saved, so a newer answer to a question takes the place of the older one. */
const draftKey = (part: { answer?: Record<string, unknown>; docs?: unknown[]; videos?: number; drop?: string }) =>
   part.answer || part.drop ? `draft:${String(part.answer?.q ?? part.drop)}` : part.docs ? 'draft:docs' : 'draft:videos';
export const saveDraft = (
   token: string,
   part: { answer?: Record<string, unknown>; docs?: Record<string, unknown>[]; videos?: number; drop?: string }
) => {
   const send = () =>
      getSupabaseBrowserClient().rpc('pre_screening_save', {
         p_token: token,
         p_answer: part.answer ?? null,
         p_docs: part.docs ?? null,
         p_videos: part.videos ?? null,
         p_drop: part.drop ?? null
      });
   keepSaving(draftKey(part), send);
};

/** A photo, made small enough for the AI and Telegram (longest side 1280 px, JPEG). */
export const shrinkImage = async (
   source: CanvasImageSource & { width?: number; height?: number },
   w: number,
   h: number
): Promise<Blob | null> => {
   const scale = Math.min(1, 1280 / Math.max(w, h));
   const canvas = document.createElement('canvas');
   canvas.width = Math.max(1, Math.round(w * scale));
   canvas.height = Math.max(1, Math.round(h * scale));
   const ctx = canvas.getContext('2d');
   if (!ctx) return null;
   ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
   return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82));
};

/** A picked image file → a small JPEG (iPhone HEIC included, where the browser can open it). */
export const shrinkFile = async (file: File): Promise<Blob | null> => {
   try {
      const bitmap = await createImageBitmap(file);
      const out = await shrinkImage(bitmap, bitmap.width, bitmap.height);
      bitmap.close();
      return out;
   } catch {
      return file.type === 'image/jpeg' || file.type === 'image/png' ? file : null;
   }
};

/** "4:05" */
export const clock = (ms: number) => {
   const sec = Math.max(0, Math.ceil(ms / 1000));
   return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

// A different hippo for each kind of question on /screen (Gemini-made, 2026-11-20), so the same one
// isn't on every step. Unknown ids fall back by kind.
const PRESCREEN_HIPPO_DIR = '/hippos/prescreen';
const HIPPO_BY_ID: Record<string, string> = {
   intro: 'intro',
   borrowed: 'borrowed',
   purpose: 'purpose',
   grow: 'grow',
   job: 'job',
   job_video: 'jobvideo',
   coe: 'coe',
   medical: 'medical'
};
export const prescreenHippo = (q: { id: string; kind?: string } | null | undefined, opts: { expired?: boolean } = {}): string => {
   const name = !q
      ? 'income'
      : q.kind === 'photo'
        ? opts.expired
           ? 'timesup'
           : 'photo'
        : (HIPPO_BY_ID[q.id] ??
          (/^job_q/.test(q.id)
             ? 'followup'
             : q.kind === 'video' || !q.kind
               ? 'intro'
               : q.kind === 'medical'
                 ? 'medical'
                 : q.kind === 'doc'
                   ? 'coe'
                   : 'followup'));
   return `${PRESCREEN_HIPPO_DIR}/${name}.webp`;
};

/** Rough minutes left from this question on (incl. proof of income when still to do). Pure. */
export const minutesLeft = (questions: Array<{ kind?: string }>, index: number, proofLeft: boolean): number => {
   const per = (k?: string) => (k === 'photo' ? 1.5 : k === 'video' || !k ? 1 : k === 'doc' ? 1 : 0.5);
   const total = questions.slice(index).reduce((sum, q) => sum + per(q.kind), 0) + (proofLeft ? 2 : 0);
   return Math.max(1, Math.round(total));
};
