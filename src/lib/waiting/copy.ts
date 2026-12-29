// The words of every "we are reading your papers" wait. English and Filipino here (the Filipino needs a native check);
// Bahasa, Thai and Vietnamese swap the exact English (src/i18n/coverage/byScreen/*/waiting.ts).
export type WaitLang = 'en' | 'fil';

export const WAIT_COPY = {
   reading: { en: 'Reading your papers…', fil: 'Binabasa ang mga papel mo…' },
   still: { en: 'Still reading your papers…', fil: 'Binabasa pa rin ang mga papel mo…' },
   sending: { en: 'Sending your papers…', fil: 'Ipinapadala ang mga papel mo…' },
   readingVideo: { en: 'Checking your video…', fil: 'Chine-check ang video mo…' },
   sendingVideo: { en: 'Sending your video…', fil: 'Ipinapadala ang video mo…' },
   long: { en: 'This can take a minute or two.', fil: 'Puwedeng umabot ng isa o dalawang minuto.' },
   again: { en: 'No need to send again.', fil: 'Hindi na kailangang i-send ulit.' },
   // They must always be told that AI helps with their papers (George 2026-12-27).
   ai: { en: 'We use AI to help check what you send.', fil: 'Gumagamit kami ng AI para tulungan kaming i-check ang ipinapadala mo.' },
   play: { en: 'Play while you wait', fil: 'Maglaro habang naghihintay' },
   ready: { en: 'Your papers are ready', fil: 'Nabasa na ang mga papel mo' },
   back: { en: 'Go back to your papers', fil: 'Bumalik sa mga papel mo' },
   close: { en: 'Back', fil: 'Bumalik' },
   opening: { en: 'Opening the game…', fil: 'Binubuksan ang laro…' },
   noGame: { en: 'The game did not open.', fil: 'Hindi nabuksan ang laro.' }
} as const;

/** "Sending 2 of 6…": the file on its way now. Only from files the phone has counted, never a guess. */
export const sendingOf = (done: number, total: number, lang: WaitLang): string => {
   const n = Math.min(done + 1, total);
   return lang === 'fil' ? `Ipinapadala ang ${n} sa ${total}…` : `Sending ${n} of ${total}…`;
};

/** 0:07, 1:32: how long it has been, never how long it will be. */
export const clockOf = (ms: number): string => {
   const s = Math.max(0, Math.floor(ms / 1000));
   return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** After this long the title says "Still reading". */
export const STILL_AFTER_MS = 60_000;
/** A paper sent an hour ago or more (they came back to a page that was never closed): no clock. */
export const CLOCK_MAX_MS = 60 * 60_000;
