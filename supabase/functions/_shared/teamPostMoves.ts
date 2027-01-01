// Where a team post really is. A rule can send a kind of post to another group than the one its sender asked for
// (team_post_plan `chat`, migration 20270102110000_team_post_areas.sql). What comes after it must find it there: a reply,
// an edit, the photos under a card. So a post that went elsewhere is written down in public.team_post_moves, and
// telegram.ts asks here before it touches a message in a team group.
// Nothing in here throws or holds a post up for long: no answer = the chat that was asked for, as before.
import { isTeamChat } from './teamFacebook.ts';

// The site's type check reads this file too, and it does not know Deno.
declare const Deno: { env: { get(name: string): string | undefined } };

const WAIT_MS = 1500;
const MAX_KNOWN = 500;
/** What this instance moved itself: the reply that comes a moment later needs no question. */
const known = new Map<string, string>();
const keyOf = (chat: unknown, message: number) => `${String(chat).trim()}:${message}`;

const rest = (path: string, init: RequestInit = {}): Promise<Response> | null => {
   const url = Deno.env.get('SUPABASE_URL');
   const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
   if (!url || !key) return null;
   return fetch(`${url}/rest/v1/team_post_moves${path}`, {
      ...init,
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...init.headers },
      signal: AbortSignal.timeout(WAIT_MS)
   });
};

/** The chat Telegram says the post is in; the one asked for when it does not say. Pure. */
export const chatOf = (sent: unknown, asked: number | string): string => {
   const id = (sent as { chat?: { id?: unknown } } | null | undefined)?.chat?.id;
   return String(typeof id === 'number' || (typeof id === 'string' && id.trim()) ? id : asked);
};

/** The message a call is about: the one it edits or deletes, or the one it answers. Pure. */
export const namedMessage = (payload: Record<string, unknown>): number | null => {
   const id = Number(
      payload.message_id ??
         payload.reply_to_message_id ??
         (payload.reply_parameters as { message_id?: unknown } | null | undefined)?.message_id
   );
   return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** Remembers that this post went to another group. A second try when the first is not saved: what comes after the post needs it. */
export const rememberMove = async (asked: unknown, message: number, real: string): Promise<void> => {
   if (known.size >= MAX_KNOWN) known.clear();
   known.set(keyOf(asked, message), real);
   for (const last of [false, true]) {
      try {
         const res = await rest('?on_conflict=asked_chat,message_id', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify({ asked_chat: String(asked).trim(), message_id: message, real_chat: real })
         });
         if (!res) return;
         await res.body?.cancel();
         if (res.ok) return;
         if (last) console.error('teamPostMoves: not saved', message, res.status);
      } catch (err) {
         if (last) console.error('teamPostMoves: not saved', message, err instanceof Error ? err.message : err);
      }
   }
};

/** The chat this message of a team group is really in. Anything else, or no answer: the chat asked for. */
export const realChat = async <C>(asked: C, message: number): Promise<C | string> => {
   try {
      // A group's id is negative: a person's own chat is never looked up.
      if (!String(asked).trim().startsWith('-')) return asked;
      const here = known.get(keyOf(asked, message));
      if (here) return here;
      if (!(await isTeamChat(asked))) return asked;
      const res = await rest(
         `?select=real_chat&asked_chat=eq.${encodeURIComponent(String(asked).trim())}&message_id=eq.${message}&limit=1`
      );
      if (!res) return asked;
      if (!res.ok) {
         await res.body?.cancel();
         return asked;
      }
      const rows = (await res.json()) as Array<{ real_chat?: unknown }> | null;
      const real = Array.isArray(rows) ? rows[0]?.real_chat : null;
      return typeof real === 'string' && real ? real : asked;
   } catch (err) {
      console.warn('teamPostMoves: not looked up', err instanceof Error ? err.message : err);
      return asked;
   }
};

/** Is this kept post the one that was sent to `asked`: it stands there, or a rule moved it from there. */
export const sentTo = async (asked: number | string, post: { chat: number | string; message: number }): Promise<boolean> =>
   String(post.chat).trim() === String(asked).trim() || String(await realChat(asked, post.message)).trim() === String(post.chat).trim();
