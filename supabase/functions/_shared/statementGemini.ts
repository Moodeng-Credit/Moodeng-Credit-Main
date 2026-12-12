// TEST ONLY (Admin → Test lab → "Statement photo reader", statementPhotoRead.ts): one Gemini read of statement
// photos, for comparing readers. The prompt is the live reader's own (incomeDocs readerSystem: SYSTEM with its example
// shape) plus STATEMENT_NOTE below. Since 2026-12-12 the live photo reader (statementPhotoLive.ts, behind a switch that
// is off by default) sends the same prompt through geminiTry here.
//
// Media resolution (https://ai.google.dev/gemini-api/docs/generate-content/media-resolution, v1beta):
//   whole / strips   generationConfig.mediaResolution = "MEDIA_RESOLUTION_HIGH" (the global setting, as prescreenV2.ts
//                    sends MEDIA_RESOLUTION_LOW)
//   sharpest         per picture part: { inlineData, mediaResolution: { level: "MEDIA_RESOLUTION_ULTRA_HIGH" } } and no
//                    global setting (ultra high is per part only; Google calls per-part "experimental", Gemini 3+)
// If Gemini refuses either, its error text is returned as the arm's error; there is no fallback.
import { withToday } from './aiToday.ts';
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { GEMINI_MODEL } from './geminiModel.ts';
import { readerSystem } from './incomeDocs.ts';
import type { TryResult } from './statementCalls.ts';

const API = 'https://generativelanguage.googleapis.com';
export const READER_TEST_FEATURE = 'reader_test';
// About 65 rows per screenshot with their printed text is ~8k tokens, plus thinking; the live DeepSeek reader allows 16k.
export const STATEMENT_MAX_OUTPUT_TOKENS = 20_000;
// What the Test lab arms ask for: gemini-3.8-flash's own output limit, 65,536 (https://aistudio.google.com/docs/models/gemini-3.8-flash).
// Thinking tokens count against it too. The per-call timeout (statementCalls.ts) stops a call long before it gets there.
export const ARM_MAX_OUTPUT_TOKENS = 65_536;

export const STATEMENT_NOTE = `

STATEMENT PHOTOS: these pictures show a transaction history, often a phone screenshot of a PDF with two or three small pages on one screen. Read EVERY row, top to bottom, on every page you can see; never skip a page and never stop part way. For each row: the sign comes from the column the amount sits under (Debit = money out = negative, Credit = money in = positive), never from the description; balance is the printed running balance copied exactly; add "reference" (the reference number as printed, digits only) and "time" (the clock time exactly as printed, e.g. "06:53 PM", or null when no time is printed: never make one up). Also add a top-level "printed": {"total_debit": number or null, "total_credit": number or null, "ending_balance": number or null} with the totals exactly as printed on the paper (Total Debit, Total Credit, Ending Balance), each null when you can't see it.`;

/** The whole system prompt for a test read (before withToday). Pure. */
export const statementSystem = (): string => readerSystem(STATEMENT_NOTE);

export type Resolution = 'high' | 'ultra';
export type GeminiPart =
   | { text: string }
   | { inlineData: { mimeType: string; data: string }; mediaResolution?: { level: 'MEDIA_RESOLUTION_ULTRA_HIGH' } };

const toBase64 = (bytes: Uint8Array) => {
   let s = '';
   for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
   return btoa(s);
};

/** One picture as a request part; "ultra" puts the per-part ultra-high setting on it. Pure. */
export const imagePart = (mime: string, bytes: Uint8Array, resolution: Resolution): GeminiPart => ({
   inlineData: { mimeType: mime, data: toBase64(bytes) },
   ...(resolution === 'ultra' ? { mediaResolution: { level: 'MEDIA_RESOLUTION_ULTRA_HIGH' as const } } : {})
});

/**
 * The generateContent body. "high" = the global media resolution; "ultra" = only the per-part one. The Test lab arms
 * pass ARM_MAX_OUTPUT_TOKENS (a whole photo needed about 12,000 output tokens in the first test). Pure.
 */
export const statementRequest = (
   parts: GeminiPart[],
   resolution: Resolution,
   now = Date.now(),
   maxOutputTokens = STATEMENT_MAX_OUTPUT_TOKENS
) => ({
   systemInstruction: { parts: [{ text: withToday(statementSystem(), now) }] },
   contents: [{ role: 'user', parts }],
   generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.2,
      maxOutputTokens,
      thinkingConfig: { thinkingLevel: 'low' },
      ...(resolution === 'high' ? { mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {})
   }
});

export type GeminiRead = { raw: Record<string, unknown>; input: number; output: number };

/**
 * One try, never thrown on a model answer: an HTTP error, no answer, a cut-off answer (finishReason MAX_TOKENS: rows
 * not parsed) or non-json comes back as `error` with the status, the finish reason and any billed tokens. Logs usage
 * as `feature` (reader_test unless the live photo reader, statementPhotoLive.ts, says otherwise). Throws only when fetch itself does (timeout, network).
 */
export const geminiTry = async (
   key: string,
   body: ReturnType<typeof statementRequest>,
   signal: AbortSignal,
   fetchImpl: typeof fetch = fetch,
   feature: string = READER_TEST_FEATURE
): Promise<TryResult> => {
   const res = await fetchImpl(`${API}/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal,
      body: JSON.stringify(body)
   });
   const fail = { status: res.status, raw: null, input: 0, output: 0, finish: null, cutOff: false };
   if (!res.ok) return { ...fail, error: `gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 400)}` };
   const json = (await res.json()) as {
      candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      promptFeedback?: { blockReason?: string };
   };
   const tokens = geminiTokens(json);
   logAiUsage(feature, GEMINI_MODEL, tokens);
   const billed = { ...fail, input: tokens?.input ?? 0, output: tokens?.output ?? 0 };
   const candidate = json.candidates?.[0];
   if (!candidate)
      return {
         ...billed,
         error: `gemini gave no answer${json.promptFeedback?.blockReason ? ` (${json.promptFeedback.blockReason})` : ''}`
      };
   const finish = candidate.finishReason ?? null;
   if (finish === 'MAX_TOKENS')
      return {
         ...billed,
         finish,
         cutOff: true,
         error: `gemini answer too long (stopped at ${body.generationConfig.maxOutputTokens} tokens)`
      };
   const text = (candidate.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
   let raw: unknown;
   try {
      raw = JSON.parse(text || '{}');
   } catch {
      return { ...billed, finish, error: `gemini answer is not json (${finish ?? 'no reason'})` };
   }
   return { ...billed, finish, raw: raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}, error: null };
};

/** One call. Throws Gemini's own error text (status + body) or "answer too long"; logs usage as reader_test. */
export const callStatementGemini = async (
   key: string,
   body: ReturnType<typeof statementRequest>,
   opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<GeminiRead> => {
   const r = await geminiTry(key, body, AbortSignal.timeout(opts.timeoutMs ?? 120_000), opts.fetchImpl);
   if (r.error || !r.raw) throw new Error(r.error ?? 'gemini gave no answer');
   return { raw: r.raw, input: r.input, output: r.output };
};
