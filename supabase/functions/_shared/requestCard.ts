// One card for one loan request in Approvals & Risk (2027-01-01). When a hold ended, the whole card and the risk check were
// posted again, and the first card went on saying "PARKED … Not on the board". Now that card changes: the hold line goes,
// "On the board since …" comes, and the risk check is only said again when it says something else. Its place is in
// loan_request_cards (as before, for the replies) and, with its text, in admin_message_refs (kind 'loan'), so
// state-events-dispatch stamps it FUNDED / OVERDUE / REPAID / DELETED / EXPIRED like the card in Repayments & Ops.
import { formatDecidedAt, linkRows } from './adminCards.ts';
import { editPosted, keepPosted, type PostedCard, postedCard, rekeepPosted } from './postedCard.ts';
import { sentTo } from './teamPostMoves.ts';
import type { TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** On top of a card whose hold is over. Pure. */
export const onBoardNote = (at: Date): string => `✅ On the board since ${formatDecidedAt(at)}\n\n`;

/** The card of this request that was sent to this chat, or null (none, or sent to another chat). Never throws. */
export const standingRequestCard = async (svc: Svc, loanId: string, chat: string | number): Promise<Pick<PostedCard, 'chat' | 'message'> | null> => {
   try {
      const { data } = await svc.from('loan_request_cards').select('chat_id, message_id').eq('loan_id', loanId).maybeSingle();
      const row = data as { chat_id?: string | null; message_id?: number | string | null } | null;
      const message = Number(row?.message_id);
      return row?.chat_id && message > 0 && (await sentTo(chat, { chat: row.chat_id, message })) ? { chat: row.chat_id, message } : null;
   } catch {
      return null;
   }
};

/**
 * Edits the card the request has. Returns its message id, or null: there is none, or it is gone, and a new one must go out.
 * `bare` = the card without any hold line: what a later stamp ("✅ FUNDED by …") goes on top of.
 */
export const editRequestCard = async (
   svc: Svc,
   loanId: string,
   card: Pick<PostedCard, 'chat' | 'message'> | null,
   o: { text: string; bare: string; keyboard: TelegramInlineKeyboard }
): Promise<number | null> => {
   if (!card || !(await editPosted(card, o.text, o.keyboard))) return null;
   const extra = { links: linkRows(o.keyboard) };
   const kept = await postedCard(svc, 'loan', loanId, card.chat);
   if (kept?.message === card.message) await rekeepPosted(svc, 'loan', loanId, kept, o.bare, extra);
   else await keepPosted(svc, 'loan', loanId, card.chat, { message_id: card.message }, o.bare, extra);
   return card.message;
};
/** A new card: kept for the stamps. */
export const keepRequestCard = (svc: Svc, loanId: string, chat: string | number, sent: unknown, o: { bare: string; keyboard: TelegramInlineKeyboard }) =>
   keepPosted(svc, 'loan', loanId, chat, sent, o.bare, { links: linkRows(o.keyboard) });

type Check = { key?: unknown; status?: unknown; lines?: unknown };
type RiskResult = { verdict?: unknown; checks?: unknown };
/** "3 days ago" is "4 days ago" tomorrow: the numbers in a line are not what the check found. */
const found = (checks: unknown): string =>
   JSON.stringify(
      (Array.isArray(checks) ? (checks as Check[]) : [])
         // A new AI read is worded anew every time. What it changes is the verdict.
         .filter((c) => c?.key !== 'ai_review')
         .map((c) => [c.key, c.status, (Array.isArray(c.lines) ? c.lines : []).map((l) => String(l).replace(/\d[\d.,:]*/g, '#'))])
   );
/** Does this risk check tell the team what the last one under the card told them? Pure. */
export const sameRiskResult = (before: RiskResult | null | undefined, now: RiskResult | null | undefined): boolean =>
   Boolean(before && now) && before!.verdict === now!.verdict && found(before!.checks) === found(now!.checks);

/** The last risk check posted under the card: ours, not one somebody opened in the Fund window. Never throws. */
export const lastPostedRisk = async (svc: Svc, loanId: string): Promise<RiskResult | null> => {
   try {
      const { data } = await svc
         .from('risk_verdicts')
         .select('verdict, checks')
         .eq('loan_id', loanId)
         .eq('stage', 'pre_fund')
         .is('created_by', null)
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      return (data as RiskResult | null) ?? null;
   } catch {
      return null;
   }
};
