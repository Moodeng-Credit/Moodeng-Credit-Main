// Photos of papers read by Gemini (George, 2026-12-21). In our own test (2026-12-07, a made-up statement, 130 rows on 2
// photos) the live reader got 4 of 130 amounts right at Messenger's size and 64 at full size; Gemini got all 130.
//
//   switch     telegram_bot_settings.statement_photo_reader = 'gemini'. Anything else = off = exactly as before.
//   on         every picture page (a screenshot, a photo, a scanned PDF's page) is read by Gemini, one picture per call,
//              the way the test did it. A PDF with text stays with DeepSeek.
//   slow       a photo with no answer after 25 s (and again after 50 s) is asked once more beside the first call; the photos
//              that did answer are kept (statementCalls.ts callAskingAgain).
//   Gemini     never replaced by DeepSeek's numbers, and never part of a send: when one picture can't be read the whole
//   down       read fails as OURS (readIncomeDoc `failed`), so nobody is judged, or asked again, on half a history.
//
// Plugged in through PdfOpen.photoReader (incomeDocs.ts extractOnce), so every form that reads a paper uses it.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { CLAUDE_MODEL } from './claudeLine.ts';
import { alertGeminiFailure, geminiFailureStatus } from './geminiAlert.ts';
import { GEMINI_MODEL } from './geminiModel.ts';
import { geminiKeyOf } from './incomeDocPapers.ts';
import { LIST_TOP_NOTE } from './listTop.ts';
import { callAskingAgain, type CallOptions, callsError } from './statementCalls.ts';
import { ARM_MAX_OUTPUT_TOKENS, type GeminiPart, geminiTry, STATEMENT_NOTE, statementRequest } from './statementGemini.ts';

export const PHOTO_READER_KEY = 'statement_photo_reader';
/** How every failure of this reader starts, so a row that failed on it can be told apart and read again. */
export const PHOTO_NOT_READ = 'photo reader: ';
/**
 * From the moment the reader is made. One full photo took about 70 s in the test. A borrower's screen waits 90 s for a
 * statement, and the function is killed at 150 s with the opinion still to come after a read.
 */
export const PHOTO_READER_BUDGET_MS = 85_000;

/** `note`: what the reader must know about this one page (a PDF whose text layer is broken). Absent = nothing. */
export type PagePhoto = { name: string; mime: string; data: string; note?: string };
export type PhotoReader = {
   model: string;
   /** Did Gemini give any of the reads so far (not the look for the dates alone)? Absent = not known. */
   readonly byGemini?: boolean;
   /** Are the days of a history checked against what is printed (historyDates.ts)? Absent = no. */
   dates?: () => Promise<boolean>;
   /** One answer per picture, in order; or (together) one answer for all of them. Throws when any picture was not read. */
   read: (photos: PagePhoto[], opts: { system: string; feature: string; together?: boolean }) => Promise<Array<Record<string, unknown>>>;
};

/** The tested words, said to be for a history only: payslips, bills and letters come through the same reader. */
export const PHOTO_NOTE = `

The next part is only for a picture that shows a transaction history. For any other paper, skip it.${STATEMENT_NOTE} Also add a top-level "institution_shown": "yes" when the bank's or app's own name, or its logo with the name in it, can be read in this picture; "no" when it can't, also when you know the bank only from the colours, the layout or the words in the rows. A bank named inside a transaction is not the name of this account.${LIST_TOP_NOTE}`;

const picture = (p: PagePhoto): GeminiPart => ({ inlineData: { mimeType: p.mime, data: p.data } });
const label = (p: PagePhoto, i: number, n: number): GeminiPart => ({ text: `Photo ${i + 1} of ${n} (${p.name}):${p.note ? ` ${p.note}` : ''}` });

/** The requests' parts: one picture each, worded as in the test; or all pictures in one request. Pure. */
export const photoRequests = (photos: PagePhoto[], together = false): GeminiPart[][] => {
   const n = photos.length;
   if (together)
      return [
         [
            ...photos.flatMap((p, i): GeminiPart[] => [label(p, i, n), picture(p)]),
            { text: `Read these ${n} photos as one person's proof of income. page = the photo's number. Reply in json.` }
         ]
      ];
   return photos.map((p, i) => [
      label(p, i, n),
      picture(p),
      { text: `Read photo ${i + 1} of ${n} as one person's proof of income. Reply in json.` }
   ]);
};

export type PhotoReaderDeps = {
   key: () => Promise<string | null>;
   dates?: () => Promise<boolean>;
   fetchImpl?: typeof fetch;
   budgetMs?: number;
   calls?: Omit<CallOptions, 'deadline' | 'stop'> & { askAgainAtMs?: readonly number[] };
   /** Tokens and tries of each request (Test lab). */
   onUsage?: (u: { input: number; output: number; tries: number }) => void;
   alert?: (source: string, status: number) => Promise<void>;
   /** Claude may read these pictures when it is the paper reader (claudeLine.ts): only where a paper can wait. Absent = Gemini. */
   line?: boolean;
};

export const makePhotoReader = (deps: PhotoReaderDeps): PhotoReader => {
   const deadline = Date.now() + (deps.budgetMs ?? PHOTO_READER_BUDGET_MS);
   let claude = false;
   let byGemini = false;
   return {
      /** Who read the pictures so far: Claude's batch once it gave an answer. */
      get model() {
         return claude ? CLAUDE_MODEL : GEMINI_MODEL;
      },
      get byGemini() {
         return byGemini;
      },
      ...(deps.dates ? { dates: deps.dates } : {}),
      read: async (photos, { system, feature, together }) => {
         const key = await deps.key().catch(() => null);
         if (!key) throw new Error(`${PHOTO_NOT_READ}no Gemini key`);
         const now = Date.now();
         const outcomes = await Promise.all(
            photoRequests(photos, together).map((parts) =>
               callAskingAgain(
                  (signal) =>
                     geminiTry(key, statementRequest(parts, 'high', now, ARM_MAX_OUTPUT_TOKENS, system), signal, deps.fetchImpl ?? fetch, GEMINI_MODEL, feature, deps.line === true),
                  { ...deps.calls, deadline }
               )
            )
         );
         for (const o of outcomes) deps.onUsage?.({ input: o.input, output: o.output, tries: o.tries });
         if (outcomes.some((o) => o.by === CLAUDE_MODEL && o.raw)) claude = true;
         if (feature !== 'history_dates' && outcomes.some((o) => o.by !== CLAUDE_MODEL && o.raw)) byGemini = true;
         const error = callsError(outcomes);
         const slow = outcomes.filter((o) => o.asks > 1).length;
         if (slow) console.warn(JSON.stringify({ evt: 'photo_reader_slow', photos: outcomes.length, asked_again: slow, ms: Date.now() - now, error }));
         if (error) {
            const status = geminiFailureStatus(error);
            if (status) await (deps.alert ?? alertGeminiFailure)('paper photos', status);
            throw new Error(`${PHOTO_NOT_READ}${error}`);
         }
         return outcomes.map((o) => o.raw as Record<string, unknown>);
      }
   };
};

/** telegram_bot_settings: 'on' = historyDates.ts checks the days of every history read from photos. */
export const HISTORY_DATES_KEY = 'history_dates';
/** A switch that can't be read is off. */
export const historyDatesOn = async (svc: unknown): Promise<boolean> => {
   try {
      const { data, error } = await (svc as Pick<SupabaseClient, 'from'>).from('telegram_bot_settings').select('value').eq('key', HISTORY_DATES_KEY).maybeSingle();
      return !error && String((data as { value?: unknown } | null)?.value ?? '').trim().toLowerCase() === 'on';
   } catch {
      return false;
   }
};

const TTL_MS = 60_000;
let cached: { at: number; on: Promise<boolean> } | null = null;
export const photoReaderOnValue = (value: unknown): boolean =>
   String(value ?? '')
      .trim()
      .toLowerCase() === 'gemini';
const switchOn = (svc: Pick<SupabaseClient, 'from'>): Promise<boolean> => {
   if (cached && Date.now() - cached.at < TTL_MS) return cached.on;
   const on = (async () => {
      try {
         const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', PHOTO_READER_KEY).maybeSingle();
         return !error && photoReaderOnValue((data as { value?: unknown } | null)?.value);
      } catch {
         return false;
      }
   })();
   cached = { at: Date.now(), on };
   return on;
};
/** Tests only: forget the cached switch. */
export const resetPhotoReaderCache = (): void => {
   cached = null;
};

/**
 * What a reader's options get: { photoReader } when the switch is on, else nothing. Made for ONE read: its time starts
 * now. Never throws; a switch that can't be read is off.
 */
export const photoReaderFor = async (svc: Pick<SupabaseClient, 'from' | 'rpc'>, opts: { budgetMs?: number; line?: boolean } = {}): Promise<{ photoReader?: PhotoReader }> =>
   photoReaderIf(await switchOn(svc), svc, opts);
/** The same, for a form that already read the switch with its other settings. */
export const photoReaderIf = (on: boolean, svc: Pick<SupabaseClient, 'rpc'>, opts: { budgetMs?: number; line?: boolean } = {}): { photoReader?: PhotoReader } =>
   on ? { photoReader: makePhotoReader({ key: () => geminiKeyOf(svc), dates: () => historyDatesOn(svc), ...opts }) } : {};
