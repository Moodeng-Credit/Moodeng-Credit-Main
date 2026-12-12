// LIVE, behind a switch: Gemini as a second reader of statement PHOTOS (George 2026-12-07: "use more Gemini").
//
// Why: the live reader (DeepSeek) misreads photographed statements: dropped digits, flipped signs, skipped rows
// (2026-12-07 test: 4 of 130 amounts right; Gemini read the same two photos 130/130). Those misreads were then
// graded as an edited document.
//
// Switch: telegram_bot_settings.statement_photo_reader = 'gemini' turns it on. Anything else (or no row) = off,
// and then nothing here calls Gemini and the grading is exactly as before.
//
// How (incomeDocs analyseIncomeDocument, which gets this reader passed in by kyc-cross-check, so that file never
// imports this one): a send of photos only is read by BOTH readers at once (there is no time to wait for one and
// then start the other inside the function's 150 s). Gemini's rows are used only when every photo came back,
// it says the photos are a GCash / Maya / bank history, and the live reader does not say it is something else
// (pickPhotoRead). In every other case (off, no key, no credit = 402, busy, out of time, a cut-off answer, a
// payslip) the live reader's read is used as before, and the team card says why Gemini was not used.
// A Gemini read is still a photo read: rows that don't add up are "read can't be trusted", never an edit sign.
//
// Cost: when on, every photo-only send is billed by Gemini (payslip photos too), about $0.05 a photo in the
// 2026-12-07 test. Usage is logged as income_photo_read.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { GEMINI_MODEL } from './geminiModel.ts';
import { type Extracted, mergeExtracted, normalizeExtracted, type PhotoRead, type PhotoReader } from './incomeDocs.ts';
import { type CallOptions, callWithRetries } from './statementCalls.ts';
import { type ReaderRow, toReaderRow, toTransaction } from './statementChecks.ts';
import { ARM_MAX_OUTPUT_TOKENS, geminiTry, imagePart, statementRequest } from './statementGemini.ts';

export const PHOTO_READER_KEY = 'statement_photo_reader';
export const PHOTO_READER_FEATURE = 'income_photo_read';
/** Only the exact word turns it on. Pure. */
export const photoReaderOn = (value: unknown): boolean => typeof value === 'string' && value.trim().toLowerCase() === 'gemini';

const notUsed = (why: string | null, extra: Partial<PhotoRead> = {}): PhotoRead => ({ doc: null, why, noCredit: false, off: false, model: GEMINI_MODEL, ...extra });

/**
 * Rows seen on two overlapping screenshots, kept once (first wins, order kept). Stricter than the test lab's
 * dedupeRows, which drops any two rows sharing a "reference": the fallback reference is any 12–14 digit run in
 * the row's text, and on a bank statement that can be the account number every transfer goes to, so real rows
 * would vanish. Here a row is a repeat only when the date and the amount match as well, and then either the
 * reference or the time and balance. Pure.
 */
export const onceEach = (rows: ReaderRow[]): ReaderRow[] => {
   const seen = new Set<string>();
   const kept: ReaderRow[] = [];
   for (const r of rows) {
      const base = `${r.date}|${Math.round(r.amount * 100)}`;
      const keys = [r.reference ? `${base}|ref ${r.reference}` : null, r.balance != null ? `${base}|${r.time ?? ''}|${Math.round(r.balance * 100)}` : null].filter((k): k is string => !!k);
      if (keys.some((k) => seen.has(k))) continue;
      for (const k of keys) seen.add(k);
      kept.push(r);
   }
   return kept;
};

/**
 * Every photo read whole by Gemini (one call each, all at once), rows put back on their photo's page number,
 * rows seen on two overlapping screenshots kept once. All photos or nothing: if any photo did not come back
 * (refused, busy after the retries, out of time, cut off) there is no read, because a history with a photo
 * missing looks complete and is not. Never throws.
 */
export const geminiPhotoRead = async (
   key: string,
   files: Array<{ name: string; mime: string; bytes: Uint8Array }>,
   opts: { deadline: number; fetchImpl?: typeof fetch; calls?: Partial<CallOptions>; now?: number }
): Promise<PhotoRead> => {
   if (!files.length) return notUsed('no photos');
   const now = opts.now ?? Date.now();
   try {
      const outcomes = await Promise.all(
         files.map((f, i) => {
            const parts = [
               { text: `Photo ${i + 1} of ${files.length} (${f.name}):` },
               imagePart(f.mime, f.bytes, 'high'),
               { text: `Read photo ${i + 1} of ${files.length} as one person's proof of income. Reply in json.` }
            ];
            return callWithRetries((signal) => geminiTry(key, statementRequest(parts, 'high', now, ARM_MAX_OUTPUT_TOKENS), signal, opts.fetchImpl ?? fetch, PHOTO_READER_FEATURE), {
               ...opts.calls,
               deadline: opts.deadline
            });
         })
      );
      const missing = outcomes.findIndex((o) => !o.raw);
      if (missing >= 0) {
         const noCredit = outcomes.some((o) => /\bgemini 402\b/.test(o.error ?? ''));
         return notUsed(noCredit ? 'Gemini has no credit left (top up in Google AI Studio)' : `photo ${missing + 1} of ${files.length} did not come back: ${(outcomes[missing].error ?? 'no answer').slice(0, 160)}`, { noCredit });
      }
      const docs: Extracted[] = [];
      const all: ReaderRow[] = [];
      outcomes.forEach((o, i) => {
         const raw = o.raw as Record<string, unknown>;
         const doc = normalizeExtracted(raw);
         const rawRows = (Array.isArray(raw.transactions) ? raw.transactions : []) as Array<Record<string, unknown>>;
         // normalizeExtracted drops rows without a number amount; keep each row's own object beside it (reference, time).
         const kept = rawRows.filter((t) => normalizeExtracted({ transactions: [t] }).transactions.length === 1);
         doc.transactions = doc.transactions.map((t) => ({ ...t, page: i + 1 }));
         docs.push(doc);
         doc.transactions.forEach((t, j) => all.push(toReaderRow(t, kept[j])));
      });
      const merged = mergeExtracted(docs);
      return { doc: { ...merged, transactions: onceEach(all).map(toTransaction) }, why: null, noCredit: false, off: false, model: GEMINI_MODEL };
   } catch (err) {
      return notUsed(`Gemini read failed: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
   }
};

/** The reader kyc-cross-check hands to the grading: checks the switch and the key, then reads. Never throws. */
export const makePhotoReader =
   (svc: SupabaseClient, fetchImpl?: typeof fetch): PhotoReader =>
   async (files, opts) => {
      try {
         const { data: row } = await svc.from('telegram_bot_settings').select('value').eq('key', PHOTO_READER_KEY).maybeSingle();
         if (!photoReaderOn(row?.value)) return notUsed(null, { off: true });
         const { data: key } = await svc.rpc('gemini_api_key');
         if (typeof key !== 'string' || !key) return notUsed('no Gemini key on the server');
         return await geminiPhotoRead(key, files, { deadline: opts.deadline, fetchImpl });
      } catch (err) {
         return notUsed(`Gemini reader could not start: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
      }
   };
