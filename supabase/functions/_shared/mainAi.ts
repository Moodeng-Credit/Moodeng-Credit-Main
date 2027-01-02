// Which AI does the thinking (George 2026-12-22: "we are going to use gemini for everything, deepseek is wrong too often").
//
//   switch   telegram_bot_settings.main_ai = 'gemini'. Anything else, or no row = DeepSeek, exactly as before.
//   on       every call that went to DeepSeek's chat goes to Gemini. The callers do not change: chatFetch takes the
//            request they always wrote and gives the answer back in the shape they always read.
//   down     Gemini not answering = that call fails. DeepSeek is never asked instead: papers and sign-ups wait
//            (paperWait.ts, preScreenCatchUp.ts), the rest does what it did when DeepSeek was down.
//
// The extra checks by other AIs have their own switches and stay in the code: second_listener, messenger_second_look,
// gambling_backup_reader.
import { claudeInstead } from './claudeLine.ts';
import { alertGeminiFailure } from './geminiAlert.ts';
import { GEMINI_MODEL, geminiFetch, geminiIsOff } from './geminiModel.ts';

// The website's type check also reads this file and does not know Deno.
declare const Deno: { env: { get(name: string): string | undefined } };

export const MAIN_AI_KEY = 'main_ai';
export const DEEPSEEK_CHAT_URL = 'https://api.deepseek.com/chat/completions';
const TTL_MS = 60_000;

export type MainAi = { gemini: boolean; key: string | null };
export const mainAiIsGemini = (value: unknown): boolean => String(value ?? '').replace(/"/g, '').trim().toLowerCase() === 'gemini';

let cached: { at: number; ai: MainAi } | null = null;
/** Tests only. */
export const setMainAi = (ai: MainAi | null): void => {
   cached = ai ? { at: Infinity, ai } : null;
};

/** The switch and the Gemini key, remembered for a minute. Throws when it was never read: guessing could ask the wrong AI. */
export const mainAi = async (): Promise<MainAi> => {
   if (cached && Date.now() - cached.at < TTL_MS) return cached.ai;
   const url = Deno.env.get('SUPABASE_URL');
   const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
   if (!url || !service) return { gemini: false, key: null };
   const headers = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };
   const signal = AbortSignal.timeout(4_000);
   try {
      const res = await fetch(`${url}/rest/v1/telegram_bot_settings?key=eq.${MAIN_AI_KEY}&select=value`, { headers, signal });
      if (!res.ok) throw new Error(`setting ${res.status}`);
      const gemini = mainAiIsGemini(((await res.json()) as Array<{ value?: unknown }>)[0]?.value);
      let key: string | null = null;
      if (gemini) {
         const k = await fetch(`${url}/rest/v1/rpc/gemini_api_key`, { method: 'POST', headers, body: '{}', signal });
         if (!k.ok) throw new Error(`key ${k.status}`);
         const v = await k.json();
         key = typeof v === 'string' && v.trim() ? v.trim() : null;
      }
      cached = { at: Date.now(), ai: { gemini, key } };
      return cached.ai;
   } catch (err) {
      if (cached) return cached.ai;
      throw new Error(`main AI switch not read: ${err instanceof Error ? err.message : err}`);
   }
};

/** Is Gemini the only AI now? Never throws; not readable = yes, so nothing is handed to DeepSeek by accident. */
export const geminiOnly = async (): Promise<boolean> => {
   try {
      return (await mainAi()).gemini;
   } catch {
      return true;
   }
};

type ChatPart = { type: string; text?: string; image_url?: { url: string } };
type ChatRequest = {
   messages: Array<{ role: string; content: string | ChatPart[] }>;
   max_tokens?: number;
   temperature?: number;
   thinking?: { type?: string };
   response_format?: { type?: string };
};
type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

const partsOf = (content: string | ChatPart[]): GeminiPart[] =>
   (typeof content === 'string' ? [{ type: 'text', text: content }] : content).flatMap((p): GeminiPart[] => {
      if (p.type === 'text') return p.text ? [{ text: p.text }] : [];
      const m = p.image_url?.url.match(/^data:([^;,]+);base64,/);
      if (!m) throw new Error('a picture that is not a data url cannot be sent to Gemini');
      return [{ inlineData: { mimeType: m[1], data: p.image_url!.url.slice(m[0].length) } }];
   });

/** Thinking counts as output at Gemini, so the answer keeps the room the caller gave it. */
const THINKING_ROOM = { low: 3_000, medium: 10_000 };
const MAX_OUTPUT = 65_536;

/** A DeepSeek chat request → the same question for Gemini. Pure. */
export const toGemini = (r: ChatRequest) => {
   const json = r.response_format?.type === 'json_object';
   const level = r.thinking?.type === 'enabled' ? 'medium' : 'low';
   const contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> = [];
   for (const m of r.messages) {
      if (m.role === 'system') continue;
      const role = m.role === 'assistant' ? 'model' : 'user';
      const parts = partsOf(m.content);
      const last = contents[contents.length - 1];
      if (last?.role === role) last.parts.push(...parts);
      else contents.push({ role, parts });
   }
   // A chat cut to its last turns can start with our own answer; Gemini wants the person first.
   if (contents[0]?.role === 'model') contents.unshift({ role: 'user', parts: [{ text: '(earlier messages left out)' }] });
   const system = r.messages.filter((m) => m.role === 'system').flatMap((m) => partsOf(m.content));
   const pictures = contents.some((c) => c.parts.some((p) => 'inlineData' in p));
   return {
      ...(system.length ? { systemInstruction: { parts: system } } : {}),
      contents,
      generationConfig: {
         ...(json ? { responseMimeType: 'application/json' } : {}),
         temperature: r.temperature ?? (json ? 0.2 : 1),
         maxOutputTokens: Math.min(MAX_OUTPUT, (r.max_tokens ?? 4_000) + THINKING_ROOM[level]),
         thinkingConfig: { thinkingLevel: level },
         ...(pictures ? { mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {})
      }
   };
};

type GeminiAnswer = {
   modelVersion?: string;
   candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
   usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};
/** Gemini's answer in the shape of a DeepSeek chat answer. Pure. */
export const fromGemini = (a: GeminiAnswer) => {
   const c = a.candidates?.[0];
   const u = a.usageMetadata ?? {};
   return {
      // Claude's batch signs its own answers (claudeLine.ts).
      model: a.modelVersion?.startsWith('claude') ? a.modelVersion : GEMINI_MODEL,
      choices: [
         {
            finish_reason: c?.finishReason === 'MAX_TOKENS' ? 'length' : c?.finishReason === 'STOP' ? 'stop' : (c?.finishReason ?? 'no_answer').toLowerCase(),
            message: {
               role: 'assistant',
               content: (c?.content?.parts ?? [])
                  .filter((p) => !p.thought && typeof p.text === 'string')
                  .map((p) => p.text)
                  .join('')
            }
         }
      ],
      usage: { prompt_tokens: u.promptTokenCount ?? 0, completion_tokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) }
   };
};

const AI_HEADER = 'x-answered-by';
const answer = (body: string, status: number) => new Response(body, { status, headers: { 'Content-Type': 'application/json', [AI_HEADER]: 'gemini' } });
/** Who gave this answer, for error texts (paperWait.isOutage knows both names). */
export const aiName = (res: Response): string => (res.headers?.get?.(AI_HEADER) === 'gemini' ? 'Gemini' : 'DeepSeek');
/** The model that really answered, for what we save. `usual` = the name the caller asked DeepSeek for. Pure. */
export const modelUsed = (body: unknown, usual: string): string => {
   const m = (body as { model?: unknown } | null)?.model;
   return typeof m === 'string' && (m.startsWith('gemini') || m.startsWith('claude')) ? m : usual;
};

/** Only a person can fix these; "busy" and 429 pass by themselves. */
const NEEDS_A_PERSON = [401, 402, 403];

/**
 * The one door for every chat question. `init` is the DeepSeek request; the answer has DeepSeek's shape either way.
 * `line` = the caller's feature, given only by calls Claude may answer when it is the paper reader (claudeLine.ts).
 */
export const chatFetch = async (
   init: { method: 'POST'; headers: Record<string, string>; body: string; signal?: AbortSignal },
   fetchImpl: typeof fetch = fetch,
   line?: string
): Promise<Response> => {
   let ai: MainAi;
   try {
      ai = await mainAi();
   } catch (err) {
      return answer(JSON.stringify({ error: String(err) }), 503);
   }
   if (!ai.gemini) return fetchImpl(DEEPSEEK_CHAT_URL, init);
   const body = JSON.stringify(toGemini(JSON.parse(init.body)));
   // Before the key: Claude's answer needs no Gemini.
   const claude = line ? await claudeInstead(line, body, undefined, geminiIsOff(ai.key)) : null;
   if (!claude && !ai.key) return answer('{"error":"no Gemini key"}', 401);
   const res = claude ?? (await geminiFetch(ai.key as string, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: init.signal, body }, GEMINI_MODEL, fetchImpl));
   if (!res.ok) {
      if (NEEDS_A_PERSON.includes(res.status)) await alertGeminiFailure('text and papers', res.status);
      return answer(await res.text().catch(() => ''), res.status);
   }
   return answer(JSON.stringify(fromGemini(await res.json())), 200);
};

/** Before a queue uses up tries: does Gemini answer at all? DeepSeek as main AI = not asked, true. Never throws. */
export const mainAiAnswers = async (): Promise<boolean> => {
   try {
      if (!(await mainAi()).gemini) return true;
      const res = await chatFetch({
         method: 'POST',
         headers: {},
         signal: AbortSignal.timeout(15_000),
         body: JSON.stringify({ messages: [{ role: 'user', content: 'Say ok' }], max_tokens: 20 })
      });
      await res.body?.cancel();
      return res.ok;
   } catch {
      return false;
   }
};
