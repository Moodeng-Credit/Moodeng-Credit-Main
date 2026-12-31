// A proof link our AI did not read: no answer, or one that could not be used (2027-01-01). The team was told once, and then only the run of once a day
// tried again, two links a day, and never when it was the read with their answers that failed. The link says "not read yet" and does not close, which is
// right, but nobody came for it.
//
// Now the 30-minute sweep comes for it ({"late_looks": "<proof request id>"}, lateLooks.ts): 15 minutes after, then after 1, 6 and 24 hours. A read that
// works is saved like any other and the team gets its lines. After the last try the team hears that it is theirs. Told and asked because of this: nobody,
// but for the questions every read asks. The tries are kept on ai_ask (read_tries, read_tried_at), which is new with every send.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { WORRY_ICON } from './callFollowups.ts';
import { LINK_BUTTONS, teamPost } from './paperChecksRun.ts';
import { recheckProof } from './proofRequests.ts';

const HOUR = 3_600_000;
export const READ_WAITS_H = [0.25, 1, 6, 24];
const DAYS = 21;
type Ask = { at?: string; done_at?: string | null; read_tries?: number; read_tried_at?: string } & Record<string, unknown>;
export type UnreadLink = {
   id: string;
   user_id: string;
   status: string;
   review?: string | null;
   files: unknown;
   submitted_at: string | null;
   submit_count?: number | null;
   ai_read: { at?: string } | null;
   ai_ask: Ask | null;
};
const FIELDS = 'id, user_id, status, review, files, submitted_at, submit_count, ai_read, ai_ask';
const ms = (t: string | null | undefined): number => (Date.parse(t ?? '') || 0);
/** When they sent what is not read yet: the papers, or the answers to our questions. The same as "not read yet" of app_private.link_mark. */
export const waitsSince = (r: Pick<UnreadLink, 'submitted_at' | 'ai_read' | 'ai_ask'>): number | null => {
   const newest = Math.max(ms(r.submitted_at), ms(r.ai_ask?.done_at));
   return newest && ms(r.ai_read?.at) < newest ? newest : null;
};
/** Is it this link's turn? Pure. */
export const readDue = (r: UnreadLink, now: number): boolean => {
   const since = waitsSince(r);
   const wait = READ_WAITS_H[r.ai_ask?.read_tries ?? 0];
   return (
      r.status === 'submitted' &&
      (!r.review || r.review === 'ask_again') &&
      Array.isArray(r.files) &&
      r.files.length > 0 &&
      since !== null &&
      wait !== undefined &&
      now - ms(r.submitted_at) < DAYS * 24 * HOUR &&
      now - Math.max(since, ms(r.ai_ask?.read_tried_at)) >= wait * HOUR
   );
};
/** The links whose turn it is. Never throws: our question failing stops no other look. */
export const linkReadsDue = async (svc: SupabaseClient, now: number): Promise<Array<{ id: string; tries: number }>> => {
   const { data, error } = await svc
      .from('proof_requests')
      .select(FIELDS)
      .eq('status', 'submitted')
      .gte('submitted_at', new Date(now - DAYS * 24 * HOUR).toISOString())
      .order('submitted_at', { ascending: false })
      .limit(200);
   if (error) console.warn('link reads: not asked', error.message);
   return ((data ?? []) as UnreadLink[]).filter((r) => readDue(r, now)).map((r) => ({ id: r.id, tries: r.ai_ask?.read_tries ?? 0 }));
};

/** Null = not a link that waits for its read now. */
export async function lateLinkRead(svc: SupabaseClient, id: string, o: { dry?: boolean; now: number }, read: typeof recheckProof = recheckProof) {
   const { data } = await svc.from('proof_requests').select(FIELDS).eq('id', id).maybeSingle();
   const row = data as UnreadLink | null;
   if (!row || !readDue(row, o.now)) return null;
   const before = row.ai_ask;
   const tries = (before?.read_tries ?? 0) + 1;
   if (o.dry) return { ok: true, link_read: true, tries: tries - 1 };
   const at = new Date(o.now).toISOString();
   // Counted before the read, and by one run only. Nothing of them is written over: a link that is not read has no open question.
   const save = svc
      .from('proof_requests')
      .update({ ai_ask: { ...(before ?? { for: 0, at, list: [], answers: [], failed: true }), read_tries: tries, read_tried_at: at } })
      .eq('id', id)
      .eq('status', 'submitted')
      .eq('submitted_at', row.submitted_at as string);
   const mine = before ? (before.read_tried_at ? save.eq('ai_ask->>read_tried_at', before.read_tried_at) : save.is('ai_ask->>read_tried_at', null)) : save.is('ai_ask', null);
   const { data: claimed } = await mine.select('id');
   if (!claimed?.length) return { ok: false, error: 'taken' };
   const got = await read(svc, id, { dry: false }).catch((err) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
   if (got.ok && 'read' in got && got.read) {
      const { worry, lines } = got.read;
      await teamPost(svc, row.user_id, (who) => `${WORRY_ICON[worry]} Proof link of ${who}: our AI has read it now (not a decision).\n${lines.slice(0, 5).map((l) => `• ${l}`).join('\n')}`, LINK_BUTTONS);
      return { ok: true, link_read: true, tries };
   }
   if (tries >= READ_WAITS_H.length)
      await teamPost(svc, row.user_id, (who) => `📎 Proof link of ${who}: our AI could not read it, ${tries} tries. It does not close by itself: please read it yourself. They were told nothing.`, LINK_BUTTONS);
   return { ok: false, link_read: true, tries, error: 'error' in got ? got.error : 'no read' };
}
