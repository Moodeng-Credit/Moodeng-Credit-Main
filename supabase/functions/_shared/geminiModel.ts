import { claudeInstead } from './claudeLine.ts';

// The Gemini model every pre-screening call uses (its own file so geminiPreScreen.ts and prescreenV2.ts
// can both import it without importing each other in a circle).
export const GEMINI_MODEL = 'gemini-3.8-flash';
// Smaller, cheaper Gemini models, for the Test lab's photo reader only: nothing live reads with them.
export const GEMINI_LITE_31 = 'gemini-3.1-flash-lite';
export const GEMINI_LITE_35 = 'gemini-3.5-flash-lite';

// Two ways to the same Gemini, paid from two balances: AI Studio (prepaid, stops at $0) and Google Cloud's Vertex
// (billed to the Google Cloud account). Switch: telegram_bot_settings.gemini_via = 'vertex'; anything else = AI Studio.
// With it on, public.gemini_api_key() hands out "vertex <vertex key> <AI Studio key>", so the callers just pass `key` on.
const STUDIO_API = 'https://generativelanguage.googleapis.com/v1beta/models';
const VERTEX_API = 'https://aiplatform.googleapis.com/v1beta1/publishers/google/models';

/** What public.gemini_api_key() gave → the two keys. Pure. */
export const geminiKeys = (key: string): { vertex: string | null; studio: string | null } => {
   const [mark, vertex, studio] = key.trim().split(/\s+/);
   return mark === 'vertex' && vertex ? { vertex, studio: studio || null } : { vertex: null, studio: key };
};

/**
 * telegram_bot_settings.gemini_via = 'off' (George 2027-01-02): public.gemini_api_key() gives a key Google refuses, for free. Today that is
 * "switched-off"; "vertex switched-off" is what it gave first. Pure.
 */
export const geminiIsOff = (key: string | null | undefined): boolean => /^(?:vertex\s+)?switched-off$/.test((key ?? '').trim());

/** The AI Studio key, for its Files API (big videos): Vertex has no such upload. */
export const geminiStudioKey = (key: string): string => {
   const { studio } = geminiKeys(key);
   if (!studio) throw new Error('no AI Studio key for the upload');
   return studio;
};

// Vertex refuses us (key, billing, model, quota): AI Studio may still answer. Not 400 (our question is wrong there too)
// and not 5xx or a timeout (the callers have their own waits, and a second try is billed again).
const VERTEX_REFUSED = [401, 402, 403, 404, 429];

/**
 * One generateContent call, through Vertex when the switch is on. `init` without the key; the answer is the same either way.
 * `line` = the caller's feature, given only by calls Claude may answer when it is the paper reader (claudeLine.ts).
 */
export const geminiFetch = async (
   key: string,
   init: { method: 'POST'; headers: Record<string, string>; body: string; signal?: AbortSignal },
   model: string = GEMINI_MODEL,
   fetchImpl: typeof fetch = fetch,
   line?: string
): Promise<Response> => {
   if (line) {
      const claude = await claudeInstead(line, init.body, undefined, geminiIsOff(key));
      if (claude) return claude;
   }
   const ask = (base: string, k: string) =>
      fetchImpl(`${base}/${model}:generateContent`, { ...init, headers: { ...init.headers, 'x-goog-api-key': k } });
   const { vertex, studio } = geminiKeys(key);
   // A video uploaded to AI Studio can only be opened by AI Studio.
   if (!vertex || (studio && init.body.includes('"fileUri":'))) return ask(STUDIO_API, studio ?? key);
   const res = await ask(VERTEX_API, vertex);
   if (!studio || !VERTEX_REFUSED.includes(res.status)) return res;
   console.warn(`gemini: vertex ${res.status}, asking AI Studio: ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`);
   return ask(STUDIO_API, studio);
};
