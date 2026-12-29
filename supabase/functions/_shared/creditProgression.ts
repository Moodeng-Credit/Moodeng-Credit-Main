// Credit progression after a loan is fully repaid: what the repayment adds to the borrower's limit, by the
// tier they are in (creditAndPoints LADDER_GROUPS). Called by runRepaymentFollowUps
// (_shared/repaymentFollowUps.ts) and by the admin "re-run growth" action (admin-call-approvals). Kept in
// its own file with no Deno or network imports so the whole decision can be tested with a fake database
// (src/test/limitSpinProgression.test.ts).
//
// THE TIER RULE (tiers 2 to 5, a loan funded from LADDER5_FROM): this file only checks "verified and fully
// repaid" and hands the loan to the database, which decides EVERYTHING else from the loan itself: a
// full-limit loan or not, under 7 days (nothing), early (one spin, drawn there), held into its 2nd half and
// on time (the tier's step), late by less than 48 hours after the end of the due day (half the step, a
// left-over half dollar saved; kind 'grace', migration 20261201180000), later (nothing), the month's cap
// and the limit cap. The kind sent ('early' or
// 'full') is only this file's reading; the database ignores which of the two it is. Every fully repaid
// loan is sent, also one smaller than the limit: the database answers skip / not_full_limit, which is not
// a problem to report. (A smaller loan earns nothing and is not counted for the sure path either: only a
// loan at the borrower's full usable limit, on time and 7 days or more after funding, counts.)
// EVERYTHING ELSE: this file decides verified, fully repaid, a full-limit loan and the timing, and sends
//   'step'   +$10 (the track's next step) for a loan repaid in its 2nd half (loans funded before the switch
//            on the step rule, legacy joiners, Indonesia)
//   'spin'   the first spin ladder (+$2 to +$5), only for a loan funded before LADDER5_FROM
// The database CHECKS and WRITES, in one transaction, at most once per loan: public.apply_loan_progression
// (migration 20261129100000_ladder_five_groups.sql). Under the borrower's row lock it reads paused / approved /
// ceiling / tier itself, refuses a kind that does not fit its own rule, enforces the monthly cap, saves
// the spin row and the per-loan marker (public.loan_progressions) and writes the raise: as a row the
// borrower CLAIMS (spec 6p, public.limit_claims; the answer carries "claim": true) or straight onto
// users.cs. Nothing here writes users.cs, limit_claims or limit_boost_spins, and nothing here trusts its own
// copy of paused / approved / ceiling for the write.
import {
   drawLimitSpin,
   evaluateCreditProgression,
   getEffectiveCreditLimit,
   getIncomeNextLimit,
   growthRuleFor,
   ladderGroup,
   MAX_CREDIT_LIMIT,
   MIN_CREDIT_LIMIT,
   fullRaiseFromAt,
   rewardDueDate,
   STARTING_CREDIT_LIMIT,
   toNumber
} from './creditAndPoints.ts';
import type { GrowthRule, LadderGroupId } from './creditAndPoints.ts';
import { applyStagingCreditProgression } from './creditProgressionStaging.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

export type SideEffectError = { type: 'award_points' | 'loan_notification' | 'credit_progression'; message: string };
// unlocksAt: a spin that waits (72 hours after funding, 72 hours after their last spin, or the borrower
// isn't approved right now): the limit isn't raised yet.
// claim: the raise was EARNED and waits for the borrower's "Claim" tap (spec 6p): the stored limit has not
// moved; fromLimit / toLimit are the limit they have earned before and after.
// grace: repaid late but within 48 hours after the end of the due day (spec 6w): this is HALF the on-time step.
// plusOne: the +$1 for an on-time repayment that earned no raise of its own (_shared/repayPlusOne.ts).
// auto: the step LANDED by itself (repaid in the last four days, migration 20261215100000): the stored limit
// is already toLimit and there is nothing to claim.
export type CreditLevelUp = {
   fromLimit: number;
   toLimit: number;
   spin?: boolean;
   unlocksAt?: string;
   claim?: boolean;
   grace?: true;
   plusOne?: true;
   auto?: true;
};

/**
 * What happened, in one word (for the admin re-run tool and the tests):
 *   applied | waiting   the limit grew / a spin was saved to open later
 *   already             this loan had its growth before; nothing new
 *   none                looked at, nothing to add (at the cap, the month is used up, a lost spin, paid late, tier 1)
 *   not_eligible        the loan doesn't earn growth (not verified, not fully repaid, smaller than the limit, too early)
 *   paused | not_approved | held | failed   growth was due but NOT applied; the team was told
 */
export type ProgressionOutcome =
   | 'applied'
   | 'waiting'
   | 'already'
   | 'none'
   | 'not_eligible'
   | 'paused'
   | 'not_approved'
   | 'held'
   | 'failed';

export type CreditProgressionDeps = {
   /** Milliseconds since the epoch; defaults to Date.now. */
   now?: () => number;
   /** 0..1 for the spin draw; defaults to Math.random. */
   rng?: () => number;
   /** Tells the team (Discord). Must never throw into the repayment. */
   alert?: (content: string) => Promise<unknown>;
};

/** How many times the growth step is tried when the limit (or the rule) changed under it ('changed'). */
export const LIMIT_WRITE_ATTEMPTS = 3;

/** What the team is told to do when growth was due but not applied. Never "raise by hand": that writes no marker. */
export const RERUN_HINT =
   'Re-run growth for this loan in admin (their user page → Limit growth → Re-run growth); do not raise the limit by hand.';

/** A loan funded by an account linked to the borrower. For the team only: never in `errors`, the borrower's browser gets those. */
const LINKED_LENDER_HELD =
   "the lender looks like the borrower's own other account, or the links could not be read (lender_linked)";

type SpinRow = { loan_id: string | null; unlocks_at: string | null; applied_at: string | null; from_limit: number; to_limit: number };

/** What public.apply_loan_progression (and loan_progression_done) answers. */
export type ProgressionAnswer = {
   status: 'applied' | 'waiting' | 'already' | 'changed' | 'none' | 'skip' | 'paused' | 'not_approved';
   kind?: 'step' | 'spin' | 'none' | 'early' | 'full' | 'grace';
   reason?: string;
   rule?: string;
   access?: string | null;
   spin?: boolean;
   from_limit?: number | string;
   to_limit?: number | string;
   unlocks_at?: string | null;
   applied_at?: string | null;
   cs?: number | string;
   /** The raise is a row the borrower claims (spec 6p), not yet on users.cs. */
   claim?: boolean;
   /** The step landed by itself (the last four days): already on users.cs. */
   auto?: boolean;
   /** The sure path: a lost spin's notch, and the count of on-time repayments (with a guaranteed +$1 when due). */
   notch?: { notches?: number; need?: number; bump?: { status?: string } | null } | null;
   sure?: { count?: number; every?: number; bump?: { status?: string } | null } | null;
   /**
    * Repaid late but within 48 hours after the end of the due day (kind 'grace', spec 6w): what on time would
    * have got, the whole dollars earned now, and whether a half dollar is saved. Sent with 'applied' (some
    * dollars) and with 'none' / reason 'grace_half_saved' (only a half was saved).
    */
   grace?: { would_step?: number | string; paid?: number | string; half_saved?: boolean } | null;
};

type Kind = 'step' | 'spin' | 'early' | 'full';

const capTo = (current: number, add: number, ceiling: number) => Math.max(current, Math.min(current + add, ceiling, MAX_CREDIT_LIMIT));

/**
 * For loans requested before loans.limit_when_requested existed (null): the limit they had when the loan
 * was funded, worked out as today's limit minus every Limit Spin raise applied since. A spin that opens
 * mid-loan must not turn a full-limit loan into a "smaller" one. Null when nothing was applied since (the
 * live limit is the answer).
 */
export const limitWhenFunded = (currentLimit: number, fundedAt: string | null, spins: SpinRow[]): number | null => {
   const funded = fundedAt ? Date.parse(fundedAt) : Number.NaN;
   if (!Number.isFinite(funded)) return null;
   const raisedSince = spins.reduce((sum, row) => {
      const applied = row.applied_at ? Date.parse(row.applied_at) : Number.NaN;
      const raise = toNumber(row.to_limit) - toNumber(row.from_limit);
      return Number.isFinite(applied) && applied > funded && raise > 0 ? sum + raise : sum;
   }, 0);
   return raisedSince > 0 ? Math.max(MIN_CREDIT_LIMIT, currentLimit - raisedSince) : null;
};

/** The saved numbers of a loan that already had its growth step, as a level-up (or null: nothing was added). */
const fromSaved = (answer: ProgressionAnswer): CreditLevelUp | null => {
   const from = toNumber(answer.from_limit ?? 0);
   const to = toNumber(answer.to_limit ?? 0);
   if (answer.kind === 'none' || !(to > from)) return null;
   const spin = answer.kind === 'spin';
   const waits = spin && !answer.applied_at && answer.unlocks_at;
   return { fromLimit: from, toLimit: to, spin, ...(waits ? { unlocksAt: new Date(String(answer.unlocks_at)).toISOString() } : {}) };
};

// On a fully-repaid full-limit loan, grow the borrower's credit limit by their group's rule.
// (public.record_loan_payment records the limit at repayment on the loan in the same update that marks it Paid.)
export const applyCreditProgression = async (
   admin: Admin,
   loan: Record<string, unknown>,
   deps: CreditProgressionDeps = {}
): Promise<{ errors: SideEffectError[]; levelUp: CreditLevelUp | null; outcome: ProgressionOutcome; teamDetail?: string }> => {
   const now = deps.now ?? Date.now;
   const rng = deps.rng ?? Math.random;
   const alert = async (content: string) => {
      try {
         await deps.alert?.(content);
      } catch {
         // An alert must never break the repayment.
      }
   };
   const errors: SideEffectError[] = [];
   const end = (outcome: ProgressionOutcome, levelUp: CreditLevelUp | null = null) => ({ errors, levelUp, outcome });
   const borrowerId = loan.borrower_user_id as string | null;
   if (!borrowerId || !loan.due_date) return end('not_eligible');
   // A refunded loan never grows a limit (the refund flow doesn't come here; the database checks again).
   if (loan.refunded_at) return end('not_eligible');
   const loanId = (loan.id as string | undefined) ?? null;
   if (!loanId) return end('not_eligible');
   const fundedAt = (loan.funded_at as string | null | undefined) ?? null;
   const tag = loan.tracking_id ?? loanId;
   /** Growth was due but is not applied: record it, tell the team what to do. `teamDetail`: the reason, when `message` must not say it. */
   const hold = async (outcome: ProgressionOutcome, message: string, said: string, record = true, teamDetail?: string) => {
      errors.push({ type: 'credit_progression', message });
      // The hold is recorded on the loan (public.loan_growth_holds), so the admin re-run can tell a loan whose
      // growth was really held from one the old code may already have grown. The database refuses to record
      // one for a loan repaid before the new functions took over. Best effort: never breaks the repayment.
      if (record) {
         try {
            await admin.rpc('record_loan_growth_hold', { p_loan: loanId, p_reason: outcome, p_detail: (teamDetail ?? message).slice(0, 500) });
         } catch {
            // The alert below still tells the team.
         }
      }
      await alert(said);
      return { ...end(outcome), ...(teamDetail ? { teamDetail } : {}) };
   };

   // Ask the database FIRST whether this loan already had its growth step. A repeated follow-up (a retry, the
   // admin re-run, a second webhook) then answers with the saved numbers and says nothing: no "would have
   // grown" alert for a loan that already grew, whatever the borrower's state is today. If this read fails
   // we carry on: the growth step below answers 'already' itself, before it looks at anything else.
   const { data: doneRow, error: doneError } = await admin.rpc('loan_progression_done', { p_loan: loanId });
   if (!doneError && doneRow && (doneRow as ProgressionAnswer).status === 'already') {
      return end('already', fromSaved(doneRow as ProgressionAnswer));
   }

   // THE LADDER GATE (fix round 2026-11-30, review). Until a person opens it (DEPLOY_NOTES G1,
   // app_private.ladder_mark_functions_deployed) a repayment grows the limit EXACTLY as on staging: staging's
   // own code (_shared/creditProgressionStaging.ts), nothing held, nothing recorded by the ladder. Only when
   // the gate positively reads closed; when it cannot be read we go on below, and the database's growth step
   // checks the gate again itself (it answers not_deployed, writing nothing, and we land here too).
   const viaStaging = async () => {
      const r = await applyStagingCreditProgression(admin, loan, (m) => alert(m.content));
      errors.push(...r.errors);
      const outcome: ProgressionOutcome = r.levelUp ? (r.levelUp.unlocksAt ? 'waiting' : 'applied') : r.errors.length ? 'held' : 'none';
      return end(outcome, r.levelUp);
   };
   const { data: gateRow, error: gateError } = await admin.rpc('loan_growth_gate', { p_loan: loanId });
   if (!gateError && (gateRow as { reason?: string | null } | null)?.reason === 'not_deployed') return await viaStaging();

   const readBorrower = () => admin.from('users').select('id, cs, is_world_id, is_didit, created_at, market').eq('id', borrowerId).single();

   let { data: borrower, error: borrowerError } = await readBorrower();
   if (borrowerError || !borrower) {
      const message = `growth not checked: the borrower could not be read (${borrowerError?.message ?? 'not found'})`;
      return hold('failed', message, `⚠️ ${tag}: a loan was repaid but its growth was NOT checked (${message}). ${RERUN_HINT}`);
   }

   // The limit saved on the loan when it was requested (loans.limit_when_requested, a trigger on insert).
   // Usually on the row we were handed; when it isn't (a caller that selected fewer columns), read it. Null on
   // older loans: they fall back to limitWhenFunded (today's limit minus the spins applied since funding).
   let storedAtRequest = toNumber(loan.limit_when_requested as number | string | null | undefined);
   if (loan.limit_when_requested === undefined) {
      const { data: stored } = await admin.from('loans').select('limit_when_requested').eq('id', loanId).maybeSingle();
      storedAtRequest = toNumber((stored as { limit_when_requested?: number | string | null } | null)?.limit_when_requested ?? 0);
   }
   const paidAtIso = String(loan.repaid_at ?? loan.updated_at ?? new Date(now()).toISOString());
   const dueDate = String(loan.due_date);
   // "Move my due date": the reward windows count from the date before the borrower's own moves (as the database does).
   const dueTimezone = (loan.due_timezone as string | null | undefined) ?? null;
   const rewardDue = rewardDueDate(dueDate, loan.due_moved_days, dueTimezone);

   // Drawn once for this repayment; a retry after 'changed' keeps the same draw. (Only the first spin ladder
   // is drawn here; a tier spin is drawn by the database.)
   const drawn: { spin: number | null } = { spin: null };
   let lastSeenLimit: number | null = null;
   let ruleChanged = false;
   for (let attempt = 1; attempt <= LIMIT_WRITE_ATTEMPTS; attempt += 1) {
      if (attempt > 1) {
         ({ data: borrower, error: borrowerError } = await readBorrower());
         if (borrowerError || !borrower) {
            const message = `growth not applied: the borrower could not be read again (${borrowerError?.message ?? 'not found'})`;
            return hold('failed', message, `⚠️ ${tag}: a loan was repaid but its growth was NOT applied (${message}). ${RERUN_HINT}`);
         }
      }

      // The borrower's group and ceiling (app_private.limit_ceiling), read on every attempt: it sets the
      // rule, the step and how far the limit can grow. Every cap uses whole dollars (the same floor() as the
      // database, which reads its own copy again under the lock).
      const { data: ceilingRow, error: ceilingError } = await admin.rpc('limit_ceiling_for', { p_user: borrowerId });
      const info = (ceilingRow ?? null) as {
         ceiling?: number | string;
         group?: string | null;
         old_rule?: string;
         rule_override?: string | null;
      } | null;
      const capAt = Math.floor(toNumber(info?.ceiling ?? 0));
      // An answer with no "group" key at all comes from the function as it was before the ladder migration:
      // we don't know the rule, so nothing is raised.
      const groupKnown = info !== null && Object.prototype.hasOwnProperty.call(info, 'group');
      const ceilingReadable = !ceilingError && capAt > 0 && groupKnown;
      // (Spec 6j, rule_override 'budget': the database swaps in tier 2's numbers itself; the rule is still
      // the tier rule, so nothing changes here.)
      const group = ladderGroup(info?.group);
      const joinedAt = (borrower.created_at as string | null | undefined) ?? null;
      const rule: GrowthRule = growthRuleFor(
         { group: (group?.id ?? null) as LadderGroupId | null, oldRule: info?.old_rule === 'spin' ? 'spin' : 'step' },
         fundedAt,
         now()
      );
      // The tier rule: the database decides full-limit, timing and amount (see the top of this file).
      const tierRule = rule === 'budget' && ceilingReadable;

      const current = getEffectiveCreditLimit(borrower.cs, true);
      // The limit this loan is measured against: what was saved when they asked for it; for older loans,
      // today's limit minus the Limit Spin raises applied since funding (read again on every attempt: a spin
      // that opened between two tries must be taken off too).
      let fullLimitAgainst: number | null = storedAtRequest > 0 ? storedAtRequest : null;
      if (fullLimitAgainst === null) {
         const { data: spinRows } = await admin
            .from('limit_boost_spins')
            .select('loan_id, unlocks_at, applied_at, from_limit, to_limit')
            .eq('user_id', borrowerId)
            .order('unlocks_at', { ascending: false })
            .limit(50);
         fullLimitAgainst = limitWhenFunded(current, fundedAt, Array.isArray(spinRows) ? (spinRows as SpinRow[]) : []);
      }
      const evaluation = evaluateCreditProgression({
         // Pay-any-time loans count whenever they are paid. Ceiling unreadable: judge by the most lenient
         // rule (any time) so a real level-up reaches the HOLD below instead of being dropped silently.
         lowIncome: rule !== 'step' || !ceilingReadable,
         currentLimit: borrower.cs ?? 0,
         fullLimitAgainst,
         // Any supported identity method grants verified status for credit progression, mirroring the
         // frontend isUserVerified(). Didit is the majority path; gating on World ID alone stalled
         // Didit-verified borrowers' credit-limit growth (this is the authoritative writer).
         isVerified: borrower.is_world_id === 'ACTIVE' || borrower.is_didit === 'ACTIVE',
         repaidAmount: toNumber(loan.repaid_amount as number | string | null),
         totalRepaymentAmount: toNumber(loan.total_repayment_amount as number | string | null),
         loanAmount: toNumber(loan.loan_amount as number | string | null),
         dueDate,
         rewardDueDate: rewardDue,
         dueTimezone,
         paidAt: paidAtIso,
         fundedAt,
         joinedAt,
         // Indonesia (users.market = 'ID') is exempt from the on-time requirement: a late repayment in the
         // loan's second half still reaches the database, which gives the +$10 step as before.
         market: (borrower.market as string | null | undefined) ?? null,
         // Early repay = play to grow (20261202080000): the database decides it from its own switch
         // (early_rule_all_from), so clearing that setting rolls growth back with no deploy. A repayment it
         // finds too early comes back 'none' / too_early: nothing raised, no claim, no claim message.
         earlyRuleForAll: false
      });

      // The tier rule needs only "verified and fully repaid" from this file; everything else is the database's.
      const proceed = tierRule ? evaluation.isFullyRepaid && (borrower.is_world_id === 'ACTIVE' || borrower.is_didit === 'ACTIVE') : evaluation.shouldLevelUp;
      if (!proceed) {
         // First look: simply not a level-up. After 'changed': the limit (or the rule) moved under this
         // repayment and the loan no longer counts, so say so rather than drop it silently.
         if (attempt > 1) {
            const message = ruleChanged
               ? `growth skipped: the borrower's rule changed during this repayment and this loan no longer counts under it`
               : `level-up skipped: the limit changed from $${lastSeenLimit ?? '?'} to $${borrower.cs ?? '?'} during this repayment and this loan no longer counts against it`;
            return hold(
               'held',
               message,
               `⚠️ ${tag}: a full-limit loan was repaid in full but the borrower was NOT levelled up (${message}). Check the loan. If it should count: ${RERUN_HINT}`
            );
         }
         return end('not_eligible');
      }

      // No ceiling read = no raise: hold it and tell the team (a raise past someone's ceiling can't be undone).
      if (!ceilingReadable) {
         const why = ceilingError?.message ?? (capAt > 0 ? 'the ladder migration is not applied (no group in the answer)' : 'empty');
         const message = `level-up held: income ceiling couldn't be read (${why})`;
         return hold('held', message, `⚠️ ${tag}: a full-limit loan was repaid but the level-up was HELD (${message}). ${RERUN_HINT}`);
      }

      // No funding time: no rule can be chosen for the loan (the rule goes by when it was funded).
      if (!fundedAt || !Number.isFinite(Date.parse(fundedAt))) {
         const message = 'level-up held: the loan has no funding time';
         return hold(
            'held',
            message,
            `⚠️ ${tag}: a full-limit loan was repaid but the level-up was HELD (${message}). Fix the loan's funding time, then: ${RERUN_HINT}`
         );
      }

      // The kind of growth, and what it would add at most (the database decides the real amount).
      let kind: Kind;
      let target: number;
      let draw: number | null = null;
      if (rule === 'step') {
         kind = 'step';
         target = getIncomeNextLimit(current, capAt, joinedAt, fundedAt, 'step');
      } else if (rule === 'old_spin') {
         kind = 'spin';
         if (drawn.spin === null) drawn.spin = drawLimitSpin(rng);
         draw = drawn.spin;
         target = capTo(current, draw, capAt);
      } else {
         // The tier rule. Which case it is, is the database's decision (its own clock:
         // app_private.loan_reward_from_at, the 7-day floor, on time or not); this is only our reading, for
         // the team alerts below. No draw is sent: a tier spin is drawn by the database.
         const secondHalf = fullRaiseFromAt(fundedAt, rewardDue, dueTimezone, group?.id ?? null);
         const paid = Date.parse(paidAtIso);
         kind = secondHalf !== null && Number.isFinite(paid) && paid >= secondHalf.getTime() ? 'full' : 'early';
         target = capTo(current, kind === 'full' ? (group?.step ?? 0) : (group?.earlyMax ?? 0), capAt);
      }
      // Already at (or above) their ceiling: nothing to win (no spin row; a banked +$1 stays banked). On the
      // tier rule the loan still goes to the database: it counts the repayment for the sure path. Tier 1 (no
      // growth) goes too: the database records on the loan that it earned nothing, so it can never be re-run
      // into a raise after their tier changes.
      if (target <= current && !tierRule && group?.id !== 'g1') return end('none');
      const wouldBe =
         kind === 'step' || kind === 'spin'
            ? `$${current} → $${target}`
            : kind === 'early'
              ? `by one spin (at most $${current} → $${target}, and most spins add nothing)`
              : `$${current} → up to $${target}`;

      const expected = toNumber(borrower.cs ?? STARTING_CREDIT_LIMIT);
      const { data, error } = await admin.rpc('apply_loan_progression', {
         p_loan: loanId,
         p_kind: kind,
         p_expected_cs: expected,
         p_step_to: kind === 'step' ? target : null,
         p_drawn: draw
      });
      // Never fall back to writing the limit here: the database step is the only writer.
      if (error) {
         const message = `growth step failed: ${error.message ?? String(error)}`;
         return hold(
            'failed',
            message,
            `⚠️ ${tag}: a full-limit loan was repaid but its growth was NOT applied (${message}). ${RERUN_HINT}`
         );
      }
      const answer = (data ?? { status: 'skip' }) as ProgressionAnswer;
      const from = toNumber(answer.from_limit ?? current);
      const to = toNumber(answer.to_limit ?? target);
      switch (answer.status) {
         case 'applied':
            return end('applied', {
               fromLimit: from,
               toLimit: to,
               spin: Boolean(answer.spin),
               ...(answer.claim ? { claim: true } : {}),
               ...(answer.kind === 'grace' ? { grace: true as const } : {}),
               ...(answer.auto === true ? { auto: true as const } : {})
            });
         case 'waiting':
            return end('waiting', {
               fromLimit: from,
               toLimit: to,
               spin: true,
               unlocksAt: new Date(String(answer.unlocks_at)).toISOString()
            });
         case 'already':
            // This loan grew before (a repeated follow-up): the saved numbers, never a second raise or draw.
            return end('already', fromSaved(answer));
         case 'paused':
            // Growth paused (the refund flow sets it; the DATABASE says so, under the lock): no raise, no spin,
            // nothing recorded on the loan, so it can still grow once the team unpauses and re-runs it.
            await alert(
               `⏸️ ${tag}: Growth is paused for this borrower. This repayment would have grown their limit ${wouldBe}. Unpause growth on their user page in admin, then: ${RERUN_HINT}`
            );
            return end('paused');
         case 'not_approved':
            // Not an approved borrower right now: a step isn't applied (a spin would have been saved waiting).
            await alert(
               `⚠️ ${tag}: the borrower is not approved (${answer.access ?? 'no status'}); this repayment would have grown their limit ${wouldBe}. Not applied. If they are approved again: ${RERUN_HINT}`
            );
            return end('not_approved');
         case 'changed':
            // Another writer moved the limit (a referral, an admin edit, a spin opening), or the borrower's
            // group changed between our read and the lock: look again.
            if (answer.reason === 'rule') ruleChanged = true;
            else lastSeenLimit = borrower.cs ?? null;
            continue;
         case 'none':
            // Nothing to add: at the cap, the month is used up, a lost spin, paid late, tier 1. Recorded on
            // the loan. Under 7 days after funding: the loan simply does not count. (Paid within the 48-hour
            // grace with only half a dollar to give: reason 'grace_half_saved', the half is saved.)
            return end(answer.reason === 'too_early' || answer.reason === 'not_verified' ? 'not_eligible' : 'none');
         default: {
            // 'skip': the database would not touch this loan (refunded, not Paid, not a full-limit loan, no
            // funding time, no ceiling, or repaid before the new functions took over).
            if (answer.reason === 'not_deployed') {
               // "Functions deployed at" is not set yet (the gate read above failed, or it was closed just now):
               // the database wrote nothing. Staging's growth code decides, exactly as before the ladder.
               return await viaStaging();
            }
            if (answer.reason === 'backfill_pending') {
               // Deploy order (DEPLOY_NOTES): held loans are released only after the backfill has marked what
               // the old code already raised. Nothing is lost; the hold stays recorded.
               const message = 'growth held: the deploy backfill has not been run yet (app_private.backfill_window_progressions)';
               errors.push({ type: 'credit_progression', message });
               return end('held');
            }
            if (answer.reason === 'before_deploy') {
               // Repaid while the OLD code was still running: it may already have raised the limit, with no
               // marker. Never re-run blindly; a person checks and allows it. No hold is recorded for it.
               const message =
                  'growth not applied: this loan was repaid before the new growth functions took over, so the old code may already have grown the limit for it';
               return hold(
                  'held',
                  message,
                  `⚠️ ${tag}: ${message}. Check by hand whether their limit already went up for this loan. Only if it did NOT: allow the loan in admin (admin_allow_loan_growth, with a note), then: ${RERUN_HINT}`,
                  false
               );
            }
            if (answer.reason === 'lender_linked') {
               // Funded by the borrower's own other account. A re-run alone answers the same again: a person checks first.
               return hold(
                  'held',
                  'level-up held',
                  `⚠️ ${tag}: a full-limit loan was repaid but the level-up was HELD: ${LINKED_LENDER_HELD}. A re-run alone will hold it again. Check who the lender is. Only if they are two different people: allow the loan (admin_allow_loan_growth, with a note), then: ${RERUN_HINT}`,
                  true,
                  LINKED_LENDER_HELD
               );
            }
            // The tier rule sends every fully repaid loan; one smaller than the limit is an ordinary answer
            // (it was still counted for the sure path), not a problem.
            if (tierRule && answer.reason === 'not_full_limit') return end('not_eligible');
            if (answer.reason && answer.reason !== 'loan') {
               const message = `level-up held: the database skipped this loan (${answer.reason})`;
               return hold(
                  'held',
                  message,
                  `⚠️ ${tag}: a full-limit loan was repaid but the level-up was HELD (${message}). ${RERUN_HINT}`
               );
            }
            return end('none');
         }
      }
   }

   const message = `level-up not applied: the limit kept changing during this repayment (${LIMIT_WRITE_ATTEMPTS} tries)`;
   return hold(
      'held',
      message,
      `⚠️ ${tag}: a full-limit loan was repaid in full but the borrower was NOT levelled up (${message}). ${RERUN_HINT}`
   );
};

/**
 * Admin: run the growth step again for ONE loan (after growth was held: paused, not approved, an error, a
 * limit that kept changing, a ceiling that could not be read). Safe to press twice: a loan grows at most
 * once (the database's per-loan marker), and a loan that already grew just reports its saved numbers.
 * Refuses a loan that is not fully paid, or was refunded, and a loan that has neither a recorded hold nor a
 * repayment after the new functions took over (public.loan_growth_gate; the database refuses those too).
 */
export const rerunLoanGrowth = async (
   admin: Admin,
   loanId: string,
   deps: CreditProgressionDeps = {}
): Promise<{
   ok: boolean;
   outcome: ProgressionOutcome | 'refused';
   summary: string;
   levelUp: CreditLevelUp | null;
   errors: SideEffectError[];
}> => {
   const refused = (summary: string) => ({ ok: false, outcome: 'refused' as const, summary, levelUp: null, errors: [] });
   const { data: loan, error } = await admin.from('loans').select('*').eq('id', loanId).maybeSingle();
   if (error) return refused(`Couldn't read the loan (${error.message}). Nothing changed.`);
   if (!loan) return refused('Loan not found. Nothing changed.');
   if (loan.refunded_at) return refused('This loan was refunded: it never grows a limit. Nothing changed.');
   if (loan.repayment_status !== 'Paid') return refused('This loan is not fully paid yet, so it cannot grow a limit. Nothing changed.');
   // Only a loan with a recorded hold, or repaid after the new functions took over, may be re-run (a loan the
   // old code handled may already have grown). A loan that already has its marker just reports it, below.
   const { data: done } = await admin.rpc('loan_progression_done', { p_loan: loanId });
   if (!done) {
      const { data: gate, error: gateError } = await admin.rpc('loan_growth_gate', { p_loan: loanId });
      if (gateError) return refused(`Couldn't check whether this loan may be re-run (${gateError.message}). Nothing changed.`);
      const why = (gate as { reason?: string } | null)?.reason;
      if (why === 'not_deployed') {
         return refused('The new growth functions are not switched on yet ("functions deployed at" is not set). Finish the deploy first. Nothing changed.');
      }
      if (why === 'backfill_pending') {
         return refused('Run the deploy backfill first (app_private.backfill_window_progressions): held loans are released only after it. Nothing changed.');
      }
      if (!(gate as { allowed?: boolean } | null)?.allowed) {
         return refused(
            'This loan was repaid before the new growth functions took over and has no recorded hold: the old code may already have grown the limit for it. Check by hand; if it did not grow, allow the loan first (with a note), then run this again. Nothing changed.'
         );
      }
   }
   const result = await applyCreditProgression(admin, loan as Record<string, unknown>, deps);
   const up = result.levelUp;
   const last = result.errors.length ? result.errors[result.errors.length - 1].message : null;
   const summaries: Record<ProgressionOutcome, string> = {
      applied: up
         ? (up.claim
              ? `Earned +$${up.toLimit - up.fromLimit} ($${up.fromLimit} → $${up.toLimit}). It is waiting for the borrower to tap Claim; the stored limit has not changed yet.`
              : `Limit grew $${up.fromLimit} → $${up.toLimit}.`) + (up.grace ? ' Paid within the 48-hour grace: half step.' : '')
         : 'Applied.',
      waiting: up
         ? `A spin was saved; it opens ${up.unlocksAt ?? 'later'}. The limit has not changed yet.`
         : 'A spin was saved to open later.',
      already: up
         ? `This loan already had its growth ($${up.fromLimit} → $${up.toLimit}${up.unlocksAt ? ', spin still waiting' : ''}). Nothing changed.`
         : 'This loan was already looked at and had nothing to add. Nothing changed.',
      none: 'Nothing to add: they are at their cap, this month’s growth is used up, the spin lost, the loan was paid late (within the 48-hour grace only half a dollar was due, and it is saved), or they are in the no-loan tier.',
      not_eligible: 'This loan does not grow the limit (not verified, smaller than their limit, or paid too early). Nothing changed.',
      paused: 'Growth is paused for this borrower. Unpause it first, then run this again. Nothing changed.',
      not_approved: 'The borrower is not approved right now, so the step was not applied. Nothing changed.',
      held: result.teamDetail
         ? `Not applied: ${result.teamDetail}. Check who the lender is; if they are two different people, allow the loan first (admin_allow_loan_growth, with a note), then run this again. Nothing changed.`
         : `Not applied: ${last ?? 'held'}. Nothing changed.`,
      failed: `Failed: ${last ?? 'error'}. Nothing changed.`
   };
   return {
      ok: result.outcome === 'applied' || result.outcome === 'waiting' || result.outcome === 'already',
      outcome: result.outcome,
      summary: summaries[result.outcome],
      levelUp: up,
      errors: result.errors
   };
};
