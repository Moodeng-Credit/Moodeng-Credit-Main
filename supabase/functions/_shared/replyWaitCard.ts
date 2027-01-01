// "Waiting for our reply": one card per person (George, 2027-01-01: "who needs to be told"). Until now every message a borrower
// writes on Messenger is a post of its own, answered or not. With telegram_bot_settings.reply_wait_card = 'on':
//   the first message makes a card. What they write right after it goes on that card, without a sound.
//   after a pause (reply_wait_quiet_min, 30 minutes) their next message makes a new card, with sound, at the bottom of the group. It
//   goes on counting ("5 messages since 14:02"), and the older card says "⬇️ See the newer post below".
//   once somebody of the team answered, in the Page inbox or from the Discord ticket, the card says so (app_private.team_post_outcome,
//   kind reply_wait), and the next message starts a new card from nothing.
//
// Who makes the card is decided in the database under a lock (public.reply_card_add), so two messages in the same second make one
// card: the second is written on it by the first, right after it stands. Whatever goes wrong here, the message goes out as a post
// of its own, as before: a borrower's message is never lost. Off or unreadable = exactly as before.
import { getAdminChatId } from './loanAccess.ts';
import { editPosted, keepPosted, askingExtra, type PostedCard, rekeepPosted } from './postedCard.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const LINE_MAX = 120;
const FILE_NOTE = '📎 photo or file';

/** One message as a line of the card. Pure. */
export const cardLine = (text: string | null, hasFile: boolean): string => {
   const said = (text ?? '').replace(/https:\/\/\S*fbcdn\.net\S*/g, '').replace(/\s+/g, ' ').trim();
   const letters = [...said];
   const cut = letters.length > LINE_MAX ? `${letters.slice(0, LINE_MAX - 1).join('')}…` : said;
   return [cut, hasFile ? FILE_NOTE : ''].filter(Boolean).join(' ') || '(no text)';
};

/** "14:02", or "Thu 14:02" when it was not today. Bangkok. Pure. */
export const sinceWords = (since: string, now: number): string => {
   const at = new Date(since);
   const said = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', ...o });
   const date: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
   const time = said(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
   if (said(at, date) === said(new Date(now), date)) return time;
   return now - at.getTime() < 6 * 86_400_000 ? `${said(at, { weekday: 'short' })} ${time}` : `${said(at, date)} ${time}`;
};

/**
 * The card with more than one message. `ping` = the post of one message as it always was (buildMessengerPing): its first line and
 * everything under the message stay, only the message becomes the last three. `first` = the card's own first line. Pure.
 */
export const replyCardText = (o: { first: string; under: string[]; n: number; since: string; last: string[] }, now: number): string =>
   [o.first, `${o.n} messages since ${sinceWords(o.since, now)}`, ...(o.n > o.last.length ? ['…'] : []), ...o.last.map((l) => `> ${l}`), ...o.under].join('\n');

type Says = { do: 'post' | 'edit' | 'wait' | 'none'; version: number; n: number; since: string; last: string[]; chat: string | null; message: string | null; text: string | null };
export type ReplyPing = {
   contactId: string;
   /** Who it is about, when they have an account. */
   userId: string | null;
   name: string | null;
   text: string | null;
   hasFile: boolean;
   at: number;
   /** The post as it is without this card. */
   ping: { text: string; keyboard: TelegramInlineKeyboard };
   /** What stands under the message on it: their paper, the bot's answer, where to reply. */
   under: string[];
};
type Deps = { send: typeof sendTelegramMessage; edit: typeof editPosted; wait: (ms: number) => Promise<unknown>; now: () => number };
const DEPS: Deps = { send: sendTelegramMessage, edit: editPosted, wait: (ms) => new Promise((done) => setTimeout(done, ms)), now: Date.now };
const ROUNDS = 4;

/** Posts it, or writes it on the open card. Never throws. */
export const pingReplyWait = async (svc: Svc, o: ReplyPing, deps: Deps = DEPS): Promise<void> => {
   let chat: string | null = null;
   let out = false;
   const plain = async () => {
      if (chat) await deps.send(chat, o.ping.text, { inlineKeyboard: o.ping.keyboard });
   };
   const ask = async (fn: string, args: Record<string, unknown>): Promise<Says> => {
      const { data, error } = await svc.rpc(fn, { p_contact: o.contactId, ...args });
      if (error || !data) throw new Error(`${fn}: ${error?.message ?? 'no answer'}`);
      return data as Says;
   };
   const about = o.userId ? { aboutUserIds: [o.userId] } : {};
   const extra = askingExtra({ name: o.name }, o.ping.keyboard);
   const textOf = (s: Says, first: string) => replyCardText({ first, under: o.under, n: s.n, since: s.since, last: s.last ?? [] }, deps.now());

   /** Writes the newest on the card until nothing newer came. */
   const edit = async (says: Says): Promise<void> => {
      for (let i = 0; i < ROUNDS && says.do === 'edit' && says.chat && says.message; i += 1) {
         const card: PostedCard = { chat: says.chat, message: Number(says.message), text: says.text ?? '', extra };
         const text = textOf(says, card.text.split('\n')[0] || o.ping.text.split('\n')[0]);
         if (!(await deps.edit(card, text, o.ping.keyboard, about.aboutUserIds))) {
            // Somebody deleted it, or Telegram does not take it: a new card, and the old one points to it.
            const again = await ask('reply_card_next', { p_gone: true });
            if (again.do === 'post') await post(again);
            return;
         }
         out = true;
         await rekeepPosted(svc, 'reply_wait', o.contactId, card, text, extra);
         says = await ask('reply_card_done', { p_version: says.version, p_message: says.message });
      }
   };
   const post = async (says: Says): Promise<void> => {
      const text = says.n > 1 ? textOf(says, o.ping.text.split('\n')[0]) : o.ping.text;
      const sent = await deps.send(chat as string, text, { inlineKeyboard: o.ping.keyboard, ...about });
      out = true;
      await keepPosted(svc, 'reply_wait', o.contactId, chat as string, sent, text, extra, { asks: true, user: o.userId });
      await edit(await ask('reply_card_done', { p_version: says.version, p_posted: true }));
   };
   /** Another message is sending the card. It takes this one along; when it died on the way, we send it. */
   const watch = async (): Promise<void> => {
      for (let i = 0; i < 8; i += 1) {
         await deps.wait(2500);
         const says = await ask('reply_card_next', {});
         if (says.do === 'none') return;
         if (says.do === 'post') return await post(says);
         if (says.do === 'edit') return await edit(says);
      }
   };
   const safe = async (work: () => Promise<void>): Promise<void> => {
      try {
         await work();
      } catch (err) {
         console.error('reply card failed', err instanceof Error ? err.message : err);
         if (!out) await plain().catch((e) => console.error('supportTickets: telegram ping failed', e instanceof Error ? e.message : e));
      }
   };

   let on = false;
   try {
      const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['messenger_alert_chat_id', 'reply_wait_card']);
      const setting = (key: string) => ((data ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === key)?.value?.trim();
      chat = setting('messenger_alert_chat_id') || (await getAdminChatId(svc));
      on = setting('reply_wait_card')?.toLowerCase() === 'on';
      if (!on) await plain();
   } catch (err) {
      console.error('supportTickets: telegram ping failed', err instanceof Error ? err.message : err);
   }
   if (!on || !chat) return;
   await safe(async () => {
      const says = await ask('reply_card_add', { p_line: cardLine(o.text, o.hasFile), p_at: new Date(o.at).toISOString() });
      if (says.do === 'post') return await post(says);
      if (says.do === 'edit') return await edit(says);
      // Never in the way of what the borrower gets next: watched after the answer.
      const rest = safe(watch);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(rest);
      else await rest;
   });
};
