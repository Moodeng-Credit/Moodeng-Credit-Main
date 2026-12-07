// TEST ONLY (Admin → Test lab → "Statement photo reader", statementPhotoRead.ts): one Xiaomi MiMo read of statement
// photos, for comparing readers. Same prompt as the Gemini arms (statementGemini.statementSystem: the live reader's
// SYSTEM with its example shape + the statement note) and the same photo/strip parts, turned into OpenAI-style content.
// Nothing live calls this file.
//
// From MiMo's own docs (read 2026-12-07):
//   endpoint     POST https://api.xiaomimimo.com/v1/chat/completions, header "Authorization: Bearer <key>" (or api-key)
//                https://mimo.mi.com/docs/en-US/api/chat/openai-api-post.md
//   image        user content part {"type":"image_url","image_url":{"url":"data:{MIME_TYPE};base64,<data>"}}, the
//                data-URI prefix required; JPEG/PNG/GIF/WebP/BMP, ≤ 50 MB each; mimo-v2.6-pro and mimo-v2.6-flash both
//                take images. https://mimo.mi.com/docs/en-US/quick-start/usage-guide/multimodal-understanding/image-understanding.md
//   json         response_format {"type":"json_object"} (no json_schema mode; the prompt sets the shape)
//                https://mimo.mi.com/docs/en-US/quick-start/usage-guide/text-generation/structured-output.md
//   thinking     top-level "thinking": {"type": "enabled" | "disabled"}; DEFAULT IS ENABLED for the v2.6 models, so the
//                plain arms send "disabled". With thinking on, temperature/top_p are ignored (forced 1.0 / 0.95).
//                https://mimo.mi.com/docs/en-US/quick-start/usage-guide/text-generation/deep-thinking.md
//   max output   max_completion_tokens, range [1, 131072], counts reasoning tokens too
//   finish       stop | length | tool_calls | content_filter | repetition_truncation; length and repetition_truncation
//                are reported as cut off (never parsed into rows)
//   usage        prompt_tokens, completion_tokens (includes completion_tokens_details.reasoning_tokens),
//                prompt_tokens_details.cached_tokens — chatTokens reads prompt/completion, as for DeepSeek
//   errors       400 format, 401 key, 402 no balance, 403 region/risk, 404 model can't take images, 421 content filter,
//                429 too many requests, 500 server, 503 overloaded (https://mimo.mi.com/docs/en-US/api/guidance/error-codes.md).
//                The error BODY shape isn't documented: its text is passed through as is.
import { withToday } from './aiToday.ts';
import { chatTokens, logAiUsage } from './aiUsage.ts';
import type { TryResult } from './statementCalls.ts';
import { type GeminiPart, READER_TEST_FEATURE, statementSystem } from './statementGemini.ts';

export const MIMO_URL = 'https://api.xiaomimimo.com/v1/chat/completions';
export const MIMO_PRO = 'mimo-v2.6-pro';
export const MIMO_FLASH = 'mimo-v2.6-flash';
/** Half MiMo's 131,072 ceiling: far above the ~12,000 a whole photo needs, and the call timeout comes first anyway. */
export const MIMO_MAX_COMPLETION_TOKENS = 65_536;
export const NO_MIMO_KEY = 'No MiMo key yet (vault secret MIMO_API_KEY)';

export type MimoContent = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

/** The ONE place the picture shape is built: a base64 data URL in an image_url part (the docs' Base64 input). Pure. */
export const mimoImage = (mime: string, base64: string): MimoContent => ({
   type: 'image_url',
   image_url: { url: `data:${mime};base64,${base64}` }
});

/** The Gemini arms' parts (labels, pictures, the ask) as OpenAI-style content, in the same order. Pure. */
export const mimoContent = (parts: GeminiPart[]): MimoContent[] =>
   parts.map((p) => ('text' in p ? { type: 'text' as const, text: p.text } : mimoImage(p.inlineData.mimeType, p.inlineData.data)));

/** The chat-completions body. Thinking off also sends the Gemini arms' temperature 0.2 (ignored when thinking is on). Pure. */
export const mimoRequest = (model: string, parts: GeminiPart[], thinking: boolean, now = Date.now()) => ({
   model,
   messages: [
      { role: 'system' as const, content: withToday(statementSystem(), now) },
      { role: 'user' as const, content: mimoContent(parts) }
   ],
   max_completion_tokens: MIMO_MAX_COMPLETION_TOKENS,
   response_format: { type: 'json_object' as const },
   thinking: { type: thinking ? ('enabled' as const) : ('disabled' as const) },
   ...(thinking ? {} : { temperature: 0.2 }),
   stream: false
});
export type MimoRequest = ReturnType<typeof mimoRequest>;

const STATUS_WORDS: Record<number, string> = {
   401: 'key refused',
   402: 'no balance left',
   403: 'refused for this region or key',
   404: 'this model or endpoint does not take pictures',
   421: 'blocked by the content filter',
   429: 'too many requests',
   500: 'server error',
   503: 'server busy'
};
const CUT_OFF = new Set(['length', 'repetition_truncation']);

/** A json object out of the answer text (tolerates a ```json fence). Null when it isn't one. Pure. */
export const parseJsonObject = (text: string): Record<string, unknown> | null => {
   const t = text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
   try {
      const v = JSON.parse(t || '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
   } catch {
      return null;
   }
};

/**
 * One try, never thrown on a model answer (HTTP error, no answer, cut off, not json come back as `error`, with the status,
 * finish reason and billed tokens). Logs usage as reader_test under the request's model. Throws only when fetch does.
 */
export const mimoTry = async (key: string, body: MimoRequest, signal: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<TryResult> => {
   const res = await fetchImpl(MIMO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal,
      body: JSON.stringify(body)
   });
   const fail = { status: res.status, raw: null, input: 0, output: 0, finish: null, cutOff: false };
   if (!res.ok) {
      const words = STATUS_WORDS[res.status];
      return { ...fail, error: `mimo ${res.status}${words ? ` (${words})` : ''}: ${(await res.text().catch(() => '')).slice(0, 400)}` };
   }
   const json = (await res.json().catch(() => null)) as {
      choices?: Array<{ finish_reason?: string | null; message?: { content?: string | null } }>;
   } | null;
   const tokens = chatTokens(json);
   logAiUsage(READER_TEST_FEATURE, body.model, tokens);
   const billed = { ...fail, input: tokens?.input ?? 0, output: tokens?.output ?? 0 };
   const choice = json?.choices?.[0];
   if (!choice) return { ...billed, error: 'mimo gave no answer' };
   const finish = choice.finish_reason ?? null;
   if (finish && CUT_OFF.has(finish))
      return {
         ...billed,
         finish,
         cutOff: true,
         error: `mimo answer cut off (${finish}${finish === 'length' ? `, at ${body.max_completion_tokens} tokens` : ''})`
      };
   if (finish === 'content_filter') return { ...billed, finish, error: 'mimo answer blocked by the content filter' };
   const raw = parseJsonObject(String(choice.message?.content ?? ''));
   if (!raw) return { ...billed, finish, error: `mimo answer is not json (${finish ?? 'no reason'})` };
   return { ...billed, finish, raw, error: null };
};
