// What a person (or Claude, asked by George) saw when they opened a borrower's papers by hand: one team post as a reply
// under the loan request's card, where the risk check is. For days when no AI account has credit (2026-12-19).
// Posts in the team chat only. Changes nothing on the request, and never messages the borrower.
import { adminUserUrl, OPEN_IN_ADMIN_TEXT } from './adminCards.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
export type HandRead = { loan_id?: unknown; text?: unknown };
type Sent = { ok: boolean; error?: string; dry?: boolean; under?: number | null; message_id?: number | null; text?: string };

export const postHandRead = async (svc: Svc, input: HandRead, dry: boolean, send = sendTelegramMessage): Promise<Sent> => {
   const loanId = typeof input.loan_id === 'string' && /^[0-9a-f-]{36}$/i.test(input.loan_id) ? input.loan_id : null;
   const text = typeof input.text === 'string' ? input.text.trim() : '';
   if (!loanId || !text || text.length > 3500) return { ok: false, error: 'bad_request' };
   const [{ data: loan }, { data: card }, { data: setting }] = await Promise.all([
      svc.from('loans').select('borrower_user_id').eq('id', loanId).maybeSingle(),
      svc.from('loan_request_cards').select('chat_id, message_id').eq('loan_id', loanId).maybeSingle(),
      svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle()
   ]);
   const userId = loan?.borrower_user_id;
   const chatId = card?.chat_id ?? setting?.value;
   if (!userId || !chatId) return { ok: false, error: 'not_found' };
   const under = typeof card?.message_id === 'number' ? card.message_id : null;
   if (dry) return { ok: true, dry: true, under, text };
   const sent = (await send(chatId, text, {
      ...(under ? { replyToMessageId: under } : {}),
      aboutUserIds: [userId],
      inlineKeyboard: [[{ text: OPEN_IN_ADMIN_TEXT, url: adminUserUrl(userId) }]]
   })) as { message_id?: number } | null;
   return { ok: true, under, message_id: sent?.message_id ?? null };
};
