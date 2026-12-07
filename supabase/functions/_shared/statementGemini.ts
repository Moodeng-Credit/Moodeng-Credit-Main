// TEST ONLY (Admin → Test lab → "Statement photo reader", statementPhotoRead.ts): one Gemini read of statement
// photos, for comparing readers. The prompt is the live reader's own (incomeDocs readerSystem: SYSTEM with its example
// shape) plus STATEMENT_NOTE below; nothing live sends this prompt or calls this file.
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

const API = 'https://generativelanguage.googleapis.com';
export const READER_TEST_FEATURE = 'reader_test';
// About 65 rows per screenshot with their printed text is ~8k tokens, plus thinking; the live DeepSeek reader allows 16k.
export const STATEMENT_MAX_OUTPUT_TOKENS = 20_000;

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

/** The generateContent body. "high" = the global media resolution; "ultra" = only the per-part one. Pure. */
export const statementRequest = (parts: GeminiPart[], resolution: Resolution, now = Date.now()) => ({
   systemInstruction: { parts: [{ text: withToday(statementSystem(), now) }] },
   contents: [{ role: 'user', parts }],
   generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.2,
      maxOutputTokens: STATEMENT_MAX_OUTPUT_TOKENS,
      thinkingConfig: { thinkingLevel: 'low' },
      ...(resolution === 'high' ? { mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {})
   }
});

export type GeminiRead = { raw: Record<string, unknown>; input: number; output: number };

/** One call. Throws Gemini's own error text (status + body) or "answer too long"; logs usage as reader_test. */
export const callStatementGemini = async (
   key: string,
   body: ReturnType<typeof statementRequest>,
   opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<GeminiRead> => {
   const res = await (opts.fetchImpl ?? fetch)(`${API}/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      body: JSON.stringify(body)
   });
   if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 400)}`);
   const json = (await res.json()) as {
      candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      promptFeedback?: { blockReason?: string };
   };
   const tokens = geminiTokens(json);
   logAiUsage(READER_TEST_FEATURE, GEMINI_MODEL, tokens);
   const candidate = json.candidates?.[0];
   if (!candidate)
      throw new Error(`gemini gave no answer${json.promptFeedback?.blockReason ? ` (${json.promptFeedback.blockReason})` : ''}`);
   if (candidate.finishReason === 'MAX_TOKENS')
      throw new Error(`gemini answer too long (stopped at ${STATEMENT_MAX_OUTPUT_TOKENS} tokens)`);
   const text = (candidate.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
   let raw: unknown;
   try {
      raw = JSON.parse(text || '{}');
   } catch {
      throw new Error(`gemini answer is not json (${candidate.finishReason ?? 'no reason'})`);
   }
   return {
      raw: raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {},
      input: tokens?.input ?? 0,
      output: tokens?.output ?? 0
   };
};
