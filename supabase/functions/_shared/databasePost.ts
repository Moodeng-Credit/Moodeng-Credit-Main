// Team alerts the database sends itself (private.telegram_outbox_try → security-heartbeat {action: 'team_post'}), posted
// with the app's bot key so the database needs no copy of it. The outbox counts a post as arrived only on
// 200 {"ok":true}; anything else is tried again.

import { withoutBotKey } from './withoutBotKey.ts';

/** `about`: a post that asks for someone. Its place is kept, so it can be closed later (postedCard.ts). */
export type DatabasePostAbout = { kind: string; ref: string; user: string | null; name: string | null; extra: Record<string, unknown> };
export type DatabasePost = { chatId: string; text: string; about?: DatabasePostAbout };

const word = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** Pure. */
export const readAbout = (raw: unknown): DatabasePostAbout | null => {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const { kind, ref, user, name, ...extra } = raw as Record<string, unknown>;
   return word(kind) && word(ref) ? { kind: word(kind)!, ref: word(ref)!, user: word(user), name: word(name), extra } : null;
};

/** The post in the request, or null. Groups only (negative ids): this door never writes to a person's own chat. Pure. */
export const readDatabasePost = (body: unknown): DatabasePost | null => {
   const row = (body ?? {}) as { chat_id?: unknown; text?: unknown; about?: unknown };
   const chatId = typeof row.chat_id === 'string' ? row.chat_id.trim() : '';
   const text = typeof row.text === 'string' ? row.text.trim() : '';
   const about = readAbout(row.about);
   return /^-\d{5,20}$/.test(chatId) && text ? { chatId, text: text.slice(0, 4096), ...(about ? { about } : {}) } : null;
};

export type DatabasePostResult = { status: number; body: { ok: boolean; description?: string } };

/**
 * @param adminToken this function's own ADMIN_API_TOKEN. checkCronAuth lets everyone in while it is not set, which is
 * fine for a heartbeat but not for a door that posts any text to the team, so here "not set" means closed.
 */
export const postForDatabase = async (
   body: unknown,
   adminToken: string | undefined,
   send: (post: DatabasePost) => Promise<unknown>
): Promise<DatabasePostResult> => {
   if (!adminToken?.trim()) return { status: 503, body: { ok: false, description: 'ADMIN_API_TOKEN is not set' } };
   const post = readDatabasePost(body);
   if (!post) return { status: 400, body: { ok: false, description: 'chat_id (a group) and text are needed' } };
   try {
      await send(post);
      return { status: 200, body: { ok: true } };
   } catch (err) {
      return { status: 502, body: { ok: false, description: withoutBotKey(err).slice(0, 200) } };
   }
};
