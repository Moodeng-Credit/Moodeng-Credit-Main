// A post to the team that asked for someone, once the thing is done: its first line becomes the outcome, the buttons that
// decide go, the links stay. Without sound: it is an edit, and no new post.
//
// The database says which posts and what the first line is (admin_message_refs.close_line, written by
// app_private.close_team_posts) and calls security-heartbeat {action: 'close_posts', refs: [row ids]}. The line is read from
// the row at this moment, never from the call, so a late try can not write an older decision over a newer one.
// "NEEDS YOU · " is taken off by the way out itself (teamPostPlan.ts): none of the new first lines matches an "act" rule,
// but the one of a decision that was taken back ("↩️ Open again"), which asks again.
//
// Two of the changes are no outcome, so all the text and ALL the buttons stay under the new first line: open too long
// (state old), and opened again (state again).
import { type CardLink, TELEGRAM_TEXT_LIMIT, truncateForTelegram } from './adminCards.ts';
import { buildMessengerVerifyCallback } from './messengerStuckAlert.ts';
import { callTelegramApi, type TelegramInlineKeyboard } from './telegram.ts';
import { testAccountRow } from './testAccount.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Api = (method: string, payload: Record<string, unknown>, options?: { aboutUserIds?: string[] }) => Promise<unknown>;

export type OpenPost = {
   id: string;
   kind: string;
   ref_id: string;
   chat_id: string | null;
   message_id: string;
   user_id: string | null;
   original_text: string | null;
   original_payload: { links?: CardLink[][]; keyboard?: TelegramInlineKeyboard } | null;
   state: string;
   rewrite: boolean;
   close_line: string | null;
   close_detail: string | null;
   close_at: string | null;
   closed_at: string | null;
};

const MARK = 'NEEDS YOU · ';
/** Their first line holds a fact that stands nowhere else (the amount, what was found), so it stays under the outcome. */
const KEEPS_FIRST_LINE = new Set(['money', 'security', 'bets', 'cashout_help']);
/** Room for the "👤 Facebook" line that the way out adds. */
const ROOM = 300;

/** No outcome: nothing is taken off the post. Pure. */
export const keepsAll = (post: Pick<OpenPost, 'state'>): boolean => post.state === 'old' || post.state === 'again';

/** The closed post: outcome first, then what was there. Pure. */
export const closedText = (post: Pick<OpenPost, 'kind' | 'state' | 'original_text' | 'close_line' | 'close_detail'>): string => {
   const text = (post.original_text ?? '').trim();
   const was = text.startsWith(MARK) ? text.slice(MARK.length) : text;
   if (keepsAll(post)) return truncateForTelegram(`${post.close_line}\n${was}`, TELEGRAM_TEXT_LIMIT - ROOM);
   const body = KEEPS_FIRST_LINE.has(post.kind) ? `\n${was}` : was.split('\n').slice(1).join('\n');
   const head = [post.close_line, post.close_detail?.trim()].filter(Boolean).join('\n');
   return truncateForTelegram(body.trim() ? `${head}\n${body.replace(/\s+$/, '')}` : head, TELEGRAM_TEXT_LIMIT - ROOM);
};

const linksOf = (post: Pick<OpenPost, 'original_payload'>): CardLink[][] =>
   (post.original_payload?.links ?? []).map((row) => row.filter((b) => b?.url)).filter((row) => row.length > 0);
/** Only what opens a page; every button when it is no outcome. Pure. */
export const closedButtons = (post: Pick<OpenPost, 'kind' | 'ref_id' | 'state' | 'original_text' | 'original_payload'>): TelegramInlineKeyboard => {
   const links = linksOf(post);
   if (!keepsAll(post)) return links;
   if (post.original_payload?.keyboard?.length) return post.original_payload.keyboard;
   // Facebook cards from before their buttons were kept: the two cards of messengerStuckAlert.ts.
   if (post.kind === 'messenger')
      return [
         [{ text: post.original_text?.includes('🤔 Is this them') ? "✅ Yes, it's them" : '✅ Mark Facebook verified', callback_data: buildMessengerVerifyCallback(post.ref_id) }],
         ...links,
         ...testAccountRow(post.ref_id)
      ];
   return links;
};

/** Nothing to do: still open, or it reads like this already. Pure. */
export const isSettled = (post: Pick<OpenPost, 'close_line' | 'closed_at'>): boolean => !post.close_line || Boolean(post.closed_at);

/** The cards whose own buttons decide. A tap writes its outcome on the card by itself, with more on it than we know here. */
const TAPPED_KINDS = new Set(['paper', 'prescreen_card']);
/**
 * The tap's own edit came after the decision: it stands. A tap with a typed reason edits no text, so that one is ours.
 * `editedAt` = team_posts.edited_at of this message. Pure.
 */
export const stampedByTap = (post: Pick<OpenPost, 'kind' | 'close_at' | 'state' | 'rewrite'>, editedAt: string | null | undefined): boolean =>
   // We changed this post before: the tap's text stands on top of our old line, so it is written once more, clean.
   TAPPED_KINDS.has(post.kind) && post.state === 'over' && !post.rewrite && Date.parse(editedAt ?? '') >= Date.parse(post.close_at ?? '') - 5000;

/** Telegram will never take this edit. Trying again would go on for ever. Pure. */
export const isGone = (why: string): boolean =>
   /message to edit not found|message can't be edited|MESSAGE_ID_INVALID|message to be replied not found|chat not found|bot is not a member|bot was kicked|bot was blocked|upgraded to a supergroup|not enough rights/i.test(why);
/** How many seconds Telegram wants us to wait, or null: it is another error. Pure. */
export const retryAfter = (why: string): number | null => {
   const m = /retry after (\d+)/i.exec(why);
   return m ? Number(m[1]) : null;
};
const LONGEST_WAIT_S = 30;
const unchanged = (why: string) => /message is not modified/i.test(why);

const COLUMNS = 'id, kind, ref_id, chat_id, message_id, user_id, original_text, original_payload, close_line, close_detail, close_at, closed_at, state, rewrite';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The row ids in the call. Pure. */
export const readCloseIds = (body: unknown): string[] => {
   const refs = (body as { refs?: unknown } | null)?.refs;
   return Array.isArray(refs) ? [...new Set(refs.filter((r): r is string => typeof r === 'string' && UUID.test(r)))].slice(0, 100) : [];
};

const why = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The database stops listening after 110 seconds (telegram_outbox_try). */
const LONGEST_RUN_MS = 70_000;
type Wait = (ms: number) => Promise<unknown>;
/** One more try when Telegram says how long to wait. Longer than half a minute = this call gives up and the database calls again. */
const patient = (api: Api, wait: Wait): Api => async (method, payload, options) => {
   try {
      return await api(method, payload, options);
   } catch (err) {
      const s = retryAfter(why(err));
      if (s === null || s > LONGEST_WAIT_S) throw err;
      await wait(s * 1000 + 500);
      return await api(method, payload, options);
   }
};

const editOne = async (post: OpenPost, api: Api): Promise<'closed' | 'gone'> => {
   const place = { chat_id: post.chat_id, message_id: Number(post.message_id) };
   const keyboard = { reply_markup: { inline_keyboard: closedButtons(post) } };
   try {
      if (post.original_text) {
         await api('editMessageText', { ...place, text: closedText(post), disable_web_page_preview: true, ...keyboard }, { aboutUserIds: post.user_id ? [post.user_id] : undefined });
         return 'closed';
      }
   } catch (err) {
      if (unchanged(why(err))) return 'closed';
      if (isGone(why(err))) return 'gone';
      throw err;
   }
   // From before its text was kept: the text can not be written again, so the buttons go and one line comes under it.
   try {
      await api('editMessageReplyMarkup', { ...place, ...keyboard });
   } catch (err) {
      if (isGone(why(err))) return 'gone';
      if (!unchanged(why(err))) throw err;
   }
   await api(
      'sendMessage',
      {
         chat_id: post.chat_id,
         text: [post.close_line, post.close_detail].filter(Boolean).join('\n'),
         disable_notification: true,
         reply_parameters: { message_id: place.message_id, allow_sending_without_reply: true }
      },
      { aboutUserIds: post.user_id ? [post.user_id] : undefined }
   );
   return 'closed';
};

/**
 * Edits these posts. ok = every one is settled; else the database calls again in a few minutes, and only the ones that are
 * not done yet are edited then. One line in the log per post.
 */
export const closePosts = async (
   svc: Svc,
   ids: string[],
   deps: { api?: Api; wait?: Wait; now?: () => number } = {}
): Promise<{ ok: boolean; closed: number; description?: string }> => {
   const wait: Wait = deps.wait ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
   const api = patient(deps.api ?? (callTelegramApi as Api), wait);
   const now = deps.now ?? Date.now;
   const began = now();
   if (!ids.length) return { ok: true, closed: 0 };
   const { data, error } = await svc.from('admin_message_refs').select(COLUMNS).in('id', ids);
   if (error) return { ok: false, closed: 0, description: error.message };
   // A row that is not there any more was stamped by its own card (adminCards.ts).
   const posts = ((data ?? []) as OpenPost[]).filter((p) => !isSettled(p) && p.chat_id && Number(p.message_id) > 0);
   if (posts.some((p) => TAPPED_KINDS.has(p.kind))) await wait(4000);
   let closed = 0;
   let failed: string | null = null;
   for (const [n, post] of posts.entries()) {
      // One edit a second: Telegram counts them per group. The rest of a run that takes too long is done by the next call.
      if (n > 0) await wait(1000);
      if (now() - began > LONGEST_RUN_MS) {
         failed = `${posts.length - n} left for the next call`;
         break;
      }
      let outcome: string;
      try {
         let tapped = false;
         if (TAPPED_KINDS.has(post.kind)) {
            const { data: log } = await svc
               .from('team_posts')
               .select('edited_at')
               .eq('chat_id', post.chat_id)
               .eq('message_id', Number(post.message_id))
               .order('edited_at', { ascending: false, nullsFirst: false })
               .limit(1)
               .maybeSingle();
            tapped = stampedByTap(post, (log as { edited_at?: string | null } | null)?.edited_at);
         }
         outcome = tapped ? 'stamped by the tap' : await editOne(post, api);
         // Only when nothing newer was decided meanwhile: then the next job writes that one.
         const { error: saveError } = await svc
            .from('admin_message_refs')
            .update({ closed_at: new Date().toISOString() })
            .eq('id', post.id)
            .eq('close_line', post.close_line);
         if (saveError) console.error('closePosts: not marked as closed', post.id, saveError.message);
         closed += 1;
      } catch (err) {
         outcome = `failed: ${why(err).slice(0, 120)}`;
         failed = outcome;
      }
      console.log(`[closePosts] ${post.kind} ${post.ref_id} chat ${post.chat_id} message ${post.message_id}: ${outcome}`);
   }
   return failed ? { ok: false, closed, description: failed } : { ok: true, closed };
};
