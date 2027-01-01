// Where a post to the team stands, so what happens later to the same thing edits it, or goes under it, and the whole
// thing is never posted twice (2027-01-01: one paper, one read, one request each came two or three times).
//
// Kept in admin_message_refs next to the cards of adminCards.ts, under kinds that no decision stamps:
//    income_first  ref = income_documents id     the first "Proof of income from …" post: a later read answers under it
//    proof_read    ref = <proof_requests id>:<n>  the AI's read of send number n of a link
// Nothing in here ever throws: no answer = the post goes out as it always did.
import type { AdminCardKind } from './adminCards.ts';
import { callTelegramApi, type TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type PostedKind = Extract<AdminCardKind, 'income_first' | 'proof_read' | 'loan'>;
export type PostedCard = { chat: string; message: number; text: string; extra: Record<string, unknown> };

/** The newest post of this kind in this chat, or null. */
export const postedCard = async (svc: Svc, kind: PostedKind, refId: string, chat: string | number): Promise<PostedCard | null> => {
   try {
      const { data, error } = await svc
         .from('admin_message_refs')
         .select('chat_id, message_id, original_text, original_payload')
         .eq('kind', kind)
         .eq('ref_id', refId)
         .eq('channel', 'telegram')
         .eq('chat_id', String(chat))
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const row = data as { chat_id?: string | null; message_id?: string | null; original_text?: string | null; original_payload?: Record<string, unknown> | null } | null;
      const message = Number(row?.message_id);
      if (error || !row?.chat_id || !(message > 0)) return null;
      return { chat: row.chat_id, message, text: row.original_text ?? '', extra: row.original_payload ?? {} };
   } catch {
      return null;
   }
};

/** Keeps a post. `sent` = Telegram's answer; a post the rules held back (message 0) has no place to go back to. */
export const keepPosted = async (
   svc: Svc,
   kind: PostedKind,
   refId: string,
   chat: string | number,
   sent: unknown,
   text: string,
   extra: Record<string, unknown> = {}
): Promise<boolean> => {
   const message = Number((sent as { message_id?: unknown } | null | undefined)?.message_id);
   if (!(message > 0)) return false;
   try {
      const { error } = await svc.from('admin_message_refs').insert({
         kind,
         ref_id: refId,
         channel: 'telegram',
         chat_id: String(chat),
         message_id: String(message),
         original_text: text,
         original_payload: extra
      });
      if (error) console.error('postedCard: not kept', kind, error.message);
      return !error;
   } catch (err) {
      console.error('postedCard: not kept', kind, err instanceof Error ? err.message : err);
      return false;
   }
};

/** The same post now says something else: what we keep of it follows. */
export const rekeepPosted = async (svc: Svc, kind: PostedKind, refId: string, card: PostedCard, text: string, extra: Record<string, unknown> = card.extra) => {
   try {
      const { error } = await svc
         .from('admin_message_refs')
         .update({ original_text: text, original_payload: extra })
         .eq('kind', kind)
         .eq('ref_id', refId)
         .eq('channel', 'telegram')
         .eq('chat_id', card.chat)
         .eq('message_id', String(card.message));
      if (error) console.error('postedCard: new text not kept', kind, error.message);
   } catch (err) {
      console.error('postedCard: new text not kept', kind, err instanceof Error ? err.message : err);
   }
};

/** Edits it in place. True = it reads like this now (also when it already did). False = it is gone: post a new one. */
export const editPosted = async (
   card: Pick<PostedCard, 'chat' | 'message'>,
   text: string,
   keyboard?: TelegramInlineKeyboard,
   aboutUserIds?: string[]
): Promise<boolean> => {
   try {
      await callTelegramApi(
         'editMessageText',
         {
            chat_id: card.chat,
            message_id: card.message,
            text,
            disable_web_page_preview: true,
            ...(keyboard?.length ? { reply_markup: { inline_keyboard: keyboard } } : {})
         },
         { aboutUserIds }
      );
      return true;
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (/message is not modified/i.test(why)) return true;
      console.error('postedCard: not edited', why);
      return false;
   }
};
