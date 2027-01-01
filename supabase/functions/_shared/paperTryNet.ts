// What may leave the house while a paper is tried (paperTry.ts). The paper flow posts to Telegram and Discord, writes to people and calls
// our own functions with plain fetch, deep inside many files. So this file stands in front of fetch: inside a try (AsyncLocalStorage)
// only the AIs are asked, and the settings are read; a Telegram or Discord post is kept as words; everything else is refused.
// Any call outside a try goes straight through, untouched.
//
// It is put there once, when kyc-cross-check starts, and never taken away: work that a try left behind is still inside it.
import { AsyncLocalStorage } from 'node:async_hooks';

import type { LineStore } from './claudeLine.ts';
import { DEEPSEEK_CHAT_URL } from './mainAi.ts';
import { OCR_URL } from './statementOcr.ts';

export type Said = { to: 'team' | 'person'; by: 'telegram' | 'discord'; text: string; buttons?: string[]; files?: number };
export type Try = {
   said: Said[];
   /** Calls that were refused: where to, never with a key or a token in it. */
   refused: string[];
   ai: number;
   /** Calls under way. */
   busy: number;
   touched: number;
   /** The questions for Claude's batch only: no AI is asked, whoever wants one. How many were held back. */
   heldBack?: number;
   /** Claude's line for this try: a list in memory (paperTry.ts). Absent = the line is not asked. */
   line?: LineStore;
   /** Tests only: the AIs and the settings. */
   net?: typeof fetch;
};
/** The chat of the stand-in person, and the team's, while a paper is tried. No real chat has them. */
export const PERSON_CHAT = 'paper-try-person';
export const TEAM_CHAT = 'paper-try-team';

const inside = new AsyncLocalStorage<Try>();
const real = globalThis.fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Where the shared callers go (geminiModel.ts geminiFetch, mainAi.ts chatFetch, statementOcr.ts). This file asks no AI itself: which one is
 * asked is theirs to decide, by the same switches as on live (Gemini, while main_ai says so), and their calls are let through.
 */
const AI: Array<(u: URL) => boolean> = [
   (u) => u.hostname === 'generativelanguage.googleapis.com' && /:generateContent$/.test(u.pathname),
   (u) => u.hostname === 'aiplatform.googleapis.com' && /:generateContent$/.test(u.pathname),
   (u) => u.href === DEEPSEEK_CHAT_URL || u.href === OCR_URL
];
const isAi = (u: URL, method: string) => u.protocol === 'https:' && method === 'POST' && AI.some((is) => is(u));
/** The settings, and the Gemini key: read, never written. The readers keep both for a minute, so they must be the real ones. */
const isSetting = (u: URL, method: string, ours: string | undefined) => {
   if (!ours || u.origin !== new URL(ours).origin) return false;
   return (method === 'GET' && u.pathname === '/rest/v1/telegram_bot_settings') || (method === 'POST' && u.pathname === '/rest/v1/rpc/gemini_api_key');
};

type Body = Record<string, unknown>;
const bodyOf = (body: unknown): Body => {
   try {
      return typeof body === 'string' ? (JSON.parse(body) as Body) : {};
   } catch {
      return {};
   }
};
const buttonsOf = (markup: unknown): string[] =>
   ((markup as { inline_keyboard?: Array<Array<{ text?: string }>> } | undefined)?.inline_keyboard ?? []).flat().flatMap((b) => (b?.text ? [b.text] : []));

const answer = async (t: Try, input: Request | URL | string, init?: RequestInit): Promise<Response> => {
   const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
   const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
   if (isAi(u, method)) {
      if (t.heldBack !== undefined) {
         t.heldBack++;
         return json({ error: 'paper_try: no AI is asked, only the questions are wanted' }, 503);
      }
      t.ai++;
      return await (t.net ?? real)(input, init);
   }
   if (isSetting(u, method, Deno.env.get('SUPABASE_URL'))) return await (t.net ?? real)(input, init);
   const telegram = Deno.env.get('TELEGRAM_API_URL');
   if (u.hostname === 'api.telegram.org' || (telegram && u.href === new URL(telegram).href)) {
      const form = init?.body instanceof FormData ? init.body : null;
      const b = form ? {} : bodyOf(init?.body);
      const chat = String(form ? form.get('chat_id') : (b.chat_id ?? ''));
      const to = chat === PERSON_CHAT ? 'person' : 'team';
      if (form) t.said.push({ to, by: 'telegram', text: '(the files)', files: [...form.values()].filter((v) => v instanceof Blob).length });
      else if (typeof b.text === 'string') t.said.push({ to, by: 'telegram', text: b.text, ...(buttonsOf(b.reply_markup).length ? { buttons: buttonsOf(b.reply_markup) } : {}) });
      return json({ ok: true, result: { message_id: t.said.length } });
   }
   if (u.hostname === 'discord.com' || u.hostname === 'discordapp.com') {
      const b = bodyOf(init?.body);
      const embeds = (Array.isArray(b.embeds) ? b.embeds : []) as Array<{ title?: string; description?: string; fields?: Array<{ name?: string; value?: string }> }>;
      const text = [b.content, ...embeds.flatMap((e) => [e.title, e.description, ...(e.fields ?? []).map((f) => `${f.name}: ${f.value}`)])].filter(Boolean).join('\n');
      if (text) t.said.push({ to: 'team', by: 'discord', text });
      return json({ id: String(t.said.length) });
   }
   // Not a word of the address after the path: it can hold a key.
   t.refused.push(`${method} ${u.hostname}${u.origin === (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '') ? u.pathname : ''}`);
   // An error on purpose: a made-up "yes" could be kept by the file that asked (a token, a mode) and used for a real person later.
   return json({ error: 'paper_try: nothing leaves this door' }, 503);
};

const guarded: typeof fetch = async (input, init) => {
   const t = inside.getStore();
   if (!t) return await real(input as Request, init);
   t.busy++;
   t.touched = Date.now();
   try {
      return await answer(t, input as Request | URL | string, init);
   } finally {
      t.busy--;
      t.touched = Date.now();
   }
};
globalThis.fetch = guarded;
// For the "our AI is down" posts (geminiAlert.ts, deepseekAlert.ts): they post once in hours, and a try must not use that one up.
(globalThis as { paperTryOn?: () => boolean }).paperTryOn = () => inside.getStore() !== undefined;

// Claude's line inside a try (claudeLine.ts tryStore).
(globalThis as { paperTryLine?: () => LineStore | null }).paperTryLine = () => inside.getStore()?.line ?? null;

/**
 * Every request of the function starts outside of any try, whatever ran before it. Needed: the first time a module is loaded with
 * import() inside a try, Deno keeps that try as the place new work starts in, and one locked PDF was enough for EVERY later request of
 * the same worker to be taken for part of the try (its posts kept, its calls refused). paperTry.ts loads those modules before
 * (warm); this is what makes it safe when one is forgotten.
 */
export const apart = <T>(fn: () => T): T => inside.run(undefined as unknown as Try, fn);

/** Runs `fn` with nothing leaving. Throws before `fn` starts when the guard does not stand. */
export const nothingLeaves = async <T>(t: Try, fn: () => Promise<T>): Promise<T> =>
   await inside.run(t, async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
      // Asked through the real door: whatever stands in front of fetch now has to end at the guard.
      const probe = await globalThis.fetch('https://example.invalid/paper-try').catch(() => null);
      if (inside.getStore() !== t || probe?.status !== 503 || !t.refused.some((r) => r.includes('example.invalid'))) throw new Error('the guard in front of fetch does not stand: nothing was tried');
      t.refused = t.refused.filter((r) => !r.includes('example.invalid'));
      return await fn();
   });
