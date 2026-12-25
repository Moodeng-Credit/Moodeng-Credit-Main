import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { evaluateCreditProgression } from '@/lib/creditLeveling';

import * as server from '../../supabase/functions/_shared/creditAndPoints.ts';
import {
   applyCreditProgression,
   LIMIT_WRITE_ATTEMPTS,
   limitWhenFunded,
   RERUN_HINT,
   rerunLoanGrowth
} from '../../supabase/functions/_shared/creditProgression.ts';
import { applyStagingCreditProgression } from '../../supabase/functions/_shared/creditProgressionStaging.ts';
import { EARLY_RULE_ALL_FROM as EARLY_RULE_ALL_FROM_APP, earlyRuleCutover as earlyRuleCutoverApp } from '@/lib/creditLeveling';
import {
   EARLY_RULE_ALL_FROM as EARLY_RULE_ALL_FROM_SERVER,
   earlyRuleCutover as earlyRuleCutoverServer
} from '../../supabase/functions/_shared/creditAndPoints.ts';

// These tests pin the growth rules from BEFORE the early-rule-for-all cutover (migration 20261202080000,
// EARLY_RULE_ALL_FROM): their repayments are dated after it, so it is switched off for this file, as clearing
// the server's setting would. src/test/earlyRepayPlay.test.ts tests the cutover itself.
beforeAll(() => {
   earlyRuleCutoverApp.at = Infinity;
   earlyRuleCutoverServer.at = Infinity;
});
afterAll(() => {
   earlyRuleCutoverApp.at = EARLY_RULE_ALL_FROM_APP;
   earlyRuleCutoverServer.at = EARLY_RULE_ALL_FROM_SERVER;
});

// The whole credit-progression decision after a repayment (the tier rule, a +$10 step, or the first spin
// ladder), run against a tiny in-memory stand-in for the database: one named case per kind of borrower. No
// real people, no network. The stand-in's growth step follows the SQL function check for check, in the same
// order; the SQL itself is tested in supabase/tests/ladder5.test.sql.

type Row = Record<string, unknown>;
type Tables = {
   users: Row[];
   limit_boost_spins: Row[];
   /** One row per borrower with saved +$1s: { user_id, amount }. */
   limit_spin_bonus_bank: Row[];
   loans: Row[];
   loan_progressions: Row[];
   /** Raises waiting for the borrower's "Claim" tap (spec 6p). Only written when db.claimsOn. */
   limit_claims: Row[];
   /** Raises that are neither a spin nor a step (here: the sure path's +$1): { user_id, kind, amount, created_at }. */
   limit_budget_extras: Row[];
   /** The sure path: { user_id, notches, repaid_count }. */
   limit_sure_state: Row[];
   /** The sure path's once-per-loan events: { kind, ref }. */
   limit_sure_events: Row[];
};
/** The 48-hour grace (spec 6w), kept apart from Tables (the fake admin's tables). Missing = none. */
type GraceTables = {
   /** The saved half dollar: { user_id, halves (0 | 1) }. */
   limit_half_steps?: Row[];
   /** One row per loan repaid in grace: { loan_id, user_id, would_step, paid, halves_before, halves_after }. */
   loan_grace_steps?: Row[];
};
type Db = Tables & GraceTables & {
   /** What app_private.limit_ceiling answers for the borrower: the database's own picture. */
   ceiling: number | null;
   /** Their tier (g1..g5); null = a legacy joiner or Indonesia; undefined = the function from before the ladder migration (no "group" key). */
   group: server.LadderGroupId | null | undefined;
   oldRule: 'spin' | 'step';
   ceilingError?: { message: string } | null;
   /** Makes the spin insert inside apply_loan_progression fail (the whole call rolls back). */
   spinInsertError?: { code?: string; message: string } | null;
   /** apply_loan_progression itself errors (down, or not deployed yet). */
   rpcError?: { code?: string; message: string } | null;
   /** loan_progression_done errors (the "ask first" read). */
   doneError?: { message: string } | null;
   /** The users read fails. */
   usersError?: { message: string } | null;
   /** Runs just before every apply_loan_progression call, to play another writer getting there first. */
   beforeProgression?: (db: Db, call: number) => void | Promise<void>;
   progressionCalls: number;
   /** false = the loan was repaid before the new functions took over (the deploy window). */
   gateAllowed?: boolean;
   /** true = "functions deployed at" is not set yet: the database writes nothing; staging's code runs (and may write users.cs, spins, the bank). */
   notDeployed?: boolean;
   /** Holds (public.loan_growth_holds): recorded by the growth step itself or through record_loan_growth_hold. */
   holds: { loan: string; reason: string }[];
   /** How many times the list of spins was read (S5: once per attempt). */
   spinListReads: number;
   nowIso: string;
   /**
    * The tier spin's roll (0 <= roll < 1). The real function takes a random one (app_private.random_unit);
    * here the test case says what it is. Default: LOSE.
    */
   roll?: number | (() => number);
   /** The loan's lender is the borrower or an account linked to them (migration 20261225210300). */
   linkedLender?: boolean;
   /** Spec 6p switch (telegram_bot_settings limit_claims). Default here: OFF = every raise goes straight onto users.cs. */
   claimsOn?: boolean;
};

const HOURS_72 = 72 * 3_600_000;
const DAYS_30 = 30 * 86_400_000;
const DAY_MS = 86_400_000;
const num = (value: unknown) => Number(value ?? 0);

// ── The numbers, read out of the migration itself (no further hand-written copy) ─────────────────────────
const MIGRATION = readFileSync(join(__dirname, '../../supabase/migrations/20261129100000_ladder_five_groups.sql'), 'utf8');
const sqlBetween = (from: string, to: string): string => {
   const start = MIGRATION.indexOf(from);
   const end = MIGRATION.indexOf(to, start + from.length);
   if (start < 0 || end < 0) throw new Error(`migration text not found: ${from}`);
   return MIGRATION.slice(start, end);
};
type SqlGroup = {
   tier: number;
   top: number | null;
   mode: 'budget' | 'none';
   budget: number | null;
   step: number | null;
   earlyMax: number | null;
};
const sqlValue = (text: string): number | null => {
   const clean = text.trim().replace(/::\w+$/, '');
   return clean === 'null' ? null : Number(clean);
};
// app_private.ladder_groups(): ('g2', 2, 'STARTER', 10000, 10, 25, 'budget', 3, 1, 1) = id, pos, name,
// min_php, start_usd, top_usd, mode, budget_usd, step_usd, early_max.
const SQL_GROUPS: Record<string, SqlGroup> = Object.fromEntries(
   [
      ...sqlBetween('create function app_private.ladder_groups()', '$function$;').matchAll(
         /\('(g[1-5])'(?:::text)?, (\d), '[A-Z ]+'(?:::text)?, ([^)]+)\)/g
      )
   ].map((match) => {
      const [, , top, mode, budget, step, earlyMax] = match[3].split(',');
      return [
         match[1],
         {
            tier: Number(match[2]),
            top: sqlValue(top),
            mode: mode.includes('budget') ? 'budget' : 'none',
            budget: sqlValue(budget),
            step: sqlValue(step),
            earlyMax: sqlValue(earlyMax)
         } satisfies SqlGroup
      ];
   })
);
// app_private.ladder_rules(): the default settings (no row in public.ladder_settings).
const RULES_SQL = sqlBetween('create or replace function app_private.ladder_rules()', '$function$;');
const sqlRule = (key: string): number => {
   const found = RULES_SQL.match(new RegExp(`'${key}', (\\d+)`));
   if (!found) throw new Error(`ladder_rules default not found: ${key}`);
   return Number(found[1]);
};
const SQL_SPIN_ODDS: Record<string, { usd: number; pct: number }[]> = Object.fromEntries(
   ['g2', 'g3', 'g4', 'g5'].map((id) => {
      const line = RULES_SQL.match(new RegExp(`'${id}', jsonb_build_array\\((.*)`));
      if (!line) throw new Error(`ladder_rules spin odds not found: ${id}`);
      return [id, [...line[1].matchAll(/'usd', (\d+), 'pct', (\d+)/g)].map((odd) => ({ usd: Number(odd[1]), pct: Number(odd[2]) }))];
   })
);
const SQL_EARLY_MIN_DAYS = sqlRule('early_min_days');
const SQL_NOTCHES_FOR_BUMP = sqlRule('notches_for_bump');
const SQL_REPAY_EVERY = sqlRule('repay_every');
const SQL_LADDER5_FROM = Date.parse('2026-12-08T00:00:00+07:00');
const SQL_FIRST_SPIN_FROM = Date.parse('2026-11-28T00:00:00+07:00');
const SQL_SECOND_HALF_FROM = Date.parse('2026-11-27T00:00:00+07:00');
const SQL_LEGACY_BEFORE = Date.parse('2026-09-01T00:00:00+07:00');
/** A roll no tier wins on with the default odds (the largest winning share is 40%). */
const LOSE = 0.9;

// Mirrors app_private.spin_prize: the prize for a roll, 0 = "Try again next time".
const spinPrize = (group: string | null, roll: number): number => {
   const max = group ? (SQL_GROUPS[group]?.earlyMax ?? null) : null;
   const odds = group ? SQL_SPIN_ODDS[group] : undefined;
   if (max === null || max <= 0 || !(roll >= 0 && roll < 1) || !odds) return 0;
   let at = 0;
   for (const odd of odds) {
      const pct = Math.min(Math.max(odd.pct, 0), 100 - at);
      if (odd.usd >= 1 && roll * 100 >= at && roll * 100 < at + pct) return Math.min(odd.usd, max);
      at += pct;
   }
   return 0;
};

// Mirrors app_private.effective_limit: none saved (or zero) = 15, never under 10, never over 135.
const effectiveLimit = (cs: unknown): number => (cs == null || num(cs) <= 0 ? 15 : Math.min(Math.max(num(cs), 10), 135));

// Mirrors app_private.next_spin_open_at (migration 20261128190100_limit_spin_hardening.sql): 72h after
// funding, and 72h after the latest of the borrower's OTHER spins (applied with a raise -> applied_at;
// waiting -> unlocks_at; closed with no raise, a lost spin included -> not counted).
const nextSpinOpenAt = (spins: Row[], userId: string, fundedAt: unknown, excludeLoan: unknown): number | null => {
   const funded = fundedAt ? Date.parse(String(fundedAt)) : Number.NaN;
   const marks = spins
      .filter((s) => s.user_id === userId && s.loan_id !== excludeLoan)
      .map((s) => (s.applied_at == null ? s.unlocks_at : num(s.to_limit) > num(s.from_limit) ? s.applied_at : null))
      .filter((at) => at != null)
      .map((at) => Date.parse(String(at)));
   const latest = marks.length ? Math.max(...marks) : Number.NaN;
   const candidates = [funded + HOURS_72, latest + HOURS_72].filter(Number.isFinite);
   return candidates.length ? Math.max(...candidates) : null;
};

// Mirrors app_private.spin_budget_used ("used this month"), without app_private.unmarked_raises (raises the
// old code made with no marker: deploy-window only, tested in SQL). The window is the last 30 days, CLOSED:
// a raise exactly 30 days old still counts.
//   spin rows opened in the window -> the raise each gave; still waiting (withWaiting) -> drawn + bonus;
//   step markers -> the raise, by when it was written; limit_budget_extras -> their amount.
const budgetUsed = (t: Tables, userId: unknown, now: number, exceptSpin: Row | null, withWaiting: boolean): number =>
   t.limit_boost_spins
      .filter((s) => s.user_id === userId && s !== exceptSpin)
      .filter((s) => (s.applied_at == null ? withWaiting : Date.parse(String(s.applied_at)) >= now - DAYS_30))
      .reduce(
         (sum, s) => sum + (s.applied_at == null ? num(s.drawn) + num(s.bonus) : Math.max(num(s.to_limit) - num(s.from_limit), 0)),
         0
      ) +
   t.loan_progressions
      .filter((p) => p.user_id === userId && p.kind === 'step' && Date.parse(String(p.created_at)) >= now - DAYS_30)
      .reduce((sum, p) => sum + Math.max(num(p.to_limit) - num(p.from_limit), 0), 0) +
   t.limit_budget_extras
      .filter((e) => e.user_id === userId && Date.parse(String(e.created_at)) >= now - DAYS_30)
      .reduce((sum, e) => sum + num(e.amount), 0);

// Mirrors app_private.budget_frees_at: 30 days (and a second) after the oldest raise still inside the window.
const budgetFreesAt = (t: Tables, userId: unknown, now: number): number | null => {
   const times = [
      ...t.limit_boost_spins
         .filter((s) => s.user_id === userId && s.applied_at != null && num(s.to_limit) > num(s.from_limit))
         .map((s) => Date.parse(String(s.applied_at))),
      ...t.loan_progressions
         .filter((p) => p.user_id === userId && p.kind === 'step' && num(p.to_limit) > num(p.from_limit))
         .map((p) => Date.parse(String(p.created_at))),
      ...t.limit_budget_extras.filter((e) => e.user_id === userId).map((e) => Date.parse(String(e.created_at)))
   ].filter((at) => at >= now - DAYS_30);
   return times.length ? Math.min(...times) + DAYS_30 + 1000 : null;
};

// Mirrors app_private.pending_claims.
const pendingClaims = (t: Tables, userId: unknown): number =>
   t.limit_claims.filter((c) => c.user_id === userId && c.claimed_at == null).reduce((sum, c) => sum + num(c.amount), 0);

// Mirrors app_private.growth_budget as app_private.grows_on_tier reads it (without "rule_override", spec
// 6j: the pace engine is not modelled). Null = no tier growth: tier 1 (in the database: an explicit row of
// zeros, a cap of $0), legacy joiners, Indonesia.
const growthBudget = (db: Db): { budget: number; earlyMax: number; step: number; oddsGroup: string } | null => {
   const group = db.group ? SQL_GROUPS[db.group] : null;
   return group && group.mode === 'budget'
      ? { budget: group.budget as number, earlyMax: group.earlyMax as number, step: group.step as number, oddsGroup: db.group as string }
      : null;
};

// Mirrors app_private.grant_raise_at, THE ONE WRITER of an earned raise: a waiting claim (true) when the
// borrower is on the tier rules and the switch is on, else straight onto users.cs (false).
const grantRaise = (
   db: Db,
   t: Tables,
   user: Row,
   amount: number,
   source: string,
   ref: unknown,
   nowIso: string,
   claimable: boolean
): boolean => {
   if (!(amount > 0)) return false;
   if (claimable && db.claimsOn) {
      t.limit_claims.push({
         id: `claim-${t.limit_claims.length + 1}`,
         user_id: user.id,
         amount,
         source,
         ref,
         earned_at: nowIso,
         claimed_at: null
      });
      return true;
   }
   user.cs = Math.min(effectiveLimit(user.cs) + amount, 135);
   return false;
};

const bankAmount = (t: Tables, userId: unknown): number => num(t.limit_spin_bonus_bank.find((b) => b.user_id === userId)?.amount ?? 0);
// Mirrors app_private.bank_take_one / bank_put_one.
const bankTakeOne = (t: Tables, userId: unknown): boolean => {
   const row = t.limit_spin_bonus_bank.find((b) => b.user_id === userId);
   if (!row) return false;
   if (num(row.amount ?? 1) <= 1) t.limit_spin_bonus_bank = t.limit_spin_bonus_bank.filter((b) => b !== row);
   else row.amount = num(row.amount) - 1;
   return true;
};
const bankPutOne = (t: Tables, userId: unknown): void => {
   const row = t.limit_spin_bonus_bank.find((b) => b.user_id === userId);
   if (row) row.amount = Math.min(num(row.amount ?? 1) + 1, 20);
   else t.limit_spin_bonus_bank.push({ user_id: userId, amount: 1 });
};

// Mirrors app_private.loan_repay_counts: THE definition of a counted repayment. A real loan (not a test, not
// refunded) at the borrower's full usable limit (the limit saved when they asked, or today's when lower),
// fully paid on time, not sooner than 7 days after funding.
const loanRepayCounts = (loan: Row, cs: unknown): boolean => {
   if (!loan.borrower_user_id || loan.refunded_at || loan.is_test === true) return false;
   if (loan.repayment_status !== 'Paid' || !loan.repaid_at || !loan.funded_at) return false;
   const funded = Date.parse(String(loan.funded_at));
   const repaid = Date.parse(String(loan.repaid_at));
   if (repaid < funded + SQL_EARLY_MIN_DAYS * DAY_MS) return false;
   if (!server.isRepaidOnTime(String(loan.repaid_at), String(loan.due_date), loan.due_timezone as string | null)) return false;
   const atRequest = num(loan.limit_when_requested) > 0 ? loan.limit_when_requested : (loan.credit_limit_at_repayment ?? cs);
   return num(loan.loan_amount) >= Math.min(effectiveLimit(cs), effectiveLimit(atRequest));
};
// Mirrors app_private.repaid_lately_at (spec 6q): a counted repayment in the 30 days up to now. What the notch
// bar and the bank need before they give anything: games alone do not climb the ladder.
const repaidLately = (t: Tables, user: Row, now: number): boolean =>
   t.loans.some((l) => {
      if (l.borrower_user_id !== user.id || !l.repaid_at) return false;
      const repaid = Date.parse(String(l.repaid_at));
      return repaid > now - DAYS_30 && repaid <= now && loanRepayCounts(l, user.cs);
   });

// Mirrors app_private.sure_room_at, without "is a loan of theirs overdue" (the stand-in has no open loans).
const sureRoom = (db: Db, t: Tables, user: Row, now: number): boolean => {
   const budget = growthBudget(db);
   if (user.credit_progression_paused === true || user.loan_access_status !== 'approved' || !budget) return false;
   const at = effectiveLimit(user.cs) + pendingClaims(t, user.id);
   return at + 1 <= Math.min(Math.floor(num(db.ceiling)), 135) && budgetUsed(t, user.id, now, null, true) + 1 <= budget.budget;
};
// Mirrors app_private.sure_bump_at: one guaranteed +$1, or saved in the bank when it cannot be given now.
const sureBump = (db: Db, t: Tables, user: Row, ref: unknown, nowIso: string, bank: boolean): Row | null => {
   if (!growthBudget(db)) return null;
   const at = effectiveLimit(user.cs) + pendingClaims(t, user.id);
   if (!bank && sureRoom(db, t, user, Date.parse(nowIso))) {
      t.limit_budget_extras.push({ user_id: user.id, kind: 'sure', amount: 1, ref, created_at: nowIso });
      return { status: 'applied', from: at, to: at + 1, claim: grantRaise(db, t, user, 1, 'sure', ref, nowIso, true) };
   }
   bankPutOne(t, user.id);
   return { status: 'banked' };
};
// Mirrors app_private.sure_notch_at for a lost spin (notch_spin 1): each loan counts once; at
// notches_for_bump the notches reset and a guaranteed +$1 is given, but only to a borrower with a counted
// repayment in the last 30 days. Without one the bar stays full (nothing granted, nothing banked).
const sureNotch = (db: Db, t: Tables, user: Row, ref: unknown, nowIso: string): Row | null => {
   if (!growthBudget(db) || t.limit_sure_events.some((e) => e.kind === 'notch_spin' && e.ref === ref)) return null;
   t.limit_sure_events.push({ kind: 'notch_spin', ref });
   let state = t.limit_sure_state.find((s) => s.user_id === user.id);
   if (!state) t.limit_sure_state.push((state = { user_id: user.id, notches: 0, repaid_count: 0 }));
   state.notches = num(state.notches) + 1;
   if (num(state.notches) >= SQL_NOTCHES_FOR_BUMP) {
      if (!repaidLately(t, user, Date.parse(nowIso))) {
         state.notches = SQL_NOTCHES_FOR_BUMP;
         return { notches: SQL_NOTCHES_FOR_BUMP, need: SQL_NOTCHES_FOR_BUMP, needs_repay: true };
      }
      state.notches = 0;
      return { notches: 0, need: SQL_NOTCHES_FOR_BUMP, bump: sureBump(db, t, user, ref, nowIso, false) };
   }
   return { notches: state.notches, need: SQL_NOTCHES_FOR_BUMP };
};
// Mirrors app_private.sure_repaid_at: a repaid loan counted once: funded from the switch and a COUNTED
// repayment (full usable limit, on time, not sooner than 7 days after funding; never a smaller loan). Every
// 3rd gives a guaranteed +$1, and a notch bar that was full and waiting pays out ("bar").
const sureRepaid = (db: Db, t: Tables, loanId: unknown, nowIso: string, bank: boolean): Row | null => {
   const loan = t.loans.find((l) => l.id === loanId);
   if (!loan || !loan.borrower_user_id || !loan.funded_at) return null;
   if (Date.parse(String(loan.funded_at)) < SQL_LADDER5_FROM) return null;
   const user = t.users.find((u) => u.id === loan.borrower_user_id);
   if (!user || !growthBudget(db) || !loanRepayCounts(loan, user.cs)) return null;
   if (t.limit_sure_events.some((e) => e.kind === 'repaid' && e.ref === loanId)) return null;
   t.limit_sure_events.push({ kind: 'repaid', ref: loanId });
   let state = t.limit_sure_state.find((s) => s.user_id === user.id);
   if (!state) t.limit_sure_state.push((state = { user_id: user.id, notches: 0, repaid_count: 0 }));
   state.repaid_count = num(state.repaid_count) + 1;
   const out: Row = { count: state.repaid_count, every: SQL_REPAY_EVERY };
   let bump: Row | null = null;
   if (num(state.repaid_count) % SQL_REPAY_EVERY === 0) {
      bump = sureBump(db, t, user, loanId, nowIso, bank);
      out.bump = bump;
   }
   if (num(state.notches) >= SQL_NOTCHES_FOR_BUMP && repaidLately(t, user, Date.parse(nowIso))) {
      state.notches = 0;
      out.bar = sureBump(db, t, user, loanId, nowIso, bank || bump?.status === 'applied');
   }
   return out;
};

class RpcError extends Error {
   constructor(
      message: string,
      readonly code?: string
   ) {
      super(message);
   }
}

// Mirrors public.loan_progression_done.
const loanProgressionDone = (db: Tables, pLoan: unknown): Row | null => {
   const spinRow = db.limit_boost_spins.find((s) => s.loan_id === pLoan);
   const done = db.loan_progressions.find((p) => p.loan_id === pLoan);
   if (!done && !spinRow) return null;
   const kind = (done?.kind as string | undefined) ?? 'spin';
   return {
      status: 'already',
      kind,
      from_limit: spinRow?.from_limit ?? done?.from_limit,
      to_limit: spinRow?.to_limit ?? done?.to_limit,
      unlocks_at: spinRow?.unlocks_at ?? null,
      applied_at: spinRow?.applied_at ?? null,
      spin: kind === 'spin'
   };
};

const recordHold = (db: Db, loan: unknown, reason: string, replace: boolean): void => {
   const existing = db.holds.find((hold) => hold.loan === loan);
   if (!existing) db.holds.push({ loan: String(loan), reason });
   else if (replace) existing.reason = reason;
};

// A stand-in for app_private.apply_loan_progression_core_at (migration 20261129100000_ladder_five_groups.sql),
// written in the SAME ORDER as the SQL, check for check. Keep the two side by side when either changes. It
// works on `tx`, a copy of the tables the caller keeps only if nothing threw (one call = one transaction).
// The clock (p_now) is db.nowIso, the tier spin's roll (p_roll) is db.roll. The ceiling, the tier and the
// old rule are the database's own (db.ceiling / db.group / db.oldRule stand for app_private.limit_ceiling);
// the caller sends none of them.
// NOT modelled (tested in real SQL: supabase/tests/ladder5.test.sql, game_lucky_try.test.sql):
//   - the pace engine (pace_growth_hook, rule_override "budget" = tier 2's numbers for a while);
//   - 'backfill_pending' and raises the old code made with no marker (unmarked_raises);
//   - game wins and admin steps in the month's cap (no rows are ever put into limit_budget_extras for them);
//   - the 08:00-21:00 Manila window of the unlock job, held-spin alerts, test loans in limit_ceiling;
//   - "a loan of theirs is overdue" in the sure path's room check;
//   - two-payment schedules in "on time" and in the 48-hour grace (the loan's due_date is used);
//   - a paced loan repaid in grace (nothing, reason grace_paced; the pace engine is not modelled at all);
//   - resolving / stamping a recorded hold (only "a hold exists for this loan" is kept).
const applyLoanProgressionCore = (db: Db, tx: Tables & GraceTables, args: Row): Row => {
   const pLoan = args.p_loan;
   const pKind = args.p_kind;
   const pDrawn = args.p_drawn == null ? null : num(args.p_drawn);
   const nowIso = db.nowIso;
   const now = Date.parse(nowIso);
   const roll = typeof db.roll === 'function' ? db.roll() : (db.roll ?? LOSE);
   if (pKind !== 'step' && pKind !== 'spin' && pKind !== 'early' && pKind !== 'full')
      throw new RpcError('p_kind must be step, spin, early or full', '22023');
   if (pKind === 'step' && args.p_step_to == null) throw new RpcError('p_step_to is required for a step', '22023');
   if (pKind === 'spin' && (pDrawn === null || Math.floor(pDrawn) < 1)) throw new RpcError('p_drawn is required for a spin', '22023');
   if (!(roll >= 0 && roll < 1)) throw new RpcError('a roll in [0, 1) is required', '22023');

   const loan = tx.loans.find((l) => l.id === pLoan);
   if (!loan || !loan.borrower_user_id || loan.refunded_at) return { status: 'skip', reason: 'loan' };
   const user = tx.users.find((u) => u.id === loan.borrower_user_id);
   if (!user) return { status: 'skip', reason: 'borrower' };
   // The limit as stored (none = 15) is what the caller's expectation is compared with; `at` is the limit
   // they have EARNED (stored + waiting to be claimed): every cap is measured from it.
   const raw = user.cs == null ? 15 : num(user.cs);
   const cs = effectiveLimit(raw);
   const at = cs + pendingClaims(tx, user.id);
   const paused = user.credit_progression_paused === true;
   const status = (user.loan_access_status ?? null) as string | null;
   const legacy = user.created_at != null && Date.parse(String(user.created_at)) < SQL_LEGACY_BEFORE;
   // Who keeps "a late repayment still grows": legacy joiners and Indonesia (users.market = 'ID'). The bigger
   // old step stays with `legacy` alone.
   const lateGrows = legacy || user.market === 'ID';
   const verified = user.is_world_id === 'ACTIVE' || user.is_didit === 'ACTIVE';

   const already = loanProgressionDone(tx, pLoan);
   if (already) return already;

   if (loan.repayment_status !== 'Paid' || !loan.repaid_at) return { status: 'skip', reason: 'not_paid' };
   const repaid = Date.parse(String(loan.repaid_at));

   // The deploy window.
   // (fix round 2026-11-30: closed = nothing written, the caller runs staging's growth code)
   if (db.notDeployed) {
      return { status: 'skip', reason: 'not_deployed' };
   }
   if (db.gateAllowed === false && !db.holds.some((hold) => hold.loan === pLoan)) return { status: 'skip', reason: 'before_deploy' };

   if (!verified) return { status: 'none', reason: 'not_verified' };
   if (!loan.funded_at) return { status: 'skip', reason: 'no_funding_time' };
   const funded = Date.parse(String(loan.funded_at));

   // A full-limit loan: asked for at least the limit they had when they asked.
   let atRequest = loan.limit_when_requested == null ? 0 : num(loan.limit_when_requested);
   if (!(atRequest > 0)) {
      const since = tx.limit_boost_spins
         .filter((s) => s.user_id === user.id && s.applied_at != null && Date.parse(String(s.applied_at)) > funded)
         .filter((s) => num(s.to_limit) > num(s.from_limit))
         .reduce((sum, s) => sum + num(s.to_limit) - num(s.from_limit), 0);
      atRequest = Math.max(cs - since, 10);
   }
   if (num(loan.loan_amount) < Math.min(cs, effectiveLimit(atRequest))) return { status: 'skip', reason: 'not_full_limit' };

   if (paused) {
      recordHold(db, pLoan, 'paused', true);
      return { status: 'paused', cs };
   }

   const ceiling = db.ceiling == null ? null : Math.floor(num(db.ceiling));
   if (ceiling === null || ceiling <= 0) return { status: 'skip', reason: 'no_ceiling' };
   const growth = growthBudget(db);

   const mark = (kind: string, from: number, to: number) =>
      tx.loan_progressions.push({ loan_id: pLoan, user_id: user.id, kind, from_limit: from, to_limit: to, created_at: nowIso });

   // Tier 1 (NO LOAN): no growth, whatever the loan and whatever number the team set. Recorded on the loan.
   if (db.group === 'g1') {
      mark('none', at, at);
      return { status: 'none', reason: 'tier1' };
   }

   const rule: 'spin' | 'step' | 'tier' =
      funded < SQL_LADDER5_FROM ? (db.oldRule === 'spin' && funded >= SQL_FIRST_SPIN_FROM ? 'spin' : 'step') : growth ? 'tier' : 'step';

   // The tier rule: which case this repayment is. The 7-day floor first.
   // As app_private.loan_reward_from_at: from the due date before the borrower's own moves ("Move my due date").
   const secondHalf = server.secondHalfStartAt(
      String(loan.funded_at),
      server.rewardDueDate(String(loan.due_date), loan.due_moved_days, loan.due_timezone as string | null),
      loan.due_timezone as string | null
   );
   const rewardFrom = secondHalf ? secondHalf.getTime() : funded + 48 * 3_600_000;
   // On time is required for the step AND for the spin (and, below, for a 'step' or first-rules 'spin' of
   // anyone who is not a legacy joiner).
   const onTime = server.isRepaidOnTime(String(loan.repaid_at), String(loan.due_date), loan.due_timezone as string | null);
   // Late by less than 48 hours after the end of the due day (migration 20261201180000): half the step.
   const inGrace = server.isRepaidWithinGrace(String(loan.repaid_at), String(loan.due_date), loan.due_timezone as string | null);
   let tierCase: 'too_early' | 'full' | 'late' | 'grace' | 'early' | null = null;
   if (rule === 'tier') {
      tierCase =
         repaid < funded + SQL_EARLY_MIN_DAYS * DAY_MS
            ? 'too_early'
            : !onTime
              ? inGrace
                 ? 'grace'
                 : 'late'
              : repaid >= rewardFrom
                ? 'full'
                : 'early';
   }

   if (
      status !== 'approved' &&
      (rule === 'step' || (rule === 'tier' && (tierCase === 'full' || tierCase === 'early' || tierCase === 'grace')))
   ) {
      recordHold(db, pLoan, 'not_approved', true);
      return { status: 'not_approved', access: status, cs };
   }

   if (raw !== num(args.p_expected_cs)) return { status: 'changed', cs: raw };

   if ((pKind === 'early' || pKind === 'full' ? 'tier' : pKind) !== rule) return { status: 'changed', reason: 'rule', rule, cs: raw };

   // From the switch, the month's cap covers every raise written to a borrower in tier 2 to 5.
   const left =
      growth && (rule === 'tier' || now >= SQL_LADDER5_FROM) ? Math.floor(growth.budget - budgetUsed(tx, user.id, now, null, true)) : null;
   const room = Math.min(ceiling, 135) - at;

   // Linked lender (migration 20261225210300): asked only when the loan would grow, so too_early and late (above
   // it in the SQL, inside each rule below here) keep their own answers. A loan the team checked goes through.
   const countsFrom = funded >= SQL_SECOND_HALF_FROM ? rewardFrom : funded + 48 * 3_600_000;
   const nothingAnyway =
      rule === 'tier' ? tierCase === 'too_early' || tierCase === 'late' : (rule === 'step' && repaid < countsFrom) || (!lateGrows && !onTime);
   if (db.linkedLender && !nothingAnyway && loan.is_test !== true && !db.holds.some((h) => h.loan === pLoan && h.reason === 'team_checked')) {
      return { status: 'skip', reason: 'lender_linked' };
   }

   let kind: string = pKind;
   let drawn = 0;
   let bonus = 0;
   let to: number;
   let wait = false;
   if (rule === 'tier') {
      if (tierCase === 'too_early' || tierCase === 'late') {
         mark('none', at, at);
         return {
            status: 'none',
            reason: tierCase,
            ...(tierCase === 'too_early' ? { counts_from: new Date(funded + SQL_EARLY_MIN_DAYS * DAY_MS).toISOString() } : {})
         };
      }
      kind = tierCase as string;
      const cap = Math.floor(Math.min(left as number, room));
      if (cap <= 0) {
         mark('none', at, at);
         return { status: 'none', reason: (left as number) <= 0 ? 'budget' : 'ceiling', kind };
      }
      if (tierCase === 'grace') {
         // Paid late, within 48 hours: half of what on time would get now, in half dollars (server.graceHalfStep).
         const would = Math.min((growth as { step: number }).step, cap);
         const halves = tx.limit_half_steps ?? (tx.limit_half_steps = []);
         const saved = halves.find((h) => h.user_id === user.id);
         const before = saved ? num(saved.halves) : 0;
         const { paid, halvesAfter } = server.graceHalfStep(would, before);
         if (saved) saved.halves = halvesAfter;
         else halves.push({ user_id: user.id, halves: halvesAfter });
         (tx.loan_grace_steps ?? (tx.loan_grace_steps = [])).push({
            loan_id: pLoan,
            user_id: user.id,
            would_step: would,
            paid,
            halves_before: before,
            halves_after: halvesAfter
         });
         const grace = { would_step: would, paid, half_saved: halvesAfter === 1 };
         if (paid > 0) {
            to = at + paid;
            mark('step', at, to);
            const claim = grantRaise(db, tx, user, paid, 'step', pLoan, nowIso, true);
            return { status: 'applied', spin: false, kind: 'grace', from_limit: at, to_limit: to, claim, grace };
         }
         mark('none', at, at);
         return { status: 'none', reason: 'grace_half_saved', kind: 'grace', grace };
      }
      if (tierCase === 'full') {
         // Held into its second half and paid on time: the tier's step, now.
         to = at + Math.min((growth as { step: number }).step, cap);
         mark('step', at, to);
         const claim = grantRaise(db, tx, user, to - at, 'step', pLoan, nowIso, true);
         return { status: 'applied', spin: false, kind: 'full', from_limit: at, to_limit: to, claim };
      }
      // Paid early (7 days or more after funding): one spin, drawn here.
      drawn = Math.min(spinPrize((growth as { oddsGroup: string }).oddsGroup, roll), (growth as { earlyMax: number }).earlyMax, cap);
      if (!(drawn > 0)) {
         // "Try again next time": a spin row with nothing on it, and one notch.
         if (db.spinInsertError) throw new RpcError(db.spinInsertError.message, db.spinInsertError.code);
         tx.limit_boost_spins.push({
            user_id: user.id,
            loan_id: pLoan,
            drawn: 0,
            bonus: 0,
            from_limit: at,
            to_limit: at,
            unlocks_at: nowIso,
            applied_at: nowIso,
            waited: false,
            seen_at: null,
            kind: 'early'
         });
         mark('spin', at, at);
         const notch = sureNotch(db, tx, user, pLoan, nowIso);
         return {
            status: 'none',
            reason: 'spin_lost',
            spin: true,
            kind: 'early',
            from_limit: at,
            to_limit: at,
            ...(notch ? { notch } : {})
         };
      }
      to = at + drawn;
   } else if (pKind === 'step') {
      // The database decides the timing of a step too: a loan funded before 2026-11-27 counts from 48 hours
      // after funding; later ones from the start of their second half.
      if (repaid < countsFrom) return { status: 'none', reason: 'too_early', counts_from: new Date(countsFrom).toISOString() };
      // On time is required for everyone who joined from 2026-09-01; legacy joiners and Indonesia keep today's rule.
      if (!lateGrows && !onTime) {
         mark('none', at, at);
         return { status: 'none', reason: 'late' };
      }
      if (num(args.p_step_to) > cs + (legacy ? 20 : 10))
         throw new RpcError(`step from ${cs} to ${args.p_step_to} is larger than this borrower's ladder allows`, '22023');
      to = Math.max(at, Math.min(at + Math.floor(num(args.p_step_to)) - cs, ceiling, 135));
      // A loan funded before the switch, written after it: what is left of the month, one tier step at most.
      if (left !== null) to = Math.min(to, at + Math.max(Math.min(left, (growth as { step: number }).step), 0));
      if (to <= at) {
         mark('none', at, at);
         return { status: 'none', reason: room > 0 && left !== null && left <= 0 ? 'budget' : 'ceiling' };
      }
      mark('step', at, to);
      const claim = grantRaise(db, tx, user, to - at, 'step', pLoan, nowIso, growth !== null);
      return { status: 'applied', spin: false, from_limit: at, to_limit: to, claim };
   } else {
      // The first spin rules (a loan funded before the switch): +$2 to +$5, one saved +$1 from the bank on top.
      // On time is required here too.
      if (!lateGrows && !onTime) {
         mark('none', at, at);
         return { status: 'none', reason: 'late' };
      }
      kind = 'spin';
      drawn = Math.min(Math.floor(pDrawn as number), 5);
      if (bankAmount(tx, user.id) > 0) bonus = 1;
      if (room <= 0) {
         mark('none', at, at);
         return { status: 'none', reason: 'ceiling' };
      }
      let cap = Math.min(drawn + bonus, room);
      if (left !== null) {
         // The month is used up: the spin is kept, waiting for the month to have room.
         if (left <= 0) wait = true;
         // Written after the switch: what is left of the month, one tier step at most.
         else cap = Math.min(cap, left, (growth as { step: number }).step);
      }
      to = at + cap;
   }

   // A spin row that carries a raise (a first-rules spin, or a won tier spin). It opens 72 hours after
   // funding and 72 hours after their last spin; a borrower who is not approved right now always waits.
   const openAt = nextSpinOpenAt(tx.limit_boost_spins, user.id as string, loan.funded_at, pLoan) ?? now;
   const insertSpin = (row: Row) => {
      if (db.spinInsertError) throw new RpcError(db.spinInsertError.message, db.spinInsertError.code);
      tx.limit_boost_spins.push({
         user_id: user.id,
         loan_id: pLoan,
         drawn,
         bonus,
         from_limit: at,
         to_limit: to,
         seen_at: null,
         kind,
         ...row
      });
   };
   if (wait || status !== 'approved' || openAt > now) {
      const unlocksAt = new Date(openAt).toISOString();
      insertSpin({ unlocks_at: unlocksAt, applied_at: null, waited: true });
      mark('spin', at, to);
      if (bonus === 1) bankTakeOne(tx, user.id);
      return {
         status: 'waiting',
         spin: true,
         kind,
         from_limit: at,
         to_limit: to,
         unlocks_at: wait ? new Date(Math.max(openAt, budgetFreesAt(tx, user.id, now) ?? openAt)).toISOString() : unlocksAt
      };
   }
   insertSpin({ unlocks_at: nowIso, applied_at: nowIso, waited: false });
   mark('spin', at, to);
   if (bonus === 1) bankTakeOne(tx, user.id);
   const claim = grantRaise(db, tx, user, to - at, 'spin', pLoan, nowIso, growth !== null);
   return { status: 'applied', spin: true, kind, from_limit: at, to_limit: to, claim };
};

// Mirrors app_private.apply_loan_progression_roll_at (what public.apply_loan_progression runs): the step
// above, then the sure path counts the repayment (app_private.sure_repaid_at, once per loan, only a loan at
// the full usable limit). Every 3rd counted one gives a guaranteed +$1; it is BANKED when this same
// repayment already raised the limit. One transaction: nothing is kept if anything threw.
const applyLoanProgression = (db: Db, args: Row): Row => {
   const tx: Tables & GraceTables = structuredClone({
      users: db.users,
      limit_boost_spins: db.limit_boost_spins,
      limit_spin_bonus_bank: db.limit_spin_bonus_bank,
      loans: db.loans,
      loan_progressions: db.loan_progressions,
      limit_claims: db.limit_claims,
      limit_budget_extras: db.limit_budget_extras,
      limit_sure_state: db.limit_sure_state,
      limit_sure_events: db.limit_sure_events,
      limit_half_steps: db.limit_half_steps ?? [],
      loan_grace_steps: db.loan_grace_steps ?? []
   });
   let answer = applyLoanProgressionCore(db, tx, args);
   const reason = String(answer.reason ?? '');
   if (['applied', 'waiting', 'already'].includes(String(answer.status)) || (answer.status === 'none' && reason !== 'not_verified')) {
      const notchBump = (answer.notch as { bump?: { status?: string } | null } | undefined)?.bump?.status === 'applied';
      const raised = (answer.to_limit != null && num(answer.to_limit) > num(answer.from_limit)) || notchBump;
      const sure = sureRepaid(db, tx, args.p_loan, db.nowIso, raised);
      if (sure) answer = { ...answer, sure };
   }
   Object.assign(db, tx);
   return answer;
};

const fakeAdmin = (db: Db) => {
   const from = (table: keyof Tables) => {
      let op: 'select' | 'update' | 'insert' | 'delete' = 'select';
      let payload: Row = {};
      const filters: Array<(row: Row) => boolean> = [];
      let order: { col: string; ascending: boolean } | null = null;
      let max: number | null = null;
      const run = () => {
         // The code under test only reads tables; every write goes through apply_loan_progression. Except with
         // the ladder gate closed: then staging's own growth code runs, which writes users.cs, spins and the
         // bank itself (exactly as on staging).
         if (op !== 'select' && !db.notDeployed) return { data: null, error: { message: `direct write to ${table}` } };
         if (op === 'insert') {
            const row: Row = { id: `${table}-${db[table].length + 1}`, ...payload };
            if (table === 'limit_boost_spins' && db[table].some((r) => r.loan_id != null && r.loan_id === row.loan_id)) {
               return { data: null, error: { code: '23505', message: 'duplicate key' } };
            }
            db[table].push(row);
            return { data: [{ ...row }], error: null };
         }
         if (op === 'delete') {
            const keep = db[table].filter((row) => !filters.every((test) => test(row)));
            (db as unknown as Record<string, Row[]>)[table] = keep;
            return { data: null, error: null };
         }
         if (op === 'update') {
            const hit = db[table].filter((row) => filters.every((test) => test(row)));
            for (const row of hit) Object.assign(row, payload);
            return { data: hit.map((row) => ({ ...row })), error: null };
         }
         if (table === 'users' && db.usersError) return { data: null, error: db.usersError };
         if (table === 'limit_boost_spins') db.spinListReads += 1;
         let rows = db[table].filter((row) => filters.every((test) => test(row)));
         if (order) {
            const { col, ascending } = order;
            rows = [...rows].sort((a, b) => String(a[col] ?? '').localeCompare(String(b[col] ?? '')) * (ascending ? 1 : -1));
         }
         if (max !== null) rows = rows.slice(0, max);
         return { data: rows.map((row) => ({ ...row })), error: null };
      };
      const one = (strict: boolean) => {
         const { data, error } = run();
         const first = Array.isArray(data) ? (data[0] ?? null) : null;
         return Promise.resolve({ data: first, error: error ?? (strict && !first ? { message: 'no rows' } : null) });
      };
      const builder = {
         select: () => builder,
         update: (row: Row) => ((op = 'update'), (payload = row), void payload, builder),
         insert: (row: Row) => ((op = 'insert'), (payload = row), Promise.resolve(run())),
         delete: () => ((op = 'delete'), builder),
         eq: (col: string, value: unknown) => (filters.push((row) => row[col] === value), builder),
         is: (col: string, value: unknown) => (filters.push((row) => (row[col] ?? null) === value), builder),
         order: (col: string, opts?: { ascending?: boolean }) => ((order = { col, ascending: opts?.ascending !== false }), builder),
         limit: (n: number) => ((max = n), builder),
         single: () => one(true),
         maybeSingle: () => one(false),
         then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject)
      };
      return builder;
   };
   return {
      from,
      rpc: async (name: string, args: Row = {}) => {
         if (name === 'limit_ceiling_for') {
            if (db.ceiling === null) return { data: null, error: db.ceilingError ?? null };
            // group undefined = the function from before the ladder migration: no "group" key in its answer.
            const answer: Row = { ceiling: db.ceiling, old_rule: db.oldRule };
            if (db.group !== undefined) answer.group = db.group;
            return { data: answer, error: db.ceilingError ?? null };
         }
         if (name === 'loan_progression_done') {
            if (db.doneError) return { data: null, error: db.doneError };
            return { data: loanProgressionDone(db, args.p_loan), error: null };
         }
         if (name === 'apply_loan_progression') {
            db.progressionCalls += 1;
            await db.beforeProgression?.(db, db.progressionCalls);
            if (db.rpcError) return { data: null, error: db.rpcError };
            // (The deploy window is answered inside the growth step, in the SQL's own order.)
            try {
               return { data: applyLoanProgression(db, args), error: null };
            } catch (err) {
               return { data: null, error: { message: (err as Error).message, code: (err as RpcError).code } };
            }
         }
         // The deploy window (public.loan_growth_gate) and recorded holds (public.record_loan_growth_hold).
         if (name === 'loan_growth_gate') {
            if (db.notDeployed) return { data: { allowed: false, reason: 'not_deployed' }, error: null };
            return { data: { allowed: db.gateAllowed !== false || db.holds.some((hold) => hold.loan === args.p_loan) }, error: null };
         }
         if (name === 'record_loan_growth_hold') {
            if (db.gateAllowed === false) return { data: false, error: null };
            recordHold(db, args.p_loan, String(args.p_reason), true);
            return { data: true, error: null };
         }
         return { data: null, error: { message: `unexpected rpc ${name}` } };
      }
   };
};

const USER = 'user-1';
const TRACK_B = '2026-11-20T00:00:00Z';
const TRACK_A = '2026-09-01T00:00:00Z';
const FUNDED = '2026-12-01T01:00:00Z'; // after INCOME_LADDER_FROM; day 3 = 2026-12-04T01:00Z
const DUE = '2026-12-31T00:00:00Z';
const DAY1 = '2026-12-01T06:00:00Z';
const DAY2 = '2026-12-02T12:00:00Z';
const DAY4 = '2026-12-05T02:00:00Z';
const SECOND_HALF = '2026-12-20T03:00:00Z';
const FIRST_HALF = '2026-12-03T03:00:00Z';
const DRAW = { two: 0, three: 0.3, four: 0.86, five: 0.99 };

type Case = {
   name: string;
   /** The borrower. */
   cs?: number | null;
   joined?: string;
   /** users.market ('ID' = Indonesia: no tier, exempt from the on-time requirement). */
   market?: 'ID' | null;
   verified?: boolean;
   paused?: boolean;
   ceiling?: number | null;
   /** The borrower's tier. Default: worked out from the ceiling like a team number (25 g2, 35 g3, 60 g4, else g5); legacy joiners null. */
   group?: server.LadderGroupId | null;
   /** The rule before LADDER5_FROM. Default: 'spin' when the ceiling is 35 or less and they joined from October. */
   oldRule?: 'spin' | 'step';
   /** The ceiling answer has no "group" key (the function from before the ladder migration). */
   noGroupKey?: boolean;
   ceilingError?: boolean;
   usersError?: boolean;
   /** The loan. */
   amount?: number;
   repaid?: number;
   funded?: string | null;
   due?: string;
   paidAt?: string;
   loan?: Row;
   /** State before the repayment. */
   spins?: Row[];
   banked?: boolean;
   /** The tier spin's roll (the database draws it; here the case says what it is). Default: LOSE. */
   roll?: number;
   /** Spec 6p: raises are claimed (default here: off, every raise goes straight onto the limit). */
   claimsOn?: boolean;
   /** Earlier raises that count in the month's cap: step markers and the sure path's +$1s. */
   steps?: Row[];
   extras?: Row[];
   /** loans.limit_when_requested as it sits in the database, when the caller's loan row doesn't carry it. */
   storedOnLoanRow?: number | null;
   /** users.loan_access_status (default 'approved'). */
   access?: string;
   draw?: number;
   /** A different value per draw (to prove a retry keeps the first draw). */
   draws?: number[];
   spinInsertError?: { code?: string; message: string };
   rpcError?: { code?: string; message: string };
   /** false = the loan was repaid before the new functions took over. */
   gateAllowed?: boolean;
   /** The lender is linked to the borrower. */
   linkedLender?: boolean;
   /** true = "functions deployed at" is not set yet. */
   notDeployed?: boolean;
   beforeProgression?: Db['beforeProgression'];
   /** What must be true afterwards. */
   expect: {
      /** users.cs after. */
      cs: number | null;
      levelUp: null | { from: number; to: number; spin?: boolean; unlocksAt?: string | 'now' };
      /** Spin rows that exist afterwards for this loan: 'none', 'waiting', 'applied' or 'lost' (a tier spin that landed on "Try again next time"). */
      row?: 'none' | 'waiting' | 'applied' | 'lost';
      /** The level-up says the raise waits for the borrower's Claim tap, and this much is waiting. */
      claim?: number;
      /** The sure path afterwards. */
      notches?: number;
      alerts?: number;
      bankLeft?: boolean;
      /** The per-loan marker (loan_progressions) afterwards. */
      marker?: 'absent' | 'step' | 'spin' | 'none';
      /** What applyCreditProgression says happened. */
      outcome?: string;
      /** The saved spin row: its kind, what the wheel lands on, the Shark bonus. */
      kind?: 'spin' | 'early' | 'full';
      drawn?: number;
      bonus?: number;
      /** How many times the growth step was called. */
      calls?: number;
   };
};

const run = async (c: Case) => {
   const paidAt = c.paidAt ?? DAY4;
   const cs = c.cs === undefined ? 15 : c.cs;
   const amount = c.amount ?? cs ?? 15;
   const total = Math.round(amount * 110) / 100;
   const ceiling = c.ceiling === undefined ? 35 : c.ceiling;
   const joined = c.joined ?? TRACK_B;
   const legacy = Date.parse(joined) < server.LEGACY_JOINED_BEFORE;
   // Like app_private.ladder_group_for_ceiling: the lowest tier whose cap holds the number (never tier 1).
   const inferred: server.LadderGroupId =
      ceiling !== null && ceiling <= 25 ? 'g2' : ceiling !== null && ceiling <= 35 ? 'g3' : ceiling !== null && ceiling <= 60 ? 'g4' : 'g5';
   const loan: Row = {
      id: 'loan-1',
      tracking_id: 'TEST-1',
      borrower_user_id: USER,
      loan_amount: amount,
      total_repayment_amount: total,
      repaid_amount: c.repaid ?? total,
      repayment_status: 'Paid',
      due_date: c.due ?? DUE,
      due_timezone: 'Asia/Manila',
      funded_at: c.funded === undefined ? FUNDED : c.funded,
      repaid_at: paidAt,
      ...c.loan
   };
   const db: Db = {
      users: [
         {
            id: USER,
            cs,
            is_world_id: null,
            is_didit: c.verified === false ? 'PENDING' : 'ACTIVE',
            created_at: c.joined ?? TRACK_B,
            market: c.market ?? null,
            credit_progression_paused: c.paused ?? false,
            loan_access_status: c.access ?? 'approved'
         }
      ],
      limit_boost_spins: (c.spins ?? []).map((row) => ({ user_id: USER, seen_at: null, waited: false, bonus: 0, ...row })),
      limit_spin_bonus_bank: c.banked ? [{ user_id: USER, amount: 1 }] : [],
      // The loan as the database has it (the growth step reads it there, never from the caller).
      loans: [
         {
            ...loan,
            refunded_at: c.loan?.refunded_at ?? null,
            limit_when_requested: c.storedOnLoanRow ?? c.loan?.limit_when_requested ?? null
         }
      ],
      loan_progressions: (c.steps ?? []).map((row) => ({ user_id: USER, kind: 'step', ...row })),
      limit_claims: [],
      limit_budget_extras: (c.extras ?? []).map((row) => ({ user_id: USER, kind: 'sure', amount: 1, ...row })),
      limit_sure_state: [],
      limit_sure_events: [],
      roll: c.roll,
      claimsOn: c.claimsOn,
      ceiling,
      group: c.noGroupKey ? undefined : c.group !== undefined ? c.group : legacy ? null : inferred,
      oldRule: c.oldRule ?? (ceiling !== null && ceiling <= 35 && server.getCreditTrack(joined) === 'B' ? 'spin' : 'step'),
      ceilingError: c.ceilingError ? { message: 'rpc down' } : null,
      usersError: c.usersError ? { message: 'users read failed' } : null,
      spinListReads: 0,
      spinInsertError: c.spinInsertError ?? null,
      rpcError: c.rpcError ?? null,
      gateAllowed: c.gateAllowed,
      linkedLender: c.linkedLender,
      notDeployed: c.notDeployed,
      beforeProgression: c.beforeProgression,
      progressionCalls: 0,
      holds: [],
      nowIso: new Date(paidAt).toISOString()
   };
   const alerts: string[] = [];
   const result = await applyCreditProgression(fakeAdmin(db), loan, {
      now: () => Date.parse(paidAt),
      rng: (() => {
         let n = 0;
         return () => (c.draws ? c.draws[Math.min(n++, c.draws.length - 1)] : (c.draw ?? DRAW.three));
      })(),
      alert: async (content) => {
         alerts.push(content);
      }
   });
   return { db, result, alerts, paidAt };
};

const LOW_INCOME: Case[] = [
   {
      name: 'paid on day 1: the spin waits for day 3',
      paidAt: DAY1,
      expect: { cs: 15, levelUp: { from: 15, to: 18, spin: true, unlocksAt: '2026-12-04T01:00:00.000Z' }, row: 'waiting' }
   },
   {
      name: 'paid on day 2: the spin waits for day 3',
      paidAt: DAY2,
      expect: { cs: 15, levelUp: { from: 15, to: 18, spin: true, unlocksAt: '2026-12-04T01:00:00.000Z' }, row: 'waiting' }
   },
   {
      name: 'paid on day 4: the spin opens at once',
      paidAt: DAY4,
      expect: { cs: 18, levelUp: { from: 15, to: 18, spin: true }, row: 'applied' }
   },
   {
      // Since 2026-11-30 on time is required on every rule (it earned the spin before).
      name: 'paid late (after the due date): no spin, nothing written',
      paidAt: '2027-01-05T03:00:00Z',
      expect: { cs: 15, levelUp: null, row: 'none' }
   },
   { name: 'already at the ceiling (35 of 35): nothing, no spin row', cs: 35, expect: { cs: 35, levelUp: null, row: 'none' } },
   {
      name: 'limit 33, draws +5: capped at the 35 ceiling',
      cs: 33,
      draw: DRAW.five,
      expect: { cs: 35, levelUp: { from: 33, to: 35, spin: true }, row: 'applied' }
   },
   {
      name: 'team ceiling 30: the spin stops at 30',
      cs: 28,
      ceiling: 30,
      expect: { cs: 30, levelUp: { from: 28, to: 30, spin: true }, row: 'applied' }
   },
   { name: 'team ceiling 15: nothing to win', cs: 15, ceiling: 15, expect: { cs: 15, levelUp: null, row: 'none' } },
   { name: 'limit above the ceiling (45 vs 35): never lowered, no spin', cs: 45, expect: { cs: 45, levelUp: null, row: 'none' } },
   {
      name: 'second loan repaid while the first spin still waits: opens 3 days after the first',
      funded: '2026-12-01T08:00:00Z',
      paidAt: DAY2,
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 3,
            from_limit: 15,
            to_limit: 18,
            unlocks_at: '2026-12-04T01:00:00.000Z',
            applied_at: null,
            waited: true
         }
      ],
      expect: { cs: 15, levelUp: { from: 15, to: 18, spin: true, unlocksAt: '2026-12-07T01:00:00.000Z' }, row: 'waiting' }
   },
   {
      name: 'a spin was applied 1.5 days ago: this one waits until 3 days after it',
      cs: 18,
      amount: 15,
      paidAt: '2026-12-07T12:00:00Z',
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 3,
            from_limit: 15,
            to_limit: 18,
            unlocks_at: '2026-12-06T00:00:00.000Z',
            applied_at: '2026-12-06T00:00:00.000Z'
         }
      ],
      expect: { cs: 18, levelUp: { from: 18, to: 21, spin: true, unlocksAt: '2026-12-09T00:00:00.000Z' }, row: 'waiting' }
   },
   {
      name: 'second loan at the old full limit, repaid after the first spin opened AND after the switch: still earns its spin, cut to what is left of the month (5 − 3 = +$2)',
      cs: 18,
      amount: 15,
      funded: '2026-12-01T08:00:00Z',
      paidAt: '2026-12-10T03:00:00Z',
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 3,
            from_limit: 15,
            to_limit: 18,
            unlocks_at: '2026-12-04T01:00:00.000Z',
            applied_at: '2026-12-04T01:10:00.000Z',
            waited: true
         }
      ],
      expect: { cs: 20, levelUp: { from: 18, to: 20, spin: true }, row: 'applied', drawn: 3 }
   },
   {
      name: 'loan genuinely smaller than the limit at funding (spin opened before it was funded): no spin',
      cs: 18,
      amount: 15,
      funded: '2026-12-05T08:00:00Z',
      paidAt: '2026-12-10T03:00:00Z',
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 3,
            from_limit: 15,
            to_limit: 18,
            unlocks_at: '2026-12-04T01:00:00.000Z',
            applied_at: '2026-12-04T01:10:00.000Z',
            waited: true
         }
      ],
      expect: { cs: 18, levelUp: null, row: 'none' }
   },
   { name: 'loan smaller than the limit: no spin', cs: 25, amount: 15, expect: { cs: 25, levelUp: null, row: 'none' } },
   {
      name: 'limit saved on the loan at request was 15, a referral boost made it 25 since: still a full-limit loan, earns its spin',
      cs: 25,
      amount: 15,
      loan: { limit_when_requested: 15 },
      expect: { cs: 28, levelUp: { from: 25, to: 28, spin: true }, row: 'applied' }
   },
   {
      name: 'limit saved on the loan at request was 25 and they borrowed 15: genuinely smaller, no spin',
      cs: 25,
      amount: 15,
      loan: { limit_when_requested: 25 },
      expect: { cs: 25, levelUp: null, row: 'none' }
   },
   {
      name: 'the loan row handed in lacks the saved limit: it is read from the loan',
      cs: 25,
      amount: 15,
      storedOnLoanRow: 15,
      expect: { cs: 28, levelUp: { from: 25, to: 28, spin: true }, row: 'applied' }
   },
   {
      name: "older loan with no saved limit (null): falls back to today's limit minus spins since (written after the switch: +$2 is left of the month)",
      cs: 18,
      amount: 15,
      funded: '2026-12-01T08:00:00Z',
      paidAt: '2026-12-10T03:00:00Z',
      loan: { limit_when_requested: null },
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 3,
            from_limit: 15,
            to_limit: 18,
            unlocks_at: '2026-12-04T01:00:00.000Z',
            applied_at: '2026-12-04T01:10:00.000Z',
            waited: true
         }
      ],
      expect: { cs: 20, levelUp: { from: 18, to: 20, spin: true }, row: 'applied' }
   },
   { name: 'not verified: nothing', verified: false, expect: { cs: 15, levelUp: null, row: 'none' } },
   {
      name: 'growth paused: no raise, no spin row, nothing recorded on the loan, and the team is told once',
      paused: true,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, marker: 'absent' }
   },
   {
      name: 'ceiling could not be read: held, and the team is told',
      ceilingError: true,
      paidAt: DAY1,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1 }
   },
   {
      name: 'no funding time on the loan: held and the team is told (the rule goes by the funding date, so none can be chosen)',
      funded: null,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, marker: 'absent', outcome: 'held' }
   },
   { name: 'not fully repaid (partial): nothing', repaid: 5, expect: { cs: 15, levelUp: null, row: 'none' } },
   {
      name: 'two-payment loan, final payment: judged like any other loan',
      loan: {
         repayment_schedule: [
            { due: '2026-12-16', amount: 8.25 },
            { due: '2026-12-31', amount: 8.25 }
         ]
      },
      paidAt: SECOND_HALF,
      expect: { cs: 18, levelUp: { from: 15, to: 18, spin: true }, row: 'applied' }
   },
   { name: 'refunded loan: nothing', loan: { refunded_at: '2026-12-03T00:00:00Z' }, expect: { cs: 15, levelUp: null, row: 'none' } },
   {
      name: 'Shark bonus banked: +$1 on this spin, then used up',
      banked: true,
      expect: { cs: 19, levelUp: { from: 15, to: 19, spin: true }, row: 'applied', bankLeft: false }
   },
   {
      name: 'Shark bonus banked but the spin row fails to save: nothing at all happens (one transaction), the team is told',
      banked: true,
      spinInsertError: { message: 'insert failed' },
      expect: { cs: 15, levelUp: null, row: 'none', bankLeft: true, alerts: 1, marker: 'absent' }
   },
   {
      name: 'repeated follow-up for a loan whose spin is already saved: answers with the saved number, never a new draw',
      paidAt: DAY2,
      draw: DRAW.five,
      spins: [
         {
            loan_id: 'loan-1',
            drawn: 2,
            from_limit: 15,
            to_limit: 17,
            unlocks_at: '2026-12-04T01:00:00.000Z',
            applied_at: null,
            waited: true
         }
      ],
      expect: { cs: 15, levelUp: { from: 15, to: 17, spin: true, unlocksAt: '2026-12-04T01:00:00.000Z' }, row: 'waiting' }
   },
   {
      name: 'the limit changes under the step once (changed): re-evaluated, the SAME draw lands on the new limit',
      loan: { limit_when_requested: 15 },
      draws: [DRAW.three, DRAW.five],
      beforeProgression: (db, call) => {
         if (call === 1) db.users[0].cs = 17;
      },
      expect: { cs: 20, levelUp: { from: 17, to: 20, spin: true }, row: 'applied', alerts: 0, marker: 'spin' }
   },
   {
      name: `the limit changes under the step ${LIMIT_WRITE_ATTEMPTS} times: nothing applied, the team is told once`,
      loan: { limit_when_requested: 15 },
      beforeProgression: (db) => {
         db.users[0].cs = Number(db.users[0].cs) + 1;
      },
      expect: { cs: 18, levelUp: null, row: 'none', alerts: 1, marker: 'absent' }
   }
];

const BEFORE_LADDER = '2026-11-27T12:00:00Z'; // 19:00 on Nov 27 in Bangkok: before the spin ladder, after the 2nd-half rule
const OTHERS: Case[] = [
   {
      name: 'low income, loan funded before the spin ladder, paid in its first half: nothing',
      funded: BEFORE_LADDER,
      due: '2026-12-27T00:00:00Z',
      paidAt: '2026-11-29T12:00:00Z',
      expect: { cs: 15, levelUp: null, row: 'none' }
   },
   {
      name: 'ceiling 35 (tier 3), loan funded before the spin ladder, paid in its second half AFTER the switch: the old +$10 step is cut to the tier step (+$5), no spin',
      funded: BEFORE_LADDER,
      due: '2026-12-27T00:00:00Z',
      paidAt: '2026-12-15T03:00:00Z',
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: false }, row: 'none', marker: 'step' }
   },
   {
      name: 'the same loan repaid in its second half BEFORE the switch (11 days, due Dec 8): the old +$10 step, uncut',
      funded: BEFORE_LADDER,
      due: '2026-12-08T00:00:00Z',
      paidAt: '2026-12-05T03:00:00Z',
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none', marker: 'step' }
   },
   { name: 'ceiling 60, paid in the first half: nothing', ceiling: 60, paidAt: FIRST_HALF, expect: { cs: 15, levelUp: null, row: 'none' } },
   {
      name: 'ceiling 60, paid in the second half: +$10',
      ceiling: 60,
      paidAt: SECOND_HALF,
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none' }
   },
   {
      name: 'ceiling 60, at 55: stops at 60',
      ceiling: 60,
      cs: 55,
      paidAt: SECOND_HALF,
      expect: { cs: 60, levelUp: { from: 55, to: 60, spin: false }, row: 'none' }
   },
   { name: 'ceiling 60, at 60: nothing', ceiling: 60, cs: 60, paidAt: SECOND_HALF, expect: { cs: 60, levelUp: null, row: 'none' } },
   {
      name: "ceiling 60, an admin raised 15 to 25 mid-loan, the loan saved 15 at request: still full-limit, +$10 from today's limit",
      ceiling: 60,
      cs: 25,
      amount: 15,
      loan: { limit_when_requested: 15 },
      paidAt: SECOND_HALF,
      expect: { cs: 35, levelUp: { from: 25, to: 35, spin: false }, row: 'none' }
   },
   {
      name: 'ceiling 60, limit 25, loan of 15 with 25 saved at request: smaller than the limit, nothing',
      ceiling: 60,
      cs: 25,
      amount: 15,
      loan: { limit_when_requested: 25 },
      paidAt: SECOND_HALF,
      expect: { cs: 25, levelUp: null, row: 'none' }
   },
   {
      name: 'ceiling 60, loan from before the 2nd-half rule, paid after 24h: nothing (48h rule)',
      ceiling: 60,
      funded: '2026-11-20T01:00:00Z',
      due: '2026-12-20T00:00:00Z',
      paidAt: '2026-11-21T01:00:00Z',
      expect: { cs: 15, levelUp: null, row: 'none' }
   },
   {
      name: 'ceiling 60, loan from before the 2nd-half rule, paid after 50h: +$10',
      ceiling: 60,
      funded: '2026-11-20T01:00:00Z',
      due: '2026-12-20T00:00:00Z',
      paidAt: '2026-11-22T03:00:00Z',
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none' }
   },
   {
      name: 'ceiling 140, at 125: 135 is the top',
      ceiling: 140,
      cs: 125,
      paidAt: SECOND_HALF,
      expect: { cs: 135, levelUp: { from: 125, to: 135, spin: false }, row: 'none' }
   },
   { name: 'ceiling 140, at 135: nothing', ceiling: 140, cs: 135, paidAt: SECOND_HALF, expect: { cs: 135, levelUp: null, row: 'none' } },
   {
      name: 'September joiner (Track A, not legacy), ceiling 35 (tier 3), at 15, written after the switch: the +$10 step is cut to +$5, no spin',
      joined: TRACK_A,
      paidAt: SECOND_HALF,
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: false }, row: 'none' }
   },
   {
      name: 'September joiner, ceiling 35 (tier 3), at 20, written after the switch: +$5 to 25 (never the old $40 step), no spin',
      joined: TRACK_A,
      cs: 20,
      paidAt: SECOND_HALF,
      expect: { cs: 25, levelUp: { from: 20, to: 25, spin: false }, row: 'none' }
   },
   {
      name: 'Track A, ceiling 35, paid on day 1: nothing (2nd-half rule applies to Track A)',
      joined: TRACK_A,
      paidAt: DAY1,
      expect: { cs: 15, levelUp: null, row: 'none' }
   },
   {
      name: 'September joiner, ceiling 60, at 20: +$10 to 30',
      joined: TRACK_A,
      ceiling: 60,
      cs: 20,
      paidAt: SECOND_HALF,
      expect: { cs: 30, levelUp: { from: 20, to: 30, spin: false }, row: 'none' }
   },
   {
      name: 'September joiner, ceiling 60, at 40: +$10 to 50',
      joined: TRACK_A,
      ceiling: 60,
      cs: 40,
      paidAt: SECOND_HALF,
      expect: { cs: 50, levelUp: { from: 40, to: 50, spin: false }, row: 'none' }
   },
   {
      name: 'Indonesia-style $10 loan against a $15 limit: nothing',
      ceiling: 60,
      amount: 10,
      paidAt: SECOND_HALF,
      expect: { cs: 15, levelUp: null, row: 'none' }
   },
   {
      name: '+$10 step, limit lowered under the step (admin −1 level): re-read, the loan still counts, step from the new limit',
      ceiling: 60,
      cs: 25,
      paidAt: SECOND_HALF,
      beforeProgression: (db, call) => {
         if (call === 1) db.users[0].cs = 20;
      },
      expect: { cs: 30, levelUp: { from: 20, to: 30, spin: false }, row: 'none', alerts: 0 }
   },
   {
      name: '+$10 step, limit raised under the step (another loan grew it first): no double level-up, the team is told',
      ceiling: 60,
      paidAt: SECOND_HALF,
      beforeProgression: (db, call) => {
         if (call === 1) db.users[0].cs = 25;
      },
      expect: { cs: 25, levelUp: null, row: 'none', alerts: 1 }
   },
   {
      name: `+$10 step, limit keeps changing for ${LIMIT_WRITE_ATTEMPTS} tries: not applied, the team is told`,
      ceiling: 60,
      cs: 25,
      paidAt: SECOND_HALF,
      beforeProgression: (db, call) => {
         db.users[0].cs = 24 - call;
      },
      expect: { cs: 21, levelUp: null, row: 'none', alerts: 1 }
   }
];

const check = (cases: Case[]) =>
   it.each(cases)('$name', async (c) => {
      const { db, result, alerts, paidAt } = await run(c);
      expect(db.users[0].cs).toBe(c.expect.cs);
      if (c.expect.levelUp === null) expect(result.levelUp).toBeNull();
      else {
         const { from, to, spin, unlocksAt } = c.expect.levelUp;
         expect(result.levelUp).toMatchObject({ fromLimit: from, toLimit: to, ...(spin === undefined ? {} : { spin }) });
         expect(result.levelUp?.unlocksAt).toBe(unlocksAt === 'now' ? new Date(paidAt).toISOString() : unlocksAt);
      }
      const mine = db.limit_boost_spins.filter((row) => row.loan_id === 'loan-1');
      if (c.expect.row === 'none') expect(mine).toHaveLength(0);
      if (c.expect.row === 'waiting') {
         expect(mine).toHaveLength(1);
         expect(mine[0].applied_at).toBeNull();
      }
      if (c.expect.row === 'applied') {
         expect(mine).toHaveLength(1);
         expect(mine[0].applied_at).not.toBeNull();
         // The saved row always says what really happened to the limit (with claims on: to the limit they have earned).
         if (c.expect.claim === undefined) expect(mine[0].to_limit).toBe(db.users[0].cs);
         expect(mine[0].from_limit).toBe(c.expect.levelUp?.from);
      }
      if (c.expect.row === 'lost') {
         // "Try again next time": a row with nothing on it, already open (the wheel still turns), no raise.
         expect(mine).toHaveLength(1);
         expect(mine[0]).toMatchObject({ drawn: 0, bonus: 0, kind: 'early', waited: false });
         expect(mine[0].applied_at).not.toBeNull();
         expect(mine[0].to_limit).toBe(mine[0].from_limit);
      }
      if (c.expect.claim !== undefined) {
         expect(result.levelUp?.claim).toBe(true);
         expect(pendingClaims(db, USER)).toBe(c.expect.claim);
      } else {
         expect(result.levelUp?.claim).toBeUndefined();
         expect(db.limit_claims).toHaveLength(0);
      }
      if (c.expect.notches !== undefined) expect(num(db.limit_sure_state[0]?.notches)).toBe(c.expect.notches);
      if (c.expect.alerts !== undefined) expect(alerts).toHaveLength(c.expect.alerts);
      if (c.expect.outcome !== undefined) expect(result.outcome).toBe(c.expect.outcome);
      if (c.expect.kind !== undefined) expect(mine[0]?.kind).toBe(c.expect.kind);
      if (c.expect.drawn !== undefined) expect(mine[0]?.drawn).toBe(c.expect.drawn);
      if (c.expect.bonus !== undefined) expect(mine[0]?.bonus).toBe(c.expect.bonus);
      if (c.expect.calls !== undefined) expect(db.progressionCalls).toBe(c.expect.calls);
      // Every alert tells the team what to do, and never to raise the limit by hand.
      for (const said of alerts) expect(said).toContain('do not raise the limit by hand');
      if (c.expect.bankLeft !== undefined) expect(bankAmount(db, USER) > 0).toBe(c.expect.bankLeft);
      const marker = db.loan_progressions.filter((row) => row.loan_id === 'loan-1');
      expect(marker.length).toBeLessThanOrEqual(1);
      if (c.expect.marker === 'absent') expect(marker).toHaveLength(0);
      else if (c.expect.marker) expect(marker[0]?.kind).toBe(c.expect.marker);
      // A raise on this loan always has its marker, and its marker always matches the limit.
      if (c.expect.levelUp && !c.expect.levelUp.unlocksAt && c.expect.row !== 'waiting' && c.expect.marker !== 'absent') {
         expect(marker[0]).toMatchObject({ from_limit: c.expect.levelUp.from, to_limit: c.expect.levelUp.to });
      }
      // Never lowered, never past the ceiling by this code, never past the top.
      expect(Number(db.users[0].cs ?? 15)).toBeLessThanOrEqual(135);
   });

describe('after a repayment, loan funded BEFORE the switch (2026-12-08): first spin ladder (ceiling $35, joined from October), old odds', () =>
   check(LOW_INCOME));
describe('after a repayment, loan funded BEFORE the switch: everyone else (no spin)', () => check(OTHERS));

// "Move my due date" (M3): the loan above (funded Dec 1, due Dec 31) moved 14 days to Jan 14 and paid on Dec 20.
// Moved by the borrower: Dec 20 is still in the 2nd half of the loan as agreed, so +$10 as if it had not moved.
// Extended by the team: exactly today's rule, the halfway day moves, so Dec 20 is too early.
describe('Move my due date: the growth step judges "too early" from the date before the borrower moved it', () =>
   check([
      {
         name: 'moved 14 days by the borrower, paid Dec 20: +$10 (as unmoved)',
         ceiling: 60,
         due: '2027-01-14T00:00:00Z',
         loan: { due_moved_days: 14 },
         paidAt: SECOND_HALF,
         expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none' }
      },
      {
         name: 'the same 14 days added by the team, paid Dec 20: nothing (too early, as today)',
         ceiling: 60,
         due: '2027-01-14T00:00:00Z',
         paidAt: SECOND_HALF,
         expect: { cs: 15, levelUp: null, row: 'none' }
      },
      {
         name: 'not moved, paid Dec 20: +$10 (unchanged)',
         ceiling: 60,
         paidAt: SECOND_HALF,
         expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none' }
      }
   ]));

describe('Limit Spin: the saved row is the only draw', () => {
   it('a waiting spin leaves the limit alone and saves what the unlock job needs', async () => {
      const { db } = await run({ name: 'x', paidAt: DAY1, draw: DRAW.four, expect: { cs: 15, levelUp: null } });
      expect(db.limit_boost_spins[0]).toMatchObject({
         user_id: USER,
         loan_id: 'loan-1',
         drawn: 4,
         bonus: 0,
         from_limit: 15,
         to_limit: 19,
         waited: true,
         applied_at: null
      });
      expect(db.users[0].cs).toBe(15);
      expect(db.loan_progressions).toMatchObject([{ loan_id: 'loan-1', kind: 'spin', from_limit: 15, to_limit: 19 }]);
   });
   it('running the follow-up twice never raises twice (waiting or applied)', async () => {
      for (const paidAt of [DAY1, DAY4]) {
         const first = await run({ name: 'x', paidAt, expect: { cs: 15, levelUp: null } });
         const again = await applyCreditProgression(
            fakeAdmin(first.db),
            {
               id: 'loan-1',
               tracking_id: 'TEST-1',
               borrower_user_id: USER,
               loan_amount: 15,
               total_repayment_amount: 16.5,
               repaid_amount: 16.5,
               due_date: DUE,
               due_timezone: 'Asia/Manila',
               funded_at: FUNDED,
               repaid_at: paidAt
            },
            { now: () => Date.parse(paidAt), rng: () => DRAW.five }
         );
         expect(first.db.limit_boost_spins).toHaveLength(1);
         expect(first.db.users[0].cs).toBe(paidAt === DAY1 ? 15 : 18);
         expect(again.levelUp).toMatchObject({ fromLimit: 15, toLimit: 18, spin: true });
      }
   });
});

// The fake's spacing rule (mirrors app_private.next_spin_open_at; the SQL tests check the real one).
describe('spins open at least 3 days apart (one rule, next_spin_open_at)', () => {
   const at = (spins: Row[]) => {
      const value = nextSpinOpenAt(spins, USER, FUNDED, 'loan-1');
      return value === null ? null : new Date(value).toISOString();
   };
   const other = (row: Row) => ({ user_id: USER, loan_id: 'loan-0', from_limit: 15, to_limit: 18, ...row });
   it('no earlier spin: 3 days after funding', () => expect(at([])).toBe('2026-12-04T01:00:00.000Z'));
   it('an earlier spin still waiting: 3 days after it unlocks', () =>
      expect(at([other({ unlocks_at: '2026-12-03T00:00:00Z', applied_at: null })])).toBe('2026-12-06T00:00:00.000Z'));
   it('an earlier spin that raised the limit: 3 days after it was applied (not when it was due)', () =>
      expect(at([other({ unlocks_at: '2026-12-02T00:00:00Z', applied_at: '2026-12-03T10:00:00Z' })])).toBe('2026-12-06T10:00:00.000Z'));
   it('an earlier spin closed with no raise: not counted', () =>
      expect(at([other({ unlocks_at: '2026-12-03T00:00:00Z', applied_at: '2026-12-03T00:00:00Z', to_limit: 15 })])).toBe(
         '2026-12-04T01:00:00.000Z'
      ));
   it("this loan's own row is skipped; a row with no loan still counts", () => {
      expect(at([other({ loan_id: 'loan-1', unlocks_at: '2026-12-20T00:00:00Z', applied_at: null })])).toBe('2026-12-04T01:00:00.000Z');
      expect(at([other({ loan_id: null, unlocks_at: '2026-12-03T00:00:00Z', applied_at: null })])).toBe('2026-12-06T00:00:00.000Z');
   });
});

// D1-D4 (review 2026-11-28): one loan grows a limit at most once, a failed step leaves nothing behind, and
// paused / not-approved borrowers are handled out loud.
describe('the growth step happens once per loan, all or nothing', () => {
   const loanRow = (paidAt: string, extra: Row = {}): Row => ({
      id: 'loan-1',
      tracking_id: 'TEST-1',
      borrower_user_id: USER,
      loan_amount: 15,
      total_repayment_amount: 16.5,
      repaid_amount: 16.5,
      due_date: DUE,
      due_timezone: 'Asia/Manila',
      funded_at: FUNDED,
      repaid_at: paidAt,
      limit_when_requested: 15,
      ...extra
   });
   const again = (db: Db, paidAt: string, alerts: string[] = []) =>
      applyCreditProgression(fakeAdmin(db), loanRow(paidAt), {
         now: () => Date.parse(paidAt),
         rng: () => DRAW.five,
         alert: async (content) => {
            alerts.push(content);
         }
      });

   it('a +$10 loan with its limit saved at request, followed up 3 times: exactly one raise (D1)', async () => {
      const first = await run({
         name: 'x',
         ceiling: 60,
         paidAt: SECOND_HALF,
         loan: { limit_when_requested: 15 },
         expect: { cs: 25, levelUp: null }
      });
      expect(first.db.users[0].cs).toBe(25);
      const alerts: string[] = [];
      const second = await again(first.db, SECOND_HALF, alerts);
      const third = await again(first.db, SECOND_HALF, alerts);
      expect(first.db.users[0].cs).toBe(25);
      expect(first.db.loan_progressions).toHaveLength(1);
      expect(second.levelUp).toEqual({ fromLimit: 15, toLimit: 25, spin: false });
      expect(third.levelUp).toEqual({ fromLimit: 15, toLimit: 25, spin: false });
      expect(alerts).toHaveLength(0);
   });

   it('two follow-ups for the same loan racing: exactly one raise in total', async () => {
      const inner: Array<Awaited<ReturnType<typeof again>>> = [];
      const { db, result } = await run({
         name: 'x',
         ceiling: 60,
         paidAt: SECOND_HALF,
         loan: { limit_when_requested: 15 },
         // The other follow-up runs to the end between this one's read and its step.
         beforeProgression: async (d, call) => {
            if (call === 1) inner.push(await again(d, SECOND_HALF));
         },
         expect: { cs: 25, levelUp: null }
      });
      expect(inner[0].levelUp).toEqual({ fromLimit: 15, toLimit: 25, spin: false });
      expect(result.levelUp).toEqual({ fromLimit: 15, toLimit: 25, spin: false });
      expect(db.users[0].cs).toBe(25);
      expect(db.loan_progressions).toHaveLength(1);
   });

   it('another loan grew the limit under this one (changed): re-evaluated against the limit at request, one raise', async () => {
      const { db, result, alerts } = await run({
         name: 'x',
         ceiling: 60,
         paidAt: SECOND_HALF,
         loan: { limit_when_requested: 15 },
         beforeProgression: (d, call) => {
            if (call === 1) d.users[0].cs = 25;
         },
         expect: { cs: 35, levelUp: null }
      });
      expect(result.levelUp).toEqual({ fromLimit: 25, toLimit: 35, spin: false });
      expect(db.users[0].cs).toBe(35);
      expect(db.progressionCalls).toBe(2);
      expect(alerts).toHaveLength(0);
   });

   it('the database step errors: the team is told, no raise, nothing recorded', async () => {
      const { db, result, alerts } = await run({ name: 'x', rpcError: { message: 'connection reset' }, expect: { cs: 15, levelUp: null } });
      expect(result.levelUp).toBeNull();
      expect(db.users[0].cs).toBe(15);
      expect(db.limit_boost_spins).toHaveLength(0);
      expect(db.loan_progressions).toHaveLength(0);
      expect(alerts).toHaveLength(1);
      expect(result.errors[0].message).toContain('connection reset');
   });

   it('the database step does not exist yet: the team is told, no raise, and nothing is written another way', async () => {
      const { db, result, alerts } = await run({
         name: 'x',
         ceiling: 60,
         paidAt: SECOND_HALF,
         rpcError: { code: '42883', message: 'function public.apply_loan_progression does not exist' },
         expect: { cs: 15, levelUp: null }
      });
      expect(result.levelUp).toBeNull();
      expect(db.users[0].cs).toBe(15);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toContain('does not exist');
   });

   it('growth paused: one alert naming the raise it would have been and what to do, no marker (D3). The DATABASE says paused', async () => {
      const { db, alerts, result } = await run({
         name: 'x',
         paused: true,
         ceiling: 60,
         paidAt: SECOND_HALF,
         expect: { cs: 15, levelUp: null }
      });
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toContain('Growth is paused for this borrower. This repayment would have grown their limit $15 → $25.');
      expect(alerts[0]).toContain(RERUN_HINT);
      expect(result.outcome).toBe('paused');
      expect(db.progressionCalls).toBe(1);
      expect(db.loan_progressions).toHaveLength(0);
      expect(db.users[0].cs).toBe(15);
   });

   it('not approved, a +$10 step: one alert, not applied (D4)', async () => {
      const { db, result, alerts } = await run({
         name: 'x',
         access: 'rejected',
         ceiling: 60,
         paidAt: SECOND_HALF,
         expect: { cs: 15, levelUp: null }
      });
      expect(result.levelUp).toBeNull();
      expect(result.outcome).toBe('not_approved');
      expect(db.users[0].cs).toBe(15);
      expect(db.progressionCalls).toBe(1);
      expect(db.loan_progressions).toHaveLength(0);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toContain('not approved (rejected)');
      expect(alerts[0]).toContain(RERUN_HINT);
   });

   it('not approved, a spin due now: saved waiting, the limit unchanged, no alert (D4)', async () => {
      const { db, result, alerts } = await run({ name: 'x', access: 'rejected', paidAt: DAY4, expect: { cs: 15, levelUp: null } });
      expect(db.users[0].cs).toBe(15);
      expect(db.limit_boost_spins).toHaveLength(1);
      expect(db.limit_boost_spins[0]).toMatchObject({ applied_at: null, waited: true, to_limit: 18 });
      expect(result.levelUp).toMatchObject({ fromLimit: 15, toLimit: 18, spin: true });
      expect(result.levelUp?.unlocksAt).toBe('2026-12-04T01:00:00.000Z');
      expect(alerts).toHaveLength(0);
   });

   it('asked at 15, an earlier spin opened (18) before repaying: the loan still earns its spin, inside the month (D6)', async () => {
      const { db, result } = await run({
         name: 'x',
         cs: 18,
         amount: 15,
         paidAt: '2026-12-10T03:00:00Z',
         loan: { limit_when_requested: 15 },
         spins: [
            {
               loan_id: 'loan-0',
               drawn: 3,
               from_limit: 15,
               to_limit: 18,
               unlocks_at: '2026-11-30T01:00:00Z',
               applied_at: '2026-11-30T01:10:00Z'
            }
         ],
         expect: { cs: 20, levelUp: null }
      });
      // Written after the switch by a tier-3 borrower: the +$3 draw is cut to what is left of the month (5 − 3).
      expect(result.levelUp).toEqual({ fromLimit: 18, toLimit: 20, spin: true });
      expect(db.users[0].cs).toBe(20);
   });

   it('a re-run after the unlock job closed the spin with no raise: nothing to report (the spin row wins)', async () => {
      const first = await run({ name: 'x', paidAt: DAY1, expect: { cs: 15, levelUp: null } });
      // The unlock job found them at their ceiling when it opened: closed 15 -> 15.
      Object.assign(first.db.limit_boost_spins[0], { applied_at: '2026-12-04T01:00:00Z', from_limit: 15, to_limit: 15 });
      const second = await again(first.db, DAY4);
      expect(second.levelUp).toBeNull();
      expect(first.db.users[0].cs).toBe(15);
   });

   it('team ceiling 60.9: the step from 55 stops at 60, a whole number (D8)', async () => {
      const { db, result } = await run({ name: 'x', ceiling: 60.9, cs: 55, paidAt: SECOND_HALF, expect: { cs: 60, levelUp: null } });
      expect(result.levelUp).toEqual({ fromLimit: 55, toLimit: 60, spin: false });
      expect(db.users[0].cs).toBe(60);
   });

   it('never writes users or spins directly', async () => {
      // The fake answers any direct update with an error; a full matrix run above would have surfaced one.
      const { result } = await run({ name: 'x', paidAt: DAY4, banked: true, expect: { cs: 19, levelUp: null } });
      expect(result.errors).toHaveLength(0);
      expect(result.levelUp).toEqual({ fromLimit: 15, toLimit: 19, spin: true });
   });
});

describe('older loans (no limit saved at request): measured against the limit when funded', () => {
   const spin = (appliedAt: string | null, from = 15, to = 18) => ({
      loan_id: 'x',
      unlocks_at: appliedAt,
      applied_at: appliedAt,
      from_limit: from,
      to_limit: to
   });
   it('takes off spins applied since funding, never below the lowest limit ($10)', () => {
      expect(limitWhenFunded(18, FUNDED, [])).toBeNull();
      expect(limitWhenFunded(18, FUNDED, [spin('2026-12-04T02:00:00Z')])).toBe(15);
      expect(limitWhenFunded(18, FUNDED, [spin('2026-11-30T02:00:00Z')])).toBeNull();
      expect(limitWhenFunded(18, FUNDED, [spin(null)])).toBeNull();
      expect(limitWhenFunded(21, FUNDED, [spin('2026-12-04T02:00:00Z'), spin('2026-12-08T02:00:00Z', 18, 21)])).toBe(15);
      expect(limitWhenFunded(16, FUNDED, [spin('2026-12-04T02:00:00Z', 15, 20)])).toBe(11);
      expect(limitWhenFunded(12, FUNDED, [spin('2026-12-04T02:00:00Z', 10, 12)])).toBe(10);
      expect(limitWhenFunded(12, FUNDED, [spin('2026-12-04T02:00:00Z', 5, 12)])).toBe(10);
      expect(limitWhenFunded(18, null, [spin('2026-12-04T02:00:00Z')])).toBeNull();
   });
   it('server and app judge "full-limit" the same way, and default to the live limit', () => {
      const base = {
         currentLimit: 18,
         isVerified: true,
         repaidAmount: 16.5,
         totalRepaymentAmount: 16.5,
         loanAmount: 15,
         dueDate: DUE,
         dueTimezone: 'Asia/Manila',
         paidAt: SECOND_HALF,
         fundedAt: FUNDED,
         joinedAt: TRACK_B
      };
      for (const fullLimitAgainst of [undefined, null, 15, 18, 25]) {
         const app = evaluateCreditProgression({ ...base, fullLimitAgainst });
         expect(server.evaluateCreditProgression({ ...base, fullLimitAgainst })).toEqual(app);
         // Only a lower limit at funding helps; a higher number never makes the rule stricter than the live limit.
         expect(app.shouldLevelUp).toBe(fullLimitAgainst === 15);
      }
   });
});

describe('admin +1 level never goes past the income ceiling', () => {
   const { capLevelUpAtCeiling, shiftCreditLevel } = server;
   it('stops at the ceiling, and at the ceiling nothing changes', () => {
      expect(capLevelUpAtCeiling(15, 25, 60)).toBe(25);
      expect(capLevelUpAtCeiling(55, 65, 60)).toBe(60);
      expect(capLevelUpAtCeiling(60, 70, 60)).toBe(60);
      expect(capLevelUpAtCeiling(28, 35, 30)).toBe(30);
      expect(capLevelUpAtCeiling(35, 45, 35)).toBe(35);
      // Already above their ceiling (an older hand edit): no further raise, never lowered.
      expect(capLevelUpAtCeiling(80, 90, 60)).toBe(80);
   });
   it('an unreadable ceiling blocks the raise', () => {
      expect(capLevelUpAtCeiling(15, 25, null)).toBe(15);
      expect(capLevelUpAtCeiling(15, 25, 0)).toBe(15);
      expect(capLevelUpAtCeiling(15, 25, Number.NaN)).toBe(15);
   });
   it('−1 is not capped (the helper passes a lower step through)', () => {
      expect(capLevelUpAtCeiling(80, 70, 60)).toBe(70);
      expect(capLevelUpAtCeiling(25, 15, 15)).toBe(15);
   });
   it('with the real ladder step', () => {
      const step = (cs: number, ceiling: number, joined = TRACK_B) => capLevelUpAtCeiling(cs, shiftCreditLevel(cs, 'up', joined), ceiling);
      expect(step(25, 35)).toBe(35);
      expect(step(35, 35)).toBe(35);
      expect(step(33, 35)).toBe(35);
      expect(step(125, 140)).toBe(135);
      expect(step(40, 60, TRACK_A)).toBe(45);
      expect(step(20, 35, TRACK_A)).toBe(25);
      expect(step(40, 60, '2026-08-15T00:00:00Z')).toBe(60);
      expect(step(20, 35, '2026-08-15T00:00:00Z')).toBe(35);
   });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// The five tiers (loans funded from LADDER5_FROM, 2026-12-08 Bangkok; owner decisions 2026-11-30)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// One growth rule for tiers 2 to 5, decided by the DATABASE from the loan itself:
//   held into its 2nd half and paid on time  -> the tier's step, at once (no wheel)
//   paid earlier, 7 days or more after funding -> ONE spin, drawn by the database; most spins lose
//   paid sooner than 7 days after funding    -> nothing
//   paid late                                -> nothing
//   never more than the month's cap in any 30 days, never past the limit cap.
// Claims (spec 6p) are modelled OFF unless a case says claimsOn: a raise then goes straight onto users.cs,
// which is what the database does with the switch off. The sure path (a notch for every lost spin, 5 notches
// = +$1; every 3rd on-time repayment = +$1) IS modelled, the every-3rd count included (the SQL wrapper
// apply_loan_progression_roll_at). Saved +$1s landing later (land_banked_at) are only in the long run below.

const F5 = '2026-12-10T02:00:00Z'; // funded after the switch (09:00 on Dec 10 in Bangkok)
const DUE5 = '2027-01-09T00:00:00Z'; // 30 days; the 2nd half starts 2026-12-24T16:00Z (00:00 Dec 25 in Manila)
const UNDER7 = '2026-12-14T03:00:00Z'; // day 4: sooner than 7 days after funding
const EARLY5 = '2026-12-18T03:00:00Z'; // day 8, first half: an early repayment (one spin)
const SECOND5 = '2026-12-26T03:00:00Z'; // in the 2nd half, on time
const LATE5 = '2027-01-15T03:00:00Z'; // after the due day
const LEGACY = '2026-08-15T00:00:00Z'; // joined before 2026-09-01
const after5 = (c: Omit<Case, 'name'> & { name: string }): Case => ({ funded: F5, due: DUE5, paidAt: EARLY5, ...c });
const t2 = (c: Omit<Case, 'name'> & { name: string }): Case => after5({ group: 'g2', ceiling: 25, cs: 10, ...c });
const t3 = (c: Omit<Case, 'name'> & { name: string }): Case => after5({ group: 'g3', ceiling: 35, ...c });
const t4 = (c: Omit<Case, 'name'> & { name: string }): Case => after5({ group: 'g4', ceiling: 60, ...c });
/** An earlier +$N step marker (another loan), `at` an ISO time. */
const stepAt = (from: number, raise: number, at: string): Row => ({
   loan_id: `loan-step-${at}`,
   from_limit: from,
   to_limit: from + raise,
   created_at: at
});

describe('the tier table: one table, read by every rule', () => {
   it("is exactly the owner's table (2026-11-30)", () => {
      expect(server.LADDER_GROUPS).toEqual({
         g1: {
            id: 'g1',
            tier: 1,
            name: 'NO LOAN',
            minPhp: 0,
            start: null,
            top: null,
            mode: 'none',
            budget: null,
            step: null,
            earlyMax: null
         },
         g2: { id: 'g2', tier: 2, name: 'STARTER', minPhp: 10_000, start: 10, top: 25, mode: 'budget', budget: 3, step: 1, earlyMax: 1 },
         g3: { id: 'g3', tier: 3, name: 'CORE', minPhp: 14_000, start: 15, top: 35, mode: 'budget', budget: 5, step: 5, earlyMax: 2 },
         g4: { id: 'g4', tier: 4, name: 'GROWTH', minPhp: 20_000, start: 15, top: 60, mode: 'budget', budget: 10, step: 10, earlyMax: 5 },
         g5: { id: 'g5', tier: 5, name: 'PRIME', minPhp: 25_000, start: 15, top: 80, mode: 'budget', budget: 10, step: 10, earlyMax: 5 }
      });
      expect(new Date(server.LADDER5_FROM).toISOString()).toBe('2026-12-07T17:00:00.000Z');
      expect(new Date(server.LEGACY_JOINED_BEFORE).toISOString()).toBe('2026-08-31T17:00:00.000Z');
      expect(server.MIN_CREDIT_LIMIT).toBe(10);
      expect(server.STARTING_CREDIT_LIMIT).toBe(15);
      expect(server.EARLY_MIN_DAYS).toBe(7);
   });
   it("the stand-in's numbers are read from the migration and are the same table", () => {
      expect(Object.keys(SQL_GROUPS)).toEqual(['g1', 'g2', 'g3', 'g4', 'g5']);
      for (const id of server.LADDER_GROUP_IDS) {
         const g = server.LADDER_GROUPS[id];
         expect(SQL_GROUPS[id], id).toEqual({
            tier: g.tier,
            top: g.top,
            mode: g.mode,
            budget: g.budget,
            step: g.step,
            earlyMax: g.earlyMax
         });
      }
      expect(SQL_EARLY_MIN_DAYS).toBe(server.EARLY_MIN_DAYS);
      expect(SQL_NOTCHES_FOR_BUMP).toBe(5);
      expect(SQL_REPAY_EVERY).toBe(3);
      expect(SQL_LADDER5_FROM).toBe(server.LADDER5_FROM);
      expect(SQL_LEGACY_BEFORE).toBe(server.LEGACY_JOINED_BEFORE);
      expect(SQL_FIRST_SPIN_FROM).toBe(server.INCOME_LADDER_FROM);
      expect(SQL_SECOND_HALF_FROM).toBe(server.SECOND_HALF_RULE_FROM);
   });
   it('tiers by proven monthly pesos: under 10,000 / to 14,000 / to 20,000 / to 25,000 / over (upper edges inclusive)', () => {
      const group = (php: number | null) => server.ladderGroupForMonthlyPhp(php).id;
      expect([0, 9_999, 10_000, 14_000, 14_001, 20_000, 20_001, 25_000, 25_001, 145_000].map(group)).toEqual([
         'g1',
         'g1',
         'g2',
         'g2',
         'g3',
         'g3',
         'g4',
         'g4',
         'g5',
         'g5'
      ]);
      expect(group(null)).toBe('g1');
      expect(group(-5)).toBe('g1');
      expect(group(Number.NaN)).toBe('g1');
   });
   it("the spin's prizes and chances live only in the database (ladder_rules): most rolls lose, prizes never pass the tier's largest", () => {
      // The default settings row, as parsed from the migration.
      expect(SQL_SPIN_ODDS).toEqual({
         g2: [{ usd: 1, pct: 20 }],
         g3: [
            { usd: 1, pct: 20 },
            { usd: 2, pct: 10 }
         ],
         g4: [
            { usd: 3, pct: 25 },
            { usd: 5, pct: 10 }
         ],
         g5: [
            { usd: 3, pct: 28 },
            { usd: 5, pct: 12 }
         ]
      });
      const prizes = (id: string, rolls: number[]) => rolls.map((roll) => spinPrize(id, roll));
      expect(prizes('g2', [0, 0.1999, 0.2, 0.5, 0.9999])).toEqual([1, 1, 0, 0, 0]);
      expect(prizes('g3', [0, 0.1999, 0.2, 0.2999, 0.3, 0.9999])).toEqual([1, 1, 2, 2, 0, 0]);
      expect(prizes('g4', [0, 0.2499, 0.25, 0.3499, 0.35, 0.9999])).toEqual([3, 3, 5, 5, 0, 0]);
      expect(prizes('g5', [0, 0.2799, 0.28, 0.3999, 0.4, 0.9999])).toEqual([3, 3, 5, 5, 0, 0]);
      // Tier 1, no tier, or a roll outside [0, 1): nothing.
      expect(prizes('g1', [0, 0.5])).toEqual([0, 0]);
      expect(spinPrize(null, 0)).toBe(0);
      expect(spinPrize('g4', 1)).toBe(0);
      expect(spinPrize('g4', -0.1)).toBe(0);
      // Every tier loses more often than it wins, and never pays more than its largest prize.
      for (const id of ['g2', 'g3', 'g4', 'g5']) {
         let wins = 0;
         for (let i = 0; i < 1000; i += 1) {
            const prize = spinPrize(id, i / 1000);
            if (prize > 0) wins += 1;
            expect(prize).toBeLessThanOrEqual(SQL_GROUPS[id].earlyMax as number);
         }
         expect(wins, id).toBeLessThan(500);
         expect(wins, id).toBeGreaterThan(0);
      }
      // The edge functions no longer draw a tier spin at all.
      expect(Object.keys(server)).not.toContain('drawEarlySpin');
   });
   it('the rule for a loan goes by when it was funded', () => {
      const rule = server.growthRuleFor;
      const before = '2026-12-07T16:59:59Z'; // one second before the switch
      const at = '2026-12-07T17:00:00Z'; // the switch
      expect(rule({ group: 'g3', oldRule: 'spin' }, before)).toBe('old_spin');
      expect(rule({ group: 'g3', oldRule: 'spin' }, at)).toBe('budget');
      expect(rule({ group: 'g2', oldRule: 'step' }, before)).toBe('step');
      expect(rule({ group: 'g2', oldRule: 'step' }, at)).toBe('budget');
      // Tiers 4 and 5 are on the tier rule too (no more "+$10 groups").
      expect(rule({ group: 'g4', oldRule: 'spin' }, before)).toBe('old_spin');
      expect(rule({ group: 'g4', oldRule: 'spin' }, at)).toBe('budget');
      expect(rule({ group: 'g5', oldRule: 'step' }, at)).toBe('budget');
      // Tier 1 has no growth: the plain path, where the database then gives nothing.
      expect(rule({ group: 'g1', oldRule: 'step' }, at)).toBe('step');
      // The first spin ladder only covers loans funded from 2026-11-28 Bangkok.
      expect(rule({ group: 'g3', oldRule: 'spin' }, '2026-11-27T16:59:59Z')).toBe('step');
      expect(rule({ group: 'g3', oldRule: 'spin' }, '2026-11-27T17:00:00Z')).toBe('old_spin');
      // Legacy joiners (no tier) and anything unknown: the +$10 path, before and after.
      expect(rule({ group: null, oldRule: 'step' }, at)).toBe('step');
      expect(rule({ group: null, oldRule: 'step' }, before)).toBe('step');
      expect(rule(null, at)).toBe('step');
      expect(rule(undefined, before)).toBe('step');
      // No loan out: "if their next loan were funded today".
      expect(rule({ group: 'g3', oldRule: 'spin' }, null, Date.parse(before))).toBe('old_spin');
      expect(rule({ group: 'g3', oldRule: 'spin' }, null, Date.parse(at))).toBe('budget');
   });
   it('nothing reads the rule off a ceiling number', () => {
      const at = '2026-12-10T00:00:00Z';
      expect(server.growthRuleFor({ group: 'g3', oldRule: 'step' }, at)).toBe('budget');
      expect(server.growthRuleFor({ group: null, oldRule: 'step' }, at)).toBe('step');
      expect(Object.keys(server)).not.toContain('LOW_INCOME_CEILING');
      expect(Object.keys(server)).not.toContain('earnsLimitSpin');
      expect(Object.keys(server)).not.toContain('isLowIncomeLadder');
      expect(Object.keys(server)).not.toContain('budgetGroupFor');
   });
});

// One row per tier: the cap, the start, the month's cap, the step, a roll that wins the small prize, and a
// roll that wins the large one (tier 2 has only +$1).
const TIER_ROWS = [
   { id: 'g2', tier: 2, top: 25, start: 10, month: 3, step: 1, small: { roll: 0.1, prize: 1 }, big: null },
   { id: 'g3', tier: 3, top: 35, start: 15, month: 5, step: 5, small: { roll: 0.1, prize: 1 }, big: { roll: 0.25, prize: 2 } },
   { id: 'g4', tier: 4, top: 60, start: 15, month: 10, step: 10, small: { roll: 0.1, prize: 3 }, big: { roll: 0.3, prize: 5 } },
   { id: 'g5', tier: 5, top: 80, start: 15, month: 10, step: 10, small: { roll: 0.1, prize: 3 }, big: { roll: 0.3, prize: 5 } }
] as const;

const TIER_CASES: Case[] = TIER_ROWS.flatMap((t) => {
   const tier = (c: Omit<Case, 'name'> & { name: string }): Case =>
      after5({ group: t.id, ceiling: t.top, cs: t.start, ...c, name: `tier ${t.tier}: ${c.name}` });
   const s = t.start;
   return [
      tier({
         name: `held into the 2nd half, paid on time: the step, +$${t.step} (${s} → ${s + t.step}), at once, no spin row`,
         paidAt: SECOND5,
         expect: {
            cs: s + t.step,
            levelUp: { from: s, to: s + t.step, spin: false },
            row: 'none',
            marker: 'step',
            outcome: 'applied',
            alerts: 0,
            calls: 1,
            notches: 0
         }
      }),
      tier({
         name: 'at the first minute of the 2nd half: the step',
         paidAt: '2026-12-24T16:00:00Z',
         expect: { cs: s + t.step, levelUp: { from: s, to: s + t.step, spin: false }, row: 'none', marker: 'step' }
      }),
      tier({
         name: 'one minute before the 2nd half: a spin, not the step (this one lands on "Try again next time")',
         paidAt: '2026-12-24T15:59:00Z',
         expect: { cs: s, levelUp: null, row: 'lost', marker: 'spin', outcome: 'none', alerts: 0 }
      }),
      tier({
         name: 'at the last on-time minute of the due day: still the step',
         paidAt: '2027-01-09T15:59:00Z',
         expect: { cs: s + t.step, levelUp: { from: s, to: s + t.step, spin: false }, row: 'none', marker: 'step' }
      }),
      // Late within 48 hours (spec 6w, 2026-12-01): half the step, whole dollars (tier 2: $0 now, a half saved).
      Math.floor(t.step / 2) > 0
         ? tier({
              name: `one minute late (within the 48-hour grace): half the step, +$${Math.floor(t.step / 2)}, no alert`,
              paidAt: '2027-01-09T16:00:00Z',
              expect: {
                 cs: s + Math.floor(t.step / 2),
                 levelUp: { from: s, to: s + Math.floor(t.step / 2), spin: false },
                 row: 'none',
                 marker: 'step',
                 outcome: 'applied',
                 alerts: 0,
                 calls: 1
              }
           })
         : tier({
              name: 'one minute late (within the 48-hour grace): half of +$1 is a saved half, nothing now, no alert',
              paidAt: '2027-01-09T16:00:00Z',
              expect: { cs: s, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1 }
           }),
      tier({
         name: '49 hours late (past the grace): nothing, recorded on the loan, no alert',
         paidAt: '2027-01-11T17:00:00Z',
         expect: { cs: s, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1 }
      }),
      tier({
         name: 'paid days late: nothing',
         paidAt: LATE5,
         expect: { cs: s, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0 }
      }),
      tier({
         name: 'paid early (day 8), the roll loses: "Try again next time", the limit stays, one notch',
         expect: { cs: s, levelUp: null, row: 'lost', marker: 'spin', outcome: 'none', alerts: 0, calls: 1, notches: 1 }
      }),
      tier({
         name: `paid early (day 8), the roll wins the small prize: +$${t.small.prize} (${s} → ${s + t.small.prize})`,
         roll: t.small.roll,
         expect: {
            cs: s + t.small.prize,
            levelUp: { from: s, to: s + t.small.prize, spin: true },
            row: 'applied',
            kind: 'early',
            drawn: t.small.prize,
            bonus: 0,
            marker: 'spin',
            outcome: 'applied',
            alerts: 0,
            notches: 0
         }
      }),
      t.big
         ? tier({
              name: `paid early (day 8), the roll wins the large prize: +$${t.big.prize} (${s} → ${s + t.big.prize})`,
              roll: t.big.roll,
              expect: {
                 cs: s + t.big.prize,
                 levelUp: { from: s, to: s + t.big.prize, spin: true },
                 row: 'applied',
                 kind: 'early',
                 drawn: t.big.prize,
                 outcome: 'applied'
              }
           })
         : tier({
              name: 'has no larger prize: a roll that wins +$2 one tier up loses here',
              roll: 0.25,
              expect: { cs: s, levelUp: null, row: 'lost', marker: 'spin', outcome: 'none' }
           }),
      tier({
         name: 'paid exactly 7 days after funding: a spin (the floor is "sooner than 7 days")',
         paidAt: '2026-12-17T02:00:00Z',
         roll: t.small.roll,
         expect: { cs: s + t.small.prize, levelUp: { from: s, to: s + t.small.prize, spin: true }, row: 'applied', kind: 'early' }
      }),
      tier({
         name: 'paid one second sooner than 7 days after funding: nothing, even on a winning roll',
         paidAt: '2026-12-17T01:59:59Z',
         roll: t.small.roll,
         expect: { cs: s, levelUp: null, row: 'none', marker: 'none', outcome: 'not_eligible', alerts: 0, calls: 1, notches: 0 }
      }),
      tier({
         name: 'paid on day 4: nothing (no spin, no step, no notch), recorded on the loan, no alert',
         paidAt: UNDER7,
         expect: { cs: s, levelUp: null, row: 'none', marker: 'none', outcome: 'not_eligible', alerts: 0, calls: 1, notches: 0 }
      }),
      tier({
         name: `at the cap ($${t.top}), 2nd half: nothing, recorded on the loan, no alert`,
         cs: t.top,
         paidAt: SECOND5,
         expect: { cs: t.top, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1 }
      }),
      tier({
         name: `at the cap ($${t.top}), paid early on a winning roll: nothing, no spin row`,
         cs: t.top,
         roll: t.small.roll,
         expect: { cs: t.top, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0 }
      }),
      tier({
         name: `$1 under the cap, 2nd half: stops at $${t.top}`,
         cs: t.top - 1,
         paidAt: SECOND5,
         expect: { cs: t.top, levelUp: { from: t.top - 1, to: t.top, spin: false }, row: 'none', marker: 'step' }
      }),
      tier({
         name: `the month's cap (+$${t.month}) was used up 10 days ago: a held, on-time loan adds nothing`,
         cs: s + t.month,
         steps: [stepAt(s, t.month, '2026-12-16T03:00:00.000Z')],
         paidAt: SECOND5,
         expect: { cs: s + t.month, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0 }
      }),
      tier({
         name: `the month's cap was used up 10 days ago: an early repayment gets no spin either (no row, no notch)`,
         cs: s + t.month,
         steps: [stepAt(s, t.month, '2026-12-08T03:00:00.000Z')],
         roll: t.small.roll,
         expect: { cs: s + t.month, levelUp: null, row: 'none', marker: 'none', outcome: 'none', notches: 0 }
      }),
      tier({
         name: `all but $1 of the month used: the step is cut to +$1`,
         cs: s + t.month - 1,
         extras: Array.from({ length: t.month - 1 }, (_, i) => ({ created_at: `2026-12-${11 + i}T03:00:00.000Z` })),
         paidAt: SECOND5,
         expect: { cs: s + t.month, levelUp: { from: s + t.month - 1, to: s + t.month, spin: false }, row: 'none', marker: 'step' }
      }),
      tier({
         name: 'a loan smaller than the limit, 2nd half: no growth, not a problem (no alert, nothing recorded on the loan)',
         cs: s + 5,
         amount: s,
         loan: { limit_when_requested: s + 5 },
         paidAt: SECOND5,
         expect: { cs: s + 5, levelUp: null, row: 'none', marker: 'absent', outcome: 'not_eligible', alerts: 0, calls: 1 }
      }),
      tier({
         name: 'a loan smaller than the limit, paid early on a winning roll: no spin',
         cs: s + 5,
         amount: s,
         loan: { limit_when_requested: s + 5 },
         roll: t.small.roll,
         expect: { cs: s + 5, levelUp: null, row: 'none', marker: 'absent', outcome: 'not_eligible', alerts: 0, calls: 1 }
      }),
      tier({
         name: 'a saved +$1 in the bank is never added on top of the step; it stays saved',
         banked: true,
         paidAt: SECOND5,
         expect: { cs: s + t.step, levelUp: { from: s, to: s + t.step, spin: false }, row: 'none', bankLeft: true }
      }),
      tier({
         name: 'a saved +$1 in the bank is never added on top of a won spin; it stays saved',
         banked: true,
         roll: t.small.roll,
         expect: {
            cs: s + t.small.prize,
            levelUp: { from: s, to: s + t.small.prize, spin: true },
            row: 'applied',
            bonus: 0,
            bankLeft: true
         }
      }),
      tier({
         name: 'not verified: nothing, the database is not even asked',
         verified: false,
         paidAt: SECOND5,
         expect: { cs: s, levelUp: null, row: 'none', marker: 'absent', outcome: 'not_eligible', calls: 0 }
      }),
      tier({
         name: 'not fully repaid: nothing, the database is not even asked',
         repaid: 5,
         paidAt: SECOND5,
         expect: { cs: s, levelUp: null, row: 'none', marker: 'absent', outcome: 'not_eligible', calls: 0 }
      }),
      tier({
         name: 'no limit saved on the account: counted as 15',
         cs: null,
         amount: 15,
         paidAt: SECOND5,
         expect: { cs: 15 + t.step, levelUp: { from: 15, to: 15 + t.step, spin: false }, row: 'none', marker: 'step' }
      })
   ];
});

const TIER_MIXED: Case[] = [
   // The month's cap: every raise counts, in a closed 30-day window.
   t3({
      name: 'tier 3, +$3 already this month (a step 10 days ago): the step is cut to the remaining +$2 (18 → 20)',
      cs: 18,
      steps: [stepAt(15, 3, '2026-12-16T03:00:00.000Z')],
      paidAt: SECOND5,
      expect: { cs: 20, levelUp: { from: 18, to: 20, spin: false }, row: 'none', marker: 'step' }
   }),
   t4({
      name: 'tier 4, +$4 already this month (a won spin and a guaranteed +$1): the step is cut to +$6 (19 → 25)',
      cs: 19,
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 3,
            from_limit: 15,
            to_limit: 18,
            unlocks_at: '2026-12-12T03:00:00.000Z',
            applied_at: '2026-12-12T03:00:00.000Z',
            kind: 'early'
         }
      ],
      extras: [{ created_at: '2026-12-13T03:00:00.000Z' }],
      paidAt: SECOND5,
      expect: { cs: 25, levelUp: { from: 19, to: 25, spin: false }, row: 'none', marker: 'step' }
   }),
   t3({
      name: 'tier 3, the +$5 was written EXACTLY 30 days ago: it still counts (the window is closed), nothing',
      cs: 20,
      steps: [stepAt(15, 5, '2026-11-26T03:00:00.000Z')],
      paidAt: SECOND5,
      expect: { cs: 20, levelUp: null, row: 'none', marker: 'none', outcome: 'none' }
   }),
   t3({
      name: 'tier 3, the +$5 was written 30 days and one second ago: free again, the whole step (20 → 25)',
      cs: 20,
      steps: [stepAt(15, 5, '2026-11-26T02:59:59.000Z')],
      paidAt: SECOND5,
      expect: { cs: 25, levelUp: { from: 20, to: 25, spin: false }, row: 'none', marker: 'step' }
   }),
   t3({
      name: 'tier 3, a spin still waiting (+$2) counts as used: the step is cut to +$3',
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 2,
            from_limit: 15,
            to_limit: 17,
            unlocks_at: '2026-12-28T03:00:00.000Z',
            applied_at: null,
            waited: true,
            kind: 'early'
         }
      ],
      paidAt: SECOND5,
      expect: { cs: 18, levelUp: { from: 15, to: 18, spin: false }, row: 'none', marker: 'step' }
   }),
   t3({
      name: 'tier 3, $1 left of the month, the roll wins +$2: the spin gives the $1 that is left',
      cs: 19,
      steps: [stepAt(15, 4, '2026-12-08T03:00:00.000Z')],
      roll: 0.25,
      expect: { cs: 20, levelUp: { from: 19, to: 20, spin: true }, row: 'applied', kind: 'early', drawn: 1 }
   }),
   t4({
      name: 'tier 4 at 59, the roll wins +$5: the spin stops at the cap (59 → 60)',
      cs: 59,
      roll: 0.3,
      expect: { cs: 60, levelUp: { from: 59, to: 60, spin: true }, row: 'applied', kind: 'early', drawn: 1 }
   }),
   // A won spin opens at least 72 hours after their last spin that raised the limit.
   t4({
      name: 'tier 4, a spin raised the limit yesterday, this roll wins +$3: saved, opens 72 hours after that one',
      cs: 18,
      amount: 18,
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 3,
            from_limit: 15,
            to_limit: 18,
            unlocks_at: '2026-12-17T03:00:00.000Z',
            applied_at: '2026-12-17T03:00:00.000Z',
            kind: 'early'
         }
      ],
      roll: 0.1,
      expect: {
         cs: 18,
         levelUp: { from: 18, to: 21, spin: true, unlocksAt: '2026-12-20T03:00:00.000Z' },
         row: 'waiting',
         kind: 'early',
         drawn: 3,
         marker: 'spin',
         outcome: 'waiting'
      }
   }),
   t4({
      name: 'tier 4, a spin LOST yesterday does not delay a win today',
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 0,
            from_limit: 15,
            to_limit: 15,
            unlocks_at: '2026-12-17T03:00:00.000Z',
            applied_at: '2026-12-17T03:00:00.000Z',
            kind: 'early'
         }
      ],
      roll: 0.1,
      expect: { cs: 18, levelUp: { from: 15, to: 18, spin: true }, row: 'applied' }
   }),
   // Whole dollars, caps the team set, borrowers above their cap.
   t3({
      name: 'non-whole ceiling 35.9 (an older team number): whole dollars, 34 → 35',
      ceiling: 35.9,
      cs: 34,
      paidAt: SECOND5,
      expect: { cs: 35, levelUp: { from: 34, to: 35, spin: false }, row: 'none' }
   }),
   t3({
      name: 'team number 50 with tier 3: the tier-3 step (+$5), above the tier cap (36 → 41)',
      ceiling: 50,
      cs: 36,
      paidAt: SECOND5,
      expect: { cs: 41, levelUp: { from: 36, to: 41, spin: false }, row: 'none', marker: 'step' }
   }),
   after5({
      name: 'team number 20, no tier named (tier 2 by its size): +$1 a step, stops at 20',
      ceiling: 20,
      cs: 19,
      paidAt: SECOND5,
      expect: { cs: 20, levelUp: { from: 19, to: 20, spin: false }, row: 'none', marker: 'step' }
   }),
   t4({
      name: 'team number 20 with tier 4: the step stops at 20 (15 → 20)',
      ceiling: 20,
      paidAt: SECOND5,
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: false }, row: 'none', marker: 'step' }
   }),
   t3({
      name: 'grandfathered tier-3 borrower with limit 50 (ceiling = the limit they have): keeps 50 and does not grow',
      ceiling: 50,
      cs: 50,
      paidAt: SECOND5,
      expect: { cs: 50, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0 }
   }),
   t3({
      name: 'limit 50 above the tier-3 cap (ceiling 35): never lowered, no growth',
      cs: 50,
      paidAt: SECOND5,
      expect: { cs: 50, levelUp: null, row: 'none', marker: 'none', outcome: 'none' }
   }),
   // September joiners are not legacy: they have a tier like everyone.
   t4({
      name: 'September joiner (Track A) in tier 4 at 20, 2nd half: the tier step (20 → 30), never the old 20 → 40',
      joined: TRACK_A,
      cs: 20,
      paidAt: SECOND5,
      expect: { cs: 30, levelUp: { from: 20, to: 30, spin: false }, row: 'none' }
   }),
   t3({
      name: 'September joiner (Track A) in tier 3, paid early, the roll loses: "Try again next time" like anyone in tier 3',
      joined: TRACK_A,
      expect: { cs: 15, levelUp: null, row: 'lost', marker: 'spin', outcome: 'none' }
   }),
   // Loans funded BEFORE the switch keep their old rule, but a raise written after the switch to a borrower
   // in tier 2 to 5 is cut to what is left of the month and to ONE tier step.
   {
      name: 'tier 2 borrower, loan funded before the switch on the +$10 rule, repaid (2nd half) after the switch: cut to the tier-2 step, +$1 (15 → 16)',
      group: 'g2',
      ceiling: 25,
      oldRule: 'step',
      paidAt: SECOND_HALF,
      expect: { cs: 16, levelUp: { from: 15, to: 16, spin: false }, row: 'none', marker: 'step', outcome: 'applied' }
   },
   {
      name: 'tier 2 borrower, first-spin-ladder loan drawn +5, written after the switch: the spin gives +$1 (one tier-2 step); the row keeps the draw',
      group: 'g2',
      ceiling: 25,
      oldRule: 'spin',
      paidAt: SECOND_HALF,
      draw: DRAW.five,
      expect: { cs: 16, levelUp: { from: 15, to: 16, spin: true }, row: 'applied', kind: 'spin', drawn: 5, marker: 'spin' }
   },
   {
      name: 'tier 2 borrower, first-spin-ladder loan, the month already used up after the switch: the spin is saved and waits for the month to have room',
      group: 'g2',
      ceiling: 25,
      oldRule: 'spin',
      cs: 18,
      amount: 15,
      loan: { limit_when_requested: 15 },
      extras: [
         { created_at: '2026-12-15T00:00:00.000Z' },
         { created_at: '2026-12-16T00:00:00.000Z' },
         { created_at: '2026-12-17T00:00:00.000Z' }
      ],
      paidAt: SECOND_HALF,
      expect: {
         cs: 18,
         levelUp: { from: 18, to: 21, spin: true, unlocksAt: '2027-01-14T00:00:01.000Z' },
         row: 'waiting',
         kind: 'spin',
         drawn: 3,
         outcome: 'waiting',
         alerts: 0
      }
   },
   {
      name: 'tier 3 borrower, first-spin-ladder loan repaid BEFORE the switch: the old odds, uncut (15 → 20 on a +5)',
      group: 'g3',
      draw: DRAW.five,
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: true }, row: 'applied', kind: 'spin', drawn: 5 }
   },
   {
      name: 'tier 4 borrower, loan funded BEFORE the switch, paid on day 4 (first half): nothing, as before',
      group: 'g4',
      ceiling: 60,
      paidAt: DAY4,
      expect: { cs: 15, levelUp: null, row: 'none', outcome: 'not_eligible', calls: 0 }
   },
   // Growth that is held, out loud.
   t3({
      name: 'growth paused, 2nd half: no raise, no marker, the team is told once what it would have been',
      paused: true,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'absent', outcome: 'paused', alerts: 1, calls: 1 }
   }),
   t3({
      name: 'not approved, 2nd half: the step is not applied, the team is told',
      access: 'rejected',
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'absent', outcome: 'not_approved', alerts: 1 }
   }),
   t3({
      name: 'not approved, paid early: NO spin is drawn or saved (a tier spin is not kept waiting); the team is told',
      access: 'rejected',
      roll: 0.1,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'absent', outcome: 'not_approved', alerts: 1, notches: 0 }
   }),
   t3({
      name: 'not approved, paid on day 4: there was nothing to earn, so nothing is held and nobody is told',
      access: 'rejected',
      paidAt: UNDER7,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'not_eligible', alerts: 0 }
   }),
   t3({
      name: 'not approved, paid late: nothing to earn, nothing held, nobody told',
      access: 'rejected',
      paidAt: LATE5,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0 }
   }),
   t3({
      name: 'the lost-spin row fails to save: nothing at all happens (one transaction), the team is told',
      spinInsertError: { message: 'insert failed' },
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'absent', outcome: 'failed', alerts: 1, notches: 0 }
   }),
   t3({
      name: 'the limit changes under the step once (changed): looked at again, the step lands on the new limit',
      loan: { limit_when_requested: 15 },
      paidAt: SECOND5,
      beforeProgression: (db, call) => {
         if (call === 1) db.users[0].cs = 17;
      },
      expect: { cs: 22, levelUp: { from: 17, to: 22, spin: false }, row: 'none', marker: 'step', alerts: 0, calls: 2 }
   }),
   after5({
      name: 'the ceiling answer has no tier (the ladder migration is not applied): held, the team is told, nothing raised',
      noGroupKey: true,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, marker: 'absent', outcome: 'held', calls: 0 }
   }),
   t3({
      name: 'the borrower cannot be read: the team is told (not a silent error)',
      usersError: true,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, marker: 'absent', outcome: 'failed', calls: 0 }
   }),
   t4({
      name: 'no funding time on the loan: held, the team is told',
      funded: null,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, outcome: 'held', calls: 0 }
   })
];

// Tier 1 (NO LOAN, proven income under P10,000): no growth at all. The database answers a ceiling equal to
// the limit they have ("frozen"), so this code already sees nothing to add; when the team set a higher number
// the database still refuses, and records it on the loan.
const TIER1_CASES: Case[] = [
   after5({
      name: 'frozen (ceiling = their limit), held and on time: nothing, and the database is still asked so it records that on the loan (it can never be re-run into a raise later)',
      group: 'g1',
      ceiling: 15,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1, notches: 0 }
   }),
   after5({
      name: 'the team set a higher number (40), held and on time: the database still gives nothing and records it on the loan',
      group: 'g1',
      ceiling: 40,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1, notches: 0 }
   }),
   after5({
      name: 'paid early (day 8), even with a winning roll: no spin, the database is not asked',
      group: 'g1',
      ceiling: 40,
      roll: 0.1,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'absent', outcome: 'not_eligible', alerts: 0, calls: 0 }
   }),
   after5({
      name: 'a $10 limit, a $10 loan, held and on time: stays 10',
      group: 'g1',
      cs: 10,
      ceiling: 10,
      paidAt: SECOND5,
      expect: { cs: 10, levelUp: null, row: 'none', outcome: 'none', alerts: 0 }
   }),
   {
      name: 'a loan funded BEFORE the switch on the +$10 rule, 2nd half, team number 40: tier 1 gives nothing for it either',
      group: 'g1',
      ceiling: 40,
      oldRule: 'step',
      paidAt: SECOND_HALF,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1 }
   },
   {
      name: 'a first-spin-ladder loan (funded before the switch), team number 40: tier 1 gives nothing, no spin row',
      group: 'g1',
      ceiling: 40,
      oldRule: 'spin',
      paidAt: DAY4,
      draw: DRAW.five,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1 }
   },
   after5({
      name: 'not approved, team number 40: recorded as nothing-to-add, no "not approved" alert (there was nothing to apply)',
      group: 'g1',
      ceiling: 40,
      access: 'rejected',
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1 }
   }),
   after5({
      name: 'a banked +$1 stays in the bank',
      group: 'g1',
      ceiling: 40,
      banked: true,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', bankLeft: true }
   })
];

// Legacy joiners (before 2026-09-01): the database answers the old ceiling and "group": null, and the growth is
// what it was before the tiers: the old ladder ($15, $20, $40, $60 …) in the 2nd half, never a spin, whether
// the loan was funded before or after the switch. No month's cap, no claim.
const LEGACY_CASES: Case[] = (
   [
      ['before the switch', FUNDED, DUE, DAY1, SECOND_HALF],
      ['after the switch', F5, DUE5, EARLY5, SECOND5]
   ] as const
).flatMap(([when, funded, due, early, late]) =>
   (
      [
         [35, 15, 20],
         [35, 20, 35],
         [35, 35, null],
         [60, 20, 40],
         [60, 40, 60],
         [60, 60, null],
         [140, 60, 80],
         [140, 120, 135],
         [140, 135, null]
      ] as const
   ).flatMap(([ceiling, cs, to]) => [
      {
         name: `legacy joiner, loan funded ${when}, ceiling ${ceiling}, at ${cs}, 2nd half: ${to === null ? 'nothing' : `${cs} → ${to}`}`,
         joined: LEGACY,
         group: null,
         ceiling,
         cs,
         funded,
         due,
         paidAt: late,
         // (claims on: a legacy joiner's raise is still applied directly, never a claim)
         claimsOn: true,
         expect: { cs: to ?? cs, levelUp: to === null ? null : { from: cs, to, spin: false }, row: 'none' as const, alerts: 0, notches: 0 }
      },
      {
         name: `legacy joiner, loan funded ${when}, ceiling ${ceiling}, at ${cs}, repaid early: nothing, never a spin`,
         joined: LEGACY,
         group: null,
         ceiling,
         cs,
         funded,
         due,
         paidAt: early,
         roll: 0.1,
         expect: { cs, levelUp: null, row: 'none' as const, outcome: 'not_eligible', calls: 0 }
      }
   ])
);

// D1 (owner, 2026-11-30): Indonesia (users.market = 'ID') is exempt from the on-time requirement and from the
// tiers, whenever they joined: the database answers "group": null and the growth is the plain +$10 step in
// the loan's 2nd half, late or not. These go through the edge code (applyCreditProgression): it must read the
// market and let a late repayment reach the database.
const INDONESIA_CASES: Case[] = (
   [
      ['before the switch', FUNDED, DUE, '2027-01-05T03:00:00Z'],
      ['after the switch', F5, DUE5, LATE5]
   ] as const
).flatMap(([when, funded, due, late]) => [
   {
      name: `Indonesia, joined November 2026, loan funded ${when}, repaid LATE in its 2nd half: still the +$10 step (15 → 25), straight onto the limit`,
      market: 'ID' as const,
      group: null,
      oldRule: 'step' as const,
      ceiling: 60,
      funded,
      due,
      paidAt: late,
      claimsOn: true,
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none' as const, marker: 'step' as const, outcome: 'applied', alerts: 0, notches: 0 }
   },
   {
      name: `the same borrower and loan (funded ${when}) with NO market on the account: late earns nothing, the database is never asked`,
      group: null,
      oldRule: 'step' as const,
      ceiling: 60,
      funded,
      due,
      paidAt: late,
      expect: { cs: 15, levelUp: null, row: 'none' as const, outcome: 'not_eligible', calls: 0 }
   }
]);

// Spec 6p with the switch ON: the raise is written as a row the borrower claims; users.cs does not move.
const CLAIM_CASES: Case[] = [
   t3({
      name: 'tier 3 step with claims on: earned 15 → 20, the stored limit stays 15, +$5 waits to be claimed',
      claimsOn: true,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: { from: 15, to: 20, spin: false }, claim: 5, row: 'none', marker: 'step', outcome: 'applied', alerts: 0 }
   }),
   t4({
      name: 'tier 4 won spin with claims on: the wheel row says 15 → 18, the stored limit stays 15, +$3 waits',
      claimsOn: true,
      roll: 0.1,
      expect: { cs: 15, levelUp: { from: 15, to: 18, spin: true }, claim: 3, row: 'applied', kind: 'early', drawn: 3, marker: 'spin' }
   }),
   {
      name: 'tier 2 borrower, old +$10 loan written after the switch, claims on: the cut +$1 is a claim too',
      group: 'g2',
      ceiling: 25,
      oldRule: 'step',
      claimsOn: true,
      paidAt: SECOND_HALF,
      expect: { cs: 15, levelUp: { from: 15, to: 16, spin: false }, claim: 1, row: 'none', marker: 'step' }
   },
   t3({
      name: 'a lost spin with claims on: nothing to claim',
      claimsOn: true,
      expect: { cs: 15, levelUp: null, row: 'lost', marker: 'spin', outcome: 'none', notches: 1 }
   })
];

describe('tiers 2 to 5 (loans funded from the switch): step for a held on-time loan, one spin for an early one, nothing under 7 days or late', () =>
   check(TIER_CASES));
describe('tiers 2 to 5: the month, the cap, old loans written after the switch, team numbers, and growth that is held', () =>
   check(TIER_MIXED));
describe('tier 1 (NO LOAN): no growth, whatever the loan', () => check(TIER1_CASES));
describe('legacy joiners (before 2026-09-01): exactly as before, for ceilings 35 / 60 / 140', () => check(LEGACY_CASES));
describe('Indonesia (users.market = ID): exempt from the on-time requirement, whenever they joined', () => check(INDONESIA_CASES));
describe('claimed raises (spec 6p, switch on): earned now, on the limit only when claimed', () => check(CLAIM_CASES));

/** A loan row as the caller and the database both have it. */
const loanRowOf = (id: string, funded: string, paidAt: string, amount: number, extra: Row = {}): Row => ({
   id,
   tracking_id: id,
   borrower_user_id: USER,
   loan_amount: amount,
   total_repayment_amount: Math.round(amount * 110) / 100,
   repaid_amount: Math.round(amount * 110) / 100,
   repayment_status: 'Paid',
   due_date: new Date(Date.parse(funded) + 30 * DAY_MS).toISOString(),
   due_timezone: 'Asia/Manila',
   funded_at: funded,
   repaid_at: paidAt,
   refunded_at: null,
   limit_when_requested: amount,
   ...extra
});
/** The next repayment of the same borrower. */
const nextLoan = async (db: Db, loan: Row, roll: number = LOSE) => {
   db.loans.push({ ...loan });
   db.nowIso = new Date(String(loan.repaid_at)).toISOString();
   db.roll = roll;
   const alerts: string[] = [];
   const result = await applyCreditProgression(fakeAdmin(db), loan, {
      now: () => Date.parse(String(loan.repaid_at)),
      alert: async (content) => {
         alerts.push(content);
      }
   });
   return { result, alerts };
};
const iso = (base: string, days: number) => new Date(Date.parse(base) + days * DAY_MS).toISOString();

describe('the sure path: a reliable borrower always sees progress', () => {
   it('every lost spin adds a notch; the 5th gives a guaranteed +$1 and the notches start again (every 3rd on-time repayment gives one too)', async () => {
      // Tier 3 at $15: loan after loan repaid on day 8, every spin lost.
      const { db, result } = await run(t3({ name: 'x', expect: { cs: 15, levelUp: null } }));
      expect(result.outcome).toBe('none');
      expect(db.limit_sure_state[0]).toMatchObject({ notches: 1, repaid_count: 1 });
      const limits: number[] = [num(db.users[0].cs)];
      for (let i = 2; i <= 6; i += 1) {
         const funded = iso(F5, (i - 1) * 9);
         const step = await nextLoan(db, loanRowOf(`loan-${i}`, funded, iso(funded, 8), num(db.users[0].cs)));
         expect(step.alerts).toHaveLength(0);
         expect(step.result.levelUp).toBeNull();
         limits.push(num(db.users[0].cs));
      }
      // Loan 3: the 3rd on-time repayment (+$1). Loan 5: the 5th notch (+$1). Loan 6: the 6th on-time repayment (+$1).
      expect(limits).toEqual([15, 15, 16, 16, 17, 18]);
      expect(db.limit_sure_state[0]).toMatchObject({ notches: 1, repaid_count: 6 });
      expect(db.limit_budget_extras.map((e) => e.kind)).toEqual(['sure', 'sure', 'sure']);
      // Six lost spins, six markers, never a raise recorded on a spin row.
      expect(db.limit_boost_spins).toHaveLength(6);
      expect(db.limit_boost_spins.every((s) => s.drawn === 0 && s.to_limit === s.from_limit)).toBe(true);
      expect(bankAmount(db, USER)).toBe(0);
   });
   it('a lost spin answers with its notch (what the wheel shows under "Try again next time")', () => {
      const db: Db = {
         users: [
            { id: USER, cs: 15, is_didit: 'ACTIVE', created_at: TRACK_B, credit_progression_paused: false, loan_access_status: 'approved' }
         ],
         limit_boost_spins: [],
         limit_spin_bonus_bank: [],
         loans: [loanRowOf('loan-1', F5, EARLY5, 15, { due_date: DUE5 })],
         loan_progressions: [],
         limit_claims: [],
         limit_budget_extras: [],
         limit_sure_state: [{ user_id: USER, notches: 3, repaid_count: 0 }],
         limit_sure_events: [],
         ceiling: 35,
         group: 'g3',
         oldRule: 'step',
         progressionCalls: 0,
         holds: [],
         spinListReads: 0,
         nowIso: EARLY5,
         claimsOn: true
      };
      const fourth = applyLoanProgression(db, { p_loan: 'loan-1', p_kind: 'early', p_expected_cs: 15 });
      expect(fourth).toMatchObject({ status: 'none', reason: 'spin_lost', spin: true, kind: 'early', from_limit: 15, to_limit: 15 });
      expect(fourth.notch).toEqual({ notches: 4, need: 5 });
      expect(fourth.sure).toEqual({ count: 1, every: 3 });
      // The 5th notch: a guaranteed +$1, here as a claim (the switch is on); the stored limit has not moved.
      db.loans.push(loanRowOf('loan-2', iso(F5, 9), iso(F5, 17), 15));
      db.nowIso = iso(F5, 17);
      const fifth = applyLoanProgression(db, { p_loan: 'loan-2', p_kind: 'early', p_expected_cs: 15 });
      expect(fifth.notch).toEqual({ notches: 0, need: 5, bump: { status: 'applied', from: 15, to: 16, claim: true } });
      expect(db.users[0].cs).toBe(15);
      expect(pendingClaims(db, USER)).toBe(1);
      // The same loan asked again: nothing counted twice.
      expect(applyLoanProgression(db, { p_loan: 'loan-2', p_kind: 'early', p_expected_cs: 15 })).toMatchObject({ status: 'already' });
      expect(db.limit_sure_state[0]).toMatchObject({ notches: 0, repaid_count: 2 });
      expect(pendingClaims(db, USER)).toBe(1);
   });
   it('every 3rd on-time repayment gives +$1; when that same repayment already raised the limit it is saved for later (never two raises from one event)', async () => {
      // Tier 3, three loans more than 30 days apart, each held into its 2nd half: +5, +5, +5. Each loan
      // carries the limit saved when it was asked for (as every real loan does): a counted repayment is
      // judged against it, not against the limit after this repayment's own raise.
      const { db } = await run(t3({ name: 'x', paidAt: SECOND5, loan: { limit_when_requested: 15 }, expect: { cs: 20, levelUp: null } }));
      expect(db.users[0].cs).toBe(20);
      const second = await nextLoan(
         db,
         loanRowOf('loan-2', '2027-01-20T02:00:00Z', '2027-02-06T03:00:00Z', 20, { limit_when_requested: 20 })
      );
      expect(second.result.levelUp).toEqual({ fromLimit: 20, toLimit: 25, spin: false });
      expect(bankAmount(db, USER)).toBe(0);
      const third = await nextLoan(
         db,
         loanRowOf('loan-3', '2027-03-01T02:00:00Z', '2027-03-18T03:00:00Z', 25, { limit_when_requested: 25 })
      );
      expect(third.result.levelUp).toEqual({ fromLimit: 25, toLimit: 30, spin: false });
      expect(db.users[0].cs).toBe(30);
      expect(bankAmount(db, USER)).toBe(1);
      expect(db.limit_budget_extras).toHaveLength(0);
   });
   it('loans smaller than the limit do NOT count for the sure path (only a loan at the full usable limit does), and none of them is a problem to report', async () => {
      const first = await run(
         t3({ name: 'x', amount: 10, loan: { limit_when_requested: 15 }, roll: 0.1, expect: { cs: 15, levelUp: null } })
      );
      const { db } = first;
      expect(first.result.outcome).toBe('not_eligible');
      const outcomes = [first.result.outcome];
      const alerts = [...first.alerts];
      for (let i = 2; i <= 3; i += 1) {
         const funded = iso(F5, (i - 1) * 9);
         const step = await nextLoan(db, loanRowOf(`loan-${i}`, funded, iso(funded, 8), 10, { limit_when_requested: 15 }), 0.1);
         outcomes.push(step.result.outcome);
         alerts.push(...step.alerts);
      }
      expect(outcomes).toEqual(['not_eligible', 'not_eligible', 'not_eligible']);
      expect(alerts).toHaveLength(0);
      // Three small loans, each on time: before 2026-11-30 the third was "the 3rd on-time repayment" (+$1).
      expect(db.users[0].cs).toBe(15);
      expect(db.limit_boost_spins).toHaveLength(0);
      expect(db.loan_progressions).toHaveLength(0);
      expect(db.limit_sure_state).toHaveLength(0);
      expect(db.limit_sure_events).toHaveLength(0);
      expect(bankAmount(db, USER)).toBe(0);
   });
   it('games alone do not climb (spec 6q): a full notch bar gives nothing without a counted repayment in the last 30 days, and pays out at the next one', () => {
      const db: Db = {
         users: [
            { id: USER, cs: 15, is_didit: 'ACTIVE', created_at: TRACK_B, credit_progression_paused: false, loan_access_status: 'approved' }
         ],
         limit_boost_spins: [],
         limit_spin_bonus_bank: [],
         loans: [],
         loan_progressions: [],
         limit_claims: [],
         limit_budget_extras: [],
         limit_sure_state: [{ user_id: USER, notches: 4, repaid_count: 0 }],
         limit_sure_events: [],
         ceiling: 35,
         group: 'g3',
         oldRule: 'step',
         progressionCalls: 0,
         holds: [],
         spinListReads: 0,
         nowIso: EARLY5,
         claimsOn: false
      };
      // The 5th and 6th notch with no loan at all (lost lucky tries): the bar is full and stays full.
      expect(sureNotch(db, db, db.users[0], 'try-1', EARLY5)).toEqual({ notches: 5, need: 5, needs_repay: true });
      expect(sureNotch(db, db, db.users[0], 'try-2', EARLY5)).toEqual({ notches: 5, need: 5, needs_repay: true });
      expect(db.users[0].cs).toBe(15);
      expect(bankAmount(db, USER)).toBe(0);
      expect(db.limit_budget_extras).toHaveLength(0);
      // A loan at the full limit held into its 2nd half and paid on time: the step (+5), and the waiting bar
      // pays out at that same repayment; saved, because one repayment never raises twice.
      db.loans.push(loanRowOf('loan-1', F5, SECOND5, 15, { due_date: DUE5 }));
      db.nowIso = SECOND5;
      const held = applyLoanProgression(db, { p_loan: 'loan-1', p_kind: 'full', p_expected_cs: 15 });
      expect(held).toMatchObject({ status: 'applied', kind: 'full', to_limit: 20 });
      expect(held.sure).toEqual({ count: 1, every: 3, bar: { status: 'banked' } });
      expect(db.limit_sure_state[0]).toMatchObject({ notches: 0, repaid_count: 1 });
      expect(bankAmount(db, USER)).toBe(1);
   });
   it('a guaranteed +$1 never beats the month: tier 2 with its $3 used up saves it instead', async () => {
      const { db } = await run(
         t2({
            name: 'x',
            cs: 13,
            extras: [
               { created_at: '2026-12-11T00:00:00.000Z' },
               { created_at: '2026-12-12T00:00:00.000Z' },
               { created_at: '2026-12-13T00:00:00.000Z' }
            ],
            expect: { cs: 13, levelUp: null }
         })
      );
      // (the month is used up, so the first early repayment gets no spin row at all)
      expect(db.limit_boost_spins).toHaveLength(0);
      await nextLoan(db, loanRowOf('loan-2', iso(F5, 9), iso(F5, 17), 13));
      await nextLoan(db, loanRowOf('loan-3', iso(F5, 18), iso(F5, 26), 13));
      expect(db.limit_sure_state[0]).toMatchObject({ repaid_count: 3 });
      expect(db.users[0].cs).toBe(13);
      expect(bankAmount(db, USER)).toBe(1);
   });
   it('paid under 7 days, paid late, a loan funded before the switch, tier 1 and legacy joiners: not counted', async () => {
      for (const c of [
         t3({ name: 'under 7 days', paidAt: UNDER7, expect: { cs: 15, levelUp: null } }),
         t3({ name: 'late', paidAt: LATE5, expect: { cs: 15, levelUp: null } }),
         {
            name: 'before the switch',
            group: 'g3' as const,
            oldRule: 'step' as const,
            paidAt: SECOND_HALF,
            expect: { cs: 20, levelUp: null }
         },
         after5({ name: 'tier 1', group: 'g1', ceiling: 40, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         after5({ name: 'legacy', joined: LEGACY, group: null, ceiling: 60, paidAt: SECOND5, expect: { cs: 20, levelUp: null } })
      ]) {
         const { db } = await run(c);
         expect(db.limit_sure_state, c.name).toHaveLength(0);
         expect(db.limit_sure_events, c.name).toHaveLength(0);
      }
   });
});

describe('claimed raises: what is waiting counts as limit for every cap, never for "full-limit loan"', () => {
   it('a second held loan is measured from the limit they have EARNED (15 stored, 20 earned → 25), and still judged full-limit against the stored 15', async () => {
      const { db } = await run(t3({ name: 'x', claimsOn: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }));
      expect(db.users[0].cs).toBe(15);
      const second = await nextLoan(db, loanRowOf('loan-2', '2027-01-20T02:00:00Z', '2027-02-06T03:00:00Z', 15));
      expect(second.result.levelUp).toEqual({ fromLimit: 20, toLimit: 25, spin: false, claim: true });
      expect(db.users[0].cs).toBe(15);
      expect(pendingClaims(db, USER)).toBe(10);
      expect(db.loan_progressions.map((p) => [p.from_limit, p.to_limit])).toEqual([
         [15, 20],
         [20, 25]
      ]);
   });
   it('waiting to claim never beats the cap: 30 stored + 5 waiting is already the tier-3 cap, so the next loan adds nothing', async () => {
      const { db } = await run(t3({ name: 'x', cs: 30, claimsOn: true, paidAt: SECOND5, expect: { cs: 30, levelUp: null } }));
      expect(pendingClaims(db, USER)).toBe(5);
      const second = await nextLoan(db, loanRowOf('loan-2', '2027-01-20T02:00:00Z', '2027-02-06T03:00:00Z', 30));
      expect(second.result.outcome).toBe('none');
      expect(second.result.levelUp).toBeNull();
      expect(second.alerts).toHaveLength(0);
      expect(pendingClaims(db, USER)).toBe(5);
      expect(db.users[0].cs).toBe(30);
   });
   it('waiting to claim never beats the month: +$5 waiting, a second held loan 10 days later adds nothing', async () => {
      const { db } = await run(t3({ name: 'x', claimsOn: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }));
      const second = await nextLoan(db, loanRowOf('loan-2', '2026-12-18T02:00:00Z', '2027-01-05T03:00:00Z', 15));
      expect(second.result.outcome).toBe('none');
      expect(pendingClaims(db, USER)).toBe(5);
   });
   it('the re-run tool says the raise is waiting for the Claim tap, and repeats the saved numbers afterwards', async () => {
      const held = await run(t3({ name: 'x', claimsOn: true, paused: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }));
      expect(held.result.outcome).toBe('paused');
      expect(held.alerts[0]).toContain('This repayment would have grown their limit $15 → up to $20.');
      held.db.users[0].credit_progression_paused = false;
      const first = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(first).toMatchObject({ ok: true, outcome: 'applied', levelUp: { fromLimit: 15, toLimit: 20, spin: false, claim: true } });
      expect(first.summary).toBe(
         'Earned +$5 ($15 → $20). It is waiting for the borrower to tap Claim; the stored limit has not changed yet.'
      );
      expect(held.db.users[0].cs).toBe(15);
      const second = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(second).toMatchObject({ ok: true, outcome: 'already' });
      expect(pendingClaims(held.db, USER)).toBe(5);
   });
});

describe('a tier that changes between loans: each loan goes by the tier at its own repayment', () => {
   it('tier 2 then tier 4: an early +1 (10 → 11), then, 40 days later, the tier-4 step from the limit they have (11 → 21)', async () => {
      const { db } = await run(t2({ name: 'x', roll: 0.1, expect: { cs: 11, levelUp: null } }));
      expect(db.users[0].cs).toBe(11);
      db.group = 'g4';
      db.ceiling = 60;
      const early = await nextLoan(db, loanRowOf('loan-2', '2027-01-05T02:00:00Z', '2027-01-09T03:00:00Z', 11), 0.1);
      expect(early.result.outcome).toBe('not_eligible'); // day 4: nothing
      const late = await nextLoan(db, loanRowOf('loan-3', '2027-01-12T02:00:00Z', '2027-01-30T03:00:00Z', 11));
      expect(late.result.levelUp).toEqual({ fromLimit: 11, toLimit: 21, spin: false });
      expect(db.users[0].cs).toBe(21);
   });
   it('tier 4 then tier 2 inside the same 30 days: the earlier +$10 counts in the month, so tier 2 ($3 a month) adds nothing', async () => {
      const { db } = await run(t4({ name: 'x', paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
      expect(db.users[0].cs).toBe(25);
      db.group = 'g2';
      db.ceiling = 25;
      const again = await nextLoan(db, loanRowOf('loan-2', '2026-12-27T02:00:00Z', '2027-01-14T03:00:00Z', 25));
      expect(again.result.outcome).toBe('none');
      expect(again.alerts).toHaveLength(0);
      expect(db.users[0].cs).toBe(25);
   });
   it('tier 4 then tier 1 (proof showed less): no more growth, no alert', async () => {
      const { db } = await run(t4({ name: 'x', paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
      db.group = 'g1';
      db.ceiling = 25;
      const again = await nextLoan(db, loanRowOf('loan-2', '2027-02-01T02:00:00Z', '2027-02-20T03:00:00Z', 25), 0.1);
      expect(again.result.outcome).toBe('none');
      expect(again.alerts).toHaveLength(0);
      expect(db.users[0].cs).toBe(25);
   });
   it("the tier becomes tier 1 between our read and the database's lock: the database gives nothing and records it; no alert", async () => {
      const { db, result, alerts } = await run(
         t3({
            name: 'x',
            paidAt: SECOND5,
            beforeProgression: (d, call) => {
               if (call === 1) d.group = 'g1';
            },
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(result.outcome).toBe('none');
      expect(result.levelUp).toBeNull();
      expect(db.progressionCalls).toBe(1);
      expect(db.loan_progressions).toMatchObject([{ kind: 'none', from_limit: 15, to_limit: 15 }]);
      expect(alerts).toHaveLength(0);
   });
   it("the tiers stop applying between our read and the database's lock (rule changed), 2nd half: looked at again, one plain +$10 step, no alert", async () => {
      const { db, result, alerts } = await run(
         t3({
            name: 'x',
            paidAt: SECOND5,
            beforeProgression: (d, call) => {
               if (call === 1) Object.assign(d, { group: null, ceiling: 60 });
            },
            expect: { cs: 25, levelUp: null }
         })
      );
      expect(result.levelUp).toEqual({ fromLimit: 15, toLimit: 25, spin: false });
      expect(db.progressionCalls).toBe(2);
      expect(db.limit_boost_spins).toHaveLength(0);
      expect(alerts).toHaveLength(0);
   });
   it("the tiers stop applying under an EARLY repayment: under the plain rule it doesn't count; nothing raised, the team is told", async () => {
      const { db, result, alerts } = await run(
         t3({
            name: 'x',
            paidAt: EARLY5,
            roll: 0.1,
            beforeProgression: (d, call) => {
               if (call === 1) Object.assign(d, { group: null, ceiling: 60 });
            },
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(result.levelUp).toBeNull();
      expect(result.outcome).toBe('held');
      expect(db.users[0].cs).toBe(15);
      expect(db.loan_progressions).toHaveLength(0);
      expect(db.limit_boost_spins).toHaveLength(0);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toContain("the borrower's rule changed");
   });
   it("a kind the database's rule does not allow is never written, whatever the caller sends; and 'early' / 'full' are only the caller's reading", () => {
      const base = (funded = F5, paidAt = EARLY5): Db => ({
         users: [
            { id: USER, cs: 15, is_didit: 'ACTIVE', created_at: TRACK_B, credit_progression_paused: false, loan_access_status: 'approved' }
         ],
         limit_boost_spins: [],
         limit_spin_bonus_bank: [],
         loans: [loanRowOf('loan-1', funded, paidAt, 15)],
         loan_progressions: [],
         limit_claims: [],
         limit_budget_extras: [],
         limit_sure_state: [],
         limit_sure_events: [],
         ceiling: 35,
         group: 'g3',
         oldRule: 'spin',
         progressionCalls: 0,
         holds: [],
         spinListReads: 0,
         nowIso: paidAt
      });
      for (const [kind, args] of [
         ['step', { p_step_to: 25 }],
         ['spin', { p_drawn: 5 }]
      ] as const) {
         const db = base();
         expect(applyLoanProgression(db, { p_loan: 'loan-1', p_kind: kind, p_expected_cs: 15, ...args })).toMatchObject({
            status: 'changed',
            reason: 'rule',
            rule: 'tier'
         });
         expect(db.users[0].cs).toBe(15);
         expect(db.loan_progressions).toHaveLength(0);
      }
      const legacy = { ...base(), group: null, ceiling: 60 };
      expect(applyLoanProgression(legacy, { p_loan: 'loan-1', p_kind: 'full', p_expected_cs: 15 })).toMatchObject({
         status: 'changed',
         rule: 'step'
      });
      // The caller says 'full' for a loan repaid on day 8: the database goes by the loan and draws a spin.
      const saysFull = { ...base(), roll: 0.1 };
      expect(applyLoanProgression(saysFull, { p_loan: 'loan-1', p_kind: 'full', p_expected_cs: 15 })).toMatchObject({
         status: 'applied',
         spin: true,
         kind: 'early',
         to_limit: 16
      });
      // The caller says 'early' for a loan held into its 2nd half: the database gives the step.
      const saysEarly = { ...base(F5, SECOND5), roll: 0.1 };
      expect(applyLoanProgression(saysEarly, { p_loan: 'loan-1', p_kind: 'early', p_expected_cs: 15 })).toMatchObject({
         status: 'applied',
         spin: false,
         kind: 'full',
         to_limit: 20
      });
      // A first-rules draw bigger than the rules allow is cut by the database, not trusted (+$5 at most).
      const big = base(FUNDED, DAY4);
      expect(applyLoanProgression(big, { p_loan: 'loan-1', p_kind: 'spin', p_expected_cs: 15, p_drawn: 50 })).toMatchObject({
         status: 'applied',
         to_limit: 20
      });
      // A step larger than +$10 for someone who is not a legacy joiner is refused loudly.
      const tooBig = { ...base(FUNDED, SECOND_HALF), oldRule: 'step' as const, ceiling: 60, group: 'g4' as const };
      expect(() => applyLoanProgression(tooBig, { p_loan: 'loan-1', p_kind: 'step', p_expected_cs: 15, p_step_to: 40 })).toThrow(
         /larger than this borrower's ladder allows/
      );
      expect(tooBig.users[0].cs).toBe(15);
      // The database's own order of checks: a loan smaller than the limit is skipped BEFORE "paused" is looked at.
      const smallPaused = base(F5, SECOND5);
      Object.assign(smallPaused.users[0], { cs: 25, credit_progression_paused: true });
      Object.assign(smallPaused.loans[0], { limit_when_requested: 25 });
      expect(applyLoanProgression(smallPaused, { p_loan: 'loan-1', p_kind: 'full', p_expected_cs: 25 })).toMatchObject({
         status: 'skip',
         reason: 'not_full_limit'
      });
      expect(smallPaused.holds).toHaveLength(0);
      // Not verified: nothing, and nothing recorded (it can still grow once they are verified and it is re-run).
      const unverified = base(F5, SECOND5);
      unverified.users[0].is_didit = 'PENDING';
      expect(applyLoanProgression(unverified, { p_loan: 'loan-1', p_kind: 'full', p_expected_cs: 15 })).toEqual({
         status: 'none',
         reason: 'not_verified'
      });
      expect(unverified.loan_progressions).toHaveLength(0);
      expect(unverified.limit_sure_events).toHaveLength(0);
      // Not Paid in the database, whatever the caller's row says.
      const unpaid = base(F5, SECOND5);
      unpaid.loans[0].repayment_status = 'Partial';
      expect(applyLoanProgression(unpaid, { p_loan: 'loan-1', p_kind: 'full', p_expected_cs: 15 })).toEqual({
         status: 'skip',
         reason: 'not_paid'
      });
   });
});

// S1-S5 (review 2026-11-29).
describe('review fixes S1-S5', () => {
   const paidLoan = (paidAt: string, extra: Row = {}): Row => ({
      id: 'loan-1',
      tracking_id: 'TEST-1',
      borrower_user_id: USER,
      loan_amount: 15,
      total_repayment_amount: 16.5,
      repaid_amount: 16.5,
      repayment_status: 'Paid',
      due_date: DUE5,
      due_timezone: 'Asia/Manila',
      funded_at: F5,
      repaid_at: paidAt,
      limit_when_requested: 15,
      ...extra
   });
   const again = async (db: Db, paidAt: string, alerts: string[]) =>
      applyCreditProgression(fakeAdmin(db), paidLoan(paidAt), {
         now: () => Date.parse(paidAt),
         rng: () => 0.99,
         alert: async (content) => {
            alerts.push(content);
         }
      });

   it.each([
      [
         'a tier step',
         t4({ name: 'x', paidAt: SECOND5, expect: { cs: 25, levelUp: null } }),
         25,
         { fromLimit: 15, toLimit: 25, spin: false }
      ],
      ['a won tier spin', t3({ name: 'x', roll: 0.1, expect: { cs: 16, levelUp: null } }), 16, { fromLimit: 15, toLimit: 16, spin: true }]
   ] as const)(
      'S1: %s already grew; the follow-up runs again while growth is PAUSED: no alert, the saved numbers, nothing changes',
      async (_label, c, cs, saved) => {
         const first = await run(c as Case);
         expect(first.db.users[0].cs).toBe(cs);
         first.db.users[0].credit_progression_paused = true;
         first.db.users[0].loan_access_status = 'rejected';
         const alerts: string[] = [];
         const second = await again(first.db, String((c as Case).paidAt), alerts);
         expect(alerts).toHaveLength(0);
         expect(second.outcome).toBe('already');
         expect(second.levelUp).toEqual(saved);
         expect(first.db.users[0].cs).toBe(cs);
         // It asked first: the growth step itself was not even called again.
         expect(first.db.progressionCalls).toBe(1);
      }
   );
   it('S1: a LOST spin is final too: the follow-up runs again (a winning roll this time): "already", no second spin, no second notch', async () => {
      const first = await run(t3({ name: 'x', expect: { cs: 15, levelUp: null } }));
      expect(first.db.limit_boost_spins).toHaveLength(1);
      first.db.roll = 0.1;
      const alerts: string[] = [];
      const second = await again(first.db, EARLY5, alerts);
      expect(second.outcome).toBe('already');
      expect(second.levelUp).toBeNull();
      expect(alerts).toHaveLength(0);
      expect(first.db.users[0].cs).toBe(15);
      expect(first.db.limit_boost_spins).toHaveLength(1);
      expect(first.db.limit_sure_state[0]).toMatchObject({ notches: 1, repaid_count: 1 });
      // Even when the "ask first" read fails, the growth step itself answers "already".
      first.db.doneError = { message: 'down' };
      const third = await again(first.db, EARLY5, alerts);
      expect(third.outcome).toBe('already');
      expect(first.db.limit_boost_spins).toHaveLength(1);
      expect(first.db.limit_sure_state[0]).toMatchObject({ notches: 1, repaid_count: 1 });
   });
   it('S1: the "ask first" read fails: the growth step still answers "already" before it looks at paused; no alert', async () => {
      const first = await run(t4({ name: 'x', paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
      first.db.users[0].credit_progression_paused = true;
      first.db.doneError = { message: 'function public.loan_progression_done does not exist' };
      const alerts: string[] = [];
      const second = await again(first.db, SECOND5, alerts);
      expect(alerts).toHaveLength(0);
      expect(second.outcome).toBe('already');
      expect(first.db.users[0].cs).toBe(25);
   });
   it('S1: a loan that was looked at and had nothing to add (marker "none") stays silent on a re-run', async () => {
      const first = await run(
         t3({ name: 'x', cs: 20, paidAt: SECOND5, steps: [stepAt(15, 5, '2026-12-20T03:00:00.000Z')], expect: { cs: 20, levelUp: null } })
      );
      expect(first.db.loan_progressions.find((p) => p.loan_id === 'loan-1')?.kind).toBe('none');
      first.db.users[0].credit_progression_paused = true;
      const alerts: string[] = [];
      const second = await applyCreditProgression(
         fakeAdmin(first.db),
         paidLoan(SECOND5, { loan_amount: 20, total_repayment_amount: 22, repaid_amount: 22 }),
         {
            alert: async (content) => {
               alerts.push(content);
            }
         }
      );
      expect(second.outcome).toBe('already');
      expect(second.levelUp).toBeNull();
      expect(alerts).toHaveLength(0);
   });

   it('fix round M1/S-d: the re-run tool refuses a loan repaid before the new functions took over (no hold, no marker), and says why', async () => {
      const held = await run(
         t4({
            name: 'x',
            paidAt: SECOND5,
            loan: { limit_when_requested: 15 },
            expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false } }
         })
      );
      // Play "the old code handled it": no marker, and the gate says the loan is from before the deploy time.
      held.db.loan_progressions.length = 0;
      held.db.users[0].cs = 25;
      held.db.gateAllowed = false;
      Object.assign(held.db.loans[0], paidLoan(SECOND5));
      const calls = held.db.progressionCalls;
      const refused = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(refused).toMatchObject({ ok: false, outcome: 'refused' });
      expect(refused.summary).toContain('before the new growth functions took over');
      expect(held.db.progressionCalls).toBe(calls);
      expect(held.db.users[0].cs).toBe(25);
      // A person allowed it (a recorded hold): the gate opens.
      held.db.holds.push({ loan: 'loan-1', reason: 'team_checked' });
      const allowed = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(allowed.outcome).not.toBe('refused');
   });

   it('fix round M1: a repayment follow-up for a loan repaid before the new functions took over is held, told to the team, and NOT recorded as a hold', async () => {
      const held = await run(
         t4({ name: 'x', paidAt: SECOND5, loan: { limit_when_requested: 15 }, gateAllowed: false, expect: { cs: 15, levelUp: null } })
      );
      expect(held.result.outcome).toBe('held');
      expect(held.db.holds).toEqual([]);
      expect(held.alerts).toHaveLength(1);
      expect(held.alerts[0]).toContain('before the new growth functions took over');
      expect(held.alerts[0]).toContain('admin_allow_loan_growth');
      expect(held.db.users[0].cs).toBe(15);
      expect(held.db.limit_sure_events).toHaveLength(0);
   });

   it('linked lender (2026-12-25): the step is held, the team is told once, nothing is written; after team_checked the re-run applies it once', async () => {
      const held = await run(
         t4({ name: 'x', paidAt: SECOND5, loan: { limit_when_requested: 15 }, linkedLender: true, expect: { cs: 15, levelUp: null } })
      );
      expect(held.result.outcome).toBe('held');
      expect(held.result.levelUp).toBeNull();
      expect(held.alerts).toHaveLength(1);
      expect(held.alerts[0]).toContain('lender_linked');
      expect(held.alerts[0]).toContain('admin_allow_loan_growth');
      // The borrower's browser gets `errors`: it must not say that we linked the lender.
      expect(held.result.errors).toEqual([{ type: 'credit_progression', message: 'level-up held' }]);
      expect(held.db.holds).toHaveLength(1);
      expect(held.db.loan_progressions).toHaveLength(0);
      expect(held.db.limit_sure_events).toHaveLength(0);
      expect(held.db.users[0].cs).toBe(15);

      Object.assign(held.db.loans[0], paidLoan(SECOND5));
      const again = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(again.outcome).toBe('held');
      expect(again.summary).toContain('admin_allow_loan_growth');
      expect(held.db.users[0].cs).toBe(15);

      // public.admin_allow_loan_growth: one hold row per loan, its reason becomes team_checked.
      held.db.holds[0].reason = 'team_checked';
      const allowed = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(allowed.outcome).toBe('applied');
      expect(held.db.users[0].cs).toBe(25);
      const twice = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(twice.outcome).toBe('already');
      expect(held.db.users[0].cs).toBe(25);
   });

   it('linked lender: a loan repaid late would earn nothing anyway, so it stays quiet (no hold, no alert)', async () => {
      const late = await run(
         t4({ name: 'x', paidAt: LATE5, loan: { limit_when_requested: 15 }, linkedLender: true, expect: { cs: 15, levelUp: null } })
      );
      expect(late.result.outcome).toBe('none');
      expect(late.alerts).toHaveLength(0);
      expect(late.db.holds).toEqual([]);
   });

   it('fix round 2026-11-30 (review s8): with the ladder gate CLOSED staging\'s growth code runs, exactly: the step is applied (15 -> 25), nothing is held or recorded by the ladder', async () => {
      const r = await run(t4({ name: 'x', paidAt: SECOND5, loan: { limit_when_requested: 15 }, notDeployed: true, expect: { cs: 25, levelUp: { from: 15, to: 25 } } }));
      expect(r.result.outcome).toBe('applied');
      expect(r.result.levelUp).toEqual({ fromLimit: 15, toLimit: 25, spin: false });
      expect(r.db.users[0].cs).toBe(25);
      expect(r.db.holds).toEqual([]);
      expect(r.db.progressionCalls).toBe(0); // the ladder's growth step was never asked
      expect(r.db.loan_progressions).toHaveLength(0);
      expect(r.db.limit_claims).toHaveLength(0);
      expect(r.alerts).toHaveLength(0);
   });

   it('fix round 2026-11-30: gate closed = the same answer as staging\'s own function on the same database (step, late, early spin waiting, spin opening, at the ceiling, Indonesia, legacy)', async () => {
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0.3);
      try {
         const cases: Case[] = [
            t4({ name: 'step', paidAt: SECOND5, loan: { limit_when_requested: 15 }, notDeployed: true, expect: { cs: null, levelUp: null } }),
            t4({ name: 'late', paidAt: LATE5, loan: { limit_when_requested: 15 }, notDeployed: true, expect: { cs: null, levelUp: null } }),
            { name: 'low income day 1', paidAt: DAY1, notDeployed: true, expect: { cs: null, levelUp: null } },
            { name: 'low income day 4', paidAt: DAY4, notDeployed: true, banked: true, expect: { cs: null, levelUp: null } },
            { name: 'at the ceiling', cs: 35, notDeployed: true, expect: { cs: null, levelUp: null } },
            t4({ name: 'Indonesia late', market: 'ID', paidAt: LATE5, loan: { limit_when_requested: 15 }, notDeployed: true, expect: { cs: null, levelUp: null } }),
            t4({ name: 'legacy', joined: LEGACY, paidAt: SECOND5, cs: 20, loan: { limit_when_requested: 20 }, notDeployed: true, expect: { cs: null, levelUp: null } })
         ];
         const seen: string[] = [];
         for (const c of cases) {
            const viaRelease = await run(c);
            // The same starting database, handed straight to staging's function.
            const fresh = await run({ ...c, notDeployed: true });
            const before = structuredClone(fresh.db);
            before.users[0].cs = c.cs === undefined ? 15 : c.cs;
            before.limit_boost_spins = (c.spins ?? []).map((row) => ({ user_id: USER, seen_at: null, waited: false, bonus: 0, ...row }));
            before.limit_spin_bonus_bank = c.banked ? [{ user_id: USER, amount: 1 }] : [];
            const staging = await applyStagingCreditProgression(fakeAdmin(before), viaRelease.db.loans[0], async () => undefined);
            expect({ name: c.name, levelUp: viaRelease.result.levelUp, cs: viaRelease.db.users[0].cs, spins: viaRelease.db.limit_boost_spins.length, bank: viaRelease.db.limit_spin_bonus_bank.length }).toEqual({
               name: c.name,
               levelUp: staging.levelUp,
               cs: before.users[0].cs,
               spins: before.limit_boost_spins.length,
               bank: before.limit_spin_bonus_bank.length
            });
            expect(viaRelease.db.holds).toEqual([]);
            expect(viaRelease.db.progressionCalls).toBe(0);
            seen.push(viaRelease.result.levelUp ? 'up' : 'none');
         }
         // (not vacuous: some of these grew, some did not)
         expect(seen).toContain('up');
         expect(seen).toContain('none');
      } finally {
         spy.mockRestore();
      }
   });

   it('fix round S-d: growth that was due but failed is recorded as a hold on the loan', async () => {
      const failed = await run(
         t4({
            name: 'x',
            paidAt: SECOND5,
            loan: { limit_when_requested: 15 },
            rpcError: { message: 'database is down' },
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(failed.result.outcome).toBe('failed');
      expect(failed.db.holds).toEqual([{ loan: 'loan-1', reason: 'failed' }]);
   });

   it('S2: a raise held because growth was paused is applied by the re-run tool exactly once, with its marker', async () => {
      const held = await run(
         t4({ name: 'x', paused: true, paidAt: SECOND5, loan: { limit_when_requested: 15 }, expect: { cs: 15, levelUp: null } })
      );
      expect(held.result.outcome).toBe('paused');
      expect(held.alerts).toHaveLength(1);
      expect(held.alerts[0]).toContain('Unpause growth');
      expect(held.alerts[0]).toContain('This repayment would have grown their limit $15 → up to $25.');
      expect(held.alerts[0]).toContain(RERUN_HINT);
      expect(held.db.loan_progressions).toHaveLength(0);
      // The database recorded the hold itself.
      expect(held.db.holds).toEqual([{ loan: 'loan-1', reason: 'paused' }]);
      // The re-run reads the loan itself (all columns).
      Object.assign(held.db.loans[0], paidLoan(SECOND5));
      const stillPaused = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(stillPaused).toMatchObject({ ok: false, outcome: 'paused' });
      expect(held.db.users[0].cs).toBe(15);
      held.db.users[0].credit_progression_paused = false;
      const first = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(first).toMatchObject({ ok: true, outcome: 'applied', levelUp: { fromLimit: 15, toLimit: 25, spin: false } });
      expect(first.summary).toBe('Limit grew $15 → $25.');
      expect(held.db.users[0].cs).toBe(25);
      expect(held.db.loan_progressions).toMatchObject([{ loan_id: 'loan-1', kind: 'step', from_limit: 15, to_limit: 25 }]);
      const second = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      const third = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(SECOND5) });
      expect(second).toMatchObject({ ok: true, outcome: 'already' });
      expect(third.summary).toContain('already had its growth ($15 → $25)');
      expect(held.db.users[0].cs).toBe(25);
      expect(held.db.loan_progressions).toHaveLength(1);
   });
   it('S2: the re-run tool applies a held tier spin once (a failed database step, then fixed); the spin is drawn by the database, once', async () => {
      const held = await run(t3({ name: 'x', rpcError: { message: 'connection reset' }, roll: 0.1, expect: { cs: 15, levelUp: null } }));
      expect(held.result.outcome).toBe('failed');
      expect(held.alerts[0]).toContain(RERUN_HINT);
      held.db.rpcError = null;
      Object.assign(held.db.loans[0], paidLoan(EARLY5));
      const first = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(EARLY5) });
      // A different roll on the second press changes nothing: the saved spin is the only draw.
      held.db.roll = 0.25;
      const second = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(EARLY5) });
      expect(first).toMatchObject({ ok: true, outcome: 'applied', levelUp: { fromLimit: 15, toLimit: 16, spin: true } });
      expect(second).toMatchObject({ ok: true, outcome: 'already', levelUp: { fromLimit: 15, toLimit: 16 } });
      expect(held.db.users[0].cs).toBe(16);
      expect(held.db.limit_boost_spins).toHaveLength(1);
      expect(held.db.loan_progressions).toHaveLength(1);
   });
   it('S2: the re-run tool on a spin that loses: not "ok", says nothing was added, and a second press cannot spin again', async () => {
      const held = await run(t3({ name: 'x', rpcError: { message: 'connection reset' }, expect: { cs: 15, levelUp: null } }));
      held.db.rpcError = null;
      Object.assign(held.db.loans[0], paidLoan(EARLY5));
      const first = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(EARLY5) });
      expect(first).toMatchObject({ ok: false, outcome: 'none', levelUp: null });
      expect(first.summary).toContain('the spin lost');
      held.db.roll = 0.1;
      const second = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(EARLY5) });
      expect(second).toMatchObject({ ok: true, outcome: 'already', levelUp: null });
      expect(held.db.users[0].cs).toBe(15);
      expect(held.db.limit_boost_spins).toHaveLength(1);
   });
   it('S2: the re-run tool refuses a loan that is not fully paid, a refunded loan, and a loan that does not exist', async () => {
      const { db } = await run(t4({ name: 'x', paused: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }));
      db.users[0].credit_progression_paused = false;
      Object.assign(db.loans[0], paidLoan(SECOND5, { repayment_status: 'Partial' }));
      expect(await rerunLoanGrowth(fakeAdmin(db), 'loan-1')).toMatchObject({ ok: false, outcome: 'refused' });
      Object.assign(db.loans[0], { repayment_status: 'Unpaid' });
      expect(await rerunLoanGrowth(fakeAdmin(db), 'loan-1')).toMatchObject({ ok: false, outcome: 'refused' });
      Object.assign(db.loans[0], { repayment_status: 'Paid', refunded_at: '2026-12-27T00:00:00Z' });
      expect((await rerunLoanGrowth(fakeAdmin(db), 'loan-1')).summary).toContain('refunded');
      expect(await rerunLoanGrowth(fakeAdmin(db), 'loan-404')).toMatchObject({
         ok: false,
         outcome: 'refused',
         summary: 'Loan not found. Nothing changed.'
      });
      expect(db.users[0].cs).toBe(15);
      expect(db.loan_progressions).toHaveLength(0);
      expect(db.progressionCalls).toBe(1); // only the first, paused, attempt ever reached the growth step
   });
   it('S2: no alert tells the team to raise by hand; every held raise points at the re-run', async () => {
      const cases: Case[] = [
         t4({ name: 'paused', paused: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         t4({ name: 'not approved', access: 'rejected', paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         t3({ name: 'not approved, early', access: 'rejected', expect: { cs: 15, levelUp: null } }),
         t4({ name: 'rpc error', rpcError: { message: 'x' }, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         t4({ name: 'ceiling', ceilingError: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         t4({
            name: 'changed',
            cs: 25,
            paidAt: SECOND5,
            beforeProgression: (d, call) => {
               d.users[0].cs = 24 - call;
            },
            expect: { cs: 21, levelUp: null }
         }),
         {
            name: 'legacy joiner, paused',
            joined: LEGACY,
            group: null,
            ceiling: 60,
            paused: true,
            paidAt: SECOND_HALF,
            expect: { cs: 15, levelUp: null }
         }
      ];
      for (const c of cases) {
         const { alerts } = await run(c);
         expect(alerts, c.name).toHaveLength(1);
         expect(alerts[0], c.name).toContain(RERUN_HINT);
         expect(alerts[0], c.name).not.toMatch(/raise by hand\b(?!.*do not)/);
         expect(alerts[0], c.name).not.toContain('re-running the follow-up is safe');
      }
   });

   it('S3: paused is decided by the database under its lock, not by what this code read earlier', async () => {
      // Not paused when the repayment starts; the refund flow pauses growth just before the growth step.
      const { db, result, alerts } = await run(
         t4({
            name: 'x',
            paidAt: SECOND5,
            beforeProgression: (d) => {
               d.users[0].credit_progression_paused = true;
            },
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(result.outcome).toBe('paused');
      expect(db.users[0].cs).toBe(15);
      expect(db.loan_progressions).toHaveLength(0);
      expect(alerts).toHaveLength(1);
   });
   it('S3: not-approved is decided by the database: neither a tier step nor a tier spin is applied (no spin is drawn or saved); the team is told', async () => {
      const flip = (d: Db) => {
         d.users[0].loan_access_status = 'rejected';
      };
      const step = await run(t4({ name: 'x', paidAt: SECOND5, beforeProgression: flip, expect: { cs: 15, levelUp: null } }));
      expect(step.result.outcome).toBe('not_approved');
      expect(step.db.users[0].cs).toBe(15);
      expect(step.alerts).toHaveLength(1);
      expect(step.db.holds).toEqual([{ loan: 'loan-1', reason: 'not_approved' }]);
      const spin = await run(t3({ name: 'x', roll: 0.1, beforeProgression: flip, expect: { cs: 15, levelUp: null } }));
      expect(spin.result.outcome).toBe('not_approved');
      expect(spin.db.users[0].cs).toBe(15);
      expect(spin.db.limit_boost_spins).toHaveLength(0);
      expect(spin.db.loan_progressions).toHaveLength(0);
      expect(spin.alerts).toHaveLength(1);
      expect(spin.alerts[0]).toContain('not approved (rejected)');
      // Approved again, re-run: the spin is drawn then, once.
      spin.db.users[0].loan_access_status = 'approved';
      spin.db.beforeProgression = undefined;
      Object.assign(spin.db.loans[0], paidLoan(EARLY5));
      const rerun = await rerunLoanGrowth(fakeAdmin(spin.db), 'loan-1', { now: () => Date.parse(EARLY5) });
      expect(rerun).toMatchObject({ ok: true, outcome: 'applied', levelUp: { fromLimit: 15, toLimit: 16, spin: true } });
   });
   it("S3: the ceiling used for the write is the database's own, read at that moment", async () => {
      // This code read ceiling 60; the team lowers it to 20 just before the step. The step stops at 20.
      const { db, result } = await run(
         t4({
            name: 'x',
            paidAt: SECOND5,
            beforeProgression: (d) => {
               d.ceiling = 20;
            },
            expect: { cs: 20, levelUp: null }
         })
      );
      expect(result.levelUp).toEqual({ fromLimit: 15, toLimit: 20, spin: false });
      expect(db.users[0].cs).toBe(20);
   });
   it('S3: this code no longer reads paused or the access status at all (it cannot disagree with the database)', async () => {
      const { result } = await run(t4({ name: 'x', paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
      expect(result.outcome).toBe('applied');
      const source = readFileSync(join(__dirname, '../../supabase/functions/_shared/creditProgression.ts'), 'utf8');
      expect(source).toContain(".select('id, cs, is_world_id, is_didit, created_at, market')");
      expect(source).not.toMatch(/select\([^)]*credit_progression_paused/);
      expect(source).not.toMatch(/select\([^)]*loan_access_status/);
   });
   it('S3: this code never draws a tier spin and never sends one (p_drawn is null on the tier rule)', async () => {
      const sent: Row[] = [];
      const { db } = await run(
         t3({
            name: 'x',
            roll: 0.1,
            draw: DRAW.five,
            beforeProgression: () => undefined,
            expect: { cs: 16, levelUp: null }
         })
      );
      // Ask the stand-in's RPC layer what it was sent by running the same repayment for a second loan.
      const admin = fakeAdmin(db);
      const rpc = admin.rpc;
      admin.rpc = async (name: string, args: Row = {}) => {
         if (name === 'apply_loan_progression') sent.push(args);
         return rpc(name, args);
      };
      const loan = loanRowOf('loan-2', iso(F5, 9), iso(F5, 17), 16);
      db.loans.push({ ...loan });
      db.nowIso = String(loan.repaid_at);
      db.roll = LOSE;
      const result = await applyCreditProgression(admin, loan, { now: () => Date.parse(String(loan.repaid_at)), rng: () => DRAW.five });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ p_loan: 'loan-2', p_kind: 'early', p_expected_cs: 16, p_step_to: null, p_drawn: null });
      // The caller's rng said "+5"; the database's roll lost: nothing.
      expect(result.outcome).toBe('none');
      expect(db.users[0].cs).toBe(16);
   });

   it('S5: an older loan (no limit saved at request): the list of spins is read again on every attempt', async () => {
      // Attempt 1 reads no spins. Before the step, an earlier loan's spin opens (15 → 18). Attempt 2 must see it.
      const { db, result, alerts } = await run(
         t3({
            name: 'x',
            amount: 15,
            loan: { limit_when_requested: null },
            roll: 0.1,
            beforeProgression: (d, call) => {
               if (call !== 1) return;
               d.limit_boost_spins.push({
                  user_id: USER,
                  loan_id: 'loan-0',
                  drawn: 3,
                  bonus: 0,
                  from_limit: 15,
                  to_limit: 18,
                  unlocks_at: '2026-12-13T00:00:00.000Z',
                  applied_at: '2026-12-13T00:00:00.000Z',
                  waited: true,
                  kind: 'spin'
               });
               d.users[0].cs = 18;
            },
            expect: { cs: 19, levelUp: null }
         })
      );
      expect(db.spinListReads).toBe(2);
      expect(alerts).toHaveLength(0);
      // Still a full-limit loan (18 minus the +3 opened since funding = 15). The month has $2 left after that
      // +3; the roll won +$1; the other spin opened more than 72 hours ago, so this one opens at once.
      expect(result.levelUp).toMatchObject({ fromLimit: 18, toLimit: 19, spin: true });
      expect(db.limit_boost_spins.find((row) => row.loan_id === 'loan-1')).toMatchObject({ drawn: 1, kind: 'early' });
      expect(db.users[0].cs).toBe(19);
   });
   it('S5: with the limit saved on the loan, the list of spins is not needed and not read', async () => {
      const { db } = await run(t3({ name: 'x', loan: { limit_when_requested: 15 }, roll: 0.1, expect: { cs: 16, levelUp: null } }));
      expect(db.spinListReads).toBe(0);
   });
});

// The unlock job, mirrored (app_private.unlock_limit_spins_at: the part that decides the raise, and saved
// +$1s landing), so that the month's cap can be checked over whole months of made-up borrowing. Not mirrored:
// the 08:00-21:00 Manila window, refunded loans, held-spin alerts. The SQL tests check the real job.
const unlockDue = (db: Db, nowIso: string): void => {
   const now = Date.parse(nowIso);
   const user = db.users[0];
   const growth = growthBudget(db);
   const ceiling = Math.floor(num(db.ceiling));
   let opened = false;
   const row = db.limit_boost_spins
      .filter((s) => s.applied_at == null && Date.parse(String(s.unlocks_at)) <= now)
      .sort((a, b) => Date.parse(String(a.unlocks_at)) - Date.parse(String(b.unlocks_at)))[0];
   const recent = db.limit_boost_spins.some(
      (o) => o !== row && o.applied_at != null && num(o.to_limit) > num(o.from_limit) && Date.parse(String(o.applied_at)) > now - HOURS_72
   );
   if (row && !recent && user.loan_access_status === 'approved' && user.credit_progression_paused !== true) {
      const at = effectiveLimit(user.cs) + pendingClaims(db, user.id);
      const first = row.kind == null || row.kind === 'spin';
      let add = num(row.drawn) + num(row.bonus);
      let waits = false;
      if (growth && (!first || now >= SQL_LADDER5_FROM)) {
         const left = Math.floor(growth.budget - budgetUsed(db, user.id, now, row, false));
         if (first && left <= 0 && Math.min(ceiling, 135) > at) waits = true;
         add = Math.min(add, left, first ? growth.step : growth.earlyMax);
      }
      if (!waits) {
         const to = Math.max(at, Math.min(at + Math.max(Math.floor(add), 0), ceiling, 135));
         Object.assign(row, { applied_at: nowIso, from_limit: at, to_limit: to });
         if (to > at) grantRaise(db, db, user, to - at, 'spin', row.loan_id, nowIso, growth !== null);
         opened = true;
      }
   }
   // app_private.land_banked_at: one saved +$1 per run, never in the run that opened a spin, only with room,
   // and only for a borrower with a counted repayment in the last 30 days (spec 6q).
   if (!opened && bankAmount(db, user.id) > 0 && sureRoom(db, db, user, now) && repaidLately(db, user, now) && bankTakeOne(db, user.id)) {
      db.limit_budget_extras.push({ user_id: user.id, kind: 'sure', amount: 1, created_at: nowIso });
      grantRaise(db, db, user, 1, 'bank', null, nowIso, true);
   }
};

describe("the month's cap holds over months of borrowing, however they repay", () => {
   it.each(TIER_ROWS.map((t) => [t.tier, t.month, t.id, t.start, t.top] as const))(
      'tier %i: raises in any 30 days never pass %i dollars (seeded random borrowing: early, held, late, too soon; wins, losses, guaranteed +$1s)',
      async (_tier, month, group, start, top) => {
         for (let seed = 1; seed <= 25; seed += 1) {
            let state = seed * 7919;
            const rand = () => ((state = (state * 16807) % 2147483647), state / 2147483647);
            const first = await run(
               after5({ name: 'x', group, ceiling: top, cs: start, amount: start, roll: rand(), expect: { cs: start, levelUp: null } })
            );
            const db = first.db;
            let clock = Date.parse(EARLY5);
            for (let i = 2; i <= 36; i += 1) {
               // Time passes: between 2 hours and 12 days, the unlock job runs every 12 hours on the way.
               const gap = (2 + rand() * 286) * 3_600_000;
               for (let t = clock + 12 * 3_600_000; t <= clock + gap; t += 12 * 3_600_000) unlockDue(db, new Date(t).toISOString());
               clock += gap;
               // A new full-limit loan, funded 1 to 34 days before this repayment (too soon, early, held, or late),
               // always after the switch.
               const funded = new Date(Math.max(server.LADDER5_FROM, clock - (1 + rand() * 33) * DAY_MS)).toISOString();
               const amount = num(db.users[0].cs);
               const repaidAt = new Date(clock).toISOString();
               const result = await nextLoan(db, loanRowOf(`loan-${i}`, funded, repaidAt, amount), rand());
               expect(result.alerts, `seed ${seed}, loan ${i}`).toHaveLength(0);
            }
            for (let t = clock; t <= clock + 40 * DAY_MS; t += 12 * 3_600_000) unlockDue(db, new Date(t).toISOString());

            // Every raise there is: spin rows that raised, step markers, guaranteed +$1s.
            const raises = [
               ...db.limit_boost_spins
                  .filter((s) => s.applied_at != null && num(s.to_limit) > num(s.from_limit))
                  .map((s) => ({ at: Date.parse(String(s.applied_at)), amount: num(s.to_limit) - num(s.from_limit) })),
               ...db.loan_progressions
                  .filter((p) => p.kind === 'step' && num(p.to_limit) > num(p.from_limit))
                  .map((p) => ({ at: Date.parse(String(p.created_at)), amount: num(p.to_limit) - num(p.from_limit) })),
               ...db.limit_budget_extras.map((e) => ({ at: Date.parse(String(e.created_at)), amount: num(e.amount) }))
            ];
            for (const a of raises) {
               const inWindow = raises.filter((b) => b.at <= a.at && b.at >= a.at - DAYS_30).reduce((sum, b) => sum + b.amount, 0);
               expect(inWindow, `seed ${seed}: 30 days ending ${new Date(a.at).toISOString()}`).toBeLessThanOrEqual(month);
            }
            // The limit only ever moved by those raises, never past the cap, and it did move.
            expect(num(db.users[0].cs)).toBe(start + raises.reduce((sum, r) => sum + r.amount, 0));
            expect(num(db.users[0].cs)).toBeLessThanOrEqual(top);
            expect(num(db.users[0].cs)).toBeGreaterThan(start);
            // One marker per loan, at most one spin row per loan; no spin row ever carries more than the tier's largest prize.
            expect(new Set(db.loan_progressions.map((p) => p.loan_id)).size).toBe(db.loan_progressions.length);
            expect(new Set(db.limit_boost_spins.map((s) => s.loan_id)).size).toBe(db.limit_boost_spins.length);
            for (const s of db.limit_boost_spins) expect(num(s.drawn)).toBeLessThanOrEqual(SQL_GROUPS[group].earlyMax as number);
            // Claims are off in this run: nothing is ever left waiting.
            expect(db.limit_claims).toHaveLength(0);
         }
      },
      // 4 tiers x 25 made-up borrowers x 36 loans each: quick alone, slower when the whole suite runs at once.
      120_000
   );
});

// D3 (owner, 2026-11-30): the lucky try's WIN branch, mirrored (app_private.game_lucky_try_at in
// 20261129110000_game_lucky_try.sql; the chance, the one-try-a-day rule and the two wins a month are checked
// in the real SQL, supabase/tests/game_lucky_try.test.sql). Games alone do not climb, wins included: on the
// tier rules a win is EARNED only with a counted repayment in the last 30 days (repaidLately); without one it
// is SAVED in the bank (at most 20) and lands like every other saved +$1 (unlockDue above). Indonesia and
// legacy joiners (no tier) are not touched: the win goes straight onto the limit.
const luckyWin = (db: Db, nowIso: string, tryId: string): Row => {
   const now = Date.parse(nowIso);
   const user = db.users[0];
   const growth = growthBudget(db);
   const at = effectiveLimit(user.cs) + pendingClaims(db, user.id);
   const ceiling = Math.floor(num(db.ceiling));
   const over = growth && (growth.oddsGroup === 'g2' || growth.oddsGroup === 'g3') ? 2 : 0;
   const save = (note: string, needsRepay: boolean): Row => {
      if (bankAmount(db, user.id) >= 20) return { won: true, applied: 0, banked: false, note: 'bank_full' };
      bankPutOne(db, user.id);
      return { won: true, applied: 0, banked: true, note, ...(needsRepay ? { saved_needs_repay: true, saved: 1 } : {}) };
   };
   if (growth && !repaidLately(db, user, now)) return save('needs_repay', true);
   if (!(ceiling > 0) || at + 1 > Math.min(ceiling, 135)) return save('at_ceiling', false);
   if (growth && budgetUsed(db, user.id, now, null, true) + 1 > growth.budget + over) return save('over_month', false);
   db.limit_budget_extras.push({ user_id: user.id, kind: 'game', amount: 1, ref: tryId, created_at: nowIso });
   const claim = grantRaise(db, db, user, 1, 'game', tryId, nowIso, growth !== null);
   return { won: true, applied: 1, banked: false, note: null, from_limit: at, to_limit: at + 1, claim };
};

describe('D3: a lucky-try win is only earned by a borrower with a counted repayment in the last 30 days', () => {
   // A borrower as the model has them, with no loan yet (the loan `run` makes is taken out again).
   const fresh = async (c: Partial<Case> = {}) => {
      const { db } = await run(t2({ name: 'x', paidAt: UNDER7, expect: { cs: 10, levelUp: null }, ...c }));
      db.loans = [];
      db.loan_progressions = [];
      db.limit_sure_events = [];
      db.limit_sure_state = [];
      return db;
   };
   const START = Date.parse('2026-12-10T04:00:00Z');

   it('a non-borrower: two winning tries a month for 150 days, the job every day: the limit ends where it started, every win is saved, nothing lands', async () => {
      const db = await fresh();
      const answers: Row[] = [];
      for (let d = 1; d <= 150; d += 1) {
         const nowIso = new Date(START + d * DAY_MS).toISOString();
         if (d % 15 === 1) answers.push(luckyWin(db, nowIso, `try-${d}`));
         unlockDue(db, new Date(START + d * DAY_MS + 3_600_000).toISOString());
      }
      expect(db.users[0].cs).toBe(10);
      expect(answers).toHaveLength(10);
      for (const a of answers) expect(a).toMatchObject({ won: true, applied: 0, banked: true, note: 'needs_repay', saved_needs_repay: true, saved: 1 });
      expect(bankAmount(db, USER)).toBe(10);
      expect(db.limit_budget_extras).toHaveLength(0);
      expect(db.limit_claims).toHaveLength(0);
   });
   it('the saved wins land once they make a counted repayment, one dollar a run and never past the month (tier 2: $3), and stop 30 days after it', async () => {
      const db = await fresh();
      for (let d = 1; d <= 5; d += 1) luckyWin(db, new Date(START + d * DAY_MS).toISOString(), `try-${d}`);
      expect(bankAmount(db, USER)).toBe(5);
      // A loan at their full $10, held into its second half and paid on time.
      const funded = iso(F5, 10);
      const repaid = iso(F5, 30);
      await nextLoan(db, loanRowOf('loan-2', funded, repaid, 10));
      expect(db.users[0].cs).toBe(11); // the tier's own step for that loan
      for (let d = 1; d <= 10; d += 1) unlockDue(db, iso(repaid, d));
      expect(db.users[0].cs).toBe(13); // two saved wins landed: the month's $3 is used
      expect(bankAmount(db, USER)).toBe(3);
      for (let d = 31; d <= 60; d += 1) unlockDue(db, iso(repaid, d));
      expect(db.users[0].cs).toBe(13); // no counted repayment in the last 30 days any more: nothing lands
      expect(bankAmount(db, USER)).toBe(3);
   });
   it('with a counted repayment in the last 30 days the win is earned as before (and charged to the month)', async () => {
      const db = await fresh();
      const repaid = iso(F5, 30);
      await nextLoan(db, loanRowOf('loan-2', iso(F5, 10), repaid, 10));
      const win = luckyWin(db, iso(repaid, 29), 'try-1');
      expect(win).toMatchObject({ applied: 1, banked: false, from_limit: 11, to_limit: 12 });
      expect(win).not.toHaveProperty('saved_needs_repay');
      expect(db.users[0].cs).toBe(12);
      expect(db.limit_budget_extras.filter((e) => e.kind === 'game')).toHaveLength(1);
      // 31 days after that repayment the next win is saved again.
      expect(luckyWin(db, iso(repaid, 31), 'try-2')).toMatchObject({ applied: 0, banked: true, saved_needs_repay: true });
      expect(db.users[0].cs).toBe(12);
   });
   it('the bank holds 20: a non-borrower with a full bank wins nothing more, and is not told it was saved', async () => {
      const db = await fresh({ banked: true });
      db.limit_spin_bonus_bank[0].amount = 20;
      const win = luckyWin(db, new Date(START + DAY_MS).toISOString(), 'try-1');
      expect(win).toEqual({ won: true, applied: 0, banked: false, note: 'bank_full' });
      expect(bankAmount(db, USER)).toBe(20);
      expect(db.users[0].cs).toBe(10);
   });
   it('Indonesia and legacy joiners (no tier) are not touched: with no loan at all a win goes straight onto the limit', async () => {
      const db = await fresh({ group: null, ceiling: 60, cs: 15, market: 'ID' });
      const win = luckyWin(db, new Date(START + DAY_MS).toISOString(), 'try-1');
      expect(win).toMatchObject({ applied: 1, banked: false, to_limit: 16, claim: false });
      expect(db.users[0].cs).toBe(16);
      expect(bankAmount(db, USER)).toBe(0);
   });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// Late within 48 hours = half step (owner, 2026-12-01; spec 6w; migration 20261201180000_grace_half_step.sql)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// DUE5's due day ends 2027-01-09T16:00Z (midnight in Manila). The SQL itself: supabase/tests/grace_half_step.chain.test.sql.
const GRACE_10H = '2027-01-10T02:00:00Z';
const GRACE_47H59 = '2027-01-11T15:59:00Z';
const LATE_48H = '2027-01-11T16:00:00Z';
const LATE_49H = '2027-01-11T17:00:00Z';
const GRACE_MIGRATION = readFileSync(join(__dirname, '../../supabase/migrations/20261201180000_grace_half_step.sql'), 'utf8');

describe('late within 48 hours = half step (tiers 2 to 5, gate open)', () => {
   it('the grace window, the half arithmetic and the 48 hours are one rule in the app, the edge functions and the database', async () => {
      const client = await import('@/lib/creditLeveling');
      expect(client.LATE_GRACE_HOURS).toBe(48);
      expect(server.LATE_GRACE_HOURS).toBe(client.LATE_GRACE_HOURS);
      expect(GRACE_MIGRATION).toMatch(/function app_private\.late_grace_hours\(\)[\s\S]*?select 48;/);
      for (const paid of ['2027-01-09T15:59:00Z', '2027-01-09T16:00:00Z', GRACE_10H, GRACE_47H59, LATE_48H, LATE_49H]) {
         expect(server.isRepaidWithinGrace(paid, DUE5, 'Asia/Manila')).toBe(client.isRepaidWithinGrace(paid, DUE5, 'Asia/Manila'));
      }
      for (const would of [-1, 0, 1, 2, 3, 5, 10, Number.NaN]) {
         for (const before of [0, 1]) expect(server.graceHalfStep(would, before)).toEqual(client.graceHalfStep(would, before));
      }
   });
   it('on time is never grace; up to 47 h 59 min after the end of the due day is; 48 h and later is not', () => {
      expect(server.isRepaidWithinGrace('2027-01-09T15:59:00Z', DUE5, 'Asia/Manila')).toBe(false);
      expect(server.isRepaidWithinGrace('2027-01-09T16:00:00Z', DUE5, 'Asia/Manila')).toBe(true);
      expect(server.isRepaidWithinGrace(GRACE_47H59, DUE5, 'Asia/Manila')).toBe(true);
      expect(server.isRepaidWithinGrace(LATE_48H, DUE5, 'Asia/Manila')).toBe(false);
      expect(server.isRepaidWithinGrace(LATE_49H, DUE5, 'Asia/Manila')).toBe(false);
   });
   it('half in half dollars: $1 -> 0 + a half; two halves -> $1; $5 -> $2 + a half; $10 -> $5; nothing due -> nothing, the half kept', () => {
      expect(server.graceHalfStep(1, 0)).toEqual({ paid: 0, halvesAfter: 1 });
      expect(server.graceHalfStep(1, 1)).toEqual({ paid: 1, halvesAfter: 0 });
      expect(server.graceHalfStep(5, 0)).toEqual({ paid: 2, halvesAfter: 1 });
      expect(server.graceHalfStep(3, 1)).toEqual({ paid: 2, halvesAfter: 0 });
      expect(server.graceHalfStep(10, 0)).toEqual({ paid: 5, halvesAfter: 0 });
      expect(server.graceHalfStep(10, 1)).toEqual({ paid: 5, halvesAfter: 1 });
      expect(server.graceHalfStep(0, 1)).toEqual({ paid: 0, halvesAfter: 1 });
      // never more than what on time would have paid
      for (const would of [1, 2, 3, 5, 10])
         for (const before of [0, 1]) expect(server.graceHalfStep(would, before).paid).toBeLessThanOrEqual(would);
   });
   it('tier 2: two grace repayments make +$1 once (the first saves a half, the second pays it); neither counts for the sure path', async () => {
      const first = await run(t2({ name: 'x', paidAt: GRACE_10H, expect: { cs: 10, levelUp: null } }));
      expect(first.result.outcome).toBe('none');
      expect(first.result.levelUp).toBeNull();
      expect(first.db.users[0].cs).toBe(10);
      expect(first.db.limit_half_steps).toEqual([{ user_id: USER, halves: 1 }]);
      expect(first.db.loan_progressions.at(-1)).toMatchObject({ kind: 'none' });
      const funded = iso(F5, 31);
      const due = new Date(Date.parse(funded) + 30 * DAY_MS);
      const endOfDueDay = Date.parse(`${due.toISOString().slice(0, 10)}T16:00:00Z`);
      const second = await nextLoan(first.db, loanRowOf('loan-2', funded, new Date(endOfDueDay + 10 * 3_600_000).toISOString(), 10));
      expect(second.result.outcome).toBe('applied');
      expect(second.result.levelUp).toEqual({ fromLimit: 10, toLimit: 11, spin: false, grace: true });
      expect(first.db.users[0].cs).toBe(11);
      expect(first.db.limit_half_steps).toEqual([{ user_id: USER, halves: 0 }]);
      expect(first.db.limit_sure_events.filter((e) => e.kind === 'repaid')).toHaveLength(0);
      expect(first.db.limit_boost_spins).toHaveLength(0);
   });
   it('tier 3: half of $5 = $2 now and a half saved; tier 4 at 47 h 59 min: +$5', async () => {
      const t3run = await run(t3({ name: 'x', paidAt: GRACE_10H, expect: { cs: 17, levelUp: { from: 15, to: 17 } } }));
      expect(t3run.result.levelUp).toMatchObject({ fromLimit: 15, toLimit: 17, grace: true });
      expect(t3run.db.limit_half_steps).toEqual([{ user_id: USER, halves: 1 }]);
      expect(t3run.db.loan_grace_steps).toEqual([
         { loan_id: 'loan-1', user_id: USER, would_step: 5, paid: 2, halves_before: 0, halves_after: 1 }
      ]);
      const t4run = await run(t4({ name: 'x', paidAt: GRACE_47H59, expect: { cs: 20, levelUp: { from: 15, to: 20 } } }));
      expect(t4run.result.levelUp).toMatchObject({ fromLimit: 15, toLimit: 20, grace: true });
      expect(t4run.db.limit_half_steps).toEqual([{ user_id: USER, halves: 0 }]);
   });
   it('claims on: the half step is earned, then claimed (the stored limit waits)', async () => {
      const { db, result } = await run(
         t3({ name: 'x', paidAt: GRACE_10H, claimsOn: true, expect: { cs: 15, levelUp: { from: 15, to: 17 } } })
      );
      expect(result.levelUp).toMatchObject({ fromLimit: 15, toLimit: 17, claim: true, grace: true });
      expect(db.users[0].cs).toBe(15);
      expect(db.limit_claims).toEqual([expect.objectContaining({ amount: 2, source: 'step' })]);
   });
   it('48 h and 49 h late: nothing, as before (no half, no grace record)', async () => {
      for (const paidAt of [LATE_48H, LATE_49H]) {
         const { db, result } = await run(t4({ name: 'x', paidAt, expect: { cs: 15, levelUp: null } }));
         expect(result.outcome).toBe('none');
         expect(db.limit_half_steps ?? []).toHaveLength(0);
         expect(db.loan_grace_steps ?? []).toHaveLength(0);
      }
   });
   it('the month used up or at the cap: nothing paid and no half saved', async () => {
      const { db, result } = await run(
         t2({
            name: 'x',
            paidAt: GRACE_10H,
            extras: [
               { created_at: '2027-01-01T00:00:00.000Z' },
               { created_at: '2027-01-02T00:00:00.000Z' },
               { created_at: '2027-01-03T00:00:00.000Z' }
            ],
            expect: { cs: 10, levelUp: null }
         })
      );
      expect(result.outcome).toBe('none');
      expect(db.limit_half_steps ?? []).toHaveLength(0);
      const atCap = await run(t2({ name: 'x', cs: 25, paidAt: GRACE_10H, expect: { cs: 25, levelUp: null } }));
      expect(atCap.db.limit_half_steps ?? []).toHaveLength(0);
   });
   it('legacy joiners keep their own rule (a late step still grows, no half)', async () => {
      const { db, result } = await run(
         after5({
            name: 'legacy',
            joined: LEGACY,
            group: null,
            ceiling: 60,
            paidAt: GRACE_10H,
            expect: { cs: 25, levelUp: { from: 15, to: 25 } }
         })
      );
      expect(result.levelUp).not.toHaveProperty('grace');
      expect(db.limit_half_steps ?? []).toHaveLength(0);
   });
});
