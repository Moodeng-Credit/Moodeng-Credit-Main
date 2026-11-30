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

export async function loadCashoutCheckins(userId: string): Promise<CashoutCheckin[]> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('cashout_checkins' as never)
      .select(
         'id, cashout_at, amount, exchange, status, channel, sent_at, replied_at, reply_channel, response_minutes, answer, reply_text, no_reply_at'
      )
      .eq('user_id', userId)
      .order('cashout_at', { ascending: false })
      .limit(20);
   if (error) return [];
   return (data ?? []) as unknown as CashoutCheckin[];
}
