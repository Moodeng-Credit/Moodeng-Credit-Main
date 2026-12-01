// Two accounts, one person (switch telegram_bot_settings.duplicate_account_help, migration 20261201110000).
// The database records a duplicate_account_events row when the sign-up card first shows ("shown"), the person
// taps "This isn't me" ("not_me"), or they move their Facebook to the other account ("merged", 20261202013000), then calls kyc-cross-check {"dup_account": <event id>}; this posts ONE line
// to the admin chat. Only the team hears: nothing is ever sent to either borrower.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { getAdminChatId } from './loanAccess.ts';
import { sendTelegramMessage } from './telegram.ts';

export type DupEvent = { id: number; user_id: string; other_user_id: string; kind: 'shown' | 'not_me' | 'merged'; via: string[] | null };
export type DupPerson = { id: string; username: string | null; display_name: string | null; is_test: boolean | null };

const who = (u: DupPerson | null | undefined, id: string) =>
   u?.username ? `@${u.username}` : u?.display_name ? u.display_name : id.slice(0, 8);

/** The one line the team gets. Pure. */
export const dupAccountLine = (ev: DupEvent, me: DupPerson | null, other: DupPerson | null): string => {
   const why = ev.via?.length ? ` (${ev.via.join(', ')})` : '';
   const test = me?.is_test ? '🧪 ' : '';
   const admin = `https://moodeng.app/admin/user/${ev.user_id}`;
   if (ev.kind === 'merged') {
      // account_merge_finish: user_id = the empty Facebook account, other_user_id = the account it moved to.
      const into = `https://moodeng.app/admin/user/${ev.other_user_id}`;
      return `${test}🔀 ${who(me, ev.user_id)} signed in to both accounts and moved Facebook to ${who(other, ev.other_user_id)}${why}. Facebook now opens ${who(other, ev.other_user_id)} · ${into}`;
   }
   return ev.kind === 'not_me'
      ? `${test}🙋 ${who(me, ev.user_id)} tapped "This isn't me" about other account ${who(other, ev.other_user_id)}${why}, so they carry on here · ${admin}`
      : `${test}👥 ${who(me, ev.user_id)} already has an account: ${who(other, ev.other_user_id)}${why}. The app asked them to sign in there · ${admin}`;
};

/** Posts the line for one event. Never throws. */
export async function postDuplicateAccount(svc: SupabaseClient, eventId: number, opts: { dry?: boolean } = {}) {
   try {
      const { data: ev } = await svc
         .from('duplicate_account_events')
         .select('id, user_id, other_user_id, kind, via')
         .eq('id', eventId)
         .maybeSingle();
      if (!ev) return { ok: false, error: 'no such event' };
      const { data: people } = await svc
         .from('users')
         .select('id, username, display_name, is_test')
         .in('id', [ev.user_id, ev.other_user_id]);
      const byId = new Map(((people ?? []) as DupPerson[]).map((p) => [p.id, p]));
      const text = dupAccountLine(ev as DupEvent, byId.get(ev.user_id) ?? null, byId.get(ev.other_user_id) ?? null);
      if (opts.dry) return { ok: true, text };
      const chat = await getAdminChatId(svc);
      if (chat) await sendTelegramMessage(chat, text, { aboutUserIds: [ev.user_id, ev.other_user_id] });
      return { ok: true, posted: Boolean(chat) };
   } catch (err) {
      console.error('duplicate account: post failed', eventId, err instanceof Error ? err.message : err);
      return { ok: false, error: 'post failed' };
   }
}
