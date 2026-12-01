// End-of-day "did we miss anyone?" (George 2026-11-29: "so many people apply … send us at end of day like
// 3-4 am our time, who have we not approved yet, today's cohort of 24 hours"). Cron prescreen-daily at
// 03:30 Bangkok → kyc-cross-check {"prescreen_daily": true} ("dry": true = return the text, send nothing).
// Everyone whose pre-screening went in during the last 24 hours, by where they stand, with links.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { CATCH_UP_DAYS, gaveUpRows, preScreenCatchUp } from './preScreenCatchUp.ts';
import { bkk, loopOf } from './preScreenLoop.ts';
import { preScreeningChat } from './preScreening.ts';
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

/** Beyond the last 24 hours (2026-12-02: people from earlier days dropped off this list and nobody saw them again). */
export type DailyExtras = {
   /** Undecided, finished, from 1 to CATCH_UP_DAYS days ago. */
   older: DailyRow[];
   /** Undecided, and the AI already tried MAX_TRIES times to finish them. */
   gaveUp: Array<Pick<DailyRow, 'id' | 'name' | 'status' | 'score' | 'created_at' | 'sent_at'>>;
   /** Rows the catch-up re-ran in the last 24 hours, and how they stand now. */
   caughtUp: Array<Pick<DailyRow, 'id' | 'name' | 'status' | 'score' | 'created_at' | 'sent_at' | 'team_decision'>>;
};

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
         .gte('created_at', new Date(now - CATCH_UP_DAYS * DAY).toISOString())
         .lt('created_at', new Date(now - DAY).toISOString())
         .order('created_at', { ascending: true })
         .limit(40),
      gaveUpRows(svc, now),
      svc
         .from('pre_screenings')
         .select(fields)
         .gte('ai_retried_at', new Date(now - DAY).toISOString())
         .order('ai_retried_at', { ascending: true })
         .limit(30)
   ]);
   const extras: DailyExtras = {
      older: ((olderData ?? []) as Array<Omit<DailyRow, 'booked'>>).map((r) => ({ ...r, booked: false })),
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
