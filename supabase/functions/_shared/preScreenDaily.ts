// End-of-day "did we miss anyone?" (George 2026-11-29: "so many people apply … send us at end of day like
// 3-4 am our time, who have we not approved yet, today's cohort of 24 hours"). Cron prescreen-daily at
// 03:30 Bangkok → kyc-cross-check {"prescreen_daily": true} ("dry": true = return the text, send nothing).
// Everyone whose pre-screening went in during the last 24 hours, by where they stand, with links.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

/** The message. Pure. */
export const dailyText = (rows: DailyRow[], now: number) => {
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
   const text = dailyText(rows, now);
   if (opts.dry) return { ok: true, dry: true, text };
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
