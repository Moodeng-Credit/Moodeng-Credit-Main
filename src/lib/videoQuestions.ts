import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { wavFromMediaFile } from '@/lib/wavAudio';

// Surprise video questions (switch video_questions, George 2026-12-16): three short questions from the borrower's
// own papers, answered on camera. The question's words come from the server only once the camera runs. Server:
// supabase/functions/_shared/videoAnswers.ts. Everything here fails towards "carry on": a person is never stuck
// because this did not work.

export type VideoLanguage = 'en' | 'fil';
export type VideoContext = 'new' | 'loan';

/** my_video_questions(): are they on for me, and have I done them? */
export type MyVideoQuestions = { on: false } | { on: true; state: 'none' | 'open' | 'done' };

/** The server's reply, checked: anything unexpected = off. Pure. */
export const parseMyVideoQuestions = (raw: unknown): MyVideoQuestions => {
   const r = raw as { on?: unknown; state?: unknown } | null;
   if (!r || typeof r !== 'object' || r.on !== true) return { on: false };
   return r.state === 'none' || r.state === 'open' || r.state === 'done' ? { on: true, state: r.state } : { on: false };
};
/** Still to do. Pure. */
export const videosDue = (v: MyVideoQuestions | null | undefined): boolean => Boolean(v && v.on && v.state !== 'done');

/** Never throws: an error reads as "off". */
export const fetchMyVideoQuestions = async (): Promise<MyVideoQuestions> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_video_questions' as never);
      return error ? { on: false } : parseMyVideoQuestions(data);
   } catch {
      return { on: false };
   }
};

/** Seconds a question may be answered for, and the least before "Done" works (one breath: nobody sends an empty clip). */
export const MAX_ANSWER_SECONDS = 60;
export const MIN_ANSWER_SECONDS = 4;
/** One "record again" per question. */
export const RETAKES = 1;
/** The bucket's limit. A one-minute clip recorded here is about 4 MB; only the phone's camera app makes bigger ones. */
export const MAX_CLIP_BYTES = 47_185_920;
export const MIN_TYPED = 10;

/**
 * Hardly any voice in the recording. Softer than the pre-screening's three seconds: "My brother, for food." is a full
 * answer here and takes two. Not measured (null) is never silent. Pure.
 */
export const MIN_VOICE = 1;
export const heardNothing = (voiced: number | null | undefined) => typeof voiced === 'number' && voiced < MIN_VOICE;

const EXT: Record<string, string> = {
   'video/mp4': 'mp4',
   'video/webm': 'webm',
   'video/quicktime': 'mov',
   'video/3gpp': '3gp',
   'video/x-m4v': 'm4v'
};
/** The clip's type as the storage takes it, and its file ending. An unknown type goes as mp4 (phones sometimes send none). Pure. */
export const clipTypeOf = (mime: string | null | undefined): { mime: string; ext: string } => {
   const m = (mime ?? '').split(';')[0].trim().toLowerCase();
   return m in EXT ? { mime: m, ext: EXT[m] } : { mime: 'video/mp4', ext: 'mp4' };
};

/** A file name of its own. Phones from before 2022 have no randomUUID. */
const randomName = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

type Reply = { ok?: boolean; error?: string } & Record<string, unknown>;
const withTimeout = async <T>(work: PromiseLike<T>, ms: number): Promise<T> =>
   Promise.race([work, new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('timeout')), ms))]);

const call = async (body: Record<string, unknown>, ms = 15_000): Promise<Reply | null> => {
   try {
      const work: PromiseLike<{ data: Reply | null; error: unknown }> = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body
      });
      const { data, error } = await withTimeout(work, ms);
      return error || !data || typeof data !== 'object' ? null : data;
   } catch {
      return null;
   }
};

/** hear: the sound check is on, so each answer's voice is sent first (hearVideoAnswer). */
export type VideoSet = { set: string; total: number; next: number; hear?: boolean };
/** Opens (or finds) their set. 'off' = nothing to ask; null = the server did not answer. */
export const startVideoQuestions = async (context: VideoContext): Promise<VideoSet | 'off' | null> => {
   const r = await call({ kind: 'video_q_start', context }, 20_000);
   if (!r || r.ok !== true) return null;
   if (r.on !== true) return 'off';
   return typeof r.set === 'string' && typeof r.total === 'number' && typeof r.next === 'number'
      ? { set: r.set, total: r.total, next: r.next, ...(r.hear === true ? { hear: true } : {}) }
      : null;
};

/** The words of the question they are on. 'moved' = it is not this one any more (another tab): start again. */
export const showVideoQuestion = async (set: string, n: number): Promise<{ en: string; fil: string } | 'moved' | null> => {
   const r = await call({ kind: 'video_q_show', set, n });
   if (!r) return null;
   if (r.ok !== true) return r.error === 'not_this_one' || r.error === 'not_open' ? 'moved' : null;
   const t = r.text as { en?: unknown; fil?: unknown } | undefined;
   return typeof t?.en === 'string' && typeof t.fil === 'string' ? { en: t.en, fil: t.fil } : null;
};

export type SendOutcome =
   { ok: true; done: boolean; next: number | null } | { ok: false; error: 'too_big' | 'signin' | 'moved' | 'failed' };
const outcome = (r: Reply | null): SendOutcome => {
   if (!r || r.ok !== true) return { ok: false, error: r?.error === 'not_open' || r?.error === 'not_this_one' ? 'moved' : 'failed' };
   return { ok: true, done: r.done === true, next: typeof r.next === 'number' ? r.next : null };
};

/** few: a voice with very few words. A short true answer ("Kapatid ko po") looks the same, so it is sent, not asked again. */
export type HeardAnswer = 'ok' | 'none' | 'hard' | 'few' | 'skip';
/** A clip from the camera app can be 45 MB: reading the voice out of it would stall an old phone, so it is not checked. */
export const HEAR_MAX_CLIP_BYTES = 15 * 1024 * 1024;
/** The first half minute of voice is enough to tell whether they can be heard. */
export const HEAR_SOUND_SECONDS = 30;
const base64Of = (blob: Blob): Promise<string> =>
   new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read'));
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.readAsDataURL(blob);
   });
/**
 * The sound check before an answer is sent: only its voice goes (a small sound file, never the video), and the
 * speech AI says whether it has words. 'skip' = we can't say (off, slow, anything broken): send the video as before.
 */
export const hearVideoAnswer = async (q: { set: string; n: number }, clip: Blob): Promise<HeardAnswer> => {
   if (clip.size > HEAR_MAX_CLIP_BYTES) return 'skip';
   try {
      const sound = await withTimeout(wavFromMediaFile(clip, HEAR_SOUND_SECONDS), 6_000);
      if (!sound) return 'skip';
      const r = await call({ kind: 'video_q_hear', set: q.set, n: q.n, wav: await base64Of(sound.wav), seconds: sound.seconds }, 14_000);
      const heard = r?.ok === true ? r.heard : null;
      if (heard === 'hard') return r?.why === 'not_speech' ? 'hard' : 'few';
      return heard === 'ok' || heard === 'none' ? heard : 'skip';
   } catch {
      return 'skip';
   }
};
/**
 * What to do with the sound check's answer. No words: record again, at most twice per question. Letters that are
 * not words in any language they speak: asked once. After that, and whenever we can't say, the video is sent. Pure.
 */
export const HEAR_NONE_MAX = 2;
export const afterHeard = (heard: HeardAnswer, asked: { none: number; hard: number }): 'send' | 'none' | 'hard' =>
   heard === 'none' && asked.none < HEAR_NONE_MAX ? 'none' : heard === 'hard' && !asked.hard && !asked.none ? 'hard' : 'send';

/** A clip that is already in the storage (its reply got lost): sending again only repeats the last, small step. */
export type Uploaded = { path: string };

export const sendVideoAnswer = async (
   q: { set: string; n: number },
   clip: { blob: Blob; seconds: number; voiced?: number | null; via: 'page' | 'camera' },
   uploaded: { current: Uploaded | null }
): Promise<SendOutcome> => {
   if (clip.blob.size > MAX_CLIP_BYTES) return { ok: false, error: 'too_big' };
   try {
      if (!uploaded.current) {
         const client = getSupabaseBrowserClient();
         const { data } = await client.auth.getSession();
         const uid = data.session?.user.id;
         if (!uid) return { ok: false, error: 'signin' };
         const type = clipTypeOf(clip.blob.type);
         const path = `${uid}/${q.set}/${q.n}-${randomName()}.${type.ext}`;
         // Two minutes: a slow phone line needs about one for a full clip.
         const work: PromiseLike<{ error: { message: string } | null }> = client.storage
            .from('video-answers')
            .upload(path, clip.blob, { contentType: type.mime, upsert: false });
         const { error } = await withTimeout(work, 120_000);
         if (error) return { ok: false, error: /exceed|too large|maximum/i.test(error.message) ? 'too_big' : 'failed' };
         uploaded.current = { path };
      }
      return outcome(
         await call({
            kind: 'video_q_save',
            set: q.set,
            n: q.n,
            path: uploaded.current.path,
            via: clip.via,
            seconds: clip.seconds,
            voiced: clip.voiced ?? null
         })
      );
   } catch {
      return { ok: false, error: 'failed' };
   }
};

export const sendTypedAnswer = async (q: { set: string; n: number }, typed: string): Promise<SendOutcome> =>
   outcome(await call({ kind: 'video_q_save', set: q.set, n: q.n, typed }));

// ── words (EN / FIL) ───────────────────────────────────────────────────────────────────────────────────
// Few words, one thing to do per screen. FIL: native check.
export const VIDEO_COPY = {
   en: {
      title: '3 quick questions on video',
      subtitle: 'About your pay and your money.',
      next: 'Next question',
      count: (n: number, of: number) => `Question ${n} of ${of}`,
      appears: 'The question shows when you start recording.',
      language: 'Answer in Tagalog or English',
      place: 'Quiet place, good light',
      length: 'Up to 1 minute',
      record: 'Start recording',
      starting: 'Opening your camera…',
      asking: 'Here is your question…',
      done: 'Done',
      keepTalking: 'Say a little more',
      watch: 'Happy with it?',
      send: 'Send',
      again: 'Record again',
      againOnce: 'Record again (1 time)',
      sending: 'Sending… keep this page open',
      notSent: 'It did not send. Check your signal.',
      sendAgain: 'Send again',
      silent: 'I could not hear you. Please record again, a bit louder.',
      unclear: 'I can hear you, but not clearly. Go somewhere quiet, hold the phone close and record again.',
      noQuestion: 'No signal. Please try again.',
      failed: 'Your camera did not open here.',
      denied: 'Please allow the camera and microphone, then try again.',
      tryAgain: 'Try again',
      useCamera: 'Use my camera app',
      showQuestion: 'Show my question',
      film: 'Record with my camera',
      tooBig: 'That video is too long. Keep it under 30 seconds.',
      type: 'Type my answer instead',
      typePlaceholder: 'Type your answer here…',
      signin: 'Please sign in again, then come back here.',
      thanks: 'Thank you!',
      thanksLine: 'We got your answers.',
      carryOn: 'Continue',
      back: 'Back',
      onlyTeam: 'Only the Moodeng team sees your videos.'
   },
   fil: {
      title: '3 mabilis na tanong sa video',
      subtitle: 'Tungkol sa sahod at pera mo.',
      next: 'Susunod na tanong',
      count: (n: number, of: number) => `Tanong ${n} sa ${of}`,
      appears: 'Lalabas ang tanong kapag nagsimula ka nang mag-record.',
      language: 'Sumagot sa Tagalog o English',
      place: 'Tahimik na lugar, maliwanag',
      length: 'Hanggang 1 minuto',
      record: 'Simulan ang recording',
      starting: 'Binubuksan ang camera…',
      asking: 'Heto ang tanong mo…',
      done: 'Tapos na',
      keepTalking: 'Dagdagan mo pa nang kaunti',
      watch: 'Okay na ba ito?',
      send: 'Ipadala',
      again: 'Mag-record ulit',
      againOnce: 'Mag-record ulit (1 beses)',
      sending: 'Ipinapadala… huwag isara ang page',
      notSent: 'Hindi naipadala. I-check ang signal mo.',
      sendAgain: 'Ipadala ulit',
      silent: 'Hindi kita marinig. Mag-record ulit, medyo mas malakas.',
      // NEW 2026-12-20. Taglish NEEDS NATIVE CHECK.
      unclear: 'Naririnig kita, pero hindi malinaw. Pumunta sa tahimik na lugar, ilapit ang phone at mag-record ulit.',
      noQuestion: 'Walang signal. Subukan ulit.',
      failed: 'Hindi bumukas ang camera mo dito.',
      denied: 'Payagan ang camera at microphone, tapos subukan ulit.',
      tryAgain: 'Subukan ulit',
      useCamera: 'Gamitin ang camera app ko',
      showQuestion: 'Ipakita ang tanong ko',
      film: 'Mag-record gamit ang camera ko',
      tooBig: 'Masyadong mahaba ang video. Hanggang 30 segundo lang.',
      type: 'I-type na lang ang sagot ko',
      typePlaceholder: 'I-type ang sagot mo dito…',
      signin: 'Mag-sign in ulit, tapos bumalik dito.',
      thanks: 'Salamat!',
      thanksLine: 'Nakuha na namin ang mga sagot mo.',
      carryOn: 'Magpatuloy',
      back: 'Bumalik',
      onlyTeam: 'Moodeng team lang ang makakakita ng mga video mo.'
   }
} as const;
