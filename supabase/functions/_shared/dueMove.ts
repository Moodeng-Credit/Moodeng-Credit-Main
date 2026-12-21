// "Move my due date" (switch telegram_bot_settings.move_due_date, migration 20261220210000_move_due_date.sql): a
// borrower moved their own due date in the app, before it was late. The team hears it in one line, in the same chat as
// the "Can't pay on time?" cards (kyc_alert_chat_id). It is news, not a request: no button to press.
// The chat reply for an "I need more days" tap also lives here: when the loan can be moved, the chat sends them to
// the app to pick the day. A date is never moved from a chat tap.
import { adminUserUrl, OPEN_IN_ADMIN_TEXT, stampDecisionCards } from './adminCards.ts';
import { REASON_WORDS } from './reminderAnswers.ts';
import type { TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** What due_move_card(uuid) returns. Dates are 'YYYY-MM-DD'. */
export type DueMoveFacts = {
   id: string;
   user_id: string;
   loan_id: string;
   name: string;
   from: string;
   to: string;
   days: number;
   reason: string | null;
   move_no: number;
   max_moves: number;
   credit_line: boolean;
   /** A credit-line loan's due date on chain (the date it was funded with). Null for a person lender. */
   chain_due_on: string | null;
   /** They also moved the due date of their previous loan themselves. Information only. */
   moved_last_loan?: boolean;
   /** Their "I need more days" requests this move closed: those team cards are stamped "moved it themselves". */
   closed_answers?: string[] | null;
};

/** The header on an earlier "needs more days" card once the borrower moved the date themselves. */
export const MOVED_THEMSELVES_HEADER = '📅 MOVED — the borrower moved the due date themselves';
export const MOVED_THEMSELVES_STAMP = { header: MOVED_THEMSELVES_HEADER, verb: 'Moved by', by: 'the borrower' };

/** 'Mon 22' when both days are in the same month, else 'Mon 22 Dec'. Pure. */
const short = (iso: string, withMonth: boolean) =>
   new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      ...(withMonth ? { month: 'short' } : {})
   });

/**
 * One line for the team (+ one for a credit-line loan):
 *   📅 Ana R. moved the due date: Mon 22 → Sat 27 Dec (+5) · pay is late · move 1 of 2 · also moved the last loan
 *   Credit line still counts from Mon 22 Dec.
 * Pure.
 */
export const dueMovedLine = (f: DueMoveFacts): string => {
   const sameMonth = f.from.slice(0, 7) === f.to.slice(0, 7);
   const reason = f.reason ? ` · ${REASON_WORDS[f.reason] ?? f.reason}` : '';
   const of = f.max_moves > 0 ? ` of ${Math.max(f.max_moves, f.move_no)}` : '';
   const last = f.moved_last_loan ? ' · also moved the last loan' : '';
   const lines = [`📅 ${f.name} moved the due date: ${short(f.from, !sameMonth)} → ${short(f.to, true)} (+${f.days})${reason} · move ${f.move_no}${of}${last}`];
   if (f.credit_line && f.chain_due_on) lines.push(`Credit line still counts from ${short(f.chain_due_on, true)}.`);
   return lines.join('\n');
};

/** Posts the line for one move (loan-request-telegram-notification, action 'due_moved'). dryRun returns the text only. */
export const postDueMovedLine = async (
   svc: Svc,
   moveId: string,
   send: (chatId: string, text: string, keyboard: TelegramInlineKeyboard) => Promise<unknown>,
   dryRun = false
): Promise<{ ok: boolean; skipped?: string; text?: string }> => {
   if (!/^[0-9a-f-]{36}$/i.test(moveId)) return { ok: false, skipped: 'bad id' };
   const { data, error } = await svc.rpc('due_move_card', { p_id: moveId });
   if (error) throw new Error(`due_move_card: ${error.message}`);
   const facts = data as DueMoveFacts | null;
   if (!facts) return { ok: false, skipped: 'no such move' };
   const text = dueMovedLine(facts);
   if (dryRun) return { ok: true, text };
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   const chatId = (setting as { value?: string } | null)?.value?.trim();
   // An earlier "needs more days" card for this loan no longer waits for the team: say what happened on it.
   // Best-effort; only cards posted (and remembered) after this release can be edited.
   await Promise.all((facts.closed_answers ?? []).map((id) => stampDecisionCards(svc, 'reminder_answer', id, MOVED_THEMSELVES_STAMP)));
   if (!chatId) return { ok: false, skipped: 'kyc_alert_chat_id is not set' };
   await send(chatId, text, [[{ text: OPEN_IN_ADMIN_TEXT, url: adminUserUrl(facts.user_id) }]]);
   return { ok: true };
};
