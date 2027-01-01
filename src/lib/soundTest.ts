// The sound test before the first video (owner, 2026-12-20: "the first thing needs to be maybe a sound test and
// then the video"). They say one line; a speech AI has to write it back (supabase/functions/_shared/hearGate.ts,
// check-loan-input "prescreen_sound_test"). A volume meter is not enough: loudness and noise did not pick out the
// hard videos (69 measured, 2026-12-19), so the test is "can an AI write down your words".
//
// Switch: telegram_bot_settings 'video_hear_gate' = on, read through public.video_hear_gate_on() once when the
// page loads. Off, not loaded yet, or any error = no test, straight to the video as before.
// Never a wall: after MAX_SOUND_TRIES, or when our side can't say, they go on; the team sees what the test said.
// From the first miss the screen also offers "Go on to the video" under "Try again" (owner, 2027-01-01).
import { voiceThreshold } from '@/lib/intake/voice';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const MAX_SOUND_TRIES = 3;
/** How long we listen on a phone where the level can't be measured. Measured: see listenNow. */
export const SOUND_TEST_SECONDS = 5;
export type SoundResult = 'ok' | 'none' | 'hard' | 'skip';

// How long to listen (owner, 2027-01-01). It was 5 seconds from the moment the microphone opened, often right after the phone's
// own "Allow?": 51 of 76 first tries failed. Now it ends when she has said it.
/** From when she starts, however late that is. */
export const LISTEN_MAX_MS = 7000;
export const LISTEN_SILENT_MS = 6000;
export const LISTEN_HINT_MS = 2500;
/** What is sent: the last part of the recording, so a late start costs her nothing. Under 8 seconds (hearGate.ts LONG_CLIP_SECONDS). */
export const CLIP_SECONDS = 7.7;
/** Shorter than this is a click or a bump, not a voice. */
const VOICE_STARTS_MS = 200;
/**
 * When she is done. Measured on recorded voices: the line holds 1.5 to 2.4 seconds of voice at any pace, so asking for more than 1.5 keeps
 * nearly everybody waiting for the full 7 seconds. Somebody who says it word by word leaves gaps: then the last one has to be longer than hers.
 */
const LINE_MS = 1500;
const PART_MS = 900;
const PAUSE_MS = 1600;
const PAUSE_MAX_MS = 2200;
/**
 * A level that never comes above this is a meter that does not work (an iPhone's can stay asleep and say zero): even a quiet room is 0.001.
 * And one that stopped telling for this long fell asleep.
 */
export const METER_WORKS = 0.0003;
const METER_STALE_MS = 600;

export type Heard = { at: number; level: number };
/** Does the meter of this phone work? By what it says, never by the browser's name. Pure. */
export const meterWorks = (heard: Heard[] | null, ms: number): heard is Heard[] =>
   Boolean(heard?.length) && ms - heard![heard!.length - 1].at <= METER_STALE_MS && heard!.some((h) => h.level > METER_WORKS);

export type Listening = {
   over: boolean;
   /** When her voice first came; null = not yet. */
   spokeAfter: number | null;
   /** Say that we hear nothing. */
   hint: boolean;
   /** The time line: 1 = all of it left. Full until she starts, then it runs. */
   left: number;
};
/** Where the listening is `ms` after it began. `heard` = the microphone's level over time. A meter that does not work: 5 seconds, as it always was. Pure. */
export const listenNow = (heard: Heard[] | null, ms: number): Listening => {
   if (!meterWorks(heard, ms)) {
      const all = SOUND_TEST_SECONDS * 1000;
      return { over: ms >= all, spokeAfter: null, hint: false, left: Math.max(0, 1 - ms / all) };
   }
   const bar = voiceThreshold(heard.map((h) => h.level));
   let voiced = 0;
   let first: number | null = null;
   let last = 0;
   let gap = 0;
   heard.forEach((h, i) => {
      if (h.level < bar) return;
      // At most a quarter second each: the first reading can come late.
      voiced += Math.min(250, h.at - (heard[i - 1]?.at ?? 0));
      if (first !== null) gap = Math.max(gap, h.at - last);
      first ??= h.at;
      last = h.at;
   });
   const spokeAfter = voiced >= VOICE_STARTS_MS ? first : null;
   if (spokeAfter === null) return { over: ms >= LISTEN_SILENT_MS, spokeAfter, hint: ms >= LISTEN_HINT_MS, left: 1 };
   const pause = voiced >= LINE_MS ? Math.min(PAUSE_MAX_MS, Math.max(PAUSE_MS, gap + 700)) : PAUSE_MAX_MS;
   return {
      over: ms - spokeAfter >= LISTEN_MAX_MS || (voiced >= PART_MS && ms - last >= pause),
      spokeAfter,
      hint: false,
      left: Math.max(0, 1 - (ms - spokeAfter) / LISTEN_MAX_MS)
   };
};

/** How loud, 0 to 1, for the bars: a whisper far away is near 0, talking close to the phone near 1. Pure. */
export const loudness = (level: number): number => (level > 0 ? Math.min(1, Math.max(0, (20 * Math.log10(level) + 42) / 26)) : 0);

let on = false;
let asked: Promise<boolean> | null = null;

/** Ask the server once. Never throws; off until it says on. */
export const loadSoundTest = (): Promise<boolean> => {
   if (typeof window === 'undefined') return Promise.resolve(false);
   asked ??= (async () => {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('video_hear_gate_on');
         on = !error && data === true;
      } catch {
         on = false;
      }
      return on;
   })();
   return asked;
};
export const soundTestOn = () => on;

/** Sends the test's sound file and asks whether we heard the line. 'skip' = we can't say: they go on. */
export const checkSoundTest = async (token: string, wav: Blob, tries: number): Promise<SoundResult> => {
   try {
      const path = `${token}/soundtest-${crypto.randomUUID()}.wav`;
      const supabase = getSupabaseBrowserClient();
      // One clock over both: with no signal the upload itself could wait for ever under "Checking your sound…".
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 15000));
      const upload = supabase.storage.from('pre-screenings').upload(path, wav, { contentType: 'audio/wav', upsert: false });
      const up = await Promise.race([upload, timeout]);
      if (!up || up.error) return 'skip';
      const call = supabase.functions.invoke('check-loan-input', { body: { kind: 'prescreen_sound_test', token, path, tries } });
      const result = (await Promise.race([call, timeout])) as { data?: { heard?: unknown } | null } | null;
      const heard = result?.data?.heard;
      return heard === 'ok' || heard === 'none' || heard === 'hard' ? heard : 'skip';
   } catch {
      return 'skip';
   }
};

type Lang = 'en' | 'fil' | 'id';
const lang = (locale: string): Lang => (locale === 'fil' || locale === 'id' ? locale : 'en');

/** The line to say: numbers and plain words a speech AI writes the same in any accent. */
export const SOUND_LINE = 'Hello, one, two, three, I am ready.';

export const SOUND_COPY: Record<
   | 'title'
   | 'ask'
   | 'start'
   | 'asking'
   | 'allow'
   | 'listening'
   | 'sayIt'
   | 'notYet'
   | 'checking'
   | 'ok'
   | 'none'
   | 'hard'
   | 'again'
   | 'goOn',
   Record<Lang, string>
> = {
   title: { en: 'First, a quick sound test', fil: 'Una, mabilis na sound test', id: 'Pertama, tes suara singkat' },
   ask: {
      en: 'Hold the phone close to your mouth. Tap the button and say:',
      fil: 'Ilapit ang phone sa bibig. I-tap ang button at sabihin:',
      id: 'Dekatkan HP ke mulut. Ketuk tombol lalu ucapkan:'
   },
   start: { en: 'Start sound test', fil: 'Simulan ang sound test', id: 'Mulai tes suara' },
   asking: { en: 'Turning on your microphone…', fil: 'Binubuksan ang mic…', id: 'Menyalakan mikrofonmu…' }, // FIL: native check
   allow: {
      en: 'Tap Allow if your phone asks.',
      fil: 'I-tap ang Allow kung magtanong ang phone mo.',
      id: 'Ketuk Izinkan jika HP-mu bertanya.'
   }, // FIL: native check
   listening: { en: 'Listening… say it now', fil: 'Nakikinig… sabihin na', id: 'Mendengarkan… ucapkan sekarang' },
   sayIt: { en: 'Say it now', fil: 'Sabihin na', id: 'Ucapkan sekarang' },
   notYet: {
      en: 'I can’t hear you yet. Come closer.',
      fil: 'Hindi pa kita naririnig. Lumapit ka pa.', // FIL: native check
      id: 'Suaramu belum terdengar. Dekatkan lagi.' // ID: native check
   },
   checking: { en: 'Checking your sound…', fil: 'Chine-check ang sound mo…', id: 'Memeriksa suaramu…' },
   ok: { en: 'I can hear you clearly.', fil: 'Malinaw kitang naririnig.', id: 'Suaramu terdengar jelas.' },
   none: {
      en: 'I couldn’t hear you. Turn off the TV, hold the phone close to your mouth and try again.',
      fil: 'Hindi kita narinig. Patayin ang TV, ilapit ang phone sa bibig at subukan ulit.',
      id: 'Suaramu tidak terdengar. Matikan TV, dekatkan HP ke mulut, lalu coba lagi.'
   },
   hard: {
      en: 'I can hear you, but not clearly. Go somewhere quiet, hold the phone close to your mouth, speak up, and try again.',
      fil: 'Naririnig kita, pero hindi malinaw. Pumunta sa tahimik na lugar, ilapit ang phone sa bibig, lakasan ang boses, at subukan ulit.',
      id: 'Suaramu terdengar, tapi kurang jelas. Cari tempat yang tenang, dekatkan HP ke mulut, bicara lebih keras, lalu coba lagi.'
   },
   again: { en: 'Try again', fil: 'Subukan ulit', id: 'Coba lagi' },
   goOn: { en: 'Go on to the video', fil: 'Ituloy sa video', id: 'Lanjut ke video' }
};
export const soundCopy = (key: keyof typeof SOUND_COPY, locale: string) => SOUND_COPY[key][lang(locale)];

/** After a try: pass, ask again, or let them go on (the last try, or we can't say). Pure. */
export const afterSoundTry = (result: SoundResult, tries: number): 'pass' | 'again' | 'go_on' =>
   result === 'ok' ? 'pass' : result === 'skip' || tries >= MAX_SOUND_TRIES ? 'go_on' : 'again';
