// Where a post to the team stands, so what happens later to the same thing edits it, or goes under it, and the whole
// thing is never posted twice (2027-01-01: one paper, one read, one request each came two or three times).
//
// Kept in admin_message_refs next to the cards of adminCards.ts, under kinds that no decision stamps:
//    income_first  ref = income_documents id     the first "Proof of income from …" post: a later read answers under it
//    proof_read    ref = <proof_requests id>:<n>  the AI's read of send number n of a link
// A post that ASKS for someone (AskingKind, and a proof_read with "· your decision") is kept with `asks`. The database closes
// it when the thing is done, wherever it was done (20270102010000_team_posts_close.sql, closePosts.ts).
// A rule can send a post to another group than its sender asked for (teamPostMoves.ts): kept is the group it is really in, and
// a sender finds it back by the group it asked for.
// Nothing in here ever throws: no answer = the post goes out as it always did.
import { type AdminCardKind, type AskingKind, keptKeyboard } from './adminCards.ts';
import { chatOf, sentTo } from './teamPostMoves.ts';
import { callTelegramApi, sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type PostedKind = Extract<AdminCardKind, 'income_first' | 'proof_read' | 'loan'> | AskingKind;
export type PostedCard = { chat: string; message: number; text: string; extra: Record<string, unknown> };

/** The newest post of this kind that was sent to this chat, or null. Its `chat` is where it really is. */
export const postedCard = async (svc: Svc, kind: PostedKind, refId: string, chat: string | number): Promise<PostedCard | null> => {
   try {
      const { data, error } = await svc
         .from('admin_message_refs')
         .select('chat_id, message_id, original_text, original_payload')
         .eq('kind', kind)
         .eq('ref_id', refId)
         .eq('channel', 'telegram')
         .order('created_at', { ascending: false })
         .limit(10);
      if (error) return null;
      type Row = { chat_id?: string | null; message_id?: string | null; original_text?: string | null; original_payload?: Record<string, unknown> | null };
      for (const row of (data ?? []) as Row[]) {
         const message = Number(row.message_id);
         if (!row.chat_id || !(message > 0) || !(await sentTo(chat, { chat: row.chat_id, message }))) continue;
         return { chat: row.chat_id, message, text: row.original_text ?? '', extra: row.original_payload ?? {} };
      }
      return null;
   } catch {
      return null;
   }
};

/** Keeps a post, in the group Telegram says it is in. `sent` = Telegram's answer; a post the rules held back (message 0) has no place to go back to. */
export const keepPosted = async (
   svc: Svc,
   kind: PostedKind,
   refId: string,
   chat: string | number,
   sent: unknown,
   text: string,
   extra: Record<string, unknown> = {},
   /** asks = somebody has to do something: it is closed when that is done. user = who it is about. */
   about: { asks?: boolean; user?: string | null } = {}
): Promise<boolean> => {
   const message = Number((sent as { message_id?: unknown } | null | undefined)?.message_id);
   if (!(message > 0)) return false;
   try {
      const { error } = await svc.from('admin_message_refs').insert({
         kind,
         ref_id: refId,
         channel: 'telegram',
         chat_id: chatOf(sent, chat),
         message_id: String(message),
         original_text: text,
         original_payload: extra,
         ...(about.asks ? { asks: true } : {}),
         ...(about.user ? { user_id: about.user } : {})
      });
      if (error) console.error('postedCard: not kept', kind, error.message);
      return !error;
   } catch (err) {
      console.error('postedCard: not kept', kind, err instanceof Error ? err.message : err);
      return false;
   }
};

type SendOptions = NonNullable<Parameters<typeof sendTelegramMessage>[2]>;
/**
 * Sends a post that asks for someone and keeps it. `asks: false` = it has buttons but waits for nobody. `extra` = the facts its kind needs (see AskingKind). Throws like
 * sendTelegramMessage when it does not go out; not being kept is only logged.
 */
export const sendAsking = async (
   svc: Svc,
   about: { kind: AskingKind; ref: string; user?: string | null; name?: string | null; extra?: Record<string, unknown>; asks?: boolean },
   chat: string | number,
   text: string,
   options: SendOptions = {},
   send: (chat: string | number, text: string, options?: SendOptions) => Promise<unknown> = sendTelegramMessage
): Promise<unknown> => {
   const sent = await send(chat, text, options);
   await keepPosted(svc, about.kind, about.ref, chat, sent, text, askingExtra(about, options.inlineKeyboard), { asks: about.asks ?? true, user: about.user });
   return sent;
};
/** What is kept next to the text: the facts, the name on the closed line, the link buttons (they stay on a closed post) and all buttons. Pure. */
export const askingExtra = (
   about: { name?: string | null; extra?: Record<string, unknown> },
   keyboard: TelegramInlineKeyboard | null | undefined
): Record<string, unknown> => ({ ...about.extra, ...(about.name?.trim() ? { name: about.name.trim().replace(/^@/, '') } : {}), ...keptKeyboard(keyboard) });

/** The same post now says something else: what we keep of it follows. `asks` given = it is open again, or asks for nobody. */
export const rekeepPosted = async (svc: Svc, kind: PostedKind, refId: string, card: PostedCard, text: string, extra: Record<string, unknown> = card.extra, asks?: boolean) => {
   try {
      const { error } = await svc
         .from('admin_message_refs')
         .update({ original_text: text, original_payload: extra, ...(asks === undefined ? {} : { asks, state: 'open', rewrite: false, close_line: null, close_detail: null, close_at: null, closed_at: null }) })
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
