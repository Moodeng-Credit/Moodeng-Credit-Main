// What happens after a paper said itself that it is not real (samplePaper.ts). The same steps as betting
// (incomeDocGambling.ts): a new person is rejected, someone approved or with a funded loan gets no new loans (their open
// loan stays), someone the team let back in is left to the team. They are told it is closed, never why.
// The story also goes on their file as a team note, so anyone who opens the person sees what happened.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { REJECT_LABEL } from './callStrikes.ts';
import { gamblingRejectPlan, type GamblingRejectUser } from './incomeDocGambling.ts';
import { rejectUser, stopNewLoans } from './loanAccess.ts';
import { SAMPLE_PAPERS_KEY, type SampleFound, sampleMode, type SampleMode, sampleWords } from './samplePaper.ts';

/** income_documents.decided_by for a send declined by this rule. */
export const SAMPLE_DECIDED_BY = 'auto (sample paper)';
export type SampleResult = { done: 'rejected' | 'stopped' | 'observed' | 'kept' | 'look'; line: string };
export const closedForSample = (r: SampleResult | null | undefined): boolean => r?.done === 'rejected' || r?.done === 'stopped';

export const loadSampleMode = async (svc: Pick<SupabaseClient, 'from'>): Promise<SampleMode> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', SAMPLE_PAPERS_KEY).maybeSingle();
   return sampleMode((data as { value?: string | null } | null)?.value);
};
/** Rejected before and let back in by a person. Unread = throws: never guess. */
export const letBackIn = async (svc: Pick<SupabaseClient, 'from'>, userId: string): Promise<boolean> => {
   const { data, error } = await svc.from('linked_account_alerts').select('team_cleared_at').eq('user_id', userId).maybeSingle();
   if (error) throw new Error(error.message);
   return Boolean((data as { team_cleared_at?: string | null } | null)?.team_cleared_at);
};

const WHAT: Record<SampleResult['done'], string> = {
   rejected: 'Rejected automatically. They were told their application is closed, not why.',
   stopped: 'No new loans, automatically. They were told we can’t offer a new loan, not why. An open loan is still to be repaid.',
   observed: 'Would be turned down automatically (test mode, nothing done).',
   kept: 'The team let them back in before, so nothing was done automatically. You decide.',
   look: 'Nothing was done automatically. You decide.'
};
/** The team's line. Pure. */
export const sampleLine = (done: SampleResult['done'], found: SampleFound, where: string, handle: string): string =>
   `${done === 'look' ? '🟠' : '🧾'} ${sampleWords(found)} (${where})\n${WHAT[done]}${done === 'rejected' || done === 'stopped' ? `\nWrong? /reopen ${handle}` : ''}`;

/** On their file, once while it is open. Never throws. */
export const noteSample = async (svc: Pick<SupabaseClient, 'from'>, userId: string, found: SampleFound, where: string, what: string): Promise<void> => {
   try {
      // As text: supabase-js writes a plain array as a Postgres array ({…}), and a jsonb column refuses that.
      const { data: open, error } = await svc.from('team_notes').select('id').eq('user_id', userId).is('done_at', null).contains('lines', JSON.stringify([{ key: 'sample_paper' }])).limit(1);
      if (error) throw new Error(error.message);
      if (open?.length) return;
      const lines = [`${sampleWords(found)} It came as: ${where}.`, what].map((text) => ({ key: 'sample_paper', text }));
      const { error: saveError } = await svc.from('team_notes').insert({ user_id: userId, source: 'person', lines });
      if (saveError) throw new Error(saveError.message);
   } catch (err) {
      console.error('sample paper: note not saved', userId, err instanceof Error ? err.message : err);
   }
};
export const sampleNoteText = (done: SampleResult['done']): string => WHAT[done];

/** Runs the rule for one person. Null = nothing done and nothing to say. Never throws. */
export const rejectForSample = async (svc: SupabaseClient, userId: string, found: SampleFound, where: string): Promise<SampleResult | null> => {
   try {
      const [mode, reopened, { data: user, error }, { count, error: loansError }] = await Promise.all([
         loadSampleMode(svc),
         letBackIn(svc, userId),
         svc.from('users').select('username, loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at').eq('id', userId).maybeSingle(),
         svc.from('loans').select('id', { count: 'exact', head: true }).eq('borrower_user_id', userId).not('funded_at', 'is', null)
      ]);
      if (error) throw new Error(error.message);
      // Loans unread: don't guess that there are none.
      if (loansError) throw new Error(loansError.message);
      const u = user as GamblingRejectUser | null;
      const plan = gamblingRejectPlan(mode, u, count ?? 0, reopened);
      if (plan === 'none') return null;
      const handle = u?.username ? `@${u.username}` : userId;
      const say = async (done: SampleResult['done']): Promise<SampleResult> => {
         if (done !== 'observed') await noteSample(svc, userId, found, where, WHAT[done]);
         return { done, line: sampleLine(done, found, where, handle) };
      };
      if (plan === 'observe') return await say('observed');
      if (found.level === 'look') return await say('look');
      if (plan === 'keep') return await say('kept');
      if (plan === 'stop') {
         // Their request comes off the board first, so nobody funds it in between.
         const { error: offError } = await svc
            .from('loans')
            .update({ on_hold_since: new Date().toISOString(), on_hold_reason: 'team_check' })
            .eq('borrower_user_id', userId)
            .eq('loan_status', 'Requested')
            .is('lender_user_id', null)
            .is('funded_at', null)
            .is('on_hold_since', null);
         if (offError) console.error('sample paper: request not taken off the board', userId, offError.message);
         const stopped = await stopNewLoans(svc, userId, REJECT_LABEL.sample_paper, 'sample_paper');
         return stopped.ok ? await say('stopped') : null;
      }
      const result = await rejectUser(svc, userId, REJECT_LABEL.sample_paper, { strikeReason: 'sample_paper' });
      if (!result.ok) {
         console.log('sample paper: auto reject skipped for', userId, result.summary);
         return null;
      }
      return await say('rejected');
   } catch (err) {
      console.error('sample paper: auto reject failed', userId, err instanceof Error ? err.message : err);
      return null;
   }
};
