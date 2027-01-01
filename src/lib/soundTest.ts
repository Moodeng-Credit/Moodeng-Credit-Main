// The sound test before the first video (owner, 2026-12-20: "the first thing needs to be maybe a sound test and
// then the video"). They say one line; a speech AI has to write it back (supabase/functions/_shared/hearGate.ts,
// check-loan-input "prescreen_sound_test"). A volume meter is not enough: loudness and noise did not pick out the
// hard videos (69 measured, 2026-12-19), so the test is "can an AI write down your words".
//
// Switch: telegram_bot_settings 'video_hear_gate' = on, read through public.video_hear_gate_on() once when the
// page loads. Off, not loaded yet, or any error = no test, straight to the video as before.
// Never a wall: after MAX_SOUND_TRIES, or when our side can't say, they go on; the team sees what the test said.
// From the first miss the screen also offers "Go on to the video" under "Try again" (owner, 2027-01-01).
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const MAX_SOUND_TRIES = 3;
export const SOUND_TEST_SECONDS = 5;
export type SoundResult = 'ok' | 'none' | 'hard' | 'skip';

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
   'title' | 'ask' | 'start' | 'asking' | 'allow' | 'listening' | 'checking' | 'ok' | 'none' | 'hard' | 'again' | 'goOn',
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
