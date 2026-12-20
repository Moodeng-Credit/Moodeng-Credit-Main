// Reminders people can answer (George 2026-12-20: "people are ghosting us"). A reminder only offered "pay now", so
// someone who couldn't pay went silent. Now they can say "I need more days" or "Call me" (the Repay page, the
// dashboard, and taps under the Messenger reminder), the team hears it at once, night-shift people get their
// reminders in the evening, and 3 days of silence puts a late loan on the morning "📞 Call today" list.
// Switch telegram_bot_settings.reminder_answers = off | test | on (missing = off); the WhatsApp log has its own,
// whatsapp_reply_log. SQL: migration 20261220130000_reminder_answers.sql. Nothing here moves a due date
// (a borrower moves it in the app: _shared/dueMove.ts, migration 20261220210000).
import { adminUserUrl, linkRows, OPEN_IN_ADMIN_TEXT, rememberAdminCard, stampCard } from './adminCards.ts';
import {
   chatReply,
   MOVE_IN_APP_REPLY,
   readSettingCached,
   REMINDER_ANSWERS_KEY,
   type ReminderAnswer,
   reminderAnswersMode,
   type ReminderAnswersMode,
   tapAnswer
} from './reminderAnswerWords.ts';
import { callTelegramApi, type TelegramInlineKeyboard } from './telegram.ts';
import { callNumberWrong } from './callQueue.ts';

export * from './reminderAnswerWords.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** Reads the switch (cached a minute). Any failure = off, so reminders go out exactly as before. */
export const readReminderAnswersMode = async (svc: Svc): Promise<ReminderAnswersMode> =>
   reminderAnswersMode(await readSettingCached(svc, REMINDER_ANSWERS_KEY));

// ── What the team reads ────────────────────────────────────────────────────────────────────────────────────────────

export type ReminderAnswerFacts = {
   id: string;
   user_id: string;
   loan_id: string;
   answer: ReminderAnswer;
   days: number | null;
   reason: string | null;
   source: 'app' | 'messenger' | 'whatsapp';
   name: string;
   owed: number | string;
   due_on: string | null;
   today: string;
   awake: string | null;
   phone: string | null;
   repaid_before: number;
   /** "Move my due date" is on for them: the card is remembered so a later move of their own can stamp it. */
   move_on?: boolean;
};

export const REASON_WORDS: Record<string, string> = {
   pay_late: 'pay is late',
   emergency: 'emergency',
   lost_job: 'lost their job',
   other: 'something else'
};

const DAY_MS = 86_400_000;
/** Whole days from `today` to `due` (both 'YYYY-MM-DD'): negative = late. Pure. */
export const daysBetween = (today: string, due: string): number => Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);

const dayLabel = (iso: string) =>
   new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const usd = (v: number | string) => `$${(Number(v) || 0).toFixed(2)}`;

/**
 * The team card, facts first, no AI text:
 *   🙋 Ana R. needs 5 more days · pay is late
 *   $60.00 · due Tue 22 Dec · in 2 days
 *   Repaid before: 1 loan · asked in the app
 * Pure.
 */
export const reminderAnswerCard = (f: ReminderAnswerFacts): { text: string; keyboard: TelegramInlineKeyboard } => {
   const ask =
      f.answer === 'more_days'
         ? `🙋 ${f.name} needs ${f.days ? `${f.days} more days` : "more days (didn't say how many)"}${f.reason ? ` · ${REASON_WORDS[f.reason] ?? f.reason}` : ''}`
         : f.answer === 'call'
           ? `📞 ${f.name} wants a call${f.awake === 'night' ? ' · night shift' : ''}${f.phone ? ` · ${f.phone}` : ' · no number on file'}`
           : `👍 ${f.name} will pay on time`;
   const toGo = f.due_on ? daysBetween(f.today, f.due_on) : null;
   const when = toGo == null ? '' : toGo < 0 ? ` · ${-toGo} day${toGo === -1 ? '' : 's'} late` : toGo === 0 ? ' · due today' : ` · in ${toGo} day${toGo === 1 ? '' : 's'}`;
   const due = f.due_on ? ` · due ${dayLabel(f.due_on)}${when}` : '';
   const where = f.source === 'app' ? 'asked in the app' : f.source === 'messenger' ? 'tapped in Messenger' : 'tapped in WhatsApp';
   const text = [
      ask,
      `${usd(f.owed)}${due}`,
      `Repaid before: ${f.repaid_before} loan${f.repaid_before === 1 ? '' : 's'} · ${where}`,
      f.answer === 'more_days' ? 'The due date has not moved.' : null
   ]
      .filter(Boolean)
      .join('\n');
   return {
      text,
      keyboard: [[{ text: '✅ Done', callback_data: `ra:${f.id}` }], [{ text: OPEN_IN_ADMIN_TEXT, url: adminUserUrl(f.user_id) }]]
   };
};

/** Posts the card for one new answer to kyc_alert_chat_id (loan-request-telegram-notification, action 'reminder_answer'). */
export const postReminderAnswerCard = async (
   svc: Svc,
   answerId: string,
   send: (chatId: string, text: string, keyboard: TelegramInlineKeyboard) => Promise<unknown>,
   dryRun = false
): Promise<{ ok: boolean; skipped?: string; text?: string }> => {
   if (!/^[0-9a-f-]{36}$/i.test(answerId)) return { ok: false, skipped: 'bad id' };
   const { data, error } = await svc.rpc('reminder_answer_card', { p_id: answerId });
   if (error) throw new Error(`reminder_answer_card: ${error.message}`);
   const facts = data as ReminderAnswerFacts | null;
   if (!facts) return { ok: false, skipped: 'no such answer' };
   if (facts.answer === 'will_pay') return { ok: true, skipped: 'will_pay gets no card' };
   const card = reminderAnswerCard(facts);
   if (dryRun) return { ok: true, text: card.text };
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   const chatId = (setting as { value?: string } | null)?.value?.trim();
   if (!chatId) return { ok: false, skipped: 'kyc_alert_chat_id is not set' };
   const sent = await send(chatId, card.text, card.keyboard);
   // Remembered without "The due date has not moved.": it is only stamped once the borrower has moved it.
   if (facts.move_on && facts.answer === 'more_days') {
      const text = card.text.replace(/\nThe due date has not moved\.$/, '');
      await rememberAdminCard(svc, { kind: 'reminder_answer', refId: facts.id, text, keyboard: card.keyboard }, sent);
   }
   return { ok: true };
};

type TgUser = { username?: string; first_name?: string; last_name?: string };
type DoneQuery = {
   id: string;
   data?: string;
   from?: TgUser;
   message?: { chat: { id: number | string }; message_id: number; text?: string; reply_markup?: { inline_keyboard?: TelegramInlineKeyboard } };
};

/** "ra:<answer id>" → the id. Pure. */
export const parseDoneCallback = (data: string | undefined): string | null => {
   const m = /^ra:([0-9a-f-]{36})$/i.exec(data ?? '');
   return m ? m[1] : null;
};

/**
 * The team answered an "I need more days" card (✅ Done): it can no longer be stamped "moved the due date themselves",
 * so its saved place (admin_message_refs, kind 'reminder_answer', kept only while "Move my due date" is on) goes.
 * Never throws.
 */
export const forgetReminderAnswerCard = async (svc: Svc, id: string): Promise<void> => {
   try {
      const { error } = await svc.from('admin_message_refs').delete().eq('kind', 'reminder_answer').eq('ref_id', id);
      if (error) console.error('reminder answer card ref not removed', error.message);
   } catch (err) {
      console.error('reminder answer card ref not removed', err instanceof Error ? err.message : err);
   }
};

/** ✅ Done under a card (telegram-webhook). Admin chats only. Returns false when the tap is not ours. */
export const handleReminderAnswerDone = async (svc: Svc, query: DoneQuery, adminChatIds: string[]): Promise<boolean> => {
   const id = parseDoneCallback(query.data);
   if (!id) return false;
   const answer = (text: string) => callTelegramApi('answerCallbackQuery', { callback_query_id: query.id, text }).catch(() => undefined);
   const msg = query.message;
   if (!msg || !adminChatIds.includes(String(msg.chat.id))) {
      await answer('Not allowed here.');
      return true;
   }
   const by = query.from?.username ? `@${query.from.username}` : [query.from?.first_name, query.from?.last_name].filter(Boolean).join(' ') || 'the team';
   const { data, error } = await svc.rpc('reminder_answer_done', { p_id: id, p_by: by });
   if (error) {
      console.error('reminder answer done failed', error.message);
      await answer('⚠️ Could not save. Try again.');
      return true;
   }
   await Promise.all([
      forgetReminderAnswerCard(svc, id),
      answer(data === true ? '✅ Done' : 'Already done.'),
      stampCard(msg.chat.id, msg.message_id, msg.text ?? '', linkRows(msg.reply_markup?.inline_keyboard), {
         header: '✅ DONE — the borrower got their answer',
         by,
         verb: data === true ? 'Done by' : 'Tapped by'
      })
   ]);
   return true;
};

/** A tap after 3 answers today: nothing new was saved. */
export const TAP_LIMIT_REPLY = 'We got your earlier message. Need us now? moodeng.app/repay';

// ── Taps in the chat ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A tap under the Messenger reminder, from sendpulse-events. Records the answer (answer_reminder_from_chat; the team
 * card comes from the database trigger) and replies with one line. False = not a reminder tap, or the switch is off
 * for them, or no loan of theirs is due within 3 days or late: the message goes on to the other handlers as before.
 */
export const handleReminderAnswerTap = async (
   svc: Svc,
   userId: string,
   text: string | null,
   reply: (line: string) => Promise<unknown>,
   source: 'messenger' | 'whatsapp' = 'messenger'
): Promise<boolean> => {
   const answer = tapAnswer(text);
   if (!answer) return false;
   // Switch off (or unreadable): not ours, and no RPC at all; the message goes on to the other handlers as before.
   if ((await readReminderAnswersMode(svc)) === 'off') return false;
   try {
      const { data, error } = await svc.rpc('answer_reminder_from_chat', { p_user: userId, p_answer: answer, p_source: source });
      if (error) throw new Error(error.message);
      const r = (data ?? {}) as { status?: string; due_on?: string | null; late_days?: number; can_move?: boolean };
      // saved / already = there is an open answer, so the usual line is true. limit = 3 today already: nothing was
      // saved and no card went to the team, so say so and point to the page. Anything else (off, no loan in the
      // window): not ours, no reply.
      if (r.status === 'limit') {
         await reply(TAP_LIMIT_REPLY);
         console.log(`[reminderAnswers] ${source} tap ${answer} → limit`);
         return true;
      }
      if (r.status !== 'saved' && r.status !== 'already') return false;
      // "Call me" from someone whose number a caller marked wrong: we write, we don't call (switch call_queue).
      const numberWrong = answer === 'call' && (await callNumberWrong(svc, userId));
      // "I need more days" on a loan they can move themselves (switch move_due_date): the app, where they pick the day.
      const line = answer === 'more_days' && r.can_move === true ? MOVE_IN_APP_REPLY : chatReply(answer, r.due_on ?? null, Number(r.late_days) || 0, numberWrong);
      await reply(line);
      console.log(`[reminderAnswers] ${source} tap ${answer} → ${r.status}`);
      return true;
   } catch (err) {
      console.error('[reminderAnswers] tap failed', err instanceof Error ? err.message : err);
      return false;
   }
};

// ── The morning call list ──────────────────────────────────────────────────────────────────────────────────────────

export type CallTodayRow = {
   loan_id: string;
   user_id: string;
   name: string;
   owed: number | string;
   days_late: number;
   phone: string | null;
   night: boolean;
   /** False when WhatsApp replies could not be seen for this loan's whole silence (whatsapp_reply_log off or newer). */
   whatsapp_checked?: boolean;
};

/**
 * "📞 Call today — 2 late, no reply on Messenger, WhatsApp, email or chat for 3+ days" then one line each:
 *   • Ben · $30.00 · 5 days late · +639170000055 · night shift
 * When WhatsApp replies were not visible for any of them, the header says so: it never claims a line it could not check.
 * Null when nobody is on it. Pure.
 */
export const callTodayText = (rows: CallTodayRow[]): string | null => {
   if (!rows.length) return null;
   const lines = rows.map(
      (r) =>
         `• ${r.name} · ${usd(r.owed)} · ${r.days_late} day${r.days_late === 1 ? '' : 's'} late · ${r.phone ?? 'no number'}${r.night ? ' · night shift' : ''}`
   );
   const allWhatsApp = rows.every((r) => r.whatsapp_checked === true);
   const head = allWhatsApp
      ? `📞 Call today — ${rows.length} late, no reply on Messenger, WhatsApp, email or chat for 3+ days`
      : `📞 Call today — ${rows.length} late, no reply on Messenger, email or chat for 3+ days (WhatsApp replies not checked)`;
   return `${head}\n${lines.join('\n')}`;
};

/** The list for the morning post (service role). Switch off = no RPC, no section. Any failure = no section. */
export const loadCallToday = async (svc: Svc): Promise<CallTodayRow[]> => {
   if ((await readReminderAnswersMode(svc)) === 'off') return [];
   try {
      const { data, error } = await svc.rpc('call_today_list');
      if (error) {
         console.error('call_today_list failed', error.message);
         return [];
      }
      return ((data ?? []) as CallTodayRow[]).slice(0, 40);
   } catch (err) {
      console.error('call_today_list threw', err instanceof Error ? err.message : err);
      return [];
   }
};
