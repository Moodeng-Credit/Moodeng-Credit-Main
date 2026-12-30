// "Moodeng is hungry" (spec 6q, the wait hub): one Messenger line a day, at most, to a borrower whose feeding
// streak is 2 days or more, who has not fed Moodeng yet today, after the set hour (18:00 Manila), and only
// inside the 24-hour Messenger window. Switch: telegram_bot_settings 'feed_reminder' (default off) and 'hub'.
// Who is on the list is decided in the database (public.feed_reminder_candidates, migration
// 20261130153000); each reminder is CLAIMED there first (public.feed_reminder_claim, one row per person per
// Manila day), so two overlapping runs never send the same line twice. A claimed reminder that then fails
// to send is not retried that day: a missed reminder is better than two.
//
// Runs inside loan-access action=book_nudge (the hourly cron): the project is at its edge function cap, so
// no function and no cron of its own. Nothing here mentions a limit, a tier or a chance.
//
// The same run also calls public.pandesal_retention_sweep (migration 20261130153000): raw Pandesal-economy
// measurement older than 90 days (screen events, game input logs, refused bakery trades) is removed, a
// bounded batch per run. Whatever the switches say; never on a dry run; its failure never stops the reminders.

import { sendMessengerMessage } from './sendpulse.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

const MAX_PER_RUN = 50;

type Candidate = { user_id: string; streak: number; messenger_psid: string | null; locale: string | null };
type Send = (psid: string, content: { text: string }) => Promise<{ ok: boolean; reason?: string }>;

/** The line. `streak` = days fed in a row up to yesterday, so today would be day streak + 1. Pure. */
export const feedReminderText = (streak: number, locale: string | null | undefined): string => {
   const day = Math.max(1, Math.floor(Number(streak) || 0)) + 1;
   const fil = typeof locale === 'string' && /^(fil|tl)/i.test(locale.trim());
   return fil
      ? `Gutom na si Moodeng 🥖 Pakainin mo siya: araw ${day} ng streak mo.`
      : `Moodeng is hungry 🥖 Come feed her: day ${day} of your streak.`;
};

/** The retention sweep. Never throws; null when it could not run (not deployed yet, or an error). */
export const runPandesalRetentionSweep = async (svc: SupabaseClient): Promise<unknown> => {
   try {
      const { data, error } = await svc.rpc('pandesal_retention_sweep');
      return error ? null : (data ?? null);
   } catch {
      return null;
   }
};

export const runFeedReminders = async (
   svc: SupabaseClient,
   opts: { dry?: boolean } = {},
   send: Send = (psid, content) => sendMessengerMessage(psid, { ...content, label: 'feed_reminder' })
): Promise<{ ok: boolean; sent: number; failed?: number; would?: string[]; error?: string; swept?: unknown }> => {
   const swept = opts.dry ? null : await runPandesalRetentionSweep(svc);
   const withSweep = <T extends object>(out: T) => (swept ? { ...out, swept } : out);
   // Switched off, or the migration is not there yet: the list is empty or the call errors. Either way nothing is sent.
   const { data, error } = await svc.rpc('feed_reminder_candidates', { p_limit: MAX_PER_RUN });
   if (error) return withSweep({ ok: false, sent: 0, error: error.message });
   const rows = (Array.isArray(data) ? data : []) as Candidate[];
   // A dry run claims nothing and sends nothing: it only lists who would be reminded.
   if (opts.dry) return { ok: true, sent: 0, would: rows.map((r) => r.user_id) };
   let sent = 0;
   let failed = 0;
   for (const row of rows) {
      if (!row.messenger_psid) continue;
      const { data: mine, error: claimError } = await svc.rpc('feed_reminder_claim', { p_user: row.user_id, p_streak: row.streak });
      if (claimError || mine !== true) continue;
      const result = await send(row.messenger_psid, { text: feedReminderText(row.streak, row.locale) }).catch(() => ({ ok: false }));
      if (result.ok) sent++;
      else failed++;
   }
   return withSweep({ ok: true, sent, ...(failed ? { failed } : {}) });
};
