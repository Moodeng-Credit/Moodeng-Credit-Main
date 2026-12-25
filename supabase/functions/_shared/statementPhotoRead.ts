// TEST ONLY: Admin → More → Test lab → "Statement photo reader". Runs 1–6 statement photos (made-up papers) through
// ONE candidate reader and returns the rows plus zero-cost checks, so the readers can be compared before anything live
// changes. Nothing is stored (no income_documents row, no upload, no evidence row, no message); the only trace is the
// usual ai_usage line, feature reader_test. Hosted in admin-messenger (an admin-only function that already loads the
// reader), which imports this file only when the action is called.
//
// Readers ("arms"):
//   current          the live reader exactly (incomeDocs.readIncomeDoc with the same settings the Documents page reads)
//   deepseek_single  the same, one photo per call, merged with the live merge (incomeDocs.mergeExtracted)
//   gemini_whole     Gemini, each photo whole, media resolution high (statementGemini.ts)
//   gemini_ultra     the same with the per-photo ultra-high media resolution
//   gemini_bands     each photo cut into overlapping strips, all strips of a photo in one call
//   gemini_bands_2x  the same with each strip enlarged 2×
//   gemini_lite_31   gemini_whole on the smaller, cheaper Gemini 3.1 Flash-Lite
//   gemini_lite_35   gemini_whole on Gemini 3.5 Flash-Lite
//   deepseek_ocr     DeepSeek's text reader (statementOcr.ts): the words as read, no rows, so no sums or checks
//   deepseek_ocr_layout  the same, asked to keep the layout (tables)
// Strips are cut on Vercel (api/image-strips.ts, sharp) by default, else here (imageBands.ts): see imageStrips.ts.
// Gemini arms make one call per photo, all at once; their rows are merged and de-duplicated by reference number
// (fallback date + time + amount + balance), in the order read. Their calls retry on 429 / 500 / 503 and share a time
// budget (statementCalls.ts); an answer cut off by the length limit is reported as cut off, never scored as missing
// rows. DeepSeek arms keep the live merge.
import { AsyncLocalStorage } from 'node:async_hooks';

import { chatTokens } from './aiUsage.ts';
import { DOCUMENT_SCANS_KEY, scansFromRows } from './documentScans.ts';
import { imageInfo } from './fileForensics.ts';
import { GEMINI_LITE_31, GEMINI_LITE_35, GEMINI_MODEL } from './geminiModel.ts';
import { bandGuard } from './imageBands.ts';
import { type Strip, stripsFor, type StripsRun } from './imageStrips.ts';
import { INCOME_DEFINITIONS_KEY } from './incomeDefinitions.ts';
import {
   chatAndDefinitions,
   type Extracted,
   mergeExtracted,
   normalizeExtracted,
   PAYSLIP_LIST_NOTE,
   PAYSLIP_MONTH_SWITCH,
   READER_MODEL,
   readIncomeDoc
} from './incomeDocs.ts';
import { ARM_BUDGET_MS, type CallOptions, type CallOutcome, callsError, callWithRetries } from './statementCalls.ts';
import {
   balanceSigns,
   dedupeRows,
   mergePrinted,
   type Printed,
   printedOf,
   type ReaderRow,
   reconcile,
   type Reconcile,
   toReaderRow,
   toTransaction
} from './statementChecks.ts';
import {
   ARM_MAX_OUTPUT_TOKENS,
   type GeminiPart,
   geminiTry,
   imagePart,
   READER_TEST_FEATURE,
   type Resolution,
   statementRequest
} from './statementGemini.ts';
import { type Factor, MFA_REQUIRED, needsAuthenticatorCode } from './secondStep.ts';
import { makePhotoReader, PHOTO_READER_BUDGET_MS } from './photoReader.ts';
import { OCR_MODEL, OCR_TIMEOUT_MS, OCR_USD_PER_PAGE, type OcrPurpose, ocrText, ocrTry } from './statementOcr.ts';

export const READER_TEST_ACTION = 'statement_reader_test';
export const ARMS = {
   current: { label: 'Live reader (DeepSeek)', model: READER_MODEL },
   deepseek_single: { label: 'DeepSeek, one photo at a time', model: READER_MODEL },
   gemini_whole: { label: 'Gemini, whole photo', model: GEMINI_MODEL },
   gemini_live: { label: 'Gemini, as the forms would use it', model: GEMINI_MODEL },
   gemini_ultra: { label: 'Gemini, whole photo, sharpest setting', model: GEMINI_MODEL },
   gemini_bands: { label: 'Gemini, cut in strips', model: GEMINI_MODEL },
   gemini_bands_2x: { label: 'Gemini, cut in strips and enlarged', model: GEMINI_MODEL },
   gemini_lite_31: { label: 'Gemini 3.1 Flash-Lite (cheaper), whole photo', model: GEMINI_LITE_31 },
   gemini_lite_35: { label: 'Gemini 3.5 Flash-Lite (cheaper), whole photo', model: GEMINI_LITE_35 },
   deepseek_ocr: { label: 'DeepSeek text reader', model: OCR_MODEL },
   deepseek_ocr_layout: { label: 'DeepSeek text reader, keeping tables', model: OCR_MODEL }
} as const;
export type ArmId = keyof typeof ARMS;
export const isArm = (v: unknown): v is ArmId => typeof v === 'string' && Object.hasOwn(ARMS, v);

export const MAX_FILES = 6;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MIME_OK = new Set(['image/jpeg', 'image/png', 'image/webp']);

export type TestFile = { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> };
export type Prices = Record<string, { in: number; out: number }>;
// The migration's prices (20261121160000_ai_usage.sql), used when telegram_bot_settings.ai_prices can't be read.
export const DEFAULT_PRICES: Prices = {
   'gemini-3.8-flash': { in: 0.75, out: 3.75 },
   [GEMINI_LITE_31]: { in: 0.25, out: 1.5 },
   [GEMINI_LITE_35]: { in: 0.3, out: 2.5 },
   'deepseek-v4-pro': { in: 1.32, out: 3.96 },
   'deepseek-flash': { in: 0.3, out: 1.2 },
   default: { in: 1.0, out: 4.0 }
};
/** US dollars for these tokens at the price table's per-million rates. Pure. */
export const costUsd = (model: string, input: number, output: number, prices: Prices = DEFAULT_PRICES): number => {
   const p = prices[model] ?? prices.default ?? DEFAULT_PRICES.default;
   return Math.round(((input * p.in + output * p.out) / 1e6) * 1e6) / 1e6;
};

export type ReaderSettings = { payslipMonth: boolean; scan: boolean; definitions: boolean };

export type ArmStats = {
   wall_seconds: number;
   /** Picture work inside the Supabase function (ms of CPU). */
   image_ms: number;
   /** Strip arms only: "Vercel" or "Supabase (fallback: <reason>)" / "Supabase (chosen)"; null for other arms. */
   cut_on: string | null;
   /** Vercel's own picture ms and the whole Vercel round trip (0 when Vercel wasn't used). */
   vercel_ms: number;
   vercel_round_trip_ms: number;
   ai_calls: number;
   /** HTTP tries over all calls (more than ai_calls when a call was retried on 429 / 500 / 503). */
   tries: number;
   /** Each call's finish reason as the model gave it (null: no answer); empty for the DeepSeek arms. */
   finish_reasons: Array<string | null>;
   /** True when an answer was stopped by the length limit: its rows are missing, not scored. */
   cut_off: boolean;
   input_tokens: number;
   output_tokens: number;
   cost_usd: number;
   model: string;
   error: string | null;
};

export type ArmResult = {
   arm: ArmId;
   label: string;
   files: Array<{ name: string; mime: string; bytes: number; width: number | null; height: number | null }>;
   extracted: Extracted | null;
   rows: ReaderRow[];
   /** Text readers only: what each photo says, as read (null: that photo was not read). Null for the other arms. */
   text: Array<string | null> | null;
   printed: Printed | null;
   balance_signs: { rows: ReaderRow[]; flipped: number; checked: number; direction: string };
   reconcile: Reconcile;
   reconcile_after_signs: Reconcile;
   duplicates_dropped: number;
   stats: ArmStats;
};

// --- DeepSeek call counter ------------------------------------------------------------------------------------------
// The live reader (incomeDocs.deepseekJson) logs its tokens but doesn't return them. To show them without touching it,
// fetch is watched only while a test run is going: the first run to start wraps globalThis.fetch, the last one to
// finish puts the original back, so nothing stays patched in a warm worker. Inside a run (AsyncLocalStorage) each
// DeepSeek answer's usage is added up; any other call, and any call from another request meanwhile, passes straight
// through unchanged.
type Tally = { calls: number; input: number; output: number; pending: Promise<unknown>[] };
const tally = new AsyncLocalStorage<Tally>();
let running = 0;
let original: typeof fetch | null = null;
const watch = () => {
   if (running++ > 0) return;
   const inner = globalThis.fetch;
   original = inner;
   globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
      const run = tally.getStore();
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const counted = Boolean(run && url.startsWith('https://api.deepseek.com/'));
      // Counted when sent, so a call that never answers still shows.
      if (counted && run) run.calls++;
      const res = await inner(input, init);
      if (counted && run) {
         run.pending.push(
            res
               .clone()
               .json()
               .then((body) => {
                  const t = chatTokens(body);
                  run.input += t?.input ?? 0;
                  run.output += t?.output ?? 0;
               })
               .catch(() => undefined)
         );
      }
      return res;
   }) as typeof fetch;
};
const unwatch = () => {
   if (--running > 0 || !original) return;
   globalThis.fetch = original;
   original = null;
};
/**
 * Runs fn with DeepSeek calls counted; returns its result and the tally (usage bodies awaited). fetch is restored after.
 * `sink` gets the tally whether fn succeeds or throws, so a failed run still shows its calls and tokens.
 */
export const countingDeepseek = async <T>(
   fn: () => Promise<T>,
   sink?: (t: { calls: number; input: number; output: number }) => void
): Promise<{ value: T; calls: number; input: number; output: number }> => {
   const t: Tally = { calls: 0, input: 0, output: 0, pending: [] };
   watch();
   try {
      const value = await tally.run(t, fn);
      return { value, calls: t.calls, input: t.input, output: t.output };
   } finally {
      await Promise.all(t.pending);
      sink?.({ calls: t.calls, input: t.input, output: t.output });
      unwatch();
   }
};

// --- arms -----------------------------------------------------------------------------------------------------------
export type ArmDeps = {
   deepseekKey: string | null;
   geminiKey: () => Promise<string | null>;
   settings: ReaderSettings;
   prices: Prices;
   fetchImpl?: typeof fetch;
   /** Strip arms: where to cut the picture (default Vercel, falling back to here) and the Vercel key. */
   cutOn?: 'vercel' | 'supabase';
   stripsKey?: () => Promise<string | null>;
   /** Gemini call rules (statementCalls.ts); tests shorten them. budgetMs counts from the start of the arm. */
   budgetMs?: number;
   calls?: Omit<CallOptions, 'deadline'>;
};

/** The live reader's options for these settings: exactly what the Documents page passes (analyseIncomeDocument). Pure. */
export const liveReadOptions = (s: ReaderSettings) => ({
   note: s.payslipMonth ? PAYSLIP_LIST_NOTE : '',
   ...(s.scan ? { scan: true } : {}),
   ...(s.definitions ? { definitions: true } : {}),
   feature: READER_TEST_FEATURE
});

/** Where the strips were cut, for the stats line ("Vercel" or "Supabase (fallback: …)"), with each side's ms. */
export type CutStats = { cut_on: string; vercel_ms: number; vercel_round_trip_ms: number; supabase_ms: number };
/** One run's photos → one line. Pure. */
export const cutSummary = (cuts: StripsRun[], prefer: 'vercel' | 'supabase'): CutStats => {
   const fell = cuts.find((c) => c.fallback);
   const allVercel = cuts.every((c) => c.on === 'vercel');
   const someVercel = cuts.some((c) => c.on === 'vercel');
   return {
      cut_on: allVercel
         ? 'Vercel'
         : prefer === 'supabase'
           ? 'Supabase (chosen)'
           : `Supabase (fallback: ${fell?.fallback ?? 'unknown'})${someVercel ? ' for some photos, Vercel for the others' : ''}`,
      vercel_ms: cuts.reduce((s, c) => s + c.vercel_ms, 0),
      vercel_round_trip_ms: cuts.reduce((s, c) => s + c.vercel_round_trip_ms, 0),
      supabase_ms: cuts.reduce((s, c) => s + c.supabase_ms, 0)
   };
};

/**
 * What an arm has so far. Arms fill it in as they go (cut, calls, tokens, rows), so when one fails part way runArm still
 * reports where the picture was cut, the picture ms, the calls and tokens spent and any rows already read.
 */
type Read = {
   extracted: Extracted | null;
   rows: ReaderRow[];
   printed: Printed | null;
   dropped: number;
   calls: number;
   tries: number;
   finishes: Array<string | null>;
   cutOff: boolean;
   input: number;
   output: number;
   imageMs: number;
   cut: CutStats | null;
   text: Array<string | null> | null;
   /** Set by the arms that are billed per page instead of per token. */
   costUsd: number | null;
};
const emptyRead = (): Read => ({
   extracted: null,
   rows: [],
   printed: null,
   dropped: 0,
   calls: 0,
   tries: 0,
   finishes: [],
   cutOff: false,
   input: 0,
   output: 0,
   imageMs: 0,
   cut: null,
   text: null,
   costUsd: null
});

const deepseekArm = async (arm: 'current' | 'deepseek_single', files: TestFile[], deps: ArmDeps, p: Read): Promise<void> => {
   if (!deps.deepseekKey) throw new Error('DeepSeek key not set on the server');
   const key = deps.deepseekKey;
   const opts = liveReadOptions(deps.settings);
   // The tally lands in p even when the read fails ("model returned no usable json" after real calls).
   const counted = await countingDeepseek(
      async () => {
         if (arm === 'current') {
            const out = await readIncomeDoc(key, files, opts);
            if (!out.doc) throw new Error(out.read.problem ?? 'could not read it');
            return out.doc;
         }
         const reads = await Promise.all(files.map((f) => readIncomeDoc(key, [f], opts)));
         const docs = reads.map((r, i) => {
            if (!r.doc) throw new Error(`${files[i].name}: ${r.read.problem ?? 'could not read it'}`);
            // Each read is one photo: put its rows on that photo's page.
            return { ...r.doc, transactions: r.doc.transactions.map((t) => ({ ...t, page: i + 1 })) };
         });
         return mergeExtracted(docs);
      },
      (t) => Object.assign(p, { calls: t.calls, tries: t.calls, input: t.input, output: t.output })
   );
   const doc = counted.value;
   p.extracted = doc;
   p.rows = doc.transactions.map((t) => toReaderRow(t));
};

/** The request parts for one photo: whole, or as strips (each labelled), then the ask. Pure apart from the strip cutting. */
export const photoParts = async (
   file: TestFile,
   index: number,
   total: number,
   mode: 'whole' | 'bands' | 'bands_2x',
   resolution: Resolution,
   strips: Strip[] = []
): Promise<{ parts: GeminiPart[] }> => {
   if (mode === 'whole') {
      return {
         parts: [
            { text: `Photo ${index + 1} of ${total} (${file.name}):` },
            imagePart(file.mime, file.bytes, resolution),
            { text: `Read photo ${index + 1} of ${total} as one person's proof of income. Reply in json.` }
         ]
      };
   }
   const n = strips.length;
   const parts: GeminiPart[] = [
      {
         text: `Photo ${index + 1} of ${total} (${file.name}), cut into ${n} horizontal strips from top to bottom${mode === 'bands_2x' ? ', each enlarged 2×' : ''}. They are slices of ONE screenshot: the same pages and the same columns run through all of them (the column headers may be only in one strip). Neighbouring strips overlap a little, so a row can appear at the bottom of one strip and the top of the next: list it once. A row cut off at a strip's edge is whole in the next strip.`
      }
   ];
   for (const b of strips) {
      parts.push({ text: `Strip ${b.index + 1} of ${n}:` });
      parts.push(imagePart(b.mime, b.bytes, resolution));
   }
   parts.push({ text: `Read photo ${index + 1} of ${total} as one person's proof of income. Reply in json.` });
   return { parts };
};

type OcrArm = 'deepseek_ocr' | 'deepseek_ocr_layout';
type GeminiArm = Exclude<ArmId, 'current' | 'deepseek_single' | 'gemini_live' | OcrArm>;

const geminiArm = async (arm: GeminiArm, files: TestFile[], deps: ArmDeps, p: Read, deadline: number): Promise<void> => {
   const mode = arm === 'gemini_bands' ? 'bands' : arm === 'gemini_bands_2x' ? 'bands_2x' : 'whole';
   const resolution: Resolution = arm === 'gemini_ultra' ? 'ultra' : 'high';
   // The key first: with none, no picture is cut and no call is made.
   const key = await deps.geminiKey();
   if (!key) throw new Error('Gemini key not available on the server');
   // Strips: cut on Vercel (default) or here, one photo after another, then all Gemini calls go out together.
   const cuts: StripsRun[] = [];
   if (mode !== 'whole') {
      const scale = mode === 'bands_2x' ? 2 : 1;
      // Why this function can't cut them itself (2 s CPU), used only if Vercel isn't used.
      const localGuard = bandGuard(
         files.map((f) => {
            const info = imageInfo(f.bytes);
            return info && info.format !== 'webp' ? info : null;
         }),
         scale
      );
      const prefer = deps.cutOn ?? 'vercel';
      const stripsKey = prefer === 'vercel' ? await (deps.stripsKey?.() ?? Promise.resolve(null)).catch(() => null) : null;
      // Once Vercel has failed for one photo, cut the rest here at once (same reason) rather than wait on it again.
      let vercelDown: string | null = null;
      for (const f of files) {
         const run = await stripsFor(f.bytes, f.mime, scale, {
            prefer: vercelDown ? 'supabase' : prefer,
            key: stripsKey,
            fetchImpl: deps.fetchImpl,
            localGuard: vercelDown && localGuard ? `${vercelDown}; and here: ${localGuard}` : localGuard
         });
         if (vercelDown) run.fallback = vercelDown;
         else if (prefer === 'vercel' && run.on === 'supabase' && run.fallback && stripsKey) vercelDown = run.fallback;
         cuts.push(run);
         // Kept as it goes, so a later failure still reports where and how long the cutting took.
         p.cut = cutSummary(cuts, prefer);
         p.imageMs = cuts.reduce((s, c) => s + c.supabase_ms, 0);
      }
   }
   const built: Array<{ parts: GeminiPart[] }> = [];
   for (const [i, f] of files.entries()) built.push(await photoParts(f, i, files.length, mode, resolution, cuts[i]?.strips ?? []));
   const now = Date.now();
   const fetchImpl = deps.fetchImpl ?? fetch;
   const outcomes: CallOutcome[] = await Promise.all(
      built.map((b) =>
         callWithRetries(
            (signal) =>
               geminiTry(key, statementRequest(b.parts, resolution, now, ARM_MAX_OUTPUT_TOKENS), signal, fetchImpl, ARMS[arm].model),
            {
               ...deps.calls,
               deadline
            }
         )
      )
   );
   p.calls = outcomes.length;
   p.tries = outcomes.reduce((s, o) => s + o.tries, 0);
   p.finishes = outcomes.map((o) => o.finish);
   p.cutOff = outcomes.some((o) => o.cut_off);
   p.input = outcomes.reduce((s, o) => s + o.input, 0);
   p.output = outcomes.reduce((s, o) => s + o.output, 0);
   // The photos that were read, each on its own page; a photo that wasn't (cut off, out of time, refused) adds no rows.
   const docs: Extracted[] = [];
   const all: ReaderRow[] = [];
   outcomes.forEach((o, i) => {
      if (!o.raw) return;
      const doc = normalizeExtracted(o.raw);
      const rawRows = (Array.isArray(o.raw.transactions) ? o.raw.transactions : []) as Array<Record<string, unknown>>;
      // normalizeExtracted drops rows without a number amount; keep each row's raw object beside it.
      const kept = rawRows.filter((t) => normalizeExtracted({ transactions: [t] }).transactions.length === 1);
      doc.transactions = doc.transactions.map((t) => ({ ...t, page: i + 1 }));
      docs.push(doc);
      doc.transactions.forEach((t, j) => all.push(toReaderRow(t, kept[j])));
   });
   if (docs.length) {
      const { rows, dropped } = dedupeRows(all);
      const merged = mergeExtracted(docs);
      p.extracted = { ...merged, transactions: rows.map(toTransaction) };
      p.rows = rows;
      p.dropped = dropped;
      p.printed = mergePrinted(outcomes.filter((o) => o.raw).map((o) => printedOf(o.raw?.printed)));
   }
   const error = callsError(outcomes);
   if (error) throw new Error(error);
};

/** The live path itself with the photo reader on, whatever the switch says: what a borrower's photos would get. */
const liveGeminiArm = async (files: TestFile[], deps: ArmDeps, p: Read, budgetMs: number): Promise<void> => {
   const photoReader = makePhotoReader({
      key: deps.geminiKey,
      fetchImpl: deps.fetchImpl,
      budgetMs,
      calls: deps.calls,
      alert: () => Promise.resolve(),
      onUsage: (u) => {
         p.calls++;
         p.tries += u.tries;
         p.input += u.input;
         p.output += u.output;
      }
   });
   const out = await readIncomeDoc(deps.deepseekKey ?? '', files, { ...liveReadOptions(deps.settings), splitAccounts: true, photoReader });
   if (!out.doc) throw new Error(out.read.problem ?? 'could not read it');
   p.extracted = out.doc;
   p.rows = out.doc.transactions.map((t) => toReaderRow(t));
};

const ocrArm = async (arm: OcrArm, files: TestFile[], deps: ArmDeps, p: Read, deadline: number): Promise<void> => {
   if (!deps.deepseekKey) throw new Error('DeepSeek key not set on the server');
   const key = deps.deepseekKey;
   const purpose: OcrPurpose = arm === 'deepseek_ocr' ? 'text_recognition' : 'rich_layout_recognition';
   const fetchImpl = deps.fetchImpl ?? fetch;
   const outcomes: CallOutcome[] = await Promise.all(
      files.map((f) =>
         callWithRetries((signal) => ocrTry(key, f, purpose, signal, fetchImpl), { callTimeoutMs: OCR_TIMEOUT_MS, ...deps.calls, deadline })
      )
   );
   const read = outcomes.map((o) => (o.raw ? ocrText(o.raw) : null));
   p.calls = outcomes.length;
   p.tries = outcomes.reduce((s, o) => s + o.tries, 0);
   p.finishes = outcomes.map((o) => o.finish);
   p.cutOff = outcomes.some((o) => o.cut_off);
   p.input = outcomes.reduce((s, o) => s + o.input, 0);
   p.output = outcomes.reduce((s, o) => s + o.output, 0);
   p.text = read.map((r) => r?.text ?? null);
   p.costUsd = Math.round(read.reduce((s, r) => s + (r?.pages ?? 0), 0) * OCR_USD_PER_PAGE * 1e6) / 1e6;
   const error = callsError(outcomes);
   if (error) throw new Error(error);
};

/** One arm over these files: rows, the zero-cost checks and the stats. Never throws: a failure is stats.error. */
export const runArm = async (arm: ArmId, files: TestFile[], deps: ArmDeps): Promise<ArmResult> => {
   const t0 = Date.now();
   const deadline = t0 + (deps.budgetMs ?? ARM_BUDGET_MS);
   const read = emptyRead();
   let error: string | null = null;
   try {
      if (arm === 'current' || arm === 'deepseek_single') await deepseekArm(arm, files, deps, read);
      else if (arm === 'gemini_live') await liveGeminiArm(files, deps, read, Math.min(PHOTO_READER_BUDGET_MS, deps.budgetMs ?? ARM_BUDGET_MS));
      else if (arm === 'deepseek_ocr' || arm === 'deepseek_ocr_layout') await ocrArm(arm, files, deps, read, deadline);
      else await geminiArm(arm, files, deps, read, deadline);
   } catch (err) {
      error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
   }
   const model = ARMS[arm].model;
   const signs = balanceSigns(read.rows);
   const period = { period_start: read.extracted?.period_start ?? null, period_end: read.extracted?.period_end ?? null };
   const docBits = read.extracted ? { ...read.extracted, ...period } : period;
   return {
      arm,
      label: ARMS[arm].label,
      files: files.map((f) => {
         const info = imageInfo(f.bytes);
         return { name: f.name, mime: f.mime, bytes: f.bytes.length, width: info?.width ?? null, height: info?.height ?? null };
      }),
      extracted: read.extracted,
      rows: read.rows,
      text: read.text,
      printed: read.printed,
      balance_signs: { rows: signs.rows, flipped: signs.flipped, checked: signs.checked, direction: signs.direction },
      reconcile: reconcile(read.rows, read.printed, docBits),
      reconcile_after_signs: reconcile(signs.rows, read.printed, docBits),
      duplicates_dropped: read.dropped,
      stats: {
         wall_seconds: Math.round((Date.now() - t0) / 100) / 10,
         image_ms: read.imageMs,
         cut_on: read.cut?.cut_on ?? null,
         vercel_ms: read.cut?.vercel_ms ?? 0,
         vercel_round_trip_ms: read.cut?.vercel_round_trip_ms ?? 0,
         ai_calls: read.calls,
         tries: read.tries,
         finish_reasons: read.finishes,
         cut_off: read.cutOff,
         input_tokens: read.input,
         output_tokens: read.output,
         cost_usd: read.costUsd ?? costUsd(model, read.input, read.output, deps.prices),
         model,
         error
      }
   };
};

// --- the request ----------------------------------------------------------------------------------------------------
type Svc = {
   auth: { getUser: (jwt: string) => Promise<{ data: { user: { id: string; factors?: Factor[] } | null } | null; error: unknown }> };
   from: (table: string) => unknown;
   rpc: (fn: string, args?: unknown) => PromiseLike<{ data: unknown; error: unknown }>;
};
type Query = {
   select: (c: string) => Query;
   eq: (c: string, v: unknown) => Query;
   in: (c: string, v: unknown[]) => Query;
   maybeSingle: () => PromiseLike<{ data: unknown }>;
} & PromiseLike<{ data: unknown }>;

/**
 * admin-messenger's own caller check, copied exactly (X-Admin-Token = ADMIN_API_TOKEN, fail-closed; else an active
 * owner/admin/support session), checked again here so this action can never run for anyone else. Null = allowed.
 */
export const readerTestGate = async (
   req: Request,
   svc: Svc,
   adminTokenEnv: string | undefined
): Promise<{ status: number; error: string; code?: string } | null> => {
   const adminToken = (adminTokenEnv ?? '').trim();
   const presentedToken = (req.headers.get('X-Admin-Token') ?? '').trim();
   if (presentedToken) {
      if (!adminToken || presentedToken !== adminToken) return { status: 401, error: 'unauthorized' };
      return null;
   }
   const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
   if (!token) return { status: 401, error: 'Missing authorization token' };
   const { data: userData, error: userError } = await svc.auth.getUser(token);
   const callerId = userData?.user?.id;
   if (userError || !callerId) return { status: 401, error: 'Invalid session' };
   const { data: adminRow } = await (svc.from('admin_users') as Query)
      .select('user_id')
      .eq('user_id', callerId)
      .eq('active', true)
      .in('role', ['owner', 'admin', 'support'])
      .maybeSingle();
   if (!adminRow) return { status: 403, error: 'Forbidden: admin account required' };
   if (needsAuthenticatorCode(token, userData?.user?.factors)) return { status: 403, ...MFA_REQUIRED };
   return null;
};

/** The form's files, checked: 1–6 JPEG/PNG/WebP pictures of at most 5 MB each. Throws a plain message. */
export const formFiles = async (form: FormData): Promise<TestFile[]> => {
   const list = form.getAll('files').filter((v): v is File => typeof v === 'object' && v !== null && 'arrayBuffer' in v);
   if (!list.length) throw new Error('add 1 to 6 photos');
   if (list.length > MAX_FILES) throw new Error(`at most ${MAX_FILES} photos`);
   const out: TestFile[] = [];
   for (const f of list) {
      if (f.size > MAX_FILE_BYTES) throw new Error(`${f.name} is over 5 MB`);
      const mime = (f.type || '').toLowerCase();
      if (!MIME_OK.has(mime)) throw new Error(`${f.name}: JPEG, PNG or WebP only`);
      out.push({ name: (f.name || 'photo').slice(0, 80), mime, bytes: new Uint8Array(await f.arrayBuffer()) });
   }
   return out;
};

const settingOn = (v: unknown) =>
   String(v ?? '')
      .trim()
      .toLowerCase() === 'on';

/** The reader settings and the price table, read (never written) from telegram_bot_settings. */
export const loadReaderSettings = async (svc: Svc): Promise<{ settings: ReaderSettings; prices: Prices }> => {
   const { data } = await (svc.from('telegram_bot_settings') as Query)
      .select('key, value')
      .in('key', [INCOME_DEFINITIONS_KEY, DOCUMENT_SCANS_KEY, PAYSLIP_MONTH_SWITCH, 'ai_prices']);
   const rows = (Array.isArray(data) ? data : []) as Array<{ key?: unknown; value?: unknown }>;
   let prices = DEFAULT_PRICES;
   const raw = rows.find((r) => r.key === 'ai_prices')?.value;
   try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed === 'object') prices = { ...DEFAULT_PRICES, ...(parsed as Prices) };
   } catch {
      // keep the defaults
   }
   return {
      settings: {
         payslipMonth: settingOn(rows.find((r) => r.key === PAYSLIP_MONTH_SWITCH)?.value),
         scan: scansFromRows(rows),
         definitions: chatAndDefinitions(rows).definitions
      },
      prices
   };
};

/** The whole action: gate, files, one arm. Returns the status and the JSON body. */
export const statementReaderTest = async (
   req: Request,
   svc: Svc,
   env: { adminToken?: string; deepseekKey?: string } = {},
   opts: { fetchImpl?: typeof fetch } = {}
): Promise<{ status: number; body: Record<string, unknown> }> => {
   const denied = await readerTestGate(req, svc, env.adminToken);
   if (denied) {
      const { status, ...body } = denied;
      return { status, body };
   }
   let form: FormData;
   try {
      form = await req.formData();
   } catch {
      return { status: 400, body: { error: 'send the photos as a form' } };
   }
   if (form.get('action') !== READER_TEST_ACTION) return { status: 400, body: { error: 'unknown action' } };
   const arm = form.get('arm');
   if (!isArm(arm)) return { status: 400, body: { error: 'pick a reader' } };
   let files: TestFile[];
   try {
      files = await formFiles(form);
   } catch (err) {
      return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
   }
   const { settings, prices } = await loadReaderSettings(svc);
   const result = await runArm(arm, files, {
      deepseekKey: env.deepseekKey ?? null,
      geminiKey: async () => {
         const { data } = await svc.rpc('gemini_api_key');
         return typeof data === 'string' && data ? data : null;
      },
      settings,
      prices,
      fetchImpl: opts.fetchImpl,
      cutOn: form.get('cut_on') === 'supabase' ? 'supabase' : 'vercel',
      // Null until the migration (public.image_strips_secret) and the vault secret are set up: then strips are cut here.
      stripsKey: async () => {
         const { data, error } = await svc.rpc('image_strips_secret');
         return !error && typeof data === 'string' && data ? data : null;
      }
   });
   return { status: 200, body: result as unknown as Record<string, unknown> };
};
