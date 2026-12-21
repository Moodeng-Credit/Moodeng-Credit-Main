// "Paid extension" (switch telegram_bot_settings.paid_extension, migration 20261221220000_paid_extension.sql): a loan's
// due date was pushed a week or a month for a fee, by the borrower in the app or by the team in admin. The team hears it in one
// line, in the same chat as the move's line (kyc_alert_chat_id). News, not a request.
// Imported by loan-request-telegram-notification only (action 'paid_extended').
import { adminUserUrl, OPEN_IN_ADMIN_TEXT, stampDecisionCards } from './adminCards.ts';
import { REASON_WORDS } from './reminderAnswers.ts';
import type { TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** What paid_extension_card(uuid) returns. Dates are 'YYYY-MM-DD'; money in USD. */
export type PaidExtensionFacts = {
   id: string;
   user_id: string;
   loan_id: string;
   name: string;
   from: string;
   to: string;
   /** 'week' | 'month' (older rows: absent). */
   kind?: string | null;
   days: number;
   fee: number | string;
   total_after: number | string;
   /** What they pay now (total after minus what they already paid). */
   owed: number | string;
   by_team: boolean;
   reason: string | null;
   credit_line: boolean;
   closed_answers?: string[] | null;
};

export const PAID_EXTENDED_HEADER = '📅 EXTENDED — the due date was extended for a fee';
export const PAID_EXTENDED_STAMP = { header: PAID_EXTENDED_HEADER, verb: 'Extended by', by: 'a paid extension' };

const usd = (v: number | string) => {
   const n = Number(v);
   return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
};
const dayMonth = (iso: string) =>
   new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

/**
 * One line for the team (+ one for a credit-line loan):
 *   📅 Ana R. extended 1 week · fee $1 · pay $23 by 30 Dec (was 23 Dec) · emergency
 *   📅 Ana R. extended 1 month · fee $3 · pay $25 by 22 Jan (was 23 Dec)
 *   📅 Team extended Ana R. 1 month · fee $5 · pay $60 by 22 Jan (was 23 Dec)
 *   Credit line still counts from 23 Dec.
 * Pure.
 */
export const paidExtendedLine = (f: PaidExtensionFacts): string => {
   const span = f.kind === 'week' && f.days === 7 ? '1 week' : f.kind !== 'week' && f.days === 30 ? '1 month' : `${f.days} days`;
   const who = f.by_team ? `Team extended ${f.name}` : `${f.name} extended`;
   const reason = f.reason ? ` · ${REASON_WORDS[f.reason] ?? f.reason}` : '';
   const lines = [`📅 ${who} ${span} · fee ${usd(f.fee)} · pay ${usd(f.owed)} by ${dayMonth(f.to)} (was ${dayMonth(f.from)})${reason}`];
   if (f.credit_line) lines.push(`Credit line still counts from ${dayMonth(f.from)}.`);
   return lines.join('\n');
};

/** Posts the line for one paid extension. dryRun returns the text only. */
export const postPaidExtendedLine = async (
   svc: Svc,
   extensionId: string,
   send: (chatId: string, text: string, keyboard: TelegramInlineKeyboard) => Promise<unknown>,
   dryRun = false
): Promise<{ ok: boolean; skipped?: string; text?: string }> => {
   if (!/^[0-9a-f-]{36}$/i.test(extensionId)) return { ok: false, skipped: 'bad id' };
   const { data, error } = await svc.rpc('paid_extension_card', { p_id: extensionId });
   if (error) throw new Error(`paid_extension_card: ${error.message}`);
   const facts = data as PaidExtensionFacts | null;
   if (!facts) return { ok: false, skipped: 'no such extension' };
   const text = paidExtendedLine(facts);
   if (dryRun) return { ok: true, text };
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   const chatId = (setting as { value?: string } | null)?.value?.trim();
   // An earlier "needs more days" card for this loan no longer waits for the team. Best-effort.
   await Promise.all((facts.closed_answers ?? []).map((id) => stampDecisionCards(svc, 'reminder_answer', id, PAID_EXTENDED_STAMP)));
   if (!chatId) return { ok: false, skipped: 'kyc_alert_chat_id is not set' };
   await send(chatId, text, [[{ text: OPEN_IN_ADMIN_TEXT, url: adminUserUrl(facts.user_id) }]]);
   return { ok: true };
};
