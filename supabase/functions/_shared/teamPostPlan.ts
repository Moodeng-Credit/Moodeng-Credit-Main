// How a post to a team chat goes out: quiet or with sound, marked "NEEDS YOU", under the person's last post, or only
// saved. The database decides (public.team_post_plan, migration 20261230040000_team_post_plan.sql), so the rules can
// change without uploading the 50+ functions that bundle telegram.ts. This file asks, and does what the answer says.
// No answer, or the plan switched off = the post goes out exactly as it did before.

// The site's type check reads this file too, and it does not know Deno.
declare const Deno: { env: { get(name: string): string | undefined } };

export type TeamPlan = {
   on: boolean;
   /** false = not posted, only saved and counted. */
   send: boolean;
   /** true = posted without sound. */
   silent: boolean;
   reply_to: number | null;
   /** Goes in front of the text; null when nobody has to act. */
   mark: string | null;
   bold: boolean;
   /** The mark as it may stand in an older text of the same post, also when `mark` is null. Taken out on an edit. */
   strip?: string | null;
   /** The group this kind of post belongs to, when that is another one than the chat asked for. null = where it was sent. */
   chat?: string | null;
};

type Entity = { type: string; offset: number; length: number; [more: string]: unknown };

const ASK_MS = 2000;
/** Telegram refuses a longer message. */
const MAX_TEXT = 4096;
const MAX_BOLD = 300;

const words = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** Asks the database how this post goes out. Never throws; null = no answer: send as before. */
export const askTeamPlan = async (args: {
   chatId: unknown;
   text: string;
   about: string[];
   mentioned: string[];
   hasActionButtons: boolean;
   hasReply: boolean;
   isEdit: boolean;
   /** The first word of what each button calls back (buttonWords): a card goes only where its buttons work. */
   buttons: string[];
}): Promise<TeamPlan | null> => {
   try {
      const url = Deno.env.get('SUPABASE_URL');
      const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!url || !key) return null;
      const res = await fetch(`${url}/rest/v1/rpc/team_post_plan`, {
         method: 'POST',
         headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
         body: JSON.stringify({
            p_chat_id: String(args.chatId).trim(),
            p_text: args.text,
            p_about: args.about,
            p_mentioned: args.mentioned,
            p_has_action_buttons: args.hasActionButtons,
            p_has_reply: args.hasReply,
            p_is_edit: args.isEdit,
            // Only this code can send a post to another group: an older copy does not say so, and its posts stay.
            p_can_move: !args.isEdit && !args.hasReply,
            p_buttons: args.buttons
         }),
         signal: AbortSignal.timeout(ASK_MS)
      });
      if (!res.ok) {
         await res.body?.cancel();
         console.warn('teamPostPlan: no plan', res.status);
         return null;
      }
      const plan = (await res.json()) as Record<string, unknown> | null;
      if (plan?.on !== true) return null;
      return {
         on: true,
         send: plan.send !== false,
         silent: plan.silent === true,
         reply_to: typeof plan.reply_to === 'number' && plan.reply_to > 0 ? plan.reply_to : null,
         mark: words(plan.mark),
         bold: plan.bold === true,
         strip: words(plan.strip),
         chat: typeof plan.chat === 'string' && /^-\d{5,20}$/.test(plan.chat) ? plan.chat : null
      };
   } catch (err) {
      console.warn('teamPostPlan: skipped', err instanceof Error ? err.message : err);
      return null;
   }
};

/** A button that does something in the chat (not one that only opens a page). Such a card is always posted. Pure. */
export const hasActionButtons = (payload: Record<string, unknown>): boolean => {
   const rows = (payload.reply_markup as { inline_keyboard?: unknown } | null | undefined)?.inline_keyboard;
   return Array.isArray(rows) && rows.some((row) => Array.isArray(row) && row.some((b) => Boolean(b?.callback_data)));
};

/** "ps:yes:<id>" → "ps": telegram-webhook takes each of these words only in some groups. Pure. */
export const buttonWords = (payload: Record<string, unknown>): string[] => {
   const rows = (payload.reply_markup as { inline_keyboard?: unknown } | null | undefined)?.inline_keyboard;
   if (!Array.isArray(rows)) return [];
   const calls = rows.flatMap((row) => (Array.isArray(row) ? row.map((b) => b?.callback_data) : [])).filter((c): c is string => typeof c === 'string' && c !== '');
   return [...new Set(calls.map((c) => c.split(':', 1)[0]))];
};

/** Already under another post, or in a topic: the plan never moves it. Pure. */
export const hasReply = (payload: Record<string, unknown>): boolean =>
   Boolean(payload.reply_to_message_id || payload.reply_parameters || payload.message_thread_id);

/** The text without the mark at the start of any line, with the entities moved along. Pure. */
const withoutMark = (text: string, mark: string, entities: Entity[]): { text: string; entities: Entity[] } => {
   const cuts: number[] = [];
   let out = '';
   let at = 0;
   while (at < text.length) {
      while (text.startsWith(mark, at)) {
         cuts.push(at);
         at += mark.length;
      }
      const end = text.indexOf('\n', at);
      const next = end < 0 ? text.length : end + 1;
      out += text.slice(at, next);
      at = next;
   }
   if (!cuts.length) return { text, entities };
   const moved = (pos: number) => pos - cuts.reduce((sum, cut) => sum + Math.min(Math.max(pos - cut, 0), mark.length), 0);
   return {
      text: out,
      entities: entities
         .map((e) => ({ ...e, offset: moved(e.offset), length: moved(e.offset + e.length) - moved(e.offset) }))
         .filter((e) => e.length > 0)
   };
};

/**
 * The payload as the plan wants it. The bold covers the first line only and is counted from the start, so the text
 * may still grow at its end. A mark that would make the post too long for Telegram is left out: the post matters more. Pure.
 */
export const applyPlan = (
   payload: Record<string, unknown>,
   plan: TeamPlan,
   method: 'sendMessage' | 'editMessageText'
): Record<string, unknown> => {
   const out = { ...payload };
   const formatted = Boolean(payload.parse_mode);
   let text = String(payload.text ?? '');
   let entities: Entity[] = !formatted && Array.isArray(payload.entities) ? (payload.entities as Entity[]) : [];

   if (method === 'editMessageText') {
      const old = plan.strip ?? plan.mark;
      if (old) ({ text, entities } = withoutMark(text, old, entities));
   } else {
      if (plan.silent) out.disable_notification = true;
      if (plan.reply_to && !hasReply(payload)) {
         out.reply_to_message_id = plan.reply_to;
         out.allow_sending_without_reply = true;
      }
   }

   const mark = plan.mark;
   if (mark && !text.startsWith(mark) && mark.length + text.length <= MAX_TEXT) {
      text = mark + text;
      entities = entities.map((e) => ({ ...e, offset: e.offset + mark.length }));
   }
   out.text = text;

   if (!formatted) {
      const line = text.split('\n', 1)[0];
      if (plan.bold && line.trim() && line.length <= MAX_BOLD) entities = [{ type: 'bold', offset: 0, length: line.length }, ...entities];
      if (entities.length) out.entities = entities;
      else delete out.entities;
   }
   return out;
};
