import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { askBackupTiny, backupKey, backupUnusable } from './backupReader.ts';
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { GEMINI_MODEL, geminiFetch, geminiIsOff } from './geminiModel.ts';
import { sendTelegramMessage } from './telegram.ts';

// Gemini is prepaid and has no balance to ask for. When the credit ran out (2026-12-07 to 12-15) every video, photo and
// proof-link read and the nightly Fund reviews failed for a week, and the only trace was a function log.
//
// Every hour one tiny question (a few tokens). Only the "credit is gone" answer (HTTP 402) counts: "overloaded", a
// timeout or a wrong answer says nothing about the credit and changes nothing. One post when it runs out, one a day
// while it stays empty, one when it works again. State: telegram_bot_settings.gemini_credit_state.
//
// The backup AI for proof links (backupReader.ts) is watched the same way, every six hours: nobody would notice it is
// dead until the day it is needed. State: backup_credit_state.

export const GEMINI_CREDIT_KEY = 'gemini_credit_state';
const CHECK_EVERY_MS = 55 * 60_000;
const BACKUP_EVERY_MS = 6 * 3_600_000 - 5 * 60_000;
export const BACKUP_CREDIT_KEY = 'backup_credit_state';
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

export const BACKUP_EMPTY_TEXT = [
   '📵 The backup AI (Claude) doesn’t work. Most likely its credit has run out, a spending limit was reached, or its key was removed.',
   'Papers are still read by Gemini. If Gemini stops too, proof links go unread.',
   '',
   'Check: https://platform.claude.com/settings/billing'
].join('\n');
export const BACKUP_BACK_TEXT = '✅ The backup AI (Claude) works again.';

/** Claude's answer to the small test question → can it be used? 400 too: the question itself is right. Pure. */
export const backupAnswer = (status: number, body: string): CreditAnswer =>
   status === 400 || backupUnusable(status, body) ? 'empty' : status >= 200 && status < 300 ? 'ok' : 'unknown';

/** What to save and what to post. Pure. */
export const creditStep = (before: CreditState | null, answer: CreditAnswer, now: Date, texts = { empty: EMPTY_TEXT, back: BACK_TEXT }): { next: CreditState; post: string | null } => {
   const at = now.toISOString();
   // Nothing learned: keep what we knew, look again next hour.
   if (answer === 'unknown') return { next: { ...(before ?? { state: 'ok' }), checked_at: at }, post: null };
   if (answer === 'ok') return { next: { state: 'ok', checked_at: at }, post: before?.state === 'empty' ? texts.back : null };
   const told = before?.state === 'empty' && before.told_at ? Date.parse(before.told_at) : NaN;
   const tell = !(now.getTime() - told < REMIND_EVERY_MS);
   return {
      next: { state: 'empty', checked_at: at, since: (before?.state === 'empty' && before.since) || at, told_at: tell ? at : before?.told_at },
      post: tell ? texts.empty : null
   };
};

const askTiny = async (key: string): Promise<CreditAnswer> => {
   try {
      const res = await geminiFetch(key, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         signal: AbortSignal.timeout(20_000),
         body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Say ok' }] }],
            generationConfig: { maxOutputTokens: 16, thinkingConfig: { thinkingLevel: 'low' } }
         })
      });
      const body = res.ok ? '' : await res.text().catch(() => '');
      // The hourly "Say ok" is paid for too.
      if (res.ok) logAiUsage('credit_ping', GEMINI_MODEL, geminiTokens(await res.json().catch(() => null)));
      const answer = creditAnswer(res.status, body);
      // So a refused question (our mistake) is told apart from an overloaded Gemini in the function log.
      if (answer === 'unknown') console.warn(`gemini credit: no answer, ${res.status} ${body.replace(/\s+/g, ' ').slice(0, 200)}`);
      return answer;
   } catch (err) {
      console.warn('gemini credit: no answer', err instanceof Error ? err.message : err);
      return 'unknown';
   }
};

type CheckOpts = { dry?: boolean; now?: Date; ask?: (key: string) => Promise<CreditAnswer>; send?: (chatId: string, text: string) => Promise<unknown> };
type CheckResult = { answer: CreditAnswer | 'not_yet' | 'no_key' | 'off' | 'failed'; posted: boolean };
type Watched = {
   name: string;
   stateKey: string;
   everyMs: number;
   texts: { empty: string; back: string };
   key: (svc: SupabaseClient) => Promise<string | null>;
   ask: (key: string) => Promise<CreditAnswer>;
};

const GEMINI: Watched = {
   name: 'gemini',
   stateKey: GEMINI_CREDIT_KEY,
   everyMs: CHECK_EVERY_MS,
   texts: { empty: EMPTY_TEXT, back: BACK_TEXT },
   key: async (svc) => {
      const { data } = await svc.rpc('gemini_api_key');
      return typeof data === 'string' && data ? data : null;
   },
   ask: askTiny
};
const BACKUP: Watched = {
   name: 'backup',
   stateKey: BACKUP_CREDIT_KEY,
   everyMs: BACKUP_EVERY_MS,
   texts: { empty: BACKUP_EMPTY_TEXT, back: BACKUP_BACK_TEXT },
   key: backupKey,
   ask: async (key) => {
      const { status, body } = await askBackupTiny(key);
      const answer = backupAnswer(status, body);
      if (answer === 'unknown') console.warn(`backup credit: no answer, ${status} ${body.slice(0, 200)}`);
      return answer;
   }
};

/** Called every 15 minutes (loan-weekly-digest unsent_requests); asks at most once an hour. dry = no save, no post. Never throws. */
export const checkGeminiCredit = (svc: SupabaseClient, opts: CheckOpts = {}) => checkCredit(svc, GEMINI, opts);
/** The same for the backup AI, at most every six hours. No key = nothing to watch. */
export const checkBackupCredit = (svc: SupabaseClient, opts: CheckOpts = {}) => checkCredit(svc, BACKUP, opts);

const checkCredit = async (svc: SupabaseClient, ai: Watched, opts: CheckOpts): Promise<CheckResult> => {
   try {
      const now = opts.now ?? new Date();
      const { data, error: unread } = await svc.from('telegram_bot_settings').select('key, value').in('key', [ai.stateKey, 'kyc_alert_chat_id']);
      // Without what we knew, a "works again" post would be lost.
      if (unread) throw new Error(unread.message);
      const setting = (k: string) => ((data ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === k)?.value ?? '';
      const before = parseCreditState(setting(ai.stateKey));
      if (!opts.dry && before && now.getTime() - Date.parse(before.checked_at) < ai.everyMs) return { answer: 'not_yet', posted: false };
      const key = await ai.key(svc);
      if (!key) return { answer: 'no_key', posted: false };
      // Switched off on purpose: no "has run out" and no "works again", and what we knew before stays.
      if (geminiIsOff(key)) return { answer: 'off', posted: false };
      const answer = await (opts.ask ?? ai.ask)(key);
      const { next, post } = creditStep(before, answer, now, ai.texts);
      if (opts.dry) return { answer, posted: false };
      const chatId = setting('kyc_alert_chat_id').trim();
      const save = (state: CreditState) =>
         svc.from('telegram_bot_settings').upsert({ key: ai.stateKey, value: JSON.stringify(state) }, { onConflict: 'key' });
      // Saved before posting: a save that fails must not mean the same post every 15 minutes.
      const { error } = await save(next);
      if (error) {
         console.error(`${ai.name} credit: not saved`, error.message);
         return { answer, posted: false };
      }
      let posted = false;
      if (post && chatId) {
         try {
            await (opts.send ?? sendTelegramMessage)(chatId, post);
            posted = true;
         } catch (err) {
            // Not posted: put the old state back, so the next hour tries again.
            console.error(`${ai.name} credit: post failed`, err instanceof Error ? err.message : err);
            await save({ ...(before ?? { state: 'ok' }), checked_at: next.checked_at });
         }
      }
      return { answer, posted };
   } catch (err) {
      console.error(`${ai.name} credit check failed`, err instanceof Error ? err.message : err);
      return { answer: 'failed', posted: false };
   }
};
