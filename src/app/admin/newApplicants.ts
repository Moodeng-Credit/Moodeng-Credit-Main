import type { ApplicantsPage } from '../../../supabase/functions/_shared/newApplicantsList';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Approvals → New applicants (20261224200000_new_applicants.sql). The order and the notes are made on
// the server (supabase/functions/_shared/newApplicants.ts), the same code as the 09:00 Telegram post.

const ZONE = 'Asia/Bangkok';
/** "2026-12-24" in Bangkok. */
export const bangkokToday = (now = new Date()): string => now.toLocaleDateString('en-CA', { timeZone: ZONE });
export const isDay = (day: string | null | undefined): day is string =>
   /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') && !Number.isNaN(Date.parse(`${day}T12:00:00+07:00`));

export const dayBefore = (day: string): string => bangkokToday(new Date(Date.parse(`${day}T12:00:00+07:00`) - 86_400_000));

/** "Today", "Yesterday", "Sun 13 Dec" */
export const dayLabel = (day: string, today = bangkokToday()): string => {
   if (day === today) return 'Today';
   if (day === dayBefore(today)) return 'Yesterday';
   return new Date(`${day}T12:00:00+07:00`).toLocaleDateString('en-GB', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
};

export const clock = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });

export const loadApplicants = async (day: string): Promise<ApplicantsPage> => {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('loan-weekly-digest', { body: { event: 'new_applicants', view: true, day } });
   const got = (data ?? {}) as Partial<ApplicantsPage>;
   if (error || !Array.isArray(got.people)) throw new Error('The list did not load.');
   return { day, people: got.people, days: got.days ?? [] };
};
