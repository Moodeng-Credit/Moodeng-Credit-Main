// "Everything is in and nothing looks odd: approve for a loan, no call" (cleanLoan.ts), found while time passes. The AI
// grades somebody within a minute of their interview, and most papers come days later, so the moment they are all clean is
// almost never the moment the card was posted. The 30-min sweep looks (public.clean_for_loan_due):
//   - our check for warnings has not run since their newest paper → it runs now, in its own call ({"clean_for_loan": id}).
//     One that fails waits 3 hours. What it finds shows on their checklist, for a person; it asks them nothing by itself.
//     Gemini off: the check waits in Claude's line (signupGrader.ts), and one that waits is looked at again at the next sweep;
//   - all clean and the team was not told yet → one note under their card, with the button. Also for people with a yes for a
//     call who have not picked a time.
// It tells the team only. Nothing is decided and nothing is sent to the borrower.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { cleanForLoan, postLoanOffer } from './cleanLoan.ts';
import { warningsForLoan } from './preScreeningAsk.ts';
import { claudeChecksFlags } from './signupGrader.ts';
import { callSelf, mainAiUp } from './videoRetry.ts';

const PER_RUN = 3;
/** public.clean_for_loan_due() tries a check again after 3 hours: set back this far, a check that waits for Claude is due in half an hour. */
const WAITS_AGAIN_MS = 150 * 60_000;
type Due = { id: string; name: string | null; needs_check?: boolean };
type Row = {
   id: string;
   name: string | null;
   user_id: string | null;
   team_decision: 'good' | 'not_fit' | null;
   team_card: { chat: number | string; msg: number } | null;
   followup_card: { chat: number | string; msg: number } | null;
};

/** Who is due → one call each. Names, for the sweep's answer. Our AI down = the ones that need it wait. Never throws. */
export async function startLoanOffers(
   svc: SupabaseClient,
   opts: { dry?: boolean; aiUp?: () => Promise<boolean>; start?: (id: string) => void } = {}
): Promise<string[]> {
   try {
      const { data, error } = await svc.rpc('clean_for_loan_due');
      if (error) throw new Error(error.message);
      const due = (Array.isArray(data) ? data : []) as Due[];
      if (!due.length) return [];
      // Claude's line answers the check while Gemini is off: then Gemini is not asked whether it is there.
      const up = due.some((d) => d.needs_check) ? await (opts.aiUp ?? (async () => (await claudeChecksFlags(svc)) || (await mainAiUp(svc))))() : true;
      const go = due.filter((d) => up || !d.needs_check).slice(0, PER_RUN);
      if (!opts.dry) for (const d of go) (opts.start ?? ((id: string) => callSelf({ clean_for_loan: id })))(d.id);
      return go.map((d) => d.name ?? 'Someone');
   } catch (err) {
      console.error('loan offers: sweep failed', err instanceof Error ? err.message : err);
      return [];
   }
}

/** One person. dry = what the rule says today; no check is run, nothing is saved or posted. */
export async function runLoanOffer(svc: SupabaseClient, id: string, opts: { dry?: boolean; warnings?: typeof warningsForLoan } = {}) {
   const { data } = await svc.from('pre_screenings').select('id, name, user_id, team_decision, team_card, followup_card').eq('id', id).maybeSingle();
   const row = data as Row | null;
   if (!row?.user_id) return { ok: false, why: 'not found, or no account' };
   let look = await cleanForLoan(svc, row.user_id);
   if (opts.dry) return { ok: true, ...look };
   if (look.needsCheck) {
      await svc.from('pre_screenings').update({ loan_check_at: new Date().toISOString() }).eq('id', id);
      const flags = await (opts.warnings ?? warningsForLoan)(svc, id);
      if (!flags) {
         // In Claude's line: the answer comes with the next batch, so the next sweep looks again, not the one in 3 hours.
         if (await claudeChecksFlags(svc)) await svc.from('pre_screenings').update({ loan_check_at: new Date(Date.now() - WAITS_AGAIN_MS).toISOString() }).eq('id', id);
         return { ok: false, why: 'our check for warnings did not run' };
      }
      look = await cleanForLoan(svc, row.user_id);
   }
   const card = row.team_card ?? row.followup_card;
   if (!look.clean || !card) return { ok: true, ...look, told: false };
   return { ok: true, ...look, told: await postLoanOffer(svc, row, card, row.team_decision === null) };
}
