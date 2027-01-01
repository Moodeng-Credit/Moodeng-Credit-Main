import { logTeamPost, type TeamPost, teamPost } from './teamFacebook.ts';
import { namedMessage, realChat, rememberMove } from './teamPostMoves.ts';
import { applyPlan, askTeamPlan, buttonWords, hasActionButtons, hasReply } from './teamPostPlan.ts';
import { withoutBotKey } from './withoutBotKey.ts';

// A button opens a link (url), calls back into telegram-webhook (callback_data, ≤64 bytes), or copies
// text to the tapper's clipboard (copy_text, ≤256 characters).
export type TelegramButton =
   | { text: string; url: string }
   | { text: string; callback_data: string }
   | { text: string; copy_text: { text: string } }
   // Telegram Login: opens the URL with signed auth data for whoever tapped (domain set in BotFather).
   | { text: string; login_url: { url: string; request_write_access?: boolean } };
export type TelegramInlineKeyboard = Array<Array<TelegramButton>>;

// Bold, italic or a link over a piece of the text. offset and length count as JavaScript does (an emoji is often 2).
export type TelegramEntity = { type: 'bold' | 'italic' | 'text_link'; offset: number; length: number; url?: string };

type TelegramApiResult<T> = {
   ok: boolean;
   result?: T;
   description?: string;
};

const getTelegramToken = () => Deno.env.get('TELEGRAM_API_TOKEN') ?? Deno.env.get('TELEGRAM_BOT_TOKEN');

const AGAIN_AFTER_MS = 1000;
const QUICK_FAIL_MS = 10_000;

// Every request to Telegram goes through here. A fresh error, never the original: that one carries the bot key in its
// message, stack or cause, and callers log and save what they catch.
// `again`: one more try when no answer came back at all (never after an answer, such as "chat not found"). For team
// posts only: Telegram may have taken the first one before the line dropped, so it can show twice. That is fine for the
// team (the first tap on an Approve / Reject card decides, the other copy says so), not for a borrower.
// A slow failure is not tried again: it would use up the time the function needs to save its work.
const telegramFetch = async (url: string, init: RequestInit, again = false): Promise<Response> => {
   const started = Date.now();
   try {
      return await fetch(url, init);
   } catch (err) {
      const reason = withoutBotKey(err);
      if (!again || Date.now() - started > QUICK_FAIL_MS) throw new Error(reason);
      console.warn('telegram: no answer, one more try', reason);
      await new Promise((resolve) => setTimeout(resolve, AGAIN_AFTER_MS));
      return await telegramFetch(url, init);
   }
};

// Finish work after the response when the edge runtime allows it, else wait (it's capped at ~2.5s).
const afterResponse = async (work: Promise<void>) => {
   const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
   if (rt?.waitUntil) rt.waitUntil(work);
   else await work;
};

// aboutUserIds: the borrower(s) a team post is about, when the text has no @username or email to find
// them by — gets them the Facebook line (teamFacebook.ts) all the same, and the post saved on their
// Admin page (team_posts, via log_team_post).
// ownFacebookNames: the post already shows the Facebook names, so no Facebook line is added.
// A team post also gets its plan from the database (teamPostPlan.ts): with sound or not, marked, under the person's
// last post. A post the plan holds back is saved but never sent: the answer is then { message_id: 0, held: true }.
// The plan may also send it to the group where its kind belongs: the answer's chat.id says where it is (teamPostMoves.ts).
// A call that names a message (an edit, a delete, a reply) goes to the group that message really is in.
export const callTelegramApi = async <T = unknown>(
   method: string,
   payload: Record<string, unknown>,
   options: { aboutUserIds?: string[]; ownFacebookNames?: boolean } = {}
) => {
   const asked = payload.chat_id;
   let post: TeamPost | null = null;
   // The payload for the chat asked for, when a rule sends this post to another one.
   let stay: Record<string, unknown> | null = null;
   const named = namedMessage(payload);
   if (named) payload = { ...payload, chat_id: await realChat(asked, named) };
   if ((method === 'sendMessage' || method === 'editMessageText') && typeof payload.text === 'string') {
      const original = payload.text;
      post = await teamPost(payload.chat_id, original, options.aboutUserIds, { ownNames: options.ownFacebookNames });
      payload = { ...payload, text: post.text };
      post = { ...post, text: original };
      const plan = post.team
         ? await askTeamPlan({
              chatId: payload.chat_id,
              text: original,
              about: post.about,
              mentioned: post.mentioned,
              hasActionButtons: hasActionButtons(payload),
              hasReply: hasReply(payload),
              isEdit: method === 'editMessageText',
              buttons: buttonWords(payload)
           })
         : null;
      if (plan?.on) {
         if (!plan.send && method === 'sendMessage') {
            await afterResponse(logTeamPost(post, payload.chat_id, null, false));
            return { message_id: 0, held: true } as T;
         }
         if (plan.chat && method === 'sendMessage' && !hasReply(payload)) {
            stay = applyPlan(payload, { ...plan, reply_to: null }, method);
            payload = { ...payload, chat_id: plan.chat };
         }
         payload = applyPlan(payload, plan, method);
      }
   }
   const telegramApiUrl = Deno.env.get('TELEGRAM_API_URL');
   const telegramToken = getTelegramToken();
   const url =
      method === 'sendMessage' && telegramApiUrl
         ? telegramApiUrl
         : telegramToken
           ? `https://api.telegram.org/bot${telegramToken}/${method}`
           : null;

   if (!url) {
      throw new Error('TELEGRAM_API_TOKEN is not configured.');
   }

   const ask = async (body: Record<string, unknown>) => {
      const response = await telegramFetch(
         url,
         {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
         },
         post?.team
      );
      return { response, result: (await response.json().catch(() => null)) as TelegramApiResult<T> | null };
   };
   let { response, result } = await ask(payload);
   // The group of its kind does not take it (wrong id, the bot is not in it): then where it always went. Never lost.
   if (stay && result && !result.ok) {
      console.error('telegram: not taken by the group of its kind, sent where it was asked', payload.chat_id, result.description);
      payload = stay;
      ({ response, result } = await ask(payload));
   }
   if (!response.ok || !result?.ok) {
      throw new Error(result?.description ?? `Telegram ${method} failed with ${response.status}`);
   }

   const moved = result.result as { message_id?: number; chat?: { id?: number | string } } | undefined;
   if (method.startsWith('send') && moved?.message_id && String(payload.chat_id).trim() !== String(asked).trim()) {
      await rememberMove(asked, moved.message_id, String(moved.chat?.id ?? payload.chat_id));
   }

   if (post?.team) {
      const sent = result.result as { message_id?: number } | undefined;
      const messageId = method === 'editMessageText' ? payload.message_id : sent?.message_id;
      await afterResponse(logTeamPost(post, payload.chat_id, messageId, method === 'editMessageText'));
   }

   return result.result as T;
};

export const sendTelegramMessage = async (
   chatId: number | string,
   text: string,
   options: {
      inlineKeyboard?: TelegramInlineKeyboard;
      messageThreadId?: number;
      replyToMessageId?: number;
      aboutUserIds?: string[];
      entities?: TelegramEntity[];
      ownFacebookNames?: boolean;
   } = {}
) => {
   return callTelegramApi(
      'sendMessage',
      {
         chat_id: chatId,
         text,
         disable_web_page_preview: true,
         ...(options.entities?.length ? { entities: options.entities } : {}),
         ...(options.messageThreadId ? { message_thread_id: options.messageThreadId } : {}),
         // allow_sending_without_reply: still post if the card was deleted.
         ...(options.replyToMessageId ? { reply_to_message_id: options.replyToMessageId, allow_sending_without_reply: true } : {}),
         ...(options.inlineKeyboard ? { reply_markup: { inline_keyboard: options.inlineKeyboard } } : {})
      },
      { aboutUserIds: options.aboutUserIds, ownFacebookNames: options.ownFacebookNames }
   );
};

export type TelegramUpload = { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> };

const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Uploads files into a chat so they open inside Telegram: photos as an album (≤10 each), anything
 * else (PDF, HEIC…) as documents. A photo Telegram refuses (too big, odd shape) goes again as a
 * document. Returns how many were posted; never throws. Team chats only: an upload that got no answer goes
 * again, so it can show twice. Always without sound: the text post above them carries it. They go where that post is.
 */
export const sendTelegramFiles = async (chatId: number | string, files: TelegramUpload[], options: { replyToMessageId?: number } = {}) => {
   const token = getTelegramToken();
   if (!token || !files.length) return 0;
   if (options.replyToMessageId) chatId = await realChat(chatId, options.replyToMessageId);
   const post = async (method: string, kind: 'photo' | 'document', group: TelegramUpload[]) => {
      const form = new FormData();
      form.append('chat_id', String(chatId));
      form.append('disable_notification', 'true');
      if (options.replyToMessageId) {
         form.append('reply_parameters', JSON.stringify({ message_id: options.replyToMessageId, allow_sending_without_reply: true }));
      }
      if (method === 'sendMediaGroup') {
         group.forEach((f, i) => form.append(`f${i}`, new Blob([f.bytes], { type: f.mime }), f.name));
         form.append('media', JSON.stringify(group.map((_, i) => ({ type: kind, media: `attach://f${i}` }))));
      } else {
         form.append(kind, new Blob([group[0].bytes], { type: group[0].mime }), group[0].name);
      }
      const res = await telegramFetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body: form }, true);
      const json = (await res.json().catch(() => null)) as TelegramApiResult<unknown> | null;
      if (!res.ok || !json?.ok) throw new Error(json?.description ?? `Telegram ${method} failed with ${res.status}`);
   };
   const send = async (kind: 'photo' | 'document', list: TelegramUpload[]): Promise<number> => {
      let sent = 0;
      for (let i = 0; i < list.length; i += 10) {
         const group = list.slice(i, i + 10);
         try {
            await post(group.length > 1 ? 'sendMediaGroup' : kind === 'photo' ? 'sendPhoto' : 'sendDocument', kind, group);
            sent += group.length;
         } catch (err) {
            console.warn(`telegram ${kind} upload failed`, err instanceof Error ? err.message : err);
            if (kind === 'photo') sent += await send('document', group);
         }
      }
      return sent;
   };
   const photos = files.filter((f) => PHOTO_TYPES.has(f.mime) && f.bytes.byteLength <= 10_000_000);
   const others = files.filter((f) => !photos.includes(f) && f.bytes.byteLength <= 50_000_000);
   return (await send('photo', photos)) + (await send('document', others));
};

export type TelegramForumTopic = {
   message_thread_id: number;
   name: string;
};

export const createTelegramForumTopic = async (chatId: number | string, name: string) => {
   return callTelegramApi<TelegramForumTopic>('createForumTopic', {
      chat_id: chatId,
      name
   });
};

export const closeTelegramForumTopic = async (chatId: number | string, messageThreadId: number) => {
   return callTelegramApi('closeForumTopic', {
      chat_id: chatId,
      message_thread_id: messageThreadId
   });
};
