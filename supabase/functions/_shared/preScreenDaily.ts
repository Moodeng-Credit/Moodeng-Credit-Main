// End-of-day "did we miss anyone?" (George 2026-11-29: "so many people apply … send us at end of day like
// 3-4 am our time, who have we not approved yet, today's cohort of 24 hours"). Cron prescreen-daily at
// 03:30 Bangkok → kyc-cross-check {"prescreen_daily": true} ("dry": true = return the text, send nothing).
// Everyone whose pre-screening went in during the last 24 hours, by where they stand, with links.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { gaveUpRows, preScreenCatchUp } from './preScreenCatchUp.ts';
import { bkk, loopOf } from './preScreenLoop.ts';
import { preScreeningChat } from './preScreening.ts';
import { sendTelegramMessage } from './telegram.ts';

const DAY = 86_400_000;
/** Someone nobody decided stays on the list this long (7 days until 2026-12-24: then good people were forgotten). */
export const OLDER_DAYS = 45;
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

/** Beyond the last 24 hours (2026-12-02: people from earlier days dropped off this list and nobody saw them again). */
export type DailyExtras = {
   /** Undecided, finished, from 1 to OLDER_DAYS days ago, and their account is still open. */
   older: DailyRow[];
   /** Undecided, and the AI already tried MAX_TRIES times to finish them. */
   gaveUp: Array<Pick<DailyRow, 'id' | 'name' | 'status' | 'score' | 'created_at' | 'sent_at'>>;
   /** Rows the catch-up re-ran in the last 24 hours, and how they stand now. */
   caughtUp: Array<Pick<DailyRow, 'id' | 'name' | 'status' | 'score' | 'created_at' | 'sent_at' | 'team_decision'>>;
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

const standing = (r: { status: string; team_decision?: string | null }) =>
   r.team_decision === 'good' ? '✅ good fit' : r.team_decision === 'not_fit' ? '❌ not a fit' : r.status === 'graded' ? 'graded, waiting for ✅/❌' : r.status;

/** The message. Pure. */
export const dailyText = (rows: DailyRow[], now: number, extras: DailyExtras = { older: [], gaveUp: [], caughtUp: [] }) => {
   const by = (b: Bucket) => rows.filter((r) => bucketOf(r, now) === b);
   const missed = by('missed');
   const asking = by('asking');
   const noCall = by('good_no_call');
   const auto = rows.filter((r) => /^\s*(ai\b|auto\b)/i.test(r.team_decided_by ?? '')).length;
   const out = [
      `🌙 Pre-screening — last 24 hours (to ${bkk(new Date(now).toISOString())} Bangkok)`,
      `${rows.length} started · ${by('good_booked').length + noCall.length} good fit · ${by('rejected').length} not a fit · ${auto} decided by the AI · ${by('unfinished').length} didn't finish`,
      ''
   ];
   out.push(
      missed.length
         ? `⚠️ Nobody decided yet (${missed.length}) — please ✅ / ❌:\n${missed
              .map((r) => line(r, r.status === 'failed' ? ' · AI grade failed' : r.status === 'sent' ? ' · not graded yet' : loopOf(r.asks, r.score).stopped ? ` · ${loopOf(r.asks, r.score).stopped}` : ''))
              .join('\n')}`
         : '✅ Nobody missed — every finished pre-screening has a decision or is being asked on Messenger.'
   );
   const today = new Set(missed.map((r) => r.id));
   const gaveUp = extras.gaveUp;
   if (gaveUp.length)
      out.push('', `🛑 The AI couldn't finish these (tried 3 times) — please check by hand (${gaveUp.length}):\n${gaveUp.map((r) => line(r as DailyRow, ` · ${r.status}`)).join('\n')}`);
   const stuck = new Set(gaveUp.map((r) => r.id));
   const older = extras.older.filter((r) => !today.has(r.id) && !stuck.has(r.id) && bucketOf(r, now) === 'missed');
   if (older.length)
      out.push('', `⏳ Still undecided from earlier days (${older.length}):\n${older.map((r) => line(r, loopOf(r.asks, r.score).stopped ? ` · ${loopOf(r.asks, r.score).stopped}` : '')).join('\n')}`);
   if (extras.caughtUp.length)
      out.push('', `🔁 The AI picked these up again (${extras.caughtUp.length}):\n${extras.caughtUp.map((r) => line(r as DailyRow, ` · now ${standing(r)}`)).join('\n')}`);
   const msgr = extras.messenger ?? [];
   if (msgr.length || extras.unlinkedSenders) {
      const notFiled = msgr.filter((m) => m.got === 'missed');
      out.push(
         '',
         `📎 Sent photos/files on Messenger today, no decision yet (${msgr.length}${notFiled.length ? `, ${notFiled.length} not picked up by the AI` : ''}):` +
            (msgr.length ? `\n${[...notFiled, ...msgr.filter((m) => m.got !== 'missed')].map(messengerLine).join('\n')}` : '') +
            (extras.unlinkedSenders ? `\n+ ${extras.unlinkedSenders} sender${extras.unlinkedSenders === 1 ? '' : 's'} with no Moodeng account linked (see the Messenger inbox)` : '')
      );
   }
   if (asking.length) out.push('', `💬 The AI is still asking on Messenger (${asking.length}):\n${asking.map((r) => line(r)).join('\n')}`);
   if (noCall.length) out.push('', `📅 Good fit but no call booked yet (${noCall.length}):\n${noCall.map((r) => line(r)).join('\n')}`);
   return out.join('\n');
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
   const list = (data ?? []) as Array<Omit<DailyRow, 'booked'>>;
   const ids = list.map((r) => r.user_id).filter((x): x is string => !!x);
   const booked = new Set<string>();
   if (ids.length) {
      const { data: users } = await svc.from('users').select('id, video_call_starts_at, video_call_booking_uid').in('id', ids);
      for (const u of (users ?? []) as Array<{ id: string; video_call_starts_at: string | null; video_call_booking_uid: string | null }>) {
         if (u.video_call_starts_at || u.video_call_booking_uid) booked.add(u.id);
      }
   }
   const rows: DailyRow[] = list.map((r) => ({ ...r, booked: !!r.user_id && booked.has(r.user_id) }));
   // First let the AI finish what it left (the 30-min sweep usually already has), then list what's left.
   const caught = await preScreenCatchUp(svc, { dry: opts.dry, now });
   const fields = 'id, name, status, score, created_at, sent_at, team_decision, team_decided_by, followup_sent_at, asks, user_id';
   const [{ data: olderData }, gaveUp, { data: caughtData }] = await Promise.all([
      svc
         .from('pre_screenings')
         .select(fields)
         .is('team_decision', null)
         .in('status', ['sent', 'graded', 'failed'])
         .gte('created_at', new Date(now - OLDER_DAYS * DAY).toISOString())
         .lt('created_at', new Date(now - DAY).toISOString())
         .order('created_at', { ascending: false })
         .limit(100),
      gaveUpRows(svc, now),
      svc
         .from('pre_screenings')
         .select(fields)
         .gte('ai_retried_at', new Date(now - DAY).toISOString())
         .order('ai_retried_at', { ascending: true })
         .limit(30)
   ]);
   const senders = await messengerSenders(svc, now).catch((err) => {
      console.error('prescreen daily: messenger senders failed', err instanceof Error ? err.message : err);
      return { list: [] as MessengerSender[], unlinked: 0 };
   });
   const olderRows = await stillOpen(svc, (olderData ?? []) as Array<Omit<DailyRow, 'booked'>>);
   const extras: DailyExtras = {
      messenger: senders.list,
      unlinkedSenders: senders.unlinked,
      older: olderRows.reverse().map((r) => ({ ...r, booked: false })),
      gaveUp,
      caughtUp: (caughtData ?? []) as DailyExtras['caughtUp']
   };
   const text = dailyText(rows, now, extras);
   if (opts.dry) return { ok: true, dry: true, text, catch_up: caught };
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

/** Without the people whose account was turned down, blocked or let in another way: nothing is left to decide there. */
async function stillOpen<T extends { user_id: string | null }>(svc: SupabaseClient, rows: T[]): Promise<T[]> {
   const ids = [...new Set(rows.map((r) => r.user_id).filter((x): x is string => !!x))];
   if (!ids.length) return rows;
   const { data } = await svc.from('users').select('id, loan_access_status, blocked_for_good_at').in('id', ids);
   const done = new Set(
      ((data ?? []) as Array<{ id: string; loan_access_status: string | null; blocked_for_good_at: string | null }>)
         .filter((u) => u.loan_access_status === 'rejected' || u.loan_access_status === 'approved' || u.blocked_for_good_at)
         .map((u) => u.id)
   );
   return rows.filter((r) => !r.user_id || !done.has(r.user_id));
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
