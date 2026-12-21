// STAGING'S growth code, frozen (fix round 2026-11-30, review): applyCreditProgression from
// _shared/repaymentFollowUps.ts as it is on staging (commit cabcbcba5), word for word, except that the
// Discord sender is passed in (so this file has no Deno or network import and vitest can load it) and the
// name. It runs ONLY while the ladder gate is closed: _shared/creditProgression.ts calls it when
// public.loan_growth_gate (or the growth step itself) answers "not_deployed". So until a person runs
// app_private.ladder_mark_functions_deployed() (DEPLOY_NOTES G1) a repayment grows a limit exactly as on
// staging, whichever edge function code is deployed, and nothing is held. The ladder's backfill
// (app_private.backfill_window_progressions, G2) then marks what this code raised, and every loan repaid
// before the gate opened stays this code's ('before_deploy'). Delete this file and creditAndPointsStaging.ts
// once the gate is open on live. Since "Move my due date" (#2412) too early reads the reward due date (the due date
// before the borrower's own moves), as the live code does; late keeps the real one.
import {
   drawLimitSpin,
   earnsLimitSpin,
   evaluateCreditProgression,
   getCreditTrack,
   getEffectiveCreditLimit,
   getIncomeNextLimit,
   limitSpinUnlockAt,
   LOW_INCOME_CEILING,
   MAX_CREDIT_LIMIT,
   toNumber
} from './creditAndPointsStaging.ts';
import { rewardDueDate } from './rewardDueDate.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

export type SideEffectError = { type: 'award_points' | 'loan_notification' | 'credit_progression'; message: string };
// unlocksAt: a Limit Spin paid before day 3 waits until then (the limit isn't raised yet).
export type CreditLevelUp = { fromLimit: number; toLimit: number; spin?: boolean; unlocksAt?: string };

// On a fully-repaid full-limit loan, level up the borrower's credit limit. (The limit the loan was
// measured against is recorded by public.record_loan_payment in the same update that marks it Paid.)
export const applyStagingCreditProgression = async (
   admin: Admin,
   loan: Record<string, unknown>,
   postDiscord: (message: { content: string }, opts: { prefer: string[] }) => Promise<unknown>
): Promise<{ errors: SideEffectError[]; levelUp: CreditLevelUp | null }> => {
   const errors: SideEffectError[] = [];
   const borrowerId = loan.borrower_user_id as string | null;
   if (!borrowerId || !loan.due_date) return { errors, levelUp: null };

   const { data: borrower, error: borrowerError } = await admin
      .from('users')
      .select('id, cs, is_world_id, is_didit, created_at')
      .eq('id', borrowerId)
      .single();
   if (borrowerError || !borrower) {
      errors.push({ type: 'credit_progression', message: borrowerError?.message ?? 'Borrower not found' });
      return { errors, levelUp: null };
   }

   // Income ceiling (migrations 20261127010000 / 20261127030000), read first: it sets how far the limit can
   // grow, the step, and (low income) that a repayment counts any time (its spin unlocks on day 3).
   const { data: ceilingRow, error: ceilingError } = await admin.rpc('limit_ceiling_for', { p_user: borrower.id });
   const ceiling = toNumber((ceilingRow as { ceiling?: number | string } | null)?.ceiling ?? 0);
   const lowIncome = ceiling > 0 && ceiling <= LOW_INCOME_CEILING && getCreditTrack(borrower.created_at ?? null) === 'B';

   const evaluation = evaluateCreditProgression({
      // Ceiling unreadable: judge by the most lenient rule (any time) so a real level-up reaches the HOLD below.
      lowIncome: lowIncome || Boolean(ceilingError),
      currentLimit: borrower.cs ?? 0,
      // Any supported identity method grants verified status for credit progression, mirroring the
      // frontend isUserVerified(). Didit is the majority path; gating on World ID alone stalled
      // Didit-verified borrowers' credit-limit growth (this is the authoritative writer).
      isVerified: borrower.is_world_id === 'ACTIVE' || borrower.is_didit === 'ACTIVE',
      repaidAmount: toNumber(loan.repaid_amount as number | string | null),
      totalRepaymentAmount: toNumber(loan.total_repayment_amount as number | string | null),
      loanAmount: toNumber(loan.loan_amount as number | string | null),
      dueDate: String(loan.due_date),
      dueTimezone: (loan.due_timezone as string | null | undefined) ?? null,
      rewardDueDate: rewardDueDate(String(loan.due_date), loan.due_moved_days, (loan.due_timezone as string | null | undefined) ?? null),
      paidAt: String(loan.repaid_at ?? loan.updated_at ?? new Date().toISOString()),
      fundedAt: (loan.funded_at as string | null | undefined) ?? null,
      joinedAt: (borrower.created_at as string | null | undefined) ?? null
   });

   if (!evaluation.shouldLevelUp) return { errors, levelUp: null };

   // No ceiling read = no raise: hold it and tell the team (a raise past someone's ceiling can't be undone).
   if (ceilingError || !(ceiling > 0)) {
      const message = `level-up held: income ceiling couldn't be read (${ceilingError?.message ?? 'empty'})`;
      errors.push({ type: 'credit_progression', message });
      await postDiscord(
         {
            content: `⚠️ ${loan.tracking_id}: a full-limit loan was repaid but the level-up was HELD (${message}). Check their limit and raise by hand.`
         },
         { prefer: ['DISCORD_REPAY_WEBHOOK_URL'] }
      );
      return { errors, levelUp: null };
   }
   // Their income ladder (getIncomeNextLimit): the step and the top both follow their income. Never lowers.
   const current = getEffectiveCreditLimit(borrower.cs, true);
   const fundedAt = (loan.funded_at as string | null | undefined) ?? null;
   // Low income: a Limit Spin decides the raise (+$2 usually, up to +$5), never past their ceiling.
   const spin = earnsLimitSpin(ceiling, borrower.created_at ?? null, fundedAt) ? drawLimitSpin() : null;
   // A Shark bonus they saved by beating level 3 of Shark Chomp after their last spin (chomp_level_reward):
   // +$1 on this spin, still never past the ceiling. Used up once the spin is saved.
   let sharkBonus = 0;
   if (spin !== null) {
      const { data: bank } = await admin.from('limit_spin_bonus_bank').select('user_id').eq('user_id', borrower.id).maybeSingle();
      sharkBonus = bank ? 1 : 0;
   }
   const useBank = async () => {
      if (sharkBonus) await admin.from('limit_spin_bonus_bank').delete().eq('user_id', borrower.id);
   };
   const nextLimit =
      spin !== null
         ? Math.max(current, Math.min(current + spin + sharkBonus, ceiling, MAX_CREDIT_LIMIT))
         : getIncomeNextLimit(current, ceiling, borrower.created_at ?? null, fundedAt);
   if (nextLimit <= current) return { errors, levelUp: null };

   // Paid before day 3: the spin waits. Drawn now and saved; app_private.unlock_limit_spins (cron) raises
   // the limit at unlocks_at, which also sends "your spin is ready" (admin-messenger limit_up).
   const unlockAt = spin !== null ? limitSpinUnlockAt(fundedAt) : null;
   if (spin !== null && unlockAt && unlockAt.getTime() > Date.now()) {
      const { error: waitError } = await admin.from('limit_boost_spins').insert({
         user_id: borrower.id,
         loan_id: (loan.id as string | undefined) ?? null,
         drawn: spin,
         bonus: sharkBonus,
         from_limit: current,
         to_limit: nextLimit,
         unlocks_at: unlockAt.toISOString(),
         applied_at: null,
         waited: true
      });
      // 23505: this loan's spin is already saved (a repeated follow-up), nothing to add.
      if (waitError && waitError.code !== '23505') {
         const message = `waiting spin not saved: ${waitError.message}`;
         errors.push({ type: 'credit_progression', message });
         await postDiscord(
            { content: `⚠️ ${loan.tracking_id}: a Limit Spin was earned but NOT saved (${message}). Raise their limit by hand on day 3.` },
            { prefer: ['DISCORD_REPAY_WEBHOOK_URL'] }
         );
         return { errors, levelUp: null };
      }
      if (!waitError) await useBank();
      return { errors, levelUp: { fromLimit: current, toLimit: nextLimit, spin: true, unlocksAt: unlockAt.toISOString() } };
   }

   // Compare-and-set on the limit we evaluated against: if two final repayments race, only the
   // first raises the limit, so one full-limit loan can never level a borrower up twice.
   const levelUp = admin.from('users').update({ cs: nextLimit }).eq('id', borrower.id);
   const { data: leveled, error: userUpdateError } = await (
      borrower.cs === null ? levelUp.is('cs', null) : levelUp.eq('cs', borrower.cs)
   ).select('id');
   if (userUpdateError) {
      errors.push({ type: 'credit_progression', message: userUpdateError.message });
      return { errors, levelUp: null };
   }
   if (!leveled?.length) {
      // The limit changed between reading and writing (a referral, an admin edit, a race). The borrower
      // earned this level-up, so don't lose it silently: tell the team to look.
      const { data: nowRow } = await admin.from('users').select('cs').eq('id', borrower.id).maybeSingle();
      const message = `level-up skipped: the limit changed from $${borrower.cs ?? '?'} to $${nowRow?.cs ?? '?'} during this repayment`;
      errors.push({ type: 'credit_progression', message });
      await postDiscord(
         {
            content: `⚠️ ${loan.tracking_id}: a full-limit loan was repaid in full but the borrower was NOT levelled up (${message}). Check their limit.`
         },
         { prefer: ['DISCORD_REPAY_WEBHOOK_URL'] }
      );
      return { errors, levelUp: null };
   }
   if (spin !== null) {
      // The app's wheel lands on this (paid screen, or a "You earned a spin" card on home if they missed it).
      const { error: spinError } = await admin.from('limit_boost_spins').insert({
         user_id: borrower.id,
         loan_id: (loan.id as string | undefined) ?? null,
         drawn: spin,
         bonus: sharkBonus,
         from_limit: current,
         to_limit: nextLimit
      });
      if (spinError) errors.push({ type: 'credit_progression', message: `limit spin not saved: ${spinError.message}` });
      // The raise already includes the bonus, so it's used up even if the row didn't save.
      await useBank();
   }
   return { errors, levelUp: { fromLimit: current, toLimit: nextLimit, spin: spin !== null } };
};
