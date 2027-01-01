// End-of-day "did we miss anyone?" (George 2026-11-29: "so many people apply … send us at end of day like
// 3-4 am our time, who have we not approved yet, today's cohort of 24 hours"). Cron prescreen-daily at
// 03:30 Bangkok → kyc-cross-check {"prescreen_daily": true} ("dry": true = return the text, send nothing).
// Since 2027-01-01 it names nobody the queue post (queuePost.ts, same group) names: who waits for a yes or no and who has
// no call yet are in there until somebody does it. Here: the day in numbers, what the AI could not finish, and who sent
// photos on Messenger. Test cards never count. A day with nothing to say = no post.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { gaveUpRows, preScreenCatchUp } from './preScreenCatchUp.ts';
import { bkk, loopOf } from './preScreenLoop.ts';
import { preScreeningChat } from './preScreeningChat.ts';
import { notSettled } from './settledAccount.ts';
import { sendTelegramMessage } from './telegram.ts';

const DAY = 86_400_000;
const ADMIN = 'https://moodeng.app/admin/pre-screening?screen=';

export type DailyRow = {
   id: string;
   name: string;
   status: string;
   score: number | null;
   created_at: string;
   sent_at: string | null;
   team_decision: string | null;
   team_decided_by: string | null;
   followup_sent_at: string | null;
   asks: Record<string, unknown> | null;
   user_id: string | null;
   booked: boolean;
};

export type Bucket = 'missed' | 'asking' | 'good_no_call' | 'good_booked' | 'rejected' | 'unfinished';

/** Where one pre-screening stands tonight. Pure. */
export const bucketOf = (r: DailyRow, now: number): Bucket => {
   if (r.status === 'open') return 'unfinished';
   if (r.team_decision === 'not_fit') return 'rejected';
   if (r.team_decision === 'good') return r.booked ? 'good_booked' : 'good_no_call';
   const loop = loopOf(r.asks, r.score);
   if (r.followup_sent_at && now - Date.parse(r.followup_sent_at) < DAY && !loop.stopped) return 'asking';
   return 'missed';
};

const line = (r: DailyRow, extra = '') =>
   `• ${r.name}${r.score != null ? ` — ${r.score}/100` : ''} · in ${bkk(r.sent_at ?? r.created_at)}${extra}\n  ${ADMIN}${r.id}`;

/** What is not in the last day's rows. */
export type DailyExtras = {
   /** Undecided, and the AI already tried MAX_TRIES times to finish them. */
   gaveUp: Array<Pick<DailyRow, 'id' | 'name' | 'status' | 'score' | 'created_at' | 'sent_at'>>;
   /** New people who sent photos / files / videos on Messenger in the last 24 hours and have no decision. */
   messenger?: MessengerSender[];
   /** Messenger senders of attachments we couldn't match to an account (the team sees them in the inbox). */
   unlinkedSenders?: number;
};

export type MessengerSender = {
   userId: string;
   name: string;
   sent: number;
   /** What happened to them: proof document, follow-up answer, looked at but not proof (support ticket), or nothing. */
   got: 'proof' | 'answer' | 'not_proof' | 'missed';
   standing: 'none' | 'open' | 'undecided';
   last: string;
};

const USER_ADMIN = 'https://moodeng.app/admin/user/';
const GOT: Record<MessengerSender['got'], string> = {
   proof: 'the AI read it as proof',
   answer: 'the AI read it with their answers',
   not_proof: 'the AI looked: not proof → support ticket',
   missed: '⚠️ NOT picked up — open their Messenger chat'
};
const STANDING: Record<MessengerSender['standing'], string> = {
   none: 'no pre-screening',
   open: 'pre-screening not finished',
   undecided: 'pre-screening waiting for ✅/❌'
};

/** One line per Messenger sender. Pure. */
export const messengerLine = (m: MessengerSender) =>
   `• ${m.name} — ${m.sent} photo/file${m.sent === 1 ? '' : 's'} at ${bkk(m.last)} · ${GOT[m.got]} · ${STANDING[m.standing]}\n  ${USER_ADMIN}${m.userId}`;

/** The message, or null: nobody started, and nothing is left to say. Pure. */
export const dailyText = (rows: DailyRow[], now: number, extras: DailyExtras = { gaveUp: [] }): string | null => {
   const msgr = extras.messenger ?? [];
   if (!rows.length && !extras.gaveUp.length && !msgr.length && !extras.unlinkedSenders) return null;
   const count = (...b: Bucket[]) => rows.filter((r) => b.includes(bucketOf(r, now))).length;
   const auto = rows.filter((r) => /^\s*(ai\b|auto\b)/i.test(r.team_decided_by ?? '')).length;
   const [waiting, asking] = [count('missed'), count('asking')];
   const out = [
      `🌙 Pre-screening — last 24 hours (to ${bkk(new Date(now).toISOString())} Bangkok)`,
      [
         `${rows.length} started`,
         `${count('good_booked', 'good_no_call')} good fit`,
         `${count('rejected')} not a fit`,
         `${auto} decided by the AI`,
         `${count('unfinished')} didn't finish`,
         asking ? `${asking} still being asked by the AI` : '',
         waiting ? `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for a yes or no (names in the queue)` : ''
      ]
         .filter(Boolean)
         .join(' · ')
   ];
   if (extras.gaveUp.length)
      out.push('', `🛑 The AI couldn't finish these (tried 3 times) — please check by hand (${extras.gaveUp.length}):\n${extras.gaveUp.map((r) => line(r as DailyRow, ` · ${r.status}`)).join('\n')}`);
   if (msgr.length || extras.unlinkedSenders) {
      const notFiled = msgr.filter((m) => m.got === 'missed');
      out.push(
         '',
         `📎 Sent photos/files on Messenger today, no decision yet (${msgr.length}${notFiled.length ? `, ${notFiled.length} not picked up by the AI` : ''}):` +
            (msgr.length ? `\n${[...notFiled, ...msgr.filter((m) => m.got !== 'missed')].map(messengerLine).join('\n')}` : '') +
            (extras.unlinkedSenders ? `\n+ ${extras.unlinkedSenders} sender${extras.unlinkedSenders === 1 ? '' : 's'} with no Moodeng account linked (see the Messenger inbox)` : '')
      );
   }
   return out.join('\n');
};

/** A card made to try something out: a test account or one of us, or no account at all and a name that says so. Pure. */
export const isTryOut = (r: { user_id?: string | null; name?: string | null }, ours: ReadonlySet<string>): boolean =>
   r.user_id ? ours.has(r.user_id) : /\b(test|tester|testing|sample|dummy|demo)\b/i.test(r.name ?? '');

/** Of these accounts: the test ones and the team's own. Unreadable = none, so nobody real is ever left out. */
const notApplicants = async (svc: SupabaseClient, ids: string[]): Promise<Set<string>> => {
   if (!ids.length) return new Set();
   const [{ data: tests }, { data: team }] = await Promise.all([
      svc.from('users').select('id').in('id', ids).eq('is_test', true),
      svc.from('admin_users').select('user_id').eq('active', true)
   ]);
   return new Set([...((tests ?? []) as Array<{ id: string }>).map((u) => u.id), ...((team ?? []) as Array<{ user_id: string }>).map((t) => t.user_id)]);
};

export async function preScreeningDaily(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}) {
   const now = opts.now ?? Date.now();
   const { data, error } = await svc
      .from('pre_screenings')
      .select('id, name, status, score, created_at, sent_at, team_decision, team_decided_by, followup_sent_at, asks, user_id')
      .gte('created_at', new Date(now - DAY).toISOString())
      .order('created_at', { ascending: true })
      .limit(300);
   if (error) return { ok: false, error: error.message };
   // First let the AI finish what it left (the 30-min sweep usually already has), then say what's left.
   const caught = await preScreenCatchUp(svc, { dry: opts.dry, now });
   const [gaveUpAll, senders] = await Promise.all([
      // Turned down or let in since: nothing left to check.
      gaveUpRows(svc, now).then((rows) => notSettled(svc, rows)),
      messengerSenders(svc, now).catch((err) => {
         console.error('prescreen daily: messenger senders failed', err instanceof Error ? err.message : err);
         return { list: [] as MessengerSender[], unlinked: 0 };
      })
   ]);
   const all = (data ?? []) as Array<Omit<DailyRow, 'booked'>>;
   const ours = await notApplicants(svc, [...new Set([...all, ...gaveUpAll].flatMap((r) => r.user_id ?? []).concat(senders.list.map((m) => m.userId)))]);
   const list = all.filter((r) => !isTryOut(r, ours));
   const ids = list.map((r) => r.user_id).filter((x): x is string => !!x);
   const booked = new Set<string>();
   if (ids.length) {
      const { data: users } = await svc.from('users').select('id, video_call_starts_at, video_call_booking_uid').in('id', ids);
      for (const u of (users ?? []) as Array<{ id: string; video_call_starts_at: string | null; video_call_booking_uid: string | null }>) {
         if (u.video_call_starts_at || u.video_call_booking_uid) booked.add(u.id);
      }
   }
   const rows: DailyRow[] = list.map((r) => ({ ...r, booked: !!r.user_id && booked.has(r.user_id) }));
   const text = dailyText(rows, now, {
      gaveUp: gaveUpAll.filter((r) => !isTryOut(r, ours)),
      messenger: senders.list.filter((m) => !ours.has(m.userId)),
      unlinkedSenders: senders.unlinked
   });
   if (opts.dry) return { ok: true, dry: true, text, catch_up: caught };
   if (!text) return { ok: true, sent: 0, total: 0 };
   const chat = await preScreeningChat(svc);
   if (!chat) return { ok: false, error: 'no pre-screening chat' };
   // Telegram's limit is 4096: split on lines.
   const parts: string[] = [];
   let cur = '';
   for (const l of text.split('\n')) {
      if ((cur + '\n' + l).length > 3800) {
         parts.push(cur);
         cur = l;
      } else cur = cur ? `${cur}\n${l}` : l;
   }
   if (cur) parts.push(cur);
   for (const p of parts) await sendTelegramMessage(chat, p).catch(() => undefined);
   return { ok: true, sent: parts.length, total: rows.length };
}

type Att = Array<{ type?: string }> | null;

/**
 * New people (account < 14 days, borrower) who sent photos / files / videos in our Messenger chat in the last
 * 24 hours and whose pre-screening has no decision (or who have none): did the AI get it? (George 2026-12-02:
 * "people in messenger who sent docs and other info and never got picked up by AI".)
 */
export async function messengerSenders(svc: SupabaseClient, now = Date.now()) {
   const since = new Date(now - DAY).toISOString();
   const { data: events, error } = await svc
      .from('messenger_contact_events')
      .select('user_id, contact_id, occurred_at, att:payload->info->message->channel_data->message->attachments')
      .gte('occurred_at', since)
      .order('occurred_at', { ascending: true })
      .limit(3000);
   if (error) throw new Error(error.message);
   const groups = new Map<string, { userId: string | null; n: number; first: string; last: string }>();
   for (const e of (events ?? []) as Array<{ user_id: string | null; contact_id: string; occurred_at: string; att: Att }>) {
      const n = (Array.isArray(e.att) ? e.att : []).filter((a) => ['image', 'file', 'video'].includes(String(a?.type))).length;
      if (!n) continue;
      const key = e.user_id ?? `c:${e.contact_id}`;
      const g = groups.get(key) ?? { userId: e.user_id, n: 0, first: e.occurred_at, last: e.occurred_at };
      g.n += n;
      g.last = e.occurred_at;
      groups.set(key, g);
   }
   const unlinked = [...groups.values()].filter((g) => !g.userId).length;
   const linked = [...groups.values()].filter((g): g is { userId: string; n: number; first: string; last: string } => !!g.userId);
   if (!linked.length) return { list: [] as MessengerSender[], unlinked };
   const ids = linked.map((g) => g.userId);
   const [{ data: users }, { data: screens }, { data: docs }] = await Promise.all([
      svc.from('users').select('id, facebook_name, display_name, username, created_at, user_role').in('id', ids),
      svc
         .from('pre_screenings')
         .select('user_id, status, team_decision, created_at')
         .in('user_id', ids)
         .gte('created_at', new Date(now - 14 * DAY).toISOString())
         .order('created_at', { ascending: false }),
      svc.from('income_documents').select('user_id, created_at').in('user_id', ids).gte('created_at', new Date(now - DAY - 60_000).toISOString())
   ]);
   type U = { id: string; facebook_name: string | null; display_name: string | null; username: string | null; created_at: string; user_role: string | null };
   type P = { user_id: string; status: string; team_decision: string | null; created_at: string };
   const userOf = new Map(((users ?? []) as U[]).map((u) => [u.id, u]));
   const latest = new Map<string, P>();
   for (const p of (screens ?? []) as P[]) if (!latest.has(p.user_id)) latest.set(p.user_id, p);
   const list: MessengerSender[] = [];
   for (const g of linked) {
      const u = userOf.get(g.userId);
      if (!u || u.user_role === 'lender' || now - Date.parse(u.created_at) > 14 * DAY) continue;
      const p = latest.get(g.userId);
      if (p?.team_decision) continue;
      const from = Date.parse(g.first) - 60_000;
      const asDoc = ((docs ?? []) as Array<{ user_id: string; created_at: string }>).some((d) => d.user_id === g.userId && Date.parse(d.created_at) >= from);
      // What we stored from Messenger: followup-* = a follow-up answer (even of a round that has closed since),
      // messenger-* with no document left = read and dropped as not proof (a support ticket).
      const stored = await storedSince(svc, g.userId, from);
      list.push({
         userId: g.userId,
         name: u.facebook_name ?? u.display_name ?? (u.username ? `@${u.username}` : 'someone'),
         sent: g.n,
         got: gotFrom(asDoc, stored),
         standing: !p ? 'none' : p.status === 'open' ? 'open' : 'undecided',
         last: g.last
      });
   }
   return { list: list.slice(0, 30), unlinked };
}

/** Where their Messenger attachments ended up. Pure. */
export const gotFrom = (asDoc: boolean, stored: string[]): MessengerSender['got'] =>
   asDoc ? 'proof' : stored.some((n) => n.startsWith('followup-')) ? 'answer' : stored.some((n) => n.startsWith('messenger-')) ? 'not_proof' : 'missed';

/** File names (and folders) under income-docs/<user>/ created since `from`. */
async function storedSince(svc: SupabaseClient, userId: string, from: number): Promise<string[]> {
   const { data } = await svc.storage.from('income-docs').list(userId, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
   return ((data ?? []) as Array<{ name: string; created_at?: string | null; id?: string | null }>)
      .filter((o) => !!o.id && !!o.created_at && Date.parse(o.created_at) >= from)
      .map((o) => o.name);
}
