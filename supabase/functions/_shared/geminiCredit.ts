import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { GEMINI_MODEL } from './geminiModel.ts';
import { sendTelegramMessage } from './telegram.ts';

// Gemini is prepaid and has no balance to ask for. When the credit ran out (2026-12-07 to 12-15) every video, photo and
// proof-link read and the nightly Fund reviews failed for a week, and the only trace was a function log.
//
// Every hour one tiny question (a few tokens). Only the "credit is gone" answer (HTTP 402) counts: "overloaded", a
// timeout or a wrong answer says nothing about the credit and changes nothing. One post when it runs out, one a day
// while it stays empty, one when it works again. State: telegram_bot_settings.gemini_credit_state.

export const GEMINI_CREDIT_KEY = 'gemini_credit_state';
const CHECK_EVERY_MS = 55 * 60_000;
const REMIND_EVERY_MS = 24 * 3_600_000;

export type CreditState = { state: 'ok' | 'empty'; checked_at: string; since?: string; told_at?: string };
export type CreditAnswer = 'ok' | 'empty' | 'unknown';

/** Gemini's answer → is the credit gone? Pure. */
export const creditAnswer = (status: number, body: string): CreditAnswer => {
   if (status === 402 || /credits? (is|are) (depleted|exhausted)|out of credits?/i.test(body)) return 'empty';
   return status >= 200 && status < 300 ? 'ok' : 'unknown';
};

export const parseCreditState = (raw: string | null | undefined): CreditState | null => {
   try {
      const s = JSON.parse(raw ?? '') as CreditState;
      return s && (s.state === 'ok' || s.state === 'empty') ? s : null;
   } catch {
      return null;
   }
};

export const EMPTY_TEXT = [
   '📵 Gemini credit has run out.',
   'The AI can’t read new videos, photos or proof links, and the notes in the Fund popup stay old.',
   '',
   'Top up: https://aistudio.google.com/projects'
].join('\n');
export const BACK_TEXT = ['✅ Gemini works again.', 'Fund popup notes catch up tonight, from 02:00 Bangkok time. Papers sent while it was off may need a look by hand.'].join('\n');

/** What to save and what to post. Pure. */
export const creditStep = (before: CreditState | null, answer: CreditAnswer, now: Date): { next: CreditState; post: string | null } => {
   const at = now.toISOString();
   // Nothing learned: keep what we knew, look again next hour.
   if (answer === 'unknown') return { next: { ...(before ?? { state: 'ok' }), checked_at: at }, post: null };
   if (answer === 'ok') return { next: { state: 'ok', checked_at: at }, post: before?.state === 'empty' ? BACK_TEXT : null };
   const told = before?.state === 'empty' && before.told_at ? Date.parse(before.told_at) : NaN;
   const tell = !(now.getTime() - told < REMIND_EVERY_MS);
   return {
      next: { state: 'empty', checked_at: at, since: (before?.state === 'empty' && before.since) || at, told_at: tell ? at : before?.told_at },
      post: tell ? EMPTY_TEXT : null
   };
};

const askTiny = async (key: string): Promise<CreditAnswer> => {
   try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
         signal: AbortSignal.timeout(20_000),
         body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Say ok' }] }],
            generationConfig: { maxOutputTokens: 16, thinkingConfig: { thinkingLevel: 'low' } }
         })
      });
      const body = res.ok ? '' : await res.text().catch(() => '');
      const answer = creditAnswer(res.status, body);
      // So a refused question (our mistake) is told apart from an overloaded Gemini in the function log.
      if (answer === 'unknown') console.warn(`gemini credit: no answer, ${res.status} ${body.replace(/\s+/g, ' ').slice(0, 200)}`);
      return answer;
   } catch (err) {
      console.warn('gemini credit: no answer', err instanceof Error ? err.message : err);
      return 'unknown';
   }
};

/** Called every 15 minutes (loan-weekly-digest unsent_requests); asks at most once an hour. dry = no save, no post. Never throws. */
export const checkGeminiCredit = async (
   svc: SupabaseClient,
   opts: { dry?: boolean; now?: Date; ask?: (key: string) => Promise<CreditAnswer>; send?: (chatId: string, text: string) => Promise<unknown> } = {}
): Promise<{ answer: CreditAnswer | 'not_yet' | 'no_key' | 'failed'; posted: boolean }> => {
   try {
      const now = opts.now ?? new Date();
      const { data, error: unread } = await svc.from('telegram_bot_settings').select('key, value').in('key', [GEMINI_CREDIT_KEY, 'kyc_alert_chat_id']);
      // Without what we knew, a "works again" post would be lost.
      if (unread) throw new Error(unread.message);
      const setting = (k: string) => ((data ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === k)?.value ?? '';
      const before = parseCreditState(setting(GEMINI_CREDIT_KEY));
      if (!opts.dry && before && now.getTime() - Date.parse(before.checked_at) < CHECK_EVERY_MS) return { answer: 'not_yet', posted: false };
      const { data: key } = await svc.rpc('gemini_api_key');
      if (typeof key !== 'string' || !key) return { answer: 'no_key', posted: false };
      const answer = await (opts.ask ?? askTiny)(key);
      const { next, post } = creditStep(before, answer, now);
      if (opts.dry) return { answer, posted: false };
      const chatId = setting('kyc_alert_chat_id').trim();
      const save = (state: CreditState) =>
         svc.from('telegram_bot_settings').upsert({ key: GEMINI_CREDIT_KEY, value: JSON.stringify(state) }, { onConflict: 'key' });
      // Saved before posting: a save that fails must not mean the same post every 15 minutes.
      const { error } = await save(next);
      if (error) {
         console.error('gemini credit: not saved', error.message);
         return { answer, posted: false };
      }
      let posted = false;
      if (post && chatId) {
         try {
            await (opts.send ?? sendTelegramMessage)(chatId, post);
            posted = true;
         } catch (err) {
            // Not posted: put the old state back, so the next hour tries again.
            console.error('gemini credit: post failed', err instanceof Error ? err.message : err);
            await save({ ...(before ?? { state: 'ok' }), checked_at: next.checked_at });
         }
      }
      return { answer, posted };
   } catch (err) {
      console.error('gemini credit check failed', err instanceof Error ? err.message : err);
      return { answer: 'failed', posted: false };
   }
};
