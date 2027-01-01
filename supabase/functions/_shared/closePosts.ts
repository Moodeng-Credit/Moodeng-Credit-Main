// A post to the team that asked for someone, once the thing is done: its first line becomes the outcome, the buttons that
// decide go, the links stay. Without sound: it is an edit, and no new post.
//
// The database says which posts and what the first line is (admin_message_refs.close_line, written by
// app_private.close_team_posts) and calls security-heartbeat {action: 'close_posts', refs: [row ids]}. The line is read from
// the row at this moment, never from the call, so a late try can not write an older decision over a newer one.
// "NEEDS YOU · " is taken off by the way out itself (teamPostPlan.ts): none of the new first lines matches an "act" rule.
import type { CardLink } from './adminCards.ts';
import { TELEGRAM_TEXT_LIMIT, truncateForTelegram } from './adminCards.ts';
import { callTelegramApi } from './telegram.ts';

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
   original_payload: { links?: CardLink[][] } | null;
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

/** The closed post: outcome first, then what was there. Pure. */
export const closedText = (post: Pick<OpenPost, 'kind' | 'original_text' | 'close_line' | 'close_detail'>): string => {
   const text = (post.original_text ?? '').trim();
   const was = text.startsWith(MARK) ? text.slice(MARK.length) : text;
   const body = KEEPS_FIRST_LINE.has(post.kind) ? `\n${was}` : was.split('\n').slice(1).join('\n');
   const head = [post.close_line, post.close_detail?.trim()].filter(Boolean).join('\n');
   return truncateForTelegram(body.trim() ? `${head}\n${body.replace(/\s+$/, '')}` : head, TELEGRAM_TEXT_LIMIT - ROOM);
};

/** Only what opens a page. Pure. */
export const closedButtons = (post: Pick<OpenPost, 'original_payload'>): CardLink[][] =>
   (post.original_payload?.links ?? []).map((row) => row.filter((b) => b?.url)).filter((row) => row.length > 0);

/** Nothing to do: still open, or it reads like this already. Pure. */
export const isSettled = (post: Pick<OpenPost, 'close_line' | 'closed_at'>): boolean => !post.close_line || Boolean(post.closed_at);

/** The cards whose own buttons decide. A tap writes its outcome on the card by itself, with more on it than we know here. */
const TAPPED_KINDS = new Set(['paper', 'prescreen_card']);
/**
 * The tap's own edit came after the decision: it stands. A tap with a typed reason edits no text, so that one is ours.
 * `editedAt` = team_posts.edited_at of this message. Pure.
 */
export const stampedByTap = (post: Pick<OpenPost, 'kind' | 'close_at'>, editedAt: string | null | undefined): boolean =>
   TAPPED_KINDS.has(post.kind) && Date.parse(editedAt ?? '') >= Date.parse(post.close_at ?? '') - 5000;

/** Telegram will never take this edit: the post was deleted, or is not ours. Trying again would go on for ever. Pure. */
export const isGone = (why: string): boolean => /message to edit not found|message can't be edited|MESSAGE_ID_INVALID|chat not found|bot was kicked|message to be replied not found/i.test(why);
const unchanged = (why: string) => /message is not modified/i.test(why);

const COLUMNS = 'id, kind, ref_id, chat_id, message_id, user_id, original_text, original_payload, close_line, close_detail, close_at, closed_at';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The row ids in the call. Pure. */
export const readCloseIds = (body: unknown): string[] => {
   const refs = (body as { refs?: unknown } | null)?.refs;
   return Array.isArray(refs) ? [...new Set(refs.filter((r): r is string => typeof r === 'string' && UUID.test(r)))].slice(0, 100) : [];
};

const why = (err: unknown) => (err instanceof Error ? err.message : String(err));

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
   deps: { api?: Api; wait?: (ms: number) => Promise<unknown> } = {}
): Promise<{ ok: boolean; closed: number; description?: string }> => {
   const api = deps.api ?? (callTelegramApi as Api);
   const wait = deps.wait ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
   if (!ids.length) return { ok: true, closed: 0 };
   const { data, error } = await svc.from('admin_message_refs').select(COLUMNS).in('id', ids);
   if (error) return { ok: false, closed: 0, description: error.message };
   // A row that is not there any more was stamped by its own card (adminCards.ts).
   const posts = ((data ?? []) as OpenPost[]).filter((p) => !isSettled(p) && p.chat_id && Number(p.message_id) > 0);
   if (posts.some((p) => TAPPED_KINDS.has(p.kind))) await wait(4000);
   let closed = 0;
   let failed: string | null = null;
   for (const post of posts) {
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
