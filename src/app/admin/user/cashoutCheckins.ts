import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Cash-out check-ins (public.cashout_checkins): "Did your money arrive?" ~1h after each cash-out. How
// often and how fast someone answers is a responsiveness signal for the team. Unreachable check-ins
// (no channel could reach them) don't count against them.

export type CashoutCheckin = {
   id: number;
   cashout_at: string;
   amount: number | null;
   exchange: string | null;
   status: 'sending' | 'sent' | 'unreachable' | 'failed';
   channel: string | null;
   sent_at: string | null;
   replied_at: string | null;
   reply_channel: string | null;
   response_minutes: number | null;
   answer: 'yes' | 'not_yet' | 'trouble' | 'other' | null;
   reply_text: string | null;
   no_reply_at: string | null;
   // Follow-ups (2026-12-01): "turned it into pesos in GCash?" and the next-day games message.
   pesos_asked_at?: string | null;
   pesos_replied_at?: string | null;
   pesos_minutes?: number | null;
   pesos_answer?: 'yes' | 'not_yet' | 'trouble' | 'other' | null;
   extras_status?: 'sending' | 'sent' | 'skipped' | 'failed' | null;
   extras_sent_at?: string | null;
   extras_detail?: string | null;
   extras_replied_at?: string | null;
   extras_minutes?: number | null;
   extras_answer?: 'try' | 'nice' | 'not_now' | 'other' | null;
   extras_text?: string | null;
};

export type CheckinSummary = {
   asked: number;
   replied: number;
   medianMinutes: number | null;
   pending: number;
   unreachable: number;
   tone: 'good' | 'warn' | 'bad' | 'default';
};

const OPEN_MS = 24 * 60 * 60 * 1000;

export function summarizeCheckins(rows: CashoutCheckin[], now = Date.now()): CheckinSummary {
   const sent = rows.filter((r) => r.status === 'sent');
   const replied = sent.filter((r) => r.replied_at);
   // Still inside the first 24h with no answer: not a "no" yet.
   const pending = sent.filter((r) => !r.replied_at && r.sent_at && now - Date.parse(r.sent_at) < OPEN_MS).length;
   const asked = sent.length - pending;
   const mins = replied
      .map((r) => r.response_minutes)
      .filter((m): m is number => typeof m === 'number')
      .sort((a, b) => a - b);
   const medianMinutes = mins.length ? mins[Math.floor((mins.length - 1) / 2)] : null;
   const rate = asked ? replied.length / asked : null;
   const tone = rate == null ? 'default' : rate >= 0.75 && (medianMinutes ?? 0) <= 180 ? 'good' : rate >= 0.4 ? 'warn' : 'bad';
   return {
      asked,
      replied: replied.length,
      medianMinutes,
      pending,
      unreachable: rows.filter((r) => r.status === 'unreachable').length,
      tone
   };
}

export const formatMinutes = (m: number) =>
   m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.round(m / 1440)}d`;

export const ANSWER_TEXT: Record<NonNullable<CashoutCheckin['answer']>, string> = {
   yes: '✅ arrived',
   not_yet: '⏳ not yet',
   trouble: '😟 trouble',
   other: '💬 wrote back'
};

const PESOS_TEXT: Record<NonNullable<CashoutCheckin['pesos_answer']>, string> = {
   yes: '✅ in pesos',
   not_yet: '⏳ not in pesos yet',
   trouble: '🙋 needed help',
   other: '💬 wrote back'
};
const EXTRAS_TEXT: Record<NonNullable<CashoutCheckin['extras_answer']>, string> = {
   try: '🎮 will try',
   nice: '👍 nice',
   not_now: '🙅 not now',
   other: '💬 wrote back'
};

/** "pesos ✅ in 5 min · next day 🎮 will try in 2h" — the follow-up steps of one check-in, or null. */
export function followupText(r: CashoutCheckin, now = Date.now()): string | null {
   const parts: string[] = [];
   if (r.pesos_asked_at)
      parts.push(
         r.pesos_replied_at
            ? `pesos: ${PESOS_TEXT[r.pesos_answer ?? 'other']} in ${formatMinutes(r.pesos_minutes ?? 0)}`
            : now - Date.parse(r.pesos_asked_at) < OPEN_MS
              ? 'pesos: ⏳ waiting'
              : 'pesos: 🔕 no reply'
      );
   if (r.extras_status === 'sent' && r.extras_sent_at)
      parts.push(
         r.extras_replied_at
            ? `next day: ${EXTRAS_TEXT[r.extras_answer ?? 'other']} in ${formatMinutes(r.extras_minutes ?? 0)}${
                 r.extras_answer === 'other' && r.extras_text ? ` · “${r.extras_text.slice(0, 60)}”` : ''
              }`
            : now - Date.parse(r.extras_sent_at) < 2 * OPEN_MS
              ? 'next day: ⏳ waiting'
              : 'next day: 🔕 no reply'
      );
   else if (r.extras_status === 'skipped') parts.push(`next day: not sent (${r.extras_detail ?? 'skipped'})`);
   return parts.length ? parts.join(' · ') : null;
}

export async function loadCashoutCheckins(userId: string): Promise<CashoutCheckin[]> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('cashout_checkins' as never)
      .select(
         'id, cashout_at, amount, exchange, status, channel, sent_at, replied_at, reply_channel, response_minutes, answer, reply_text, no_reply_at, pesos_asked_at, pesos_replied_at, pesos_minutes, pesos_answer, extras_status, extras_sent_at, extras_detail, extras_replied_at, extras_minutes, extras_answer, extras_text'
      )
      .eq('user_id', userId)
      .order('cashout_at', { ascending: false })
      .limit(20);
   if (error) return [];
   return (data ?? []) as unknown as CashoutCheckin[];
}
