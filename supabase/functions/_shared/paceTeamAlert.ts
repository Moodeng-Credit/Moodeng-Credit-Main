// Pace engine team line (spec 6f "Team"): the FIRST time a borrower reaches pace level 2, one Telegram line
// to the team, no action needed. Hook: public.pace_state.first_level2_at (set once by
// app_private.pace_refresh_at). Rows are CLAIMED first (public.pace_claim_level2_alerts, migration
// 20261129140000) so two overlapping runs never post the same line; told_at is stamped only after the post
// went out, so a failed send is tried again once the 10-minute claim has run out. The first run after the
// engine is switched on posts ONE summary line instead of a flood (pace_alert_summary_due / _done).
//
// Runs inside loan-access action=book_nudge (the hourly cron, migration 20261123120000): the project is at
// its edge function cap, so no function and no cron of its own. Independent of the book-call switch and of
// its daytime hours. Sends through sendTelegramMessage with aboutUserIds, so the post gets the borrower's
// Facebook line and is saved on their admin page like every other team post.

import { getAdminChatId } from './loanAccess.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

const MAX_PER_RUN = 20;
const MAX_IN_SUMMARY = 500;

type Claimed = { user_id: string; first_level2_at: string };

/** The team line. Name = display name, else @username, else "A borrower" (the Facebook line names them too). */
export const paceLevel2Text = (user: { username?: string | null; display_name?: string | null } | null | undefined): string => {
   const name = user?.display_name?.trim() || (user?.username ? `@${user.username}` : '') || 'A borrower';
   return `🐢 ${name} is repaying fast and asking again: now on small steps (pace level 2). No action needed.`;
};

/** The one line of the first run after the engine is switched on (no flood of single lines). */
export const paceLevel2SummaryText = (count: number): string =>
   `🐢 ${count} ${count === 1 ? 'borrower is' : 'borrowers are'} on small steps (pace level 2) now that the pace engine is on. No action needed; from here on each new one gets its own line.`;

export const runPaceLevel2Alerts = async (
   svc: SupabaseClient,
   opts: { dry?: boolean } = {}
): Promise<{ ok: boolean; told: number; summary?: boolean; would?: string[]; error?: string }> => {
   // A dry run claims nothing: it only lists who is waiting to be told.
   if (opts.dry) {
      const { data, error } = await svc
         .from('pace_state')
         .select('user_id')
         .not('first_level2_at', 'is', null)
         .is('told_at', null)
         .order('first_level2_at', { ascending: true })
         .limit(MAX_PER_RUN);
      if (error) return { ok: false, told: 0, error: error.message };
      return { ok: true, told: 0, would: ((data ?? []) as { user_id: string }[]).map((r) => r.user_id) };
   }
   // First run after switch-on? Then one summary line for everyone already there.
   const { data: due, error: dueError } = await svc.rpc('pace_alert_summary_due');
   // Not deployed yet (no function): nothing to do.
   if (dueError) return { ok: false, told: 0, error: dueError.message };
   const summary = due === true;
   // The claim (migration 20261129140000): each untold borrower is handed to ONE run for 10 minutes, so two
   // overlapping runs can never post the same line twice.
   const { data, error } = await svc.rpc('pace_claim_level2_alerts', { p_limit: summary ? MAX_IN_SUMMARY : MAX_PER_RUN });
   if (error) return { ok: false, told: 0, error: error.message };
   const rows = (Array.isArray(data) ? data : []) as Claimed[];
   if (!rows.length) {
      // Nobody to summarise: the summary of this switch-on is done, later ones are posted one by one.
      if (summary) await svc.rpc('pace_alert_summary_done', { p_users: [] });
      return { ok: true, told: 0 };
   }
   const chat = await getAdminChatId(svc);
   if (!chat) return { ok: false, told: 0, error: 'no team chat' };
   if (summary) {
      try {
         await sendTelegramMessage(chat, paceLevel2SummaryText(rows.length));
      } catch (err) {
         console.error('paceTeamAlert: summary failed', err instanceof Error ? err.message : err);
         return { ok: false, told: 0, summary: true, error: 'telegram failed' };
      }
      const { data: stamped, error: stampError } = await svc.rpc('pace_alert_summary_done', { p_users: rows.map((r) => r.user_id) });
      if (stampError) console.error('paceTeamAlert: summary stamp failed', stampError.message);
      return { ok: true, told: typeof stamped === 'number' ? stamped : rows.length, summary: true };
   }
   const { data: people } = await svc
      .from('users')
      .select('id, username, display_name')
      .in(
         'id',
         rows.map((r) => r.user_id)
      );
   const byId = new Map(((people ?? []) as { id: string; username: string | null; display_name: string | null }[]).map((p) => [p.id, p]));
   let told = 0;
   for (const row of rows) {
      try {
         await sendTelegramMessage(chat, paceLevel2Text(byId.get(row.user_id)), { aboutUserIds: [row.user_id] });
      } catch (err) {
         // Not sent: told_at stays empty; the claim runs out in 10 minutes and a later run tries again.
         console.error('paceTeamAlert: telegram failed', row.user_id, err instanceof Error ? err.message : err);
         continue;
      }
      // Sent: stamp it (only if still untold).
      const { error: stampError } = await svc
         .from('pace_state')
         .update({ told_at: new Date().toISOString() })
         .eq('user_id', row.user_id)
         .is('told_at', null);
      if (stampError) console.error('paceTeamAlert: stamp failed', row.user_id, stampError.message);
      else told += 1;
   }
   return { ok: true, told };
};
