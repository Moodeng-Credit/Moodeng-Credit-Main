import { describe, expect, it } from 'vitest';

import { evaluateCreditProgression } from '@/lib/creditLeveling';

import * as server from '../../supabase/functions/_shared/creditAndPoints.ts';
import {
   applyCreditProgression,
   LIMIT_WRITE_ATTEMPTS,
   limitWhenFunded,
   RERUN_HINT,
   rerunLoanGrowth
} from '../../supabase/functions/_shared/creditProgression.ts';

// The whole credit-progression decision after a repayment (a +$10 step, the monthly budget, or the first
// spin ladder), run against a tiny in-memory stand-in for the database: one named case per kind of
// borrower. No real people, no network. The stand-in's growth step mirrors the SQL function line for line;
// the SQL itself is tested in supabase/tests/ladder5.test.sql.

type Row = Record<string, unknown>;
type Tables = {
   users: Row[];
   limit_boost_spins: Row[];
   limit_spin_bonus_bank: Row[];
   loans: Row[];
   loan_progressions: Row[];
};
type Db = Tables & {
   /** What app_private.limit_ceiling answers for the borrower: the database's own picture. */
   ceiling: number | null;
   /** Their ladder group; null = a legacy joiner; undefined = the function from before the ladder migration (no "group" key). */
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
   /** true = "functions deployed at" is not set yet: the database holds every loan and raises nothing. */
   notDeployed?: boolean;
   /** Holds recorded through record_loan_growth_hold. */
   holds: { loan: string; reason: string }[];
   /** How many times the list of spins was read (S5: once per attempt). */
   spinListReads: number;
   nowIso: string;
};

const HOURS_72 = 72 * 3_600_000;
const DAYS_30 = 30 * 86_400_000;
const num = (value: unknown) => Number(value ?? 0);

// Mirrors app_private.ladder_groups() (migration 20261129100000_ladder_five_groups.sql); the "ladder copies
// stay in sync" test in creditLeveling.test.ts checks the SQL table against LADDER_GROUPS itself.
const SQL_GROUPS: Record<string, { top: number; mode: 'budget' | 'step'; budget: number | null; earlyMax: number | null }> = {
   g1: { top: 25, mode: 'budget', budget: 2, earlyMax: 1 },
   g2: { top: 35, mode: 'budget', budget: 5, earlyMax: 2 },
   g3: { top: 45, mode: 'step', budget: null, earlyMax: null },
   g4: { top: 60, mode: 'step', budget: null, earlyMax: null },
   g5: { top: 80, mode: 'step', budget: null, earlyMax: null }
};
const SQL_LADDER5_FROM = Date.parse('2026-12-08T00:00:00+07:00');
const SQL_FIRST_SPIN_FROM = Date.parse('2026-11-28T00:00:00+07:00');

// Mirrors app_private.effective_limit: none saved (or zero) = 15, never under 10, never over 135.
const effectiveLimit = (cs: unknown): number => (cs == null || num(cs) <= 0 ? 15 : Math.min(Math.max(num(cs), 10), 135));

// Mirrors app_private.next_spin_open_at (migration 20261128190100_limit_spin_hardening.sql): 72h after
// funding, and 72h after the latest of the borrower's OTHER spins (applied with a raise -> applied_at;
// waiting -> unlocks_at; closed with no raise -> not counted).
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

// Mirrors app_private.spin_budget_used: every spin row counts. Opened in the last 30 days (applied_at later
// than now - 30 days): the raise it gave. Still waiting (when withWaiting): drawn + bonus.
const spinBudgetUsed = (spins: Row[], userId: string, now: number, exceptLoan: unknown, withWaiting: boolean): number =>
   spins
      .filter((s) => s.user_id === userId && (exceptLoan == null || s.loan_id !== exceptLoan))
      .filter((s) => (s.applied_at == null ? withWaiting : Date.parse(String(s.applied_at)) > now - DAYS_30))
      .reduce((sum, s) => sum + (s.applied_at == null ? num(s.drawn) + num(s.bonus) : Math.max(num(s.to_limit) - num(s.from_limit), 0)), 0);

class RpcError extends Error {
   constructor(
      message: string,
      readonly code?: string
   ) {
      super(message);
   }
}

// Mirrors public.loan_progression_done.
const loanProgressionDone = (db: Db, pLoan: unknown): Row | null => {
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

// NOT a mirror of the database. A small stand-in for app_private.apply_loan_progression_at (migration
// 20261129100000_ladder_five_groups.sql), enough to drive the edge function's own decisions (which kind it
// sends, how it reacts to each answer, retries, alerts, holds). It does NOT implement the rules the database
// added in the fix rounds: early / full decided from the loan, Paid / full-limit / verified / step-timing
// checks, the +$10 step cap, budget cuts for steps and first-rules spins, unmarked raises, game wins. Those
// are tested in real SQL (supabase/tests/ladder5.test.sql, game_lucky_try.test.sql). Originally written in the
// same order, statement for statement, as close as JavaScript allows. Keep the two side by side when either
// changes. One call is one transaction: it works on a copy of the tables and keeps the copy only if nothing
// threw. The clock (p_now) is db.nowIso. The ceiling, the group and the old rule are the database's own
// (db.ceiling / db.group / db.oldRule stand for app_private.limit_ceiling); the caller sends none of them.
const applyLoanProgression = (db: Db, args: Row): Row => {
   const tx: Tables = structuredClone({
      users: db.users,
      limit_boost_spins: db.limit_boost_spins,
      limit_spin_bonus_bank: db.limit_spin_bonus_bank,
      loans: db.loans,
      loan_progressions: db.loan_progressions
   });
   const pLoan = args.p_loan;
   const pKind = args.p_kind;
   const pDrawn = args.p_drawn == null ? null : num(args.p_drawn);
   const now = Date.parse(db.nowIso);
   if (pKind !== 'step' && pKind !== 'spin' && pKind !== 'early' && pKind !== 'full')
      throw new RpcError('p_kind must be step, spin, early or full', '22023');
   if (pKind === 'step' && args.p_step_to == null) throw new RpcError('p_step_to is required for a step', '22023');
   if ((pKind === 'spin' || pKind === 'early') && (pDrawn === null || Math.floor(pDrawn) < 1))
      throw new RpcError('p_drawn is required for a spin', '22023');

   const loan = tx.loans.find((l) => l.id === pLoan);
   if (!loan || !loan.borrower_user_id || loan.refunded_at) return { status: 'skip', reason: 'loan' };
   const user = tx.users.find((u) => u.id === loan.borrower_user_id);
   if (!user) return { status: 'skip', reason: 'borrower' };
   const raw = user.cs == null ? 15 : num(user.cs);
   const cs = effectiveLimit(raw);
   const paused = user.credit_progression_paused === true;
   const status = user.loan_access_status as string | null;

   const already = loanProgressionDone(tx as Db, pLoan);
   if (already) return already;

   if (!loan.funded_at) return { status: 'skip', reason: 'no_funding_time' };
   if (paused) return { status: 'paused', cs };

   const ceiling = db.ceiling == null ? null : Math.floor(num(db.ceiling));
   if (ceiling === null || ceiling <= 0) return { status: 'skip', reason: 'no_ceiling' };
   const group = db.group ? SQL_GROUPS[db.group] : null;
   const budget = group?.mode === 'budget' ? (group.budget as number) : null;
   const funded = Date.parse(String(loan.funded_at));
   const rule =
      funded < SQL_LADDER5_FROM
         ? db.oldRule === 'spin' && funded >= SQL_FIRST_SPIN_FROM
            ? 'spin'
            : 'step'
         : budget !== null
           ? 'budget'
           : 'step';

   if (status !== 'approved' && rule === 'step') return { status: 'not_approved', access: status, cs };
   if (raw !== num(args.p_expected_cs)) return { status: 'changed', cs: raw };
   if ((pKind === 'early' || pKind === 'full' ? 'budget' : pKind) !== rule) return { status: 'changed', reason: 'rule', rule, cs: raw };

   const mark = (kind: string, from: number, to: number) =>
      tx.loan_progressions.push({ loan_id: pLoan, user_id: user.id, kind, from_limit: from, to_limit: to });
   const commit = () => Object.assign(db, tx);
   const banked = tx.limit_spin_bonus_bank.some((b) => b.user_id === user.id);

   if (pKind === 'step') {
      if (num(args.p_step_to) > cs + 20) throw new RpcError(`step from ${cs} to ${args.p_step_to} is larger than any ladder step`, '22023');
      const to = Math.max(cs, Math.min(Math.floor(num(args.p_step_to)), ceiling, 135));
      if (to <= cs) {
         mark('none', cs, cs);
         commit();
         return { status: 'none', reason: 'ceiling' };
      }
      mark('step', cs, to);
      user.cs = to;
      commit();
      return { status: 'applied', spin: false, from_limit: cs, to_limit: to };
   }

   let drawnSaved: number;
   let bonus = 0;
   let to: number;
   if (pKind === 'spin') {
      drawnSaved = Math.min(Math.floor(pDrawn as number), 5);
      if (banked) bonus = 1;
      to = Math.max(cs, Math.min(cs + drawnSaved + bonus, ceiling, 135));
      if (to <= cs) {
         mark('none', cs, cs);
         commit();
         return { status: 'none', reason: 'ceiling' };
      }
   } else {
      const left = (budget as number) - spinBudgetUsed(tx.limit_boost_spins, user.id as string, now, null, true);
      const cap = Math.floor(Math.min(left, Math.min(ceiling, 135) - cs));
      if (cap <= 0) {
         mark('none', cs, cs);
         commit();
         return { status: 'none', reason: left <= 0 ? 'budget' : 'ceiling' };
      }
      drawnSaved = Math.min(pKind === 'full' ? (budget as number) : Math.min(Math.floor(pDrawn as number), group?.earlyMax as number), cap);
      if (drawnSaved < cap && banked) bonus = 1;
      to = cs + drawnSaved + bonus;
   }

   const openAt = nextSpinOpenAt(tx.limit_boost_spins, user.id as string, loan.funded_at, pLoan) ?? now;
   const insertSpin = (row: Row) => {
      if (db.spinInsertError) throw new RpcError(db.spinInsertError.message, db.spinInsertError.code);
      tx.limit_boost_spins.push({
         user_id: user.id,
         loan_id: pLoan,
         drawn: drawnSaved,
         bonus,
         from_limit: cs,
         to_limit: to,
         seen_at: null,
         kind: pKind,
         ...row
      });
   };
   const spendBank = () => {
      if (bonus === 1) tx.limit_spin_bonus_bank = tx.limit_spin_bonus_bank.filter((b) => b.user_id !== user.id);
   };
   if (status !== 'approved' || openAt > now) {
      const unlocksAt = new Date(openAt).toISOString();
      insertSpin({ unlocks_at: unlocksAt, applied_at: null, waited: true });
      mark('spin', cs, to);
      spendBank();
      commit();
      return { status: 'waiting', spin: true, kind: pKind, from_limit: cs, to_limit: to, unlocks_at: unlocksAt };
   }
   insertSpin({ unlocks_at: db.nowIso, applied_at: db.nowIso, waited: false });
   mark('spin', cs, to);
   spendBank();
   user.cs = to;
   commit();
   return { status: 'applied', spin: true, kind: pKind, from_limit: cs, to_limit: to };
};

const fakeAdmin = (db: Db) => {
   const from = (table: keyof Tables) => {
      let op: 'select' | 'update' = 'select';
      let payload: Row = {};
      const filters: Array<(row: Row) => boolean> = [];
      let order: { col: string; ascending: boolean } | null = null;
      let max: number | null = null;
      const run = () => {
         // The code under test only reads tables; every write goes through apply_loan_progression.
         if (op === 'update') return { data: null, error: { message: `direct write to ${table}` } };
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
            // "Functions deployed at" not set yet: the database holds the loan itself and says whether it is the first.
            if (db.notDeployed) {
               const first = !db.holds.some((hold) => hold.reason === 'not_deployed');
               db.holds.push({ loan: String(args.p_loan), reason: 'not_deployed' });
               return { data: { status: 'skip', reason: 'not_deployed', first }, error: null };
            }
            // The deploy window, as the database answers it (no hold recorded for the loan).
            if (db.gateAllowed === false && !db.holds.some((hold) => hold.loan === args.p_loan)) {
               return { data: { status: 'skip', reason: 'before_deploy' }, error: null };
            }
            try {
               return { data: applyLoanProgression(db, args), error: null };
            } catch (err) {
               return { data: null, error: { message: (err as Error).message, code: (err as RpcError).code } };
            }
         }
         // The deploy window (public.loan_growth_gate) and recorded holds (public.record_loan_growth_hold).
         if (name === 'loan_growth_gate') {
            return { data: { allowed: db.gateAllowed !== false || db.holds.some((hold) => hold.loan === args.p_loan) }, error: null };
         }
         if (name === 'record_loan_growth_hold') {
            if (db.gateAllowed === false) return { data: false, error: null };
            db.holds.push({ loan: String(args.p_loan), reason: String(args.p_reason) });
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
   verified?: boolean;
   paused?: boolean;
   ceiling?: number | null;
   /** The borrower's ladder group. Default: worked out from the ceiling like a team number (25 g1, 35 g2, 45 g3, 60 g4, else g5); legacy joiners null. */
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
   /** true = "functions deployed at" is not set yet. */
   notDeployed?: boolean;
   beforeProgression?: Db['beforeProgression'];
   /** What must be true afterwards. */
   expect: {
      /** users.cs after. */
      cs: number | null;
      levelUp: null | { from: number; to: number; spin?: boolean; unlocksAt?: string | 'now' };
      /** Spin rows that exist afterwards for this loan: 'none', 'waiting' or 'applied'. */
      row?: 'none' | 'waiting' | 'applied';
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
   const inferred: server.LadderGroupId =
      ceiling !== null && ceiling <= 25
         ? 'g1'
         : ceiling !== null && ceiling <= 35
           ? 'g2'
           : ceiling !== null && ceiling <= 45
             ? 'g3'
             : ceiling !== null && ceiling <= 60
               ? 'g4'
               : 'g5';
   const db: Db = {
      users: [
         {
            id: USER,
            cs,
            is_world_id: null,
            is_didit: c.verified === false ? 'PENDING' : 'ACTIVE',
            created_at: c.joined ?? TRACK_B,
            credit_progression_paused: c.paused ?? false,
            loan_access_status: c.access ?? 'approved'
         }
      ],
      limit_boost_spins: (c.spins ?? []).map((row) => ({ user_id: USER, seen_at: null, waited: false, bonus: 0, ...row })),
      limit_spin_bonus_bank: c.banked ? [{ user_id: USER }] : [],
      loans: [
         {
            id: 'loan-1',
            borrower_user_id: USER,
            funded_at: c.funded === undefined ? FUNDED : c.funded,
            refunded_at: c.loan?.refunded_at ?? null,
            limit_when_requested: c.storedOnLoanRow ?? c.loan?.limit_when_requested ?? null
         }
      ],
      loan_progressions: [],
      ceiling,
      group: c.noGroupKey ? undefined : c.group !== undefined ? c.group : legacy ? null : inferred,
      oldRule: c.oldRule ?? (ceiling !== null && ceiling <= 35 && server.getCreditTrack(joined) === 'B' ? 'spin' : 'step'),
      ceilingError: c.ceilingError ? { message: 'rpc down' } : null,
      usersError: c.usersError ? { message: 'users read failed' } : null,
      spinListReads: 0,
      spinInsertError: c.spinInsertError ?? null,
      rpcError: c.rpcError ?? null,
      gateAllowed: c.gateAllowed,
      notDeployed: c.notDeployed,
      beforeProgression: c.beforeProgression,
      progressionCalls: 0,
      holds: [],
      nowIso: new Date(paidAt).toISOString()
   };
   const alerts: string[] = [];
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
      name: 'paid late (after the due date): still earns the spin',
      paidAt: '2027-01-05T03:00:00Z',
      expect: { cs: 18, levelUp: { from: 15, to: 18, spin: true }, row: 'applied' }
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
      name: 'second loan at the old full limit, repaid after the first spin opened: still earns its spin',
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
      expect: { cs: 21, levelUp: { from: 18, to: 21, spin: true }, row: 'applied' }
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
      name: "older loan with no saved limit (null): falls back to today's limit minus spins since",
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
      expect: { cs: 21, levelUp: { from: 18, to: 21, spin: true }, row: 'applied' }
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
      name: 'low income, loan funded before the spin ladder, paid in its second half: +$10 step, no spin',
      funded: BEFORE_LADDER,
      due: '2026-12-27T00:00:00Z',
      paidAt: '2026-12-15T03:00:00Z',
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none' }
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
      name: 'September joiner (Track A, not legacy), ceiling 35, at 15: plain +$10 to 25, no spin',
      joined: TRACK_A,
      paidAt: SECOND_HALF,
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none' }
   },
   {
      name: 'September joiner, ceiling 35, at 20: +$10 to 30 (never the old $40 step), no spin',
      joined: TRACK_A,
      cs: 20,
      paidAt: SECOND_HALF,
      expect: { cs: 30, levelUp: { from: 20, to: 30, spin: false }, row: 'none' }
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
         // The saved row always says what really happened to the limit.
         expect(mine[0].to_limit).toBe(db.users[0].cs);
         expect(mine[0].from_limit).toBe(c.expect.levelUp?.from);
      }
      if (c.expect.alerts !== undefined) expect(alerts).toHaveLength(c.expect.alerts);
      if (c.expect.outcome !== undefined) expect(result.outcome).toBe(c.expect.outcome);
      if (c.expect.kind !== undefined) expect(mine[0]?.kind).toBe(c.expect.kind);
      if (c.expect.drawn !== undefined) expect(mine[0]?.drawn).toBe(c.expect.drawn);
      if (c.expect.bonus !== undefined) expect(mine[0]?.bonus).toBe(c.expect.bonus);
      if (c.expect.calls !== undefined) expect(db.progressionCalls).toBe(c.expect.calls);
      // Every alert tells the team what to do, and never to raise the limit by hand.
      for (const said of alerts) expect(said).toContain('do not raise the limit by hand');
      if (c.expect.bankLeft !== undefined) expect(db.limit_spin_bonus_bank.length > 0).toBe(c.expect.bankLeft);
      const marker = db.loan_progressions.filter((row) => row.loan_id === 'loan-1');
      expect(marker.length).toBeLessThanOrEqual(1);
      if (c.expect.marker === 'absent') expect(marker).toHaveLength(0);
      else if (c.expect.marker) expect(marker[0]?.kind).toBe(c.expect.marker);
      // A raise on this loan always has its marker, and its marker always matches the limit.
      if (c.expect.levelUp && !c.expect.levelUp.unlocksAt && c.expect.row !== 'waiting') {
         expect(marker[0]).toMatchObject({ from_limit: c.expect.levelUp.from, to_limit: c.expect.levelUp.to });
      }
      // Never lowered, never past the ceiling by this code, never past the top.
      expect(Number(db.users[0].cs ?? 15)).toBeLessThanOrEqual(135);
   });

describe('after a repayment, loan funded BEFORE the switch (2026-12-08): first spin ladder (ceiling $35, joined from October), old odds', () =>
   check(LOW_INCOME));
describe('after a repayment, loan funded BEFORE the switch: everyone else (no spin)', () => check(OTHERS));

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

   it('asked at 15, an earlier spin opened (18) before repaying: the loan still earns its spin (D6)', async () => {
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
         expect: { cs: 21, levelUp: null }
      });
      expect(result.levelUp).toEqual({ fromLimit: 18, toLimit: 21, spin: true });
      expect(db.users[0].cs).toBe(21);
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
// The five groups (loans funded from LADDER5_FROM, 2026-12-08 Bangkok)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════

const F5 = '2026-12-10T02:00:00Z'; // funded after the switch (09:00 on Dec 10 in Bangkok)
const DUE5 = '2027-01-09T00:00:00Z'; // 30 days; the 2nd half starts 2026-12-24T16:00Z (00:00 Dec 25 in Manila)
const HOURS2 = '2026-12-10T04:00:00Z'; // repaid within hours: the spin waits (72 hours after funding)
const EARLY5 = '2026-12-14T03:00:00Z'; // day 4, first half: an early repayment whose spin can open at once
const SECOND5 = '2026-12-26T03:00:00Z'; // in the 2nd half
const OPENS5 = '2026-12-13T02:00:00.000Z'; // 72 hours after F5
const LEGACY = '2026-08-15T00:00:00Z'; // joined before 2026-09-01
// g2's early odds: +$1 with weight 3, +$2 with weight 1 → +$1 below 0.75, +$2 from 0.75.
const EARLY_DRAW = { one: 0.5, two: 0.9 };
const after5 = (c: Omit<Case, 'name'> & { name: string }): Case => ({ funded: F5, due: DUE5, paidAt: EARLY5, ...c });
const g1 = (c: Omit<Case, 'name'> & { name: string }): Case => after5({ group: 'g1', ceiling: 25, cs: 10, ...c });
const g2 = (c: Omit<Case, 'name'> & { name: string }): Case => after5({ group: 'g2', ceiling: 35, ...c });
/** A spin row of an EARLIER loan. `daysBefore` the repayment; null = still waiting. */
const earlier = (raise: number, opened: { daysBefore: number; at?: string } | null, from = 15, extra: Row = {}): Row => {
   const when = opened ? (opened.at ?? new Date(Date.parse(EARLY5) - opened.daysBefore * 86_400_000).toISOString()) : null;
   return {
      loan_id: `loan-${Math.random().toString(36).slice(2, 8)}`,
      drawn: raise,
      bonus: 0,
      from_limit: from,
      to_limit: from + raise,
      unlocks_at: when ?? '2026-12-13T02:00:00.000Z',
      applied_at: when,
      waited: when === null,
      kind: 'early',
      ...extra
   };
};

describe('the ladder table: one table, read by every rule', () => {
   it("is exactly the owner's table", () => {
      expect(server.LADDER_GROUPS).toEqual({
         g1: { id: 'g1', minPhp: 0, start: 10, top: 25, mode: 'budget', budget: 2, earlyOdds: [{ amount: 1, weight: 1 }] },
         g2: {
            id: 'g2',
            minPhp: 10_000,
            start: 15,
            top: 35,
            mode: 'budget',
            budget: 5,
            earlyOdds: [
               { amount: 1, weight: 3 },
               { amount: 2, weight: 1 }
            ]
         },
         g3: { id: 'g3', minPhp: 15_000, start: 15, top: 45, mode: 'step', budget: null, earlyOdds: null },
         g4: { id: 'g4', minPhp: 20_000, start: 15, top: 60, mode: 'step', budget: null, earlyOdds: null },
         g5: { id: 'g5', minPhp: 25_000, start: 15, top: 80, mode: 'step', budget: null, earlyOdds: null }
      });
      expect(new Date(server.LADDER5_FROM).toISOString()).toBe('2026-12-07T17:00:00.000Z');
      expect(new Date(server.LEGACY_JOINED_BEFORE).toISOString()).toBe('2026-08-31T17:00:00.000Z');
      expect(server.MIN_CREDIT_LIMIT).toBe(10);
      expect(server.STARTING_CREDIT_LIMIT).toBe(15);
   });
   it('groups by monthly pesos at ₱10k / 15k / 20k / 25k', () => {
      const group = (php: number | null) => server.ladderGroupForMonthlyPhp(php).id;
      expect([0, 9_999, 10_000, 14_999, 15_000, 19_999, 20_000, 24_999, 25_000, 145_000].map(group)).toEqual([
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
   it('an early draw: g2 is +$1 three times in four and +$2 otherwise; g1 is always +$1; the +$10 groups have none', () => {
      const draw = (id: server.LadderGroupId, r: number) => server.drawEarlySpin(server.LADDER_GROUPS[id], () => r);
      expect([0, 0.25, 0.5, 0.7499].map((r) => draw('g2', r))).toEqual([1, 1, 1, 1]);
      expect([0.75, 0.9, 0.9999].map((r) => draw('g2', r))).toEqual([2, 2, 2]);
      expect([0, 0.5, 0.9999].map((r) => draw('g1', r))).toEqual([1, 1, 1]);
      expect(draw('g3', 0.5)).toBe(0);
      expect(server.drawEarlySpin(null, () => 0.5)).toBe(0);
      // Over many draws g2 is about 3 to 1 and never anything but 1 or 2.
      let seed = 7;
      const rng = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);
      const counts: Record<number, number> = {};
      for (let i = 0; i < 20_000; i += 1) {
         const amount = server.drawEarlySpin(server.LADDER_GROUPS.g2, rng);
         counts[amount] = (counts[amount] ?? 0) + 1;
      }
      expect(Object.keys(counts).sort()).toEqual(['1', '2']);
      expect(counts[1] / (counts[1] + counts[2])).toBeGreaterThan(0.73);
      expect(counts[1] / (counts[1] + counts[2])).toBeLessThan(0.77);
   });
   it('the rule for a loan goes by when it was funded', () => {
      const rule = server.growthRuleFor;
      const before = '2026-12-07T16:59:59Z'; // one second before the switch
      const at = '2026-12-07T17:00:00Z'; // the switch
      expect(rule({ group: 'g2', oldRule: 'spin' }, before)).toBe('old_spin');
      expect(rule({ group: 'g2', oldRule: 'spin' }, at)).toBe('budget');
      expect(rule({ group: 'g1', oldRule: 'step' }, before)).toBe('step');
      expect(rule({ group: 'g1', oldRule: 'step' }, at)).toBe('budget');
      expect(rule({ group: 'g4', oldRule: 'spin' }, before)).toBe('old_spin');
      expect(rule({ group: 'g4', oldRule: 'spin' }, at)).toBe('step');
      expect(rule({ group: 'g3', oldRule: 'step' }, at)).toBe('step');
      expect(rule({ group: 'g5', oldRule: 'step' }, at)).toBe('step');
      // The first spin ladder only covers loans funded from 2026-11-28 Bangkok.
      expect(rule({ group: 'g2', oldRule: 'spin' }, '2026-11-27T16:59:59Z')).toBe('step');
      expect(rule({ group: 'g2', oldRule: 'spin' }, '2026-11-27T17:00:00Z')).toBe('old_spin');
      // Legacy joiners (no group) and anything unknown: the +$10 path, before and after.
      expect(rule({ group: null, oldRule: 'step' }, at)).toBe('step');
      expect(rule({ group: null, oldRule: 'step' }, before)).toBe('step');
      expect(rule(null, at)).toBe('step');
      expect(rule(undefined, before)).toBe('step');
      // No loan out: "if their next loan were funded today".
      expect(rule({ group: 'g2', oldRule: 'spin' }, null, Date.parse(before))).toBe('old_spin');
      expect(rule({ group: 'g2', oldRule: 'spin' }, null, Date.parse(at))).toBe('budget');
   });
   it('nothing reads the rule off a ceiling number: the same ceiling, different groups, different rules', () => {
      const at = '2026-12-10T00:00:00Z';
      expect(server.growthRuleFor({ group: 'g2', oldRule: 'step' }, at)).toBe('budget');
      expect(server.growthRuleFor({ group: 'g4', oldRule: 'step' }, at)).toBe('step');
      expect(Object.keys(server)).not.toContain('LOW_INCOME_CEILING');
      expect(Object.keys(server)).not.toContain('earnsLimitSpin');
      expect(Object.keys(server)).not.toContain('isLowIncomeLadder');
   });
});

const G2_CASES: Case[] = [
   g2({
      name: 'early repayment, draw +1: 15 → 16',
      draw: EARLY_DRAW.one,
      expect: {
         cs: 16,
         levelUp: { from: 15, to: 16, spin: true },
         row: 'applied',
         kind: 'early',
         drawn: 1,
         bonus: 0,
         marker: 'spin',
         outcome: 'applied',
         alerts: 0
      }
   }),
   g2({
      name: 'early repayment, draw +2: 15 → 17',
      draw: EARLY_DRAW.two,
      expect: { cs: 17, levelUp: { from: 15, to: 17, spin: true }, row: 'applied', kind: 'early', drawn: 2, outcome: 'applied' }
   }),
   g2({
      name: 'early repayment within hours: the spin is saved and waits 72 hours from funding',
      paidAt: HOURS2,
      draw: EARLY_DRAW.two,
      expect: {
         cs: 15,
         levelUp: { from: 15, to: 17, spin: true, unlocksAt: OPENS5 },
         row: 'waiting',
         kind: 'early',
         drawn: 2,
         outcome: 'waiting'
      }
   }),
   g2({
      name: 'second-half repayment, nothing used this month: the whole +5 (15 → 20), whatever the wheel would draw',
      paidAt: SECOND5,
      draw: EARLY_DRAW.one,
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: true }, row: 'applied', kind: 'full', drawn: 5, bonus: 0, outcome: 'applied' }
   }),
   g2({
      name: 'repaid one minute before the 2nd half: still an early draw; at its first minute: the whole month',
      paidAt: '2026-12-24T15:59:00Z',
      draw: EARLY_DRAW.one,
      expect: { cs: 16, levelUp: { from: 15, to: 16, spin: true }, row: 'applied', kind: 'early' }
   }),
   g2({
      name: 'repaid at the first minute of the 2nd half: the whole month',
      paidAt: '2026-12-24T16:00:00Z',
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: true }, row: 'applied', kind: 'full' }
   }),
   g2({
      name: 'repaid late (after the due day): counts like a second-half repayment',
      paidAt: '2027-01-15T03:00:00Z',
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: true }, row: 'applied', kind: 'full' }
   }),
   g2({
      name: 'second-half repayment after an early +2 this month: the remaining +3 (17 → 20)',
      cs: 17,
      paidAt: SECOND5,
      spins: [earlier(2, { daysBefore: 0, at: '2026-12-14T03:00:00.000Z' })],
      expect: { cs: 20, levelUp: { from: 17, to: 20, spin: true }, row: 'applied', kind: 'full', drawn: 3 }
   }),
   g2({
      name: 'third quick loan this month (two spins of +2 still waiting): only +1 is left, and it waits its turn',
      paidAt: HOURS2,
      draw: EARLY_DRAW.two,
      spins: [
         earlier(2, null, 15, { unlocks_at: '2026-12-13T02:00:00.000Z' }),
         earlier(2, null, 15, { unlocks_at: '2026-12-16T02:00:00.000Z' })
      ],
      expect: {
         cs: 15,
         levelUp: { from: 15, to: 16, spin: true, unlocksAt: '2026-12-19T02:00:00.000Z' },
         row: 'waiting',
         kind: 'early',
         drawn: 1
      }
   }),
   g2({
      name: 'waiting spins count: +3 and a Shark +1 waiting (4 of 5): a second-half repayment gets the last +1',
      paidAt: SECOND5,
      spins: [earlier(3, null, 15, { bonus: 1, unlocks_at: '2026-12-27T02:00:00.000Z' })],
      expect: {
         cs: 15,
         levelUp: { from: 15, to: 16, spin: true, unlocksAt: '2026-12-30T02:00:00.000Z' },
         row: 'waiting',
         kind: 'full',
         drawn: 1
      }
   }),
   g2({
      name: 'seventh quick loan: the month is used up (5 waiting): nothing, no spin row, marker "none", no alert',
      paidAt: HOURS2,
      draw: EARLY_DRAW.two,
      spins: [1, 2, 3, 4, 5].map((i) => earlier(1, null, 15, { unlocks_at: `2026-12-${12 + i * 3}T02:00:00.000Z` })),
      expect: { cs: 15, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0, calls: 1 }
   }),
   g2({
      name: 'the month is used up by a +5 opened 29 days ago: a second-half repayment earns nothing',
      cs: 20,
      paidAt: SECOND5,
      spins: [earlier(5, { daysBefore: 0, at: '2026-11-27T03:00:00.000Z' })],
      expect: { cs: 20, levelUp: null, row: 'none', marker: 'none', outcome: 'none' }
   }),
   g2({
      name: 'a +5 opened one second less than 30 days ago still counts: nothing',
      cs: 20,
      paidAt: SECOND5,
      spins: [earlier(5, { daysBefore: 0, at: '2026-11-26T03:00:01.000Z' })],
      expect: { cs: 20, levelUp: null, row: 'none', marker: 'none' }
   }),
   g2({
      name: 'a +5 opened exactly 30 days ago is free again: the whole +5 (20 → 25)',
      cs: 20,
      paidAt: SECOND5,
      spins: [earlier(5, { daysBefore: 0, at: '2026-11-26T03:00:00.000Z' })],
      expect: { cs: 25, levelUp: { from: 20, to: 25, spin: true }, row: 'applied', kind: 'full', drawn: 5 }
   }),
   g2({
      name: 'the oldest raise of two frees up first: +2 exactly 30 days ago (free), +3 from 10 days ago (counts): +2 left',
      cs: 20,
      paidAt: SECOND5,
      spins: [
         earlier(2, { daysBefore: 0, at: '2026-11-26T03:00:00.000Z' }),
         earlier(3, { daysBefore: 0, at: '2026-12-16T03:00:00.000Z' }, 17)
      ],
      expect: { cs: 22, levelUp: { from: 20, to: 22, spin: true }, row: 'applied', kind: 'full', drawn: 2 }
   }),
   g2({
      name: 'Shark bonus with room in the month: +1 drawn +1 bonus (15 → 17), the saved bonus is used',
      banked: true,
      draw: EARLY_DRAW.one,
      expect: { cs: 17, levelUp: { from: 15, to: 17, spin: true }, row: 'applied', kind: 'early', drawn: 1, bonus: 1, bankLeft: false }
   }),
   g2({
      name: 'Shark bonus with only $1 of the month left: the spin gives that $1; the bonus is not added on top and stays saved',
      banked: true,
      paidAt: HOURS2,
      draw: EARLY_DRAW.two,
      spins: [earlier(4, null, 15, { unlocks_at: '2026-12-13T02:00:00.000Z' })],
      expect: {
         cs: 15,
         levelUp: { from: 15, to: 16, spin: true, unlocksAt: '2026-12-16T02:00:00.000Z' },
         row: 'waiting',
         drawn: 1,
         bonus: 0,
         bankLeft: true
      }
   }),
   g2({
      name: 'Shark bonus on a second-half repayment: +5 and no more (15 → 20); the bonus stays saved',
      banked: true,
      paidAt: SECOND5,
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: true }, row: 'applied', kind: 'full', drawn: 5, bonus: 0, bankLeft: true }
   }),
   g2({
      name: 'room under the top smaller than the draw: 34, draw +2 → 35',
      cs: 34,
      draw: EARLY_DRAW.two,
      expect: { cs: 35, levelUp: { from: 34, to: 35, spin: true }, row: 'applied', kind: 'early', drawn: 1 }
   }),
   g2({
      name: 'room under the top smaller than the month: 33, second half → 35',
      cs: 33,
      paidAt: SECOND5,
      expect: { cs: 35, levelUp: { from: 33, to: 35, spin: true }, row: 'applied', kind: 'full', drawn: 2 }
   }),
   g2({
      name: 'at the top (35): nothing, no spin row',
      cs: 35,
      paidAt: SECOND5,
      expect: { cs: 35, levelUp: null, row: 'none', outcome: 'none', alerts: 0 }
   }),
   g2({
      name: 'a loan smaller than the limit: nothing',
      cs: 25,
      amount: 15,
      expect: { cs: 25, levelUp: null, row: 'none', outcome: 'not_eligible', calls: 0 }
   }),
   g2({ name: 'not fully repaid: nothing', repaid: 5, expect: { cs: 15, levelUp: null, row: 'none', outcome: 'not_eligible', calls: 0 } }),
   g2({
      name: 'not verified: nothing',
      verified: false,
      expect: { cs: 15, levelUp: null, row: 'none', outcome: 'not_eligible', calls: 0 }
   }),
   g2({
      name: 'no limit saved: counted as 15 (15 → 16)',
      cs: null,
      amount: 15,
      draw: EARLY_DRAW.one,
      expect: { cs: 16, levelUp: { from: 15, to: 16, spin: true }, row: 'applied' }
   }),
   g2({
      name: 'non-whole ceiling 35.9 (an older team number): whole dollars, 34 → 35',
      ceiling: 35.9,
      cs: 34,
      paidAt: SECOND5,
      expect: { cs: 35, levelUp: { from: 34, to: 35, spin: true }, row: 'applied' }
   })
];

const G1_CASES: Case[] = [
   g1({
      name: 'early repayment: +1 (10 → 11), whatever the draw; never a jump to 15',
      draw: EARLY_DRAW.two,
      expect: { cs: 11, levelUp: { from: 10, to: 11, spin: true }, row: 'applied', kind: 'early', drawn: 1, outcome: 'applied' }
   }),
   g1({
      name: 'second-half repayment: the whole +2 (10 → 12)',
      paidAt: SECOND5,
      expect: { cs: 12, levelUp: { from: 10, to: 12, spin: true }, row: 'applied', kind: 'full', drawn: 2 }
   }),
   g1({
      name: 'second quick loan this month (+1 waiting): the last +1',
      paidAt: HOURS2,
      spins: [earlier(1, null, 10, { unlocks_at: '2026-12-13T02:00:00.000Z' })],
      expect: { cs: 10, levelUp: { from: 10, to: 11, spin: true, unlocksAt: '2026-12-16T02:00:00.000Z' }, row: 'waiting', drawn: 1 }
   }),
   g1({
      name: 'third quick loan this month (+1 and +1 waiting): nothing',
      paidAt: HOURS2,
      spins: [
         earlier(1, null, 10, { unlocks_at: '2026-12-13T02:00:00.000Z' }),
         earlier(1, null, 10, { unlocks_at: '2026-12-16T02:00:00.000Z' })
      ],
      expect: { cs: 10, levelUp: null, row: 'none', marker: 'none', outcome: 'none', alerts: 0 }
   }),
   g1({
      name: 'second-half repayment after an early +1 this month: the remaining +1 (11 → 12)',
      cs: 11,
      paidAt: SECOND5,
      spins: [earlier(1, { daysBefore: 0, at: '2026-12-14T03:00:00.000Z' }, 10)],
      expect: { cs: 12, levelUp: { from: 11, to: 12, spin: true }, row: 'applied', kind: 'full', drawn: 1 }
   }),
   g1({
      name: 'the +2 was opened exactly 30 days ago: free again (12 → 14)',
      cs: 12,
      paidAt: SECOND5,
      spins: [earlier(2, { daysBefore: 0, at: '2026-11-26T03:00:00.000Z' }, 10)],
      expect: { cs: 14, levelUp: { from: 12, to: 14, spin: true }, row: 'applied' }
   }),
   g1({
      name: 'the +2 was opened one second less than 30 days ago: nothing',
      cs: 12,
      paidAt: SECOND5,
      spins: [earlier(2, { daysBefore: 0, at: '2026-11-26T03:00:01.000Z' }, 10)],
      expect: { cs: 12, levelUp: null, row: 'none', marker: 'none' }
   }),
   g1({
      name: 'Shark bonus: +1 drawn +1 bonus = the whole month (10 → 12), never past $2',
      banked: true,
      expect: { cs: 12, levelUp: { from: 10, to: 12, spin: true }, row: 'applied', drawn: 1, bonus: 1, bankLeft: false }
   }),
   g1({
      name: 'Shark bonus on a second-half repayment: +2 and no more; the bonus stays saved',
      banked: true,
      paidAt: SECOND5,
      expect: { cs: 12, levelUp: { from: 10, to: 12, spin: true }, row: 'applied', drawn: 2, bonus: 0, bankLeft: true }
   }),
   g1({
      name: 'at 24, second half: stops at the top 25',
      cs: 24,
      paidAt: SECOND5,
      expect: { cs: 25, levelUp: { from: 24, to: 25, spin: true }, row: 'applied', drawn: 1 }
   }),
   g1({ name: 'at the top (25): nothing', cs: 25, paidAt: SECOND5, expect: { cs: 25, levelUp: null, row: 'none', outcome: 'none' } }),
   g1({
      name: 'a limit under 10 reads as 10 (10 → 11), like everywhere else',
      cs: 5,
      amount: 10,
      expect: { cs: 11, levelUp: { from: 10, to: 11, spin: true }, row: 'applied' }
   }),
   g1({
      name: 'still on the default $15 (not yet placed at $10): grows from 15 (15 → 16)',
      cs: 15,
      expect: { cs: 16, levelUp: { from: 15, to: 16, spin: true }, row: 'applied' }
   }),
   g1({
      name: 'a $10 loan against a $15 limit: smaller than the limit, nothing',
      cs: 15,
      amount: 10,
      expect: { cs: 15, levelUp: null, row: 'none', outcome: 'not_eligible' }
   })
];

const STEP_GROUPS: Case[] = (
   [
      ['g3', 45],
      ['g4', 60],
      ['g5', 80]
   ] as const
).flatMap(([group, top]) => [
   after5({
      name: `${group}: repaid in the first half: nothing`,
      group,
      ceiling: top,
      paidAt: EARLY5,
      expect: { cs: 15, levelUp: null, row: 'none', outcome: 'not_eligible', calls: 0 }
   }),
   after5({
      name: `${group}: repaid in the second half: +$10 (15 → 25), no spin row`,
      group,
      ceiling: top,
      paidAt: SECOND5,
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none', marker: 'step', outcome: 'applied' }
   }),
   after5({
      name: `${group}: $5 under the top (${top - 5}): stops at ${top}`,
      group,
      ceiling: top,
      cs: top - 5,
      paidAt: SECOND5,
      expect: { cs: top, levelUp: { from: top - 5, to: top, spin: false }, row: 'none', marker: 'step' }
   }),
   after5({
      name: `${group}: at the top (${top}): nothing`,
      group,
      ceiling: top,
      cs: top,
      paidAt: SECOND5,
      expect: { cs: top, levelUp: null, row: 'none', outcome: 'none' }
   }),
   after5({
      name: `${group}: a Shark bonus saved earlier is never used by a +$10 step`,
      group,
      ceiling: top,
      banked: true,
      paidAt: SECOND5,
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none', bankLeft: true }
   })
]);

// Legacy joiners (before 2026-09-01): the database answers the old ceiling and "group": null, and the growth is
// what it was before the groups: Track A's old ladder ($15, $20, $40, $60 …) in the 2nd half, never a spin,
// whether the loan was funded before or after the switch.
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
         expect: { cs: to ?? cs, levelUp: to === null ? null : { from: cs, to, spin: false }, row: 'none' as const, alerts: 0 }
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
         expect: { cs, levelUp: null, row: 'none' as const, outcome: 'not_eligible', calls: 0 }
      }
   ])
);

const MIXED: Case[] = [
   // A loan funded before the switch keeps the old odds, even when the borrower's group now has a monthly budget.
   {
      name: 'g2 borrower, loan funded BEFORE the switch, draw +5: the old odds apply (15 → 20), kind spin',
      group: 'g2',
      draw: DRAW.five,
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: true }, row: 'applied', kind: 'spin', drawn: 5 }
   },
   {
      name: 'g2 borrower, loan funded BEFORE the switch, +5 already opened this month: the old odds are not cut by the budget (20 → 23)',
      group: 'g2',
      cs: 20,
      spins: [
         {
            loan_id: 'loan-0',
            drawn: 5,
            from_limit: 15,
            to_limit: 20,
            unlocks_at: '2026-11-30T00:00:00.000Z',
            applied_at: '2026-11-30T00:00:00.000Z',
            kind: 'spin'
         }
      ],
      expect: { cs: 23, levelUp: { from: 20, to: 23, spin: true }, row: 'applied', kind: 'spin', drawn: 3 }
   },
   {
      name: 'g1 borrower whose old rule was +$10 steps (old top 60), loan funded BEFORE the switch, 2nd half: +$10, capped at the ceiling',
      group: 'g1',
      oldRule: 'step',
      ceiling: 60,
      paidAt: SECOND_HALF,
      expect: { cs: 25, levelUp: { from: 15, to: 25, spin: false }, row: 'none', marker: 'step' }
   },
   {
      name: 'g4 borrower, loan funded BEFORE the switch, paid on day 4 (first half): nothing, as today',
      group: 'g4',
      ceiling: 60,
      paidAt: DAY4,
      expect: { cs: 15, levelUp: null, row: 'none', outcome: 'not_eligible' }
   },
   // September joiners: Track A, but not legacy, so they have a group.
   after5({
      name: 'September joiner (Track A) in g2, loan funded after the switch: the monthly budget like anyone in g2 (15 → 16)',
      joined: TRACK_A,
      group: 'g2',
      draw: EARLY_DRAW.one,
      expect: { cs: 16, levelUp: { from: 15, to: 16, spin: true }, row: 'applied', kind: 'early' }
   }),
   after5({
      name: 'September joiner (Track A) in g4, 2nd half: plain +$10 like everyone (20 → 30), never the old 20 → 40',
      joined: TRACK_A,
      group: 'g4',
      ceiling: 60,
      cs: 20,
      paidAt: SECOND5,
      expect: { cs: 30, levelUp: { from: 20, to: 30, spin: false }, row: 'none' }
   }),
   after5({
      name: 'September joiner (Track A) in g3 at 40: stops at the g3 top 45',
      joined: TRACK_A,
      group: 'g3',
      ceiling: 45,
      cs: 40,
      paidAt: SECOND5,
      expect: { cs: 45, levelUp: { from: 40, to: 45, spin: false }, row: 'none' }
   }),
   // Grandfathered: the ceiling is above the group's top; the rule is still the group's.
   after5({
      name: 'grandfathered g2 borrower with limit 50 (ceiling 50, above the g2 top 35): keeps 50 and does not grow',
      group: 'g2',
      ceiling: 50,
      cs: 50,
      paidAt: SECOND5,
      expect: { cs: 50, levelUp: null, row: 'none', outcome: 'none', alerts: 0 }
   }),
   after5({
      name: 'grandfathered g2 borrower at 40 with the old top 60: still grows, by the monthly budget (40 → 45), not by $10',
      group: 'g2',
      ceiling: 60,
      cs: 40,
      paidAt: SECOND5,
      expect: { cs: 45, levelUp: { from: 40, to: 45, spin: true }, row: 'applied', kind: 'full', drawn: 5 }
   }),
   after5({
      name: 'not grandfathered, limit 50 above the g2 top (ceiling 35): never lowered, no growth',
      group: 'g2',
      ceiling: 35,
      cs: 50,
      paidAt: SECOND5,
      expect: { cs: 50, levelUp: null, row: 'none', outcome: 'none' }
   }),
   // The team's number, with and without a group.
   after5({
      name: 'team number 30, no group named (g2 by its size): the budget stops at 30 (28 → 30)',
      ceiling: 30,
      cs: 28,
      paidAt: SECOND5,
      expect: { cs: 30, levelUp: { from: 28, to: 30, spin: true }, row: 'applied', kind: 'full', drawn: 2 }
   }),
   after5({
      name: 'team number 50 with group g2: the monthly budget, above the g2 top (36 → 41)',
      group: 'g2',
      ceiling: 50,
      cs: 36,
      paidAt: SECOND5,
      expect: { cs: 41, levelUp: { from: 36, to: 41, spin: true }, row: 'applied', kind: 'full', drawn: 5 }
   }),
   after5({
      name: 'team number 20 with group g4: a +$10 step that stops at 20 (15 → 20)',
      group: 'g4',
      ceiling: 20,
      paidAt: SECOND5,
      expect: { cs: 20, levelUp: { from: 15, to: 20, spin: false }, row: 'none', marker: 'step' }
   }),
   after5({
      name: 'team number 20, no group named (g1 by its size): the $2 monthly budget (15 → 17)',
      ceiling: 20,
      paidAt: SECOND5,
      expect: { cs: 17, levelUp: { from: 15, to: 17, spin: true }, row: 'applied', kind: 'full', drawn: 2 }
   }),
   // Held, out loud.
   after5({
      name: 'the ceiling answer has no group (the ladder migration is not applied): held, the team is told, nothing raised',
      noGroupKey: true,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, marker: 'absent', outcome: 'held', calls: 0 }
   }),
   after5({
      name: 'the borrower cannot be read: the team is told (not a silent error)',
      usersError: true,
      group: 'g2',
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, marker: 'absent', outcome: 'failed', calls: 0 }
   }),
   after5({
      name: 'no funding time on a g4 loan: held, the team is told',
      group: 'g4',
      ceiling: 60,
      funded: null,
      paidAt: SECOND5,
      expect: { cs: 15, levelUp: null, row: 'none', alerts: 1, outcome: 'held', calls: 0 }
   })
];

describe('g2 (₱10,000–14,999): at most +$5 in any 30 days, pay any time', () => check(G2_CASES));
describe('g1 (under ₱10,000): starts at $10, at most +$2 in any 30 days, pay any time', () => check(G1_CASES));
describe('g3 / g4 / g5: +$10 for a loan repaid in its 2nd half, up to 45 / 60 / 80', () => check(STEP_GROUPS));
describe('legacy joiners (before 2026-09-01): exactly as before, for ceilings 35 / 60 / 140', () => check(LEGACY_CASES));
describe('old loans, September joiners, grandfathered borrowers, team numbers, and growth that is held', () => check(MIXED));

describe('every draw the server can make for an early repayment lands as that amount', () => {
   it.each([
      ['g2', 0, 1],
      ['g2', 0.7499, 1],
      ['g2', 0.75, 2],
      ['g2', 0.9999, 2],
      ['g1', 0, 1],
      ['g1', 0.9999, 1]
   ] as const)('%s, rng %f: +$%i', async (group, rng, add) => {
      const start = group === 'g1' ? 10 : 15;
      const { db, result } = await run((group === 'g1' ? g1 : g2)({ name: 'x', draw: rng, expect: { cs: start + add, levelUp: null } }));
      expect(db.users[0].cs).toBe(start + add);
      expect(result.levelUp).toEqual({ fromLimit: start, toLimit: start + add, spin: true });
      expect(db.limit_boost_spins[0]).toMatchObject({ kind: 'early', drawn: add, bonus: 0 });
   });
});

describe('a group that changes between loans: each loan goes by the group at its own repayment', () => {
   const loanRow = (id: string, funded: string, due: string, paidAt: string, amount: number, extra: Row = {}): Row => ({
      id,
      tracking_id: id,
      borrower_user_id: USER,
      loan_amount: amount,
      total_repayment_amount: Math.round(amount * 110) / 100,
      repaid_amount: Math.round(amount * 110) / 100,
      repayment_status: 'Paid',
      due_date: due,
      due_timezone: 'Asia/Manila',
      funded_at: funded,
      repaid_at: paidAt,
      limit_when_requested: amount,
      ...extra
   });
   const next = async (db: Db, loan: Row, rng = 0.5) => {
      db.loans.push({
         id: loan.id,
         borrower_user_id: USER,
         funded_at: loan.funded_at,
         refunded_at: null,
         limit_when_requested: loan.limit_when_requested
      });
      db.nowIso = new Date(String(loan.repaid_at)).toISOString();
      const alerts: string[] = [];
      const result = await applyCreditProgression(fakeAdmin(db), loan, {
         now: () => Date.parse(String(loan.repaid_at)),
         rng: () => rng,
         alert: async (content) => {
            alerts.push(content);
         }
      });
      return { result, alerts };
   };

   it('g2 then g4: an early +1, then the next step of the +$10 ladder: from an in-between limit ($16) that is $26 (+$10 from the limit they have)', async () => {
      const { db } = await run(g2({ name: 'x', draw: EARLY_DRAW.one, expect: { cs: 16, levelUp: null } }));
      expect(db.users[0].cs).toBe(16);
      db.group = 'g4';
      db.ceiling = 60;
      const early = await next(db, loanRow('loan-2', '2026-12-20T02:00:00Z', '2027-01-19T00:00:00Z', '2026-12-24T03:00:00Z', 16));
      expect(early.result.outcome).toBe('not_eligible'); // first half: a +$10 borrower's repayment doesn't count yet
      const late = await next(db, loanRow('loan-3', '2026-12-25T02:00:00Z', '2027-01-24T00:00:00Z', '2027-01-12T03:00:00Z', 16));
      expect(late.result.levelUp).toEqual({ fromLimit: 16, toLimit: 26, spin: false });
      expect(db.users[0].cs).toBe(26);
   });
   it('g4 then g1 (proof showed less): at the g1 top already, the limit stays and nothing more is added', async () => {
      const { db } = await run(after5({ name: 'x', group: 'g4', ceiling: 60, cs: 15, paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
      expect(db.users[0].cs).toBe(25);
      db.group = 'g1';
      db.ceiling = 25;
      const again = await next(db, loanRow('loan-2', '2026-12-27T02:00:00Z', '2027-01-26T00:00:00Z', '2027-01-14T03:00:00Z', 25));
      expect(again.result.outcome).toBe('none');
      expect(again.alerts).toHaveLength(0);
      expect(db.users[0].cs).toBe(25);
   });
   it('g3 then g2: the earlier +$10 step is not a spin, so the whole month is still there (25 → 30)', async () => {
      const { db } = await run(after5({ name: 'x', group: 'g3', ceiling: 45, cs: 15, paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
      db.group = 'g2';
      db.ceiling = 35;
      const again = await next(db, loanRow('loan-2', '2026-12-27T02:00:00Z', '2027-01-26T00:00:00Z', '2027-01-14T03:00:00Z', 25));
      expect(again.result.levelUp).toEqual({ fromLimit: 25, toLimit: 30, spin: true });
   });
   it("the group changes between our read and the database's lock, 2nd half (g2 → g4): looked at again, one +$10 step, no alert", async () => {
      const { db, result, alerts } = await run(
         g2({
            name: 'x',
            paidAt: SECOND5,
            beforeProgression: (d, call) => {
               if (call === 1) Object.assign(d, { group: 'g4', ceiling: 60 });
            },
            expect: { cs: 25, levelUp: null }
         })
      );
      expect(result.levelUp).toEqual({ fromLimit: 15, toLimit: 25, spin: false });
      expect(db.progressionCalls).toBe(2);
      expect(db.limit_boost_spins).toHaveLength(0);
      expect(alerts).toHaveLength(0);
   });
   it("the group changes under an EARLY repayment (g2 → g4): under the new rule it doesn't count; nothing raised, the team is told", async () => {
      const { db, result, alerts } = await run(
         g2({
            name: 'x',
            paidAt: EARLY5,
            beforeProgression: (d, call) => {
               if (call === 1) Object.assign(d, { group: 'g4', ceiling: 60 });
            },
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(result.levelUp).toBeNull();
      expect(result.outcome).toBe('held');
      expect(db.users[0].cs).toBe(15);
      expect(db.loan_progressions).toHaveLength(0);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toContain("the borrower's rule changed");
   });
   it("a kind the database's rule does not allow is never written, whatever the caller sends", () => {
      const base = (): Db => ({
         users: [{ id: USER, cs: 15, credit_progression_paused: false, loan_access_status: 'approved' }],
         limit_boost_spins: [],
         limit_spin_bonus_bank: [],
         loans: [{ id: 'loan-1', borrower_user_id: USER, funded_at: F5, refunded_at: null }],
         loan_progressions: [],
         ceiling: 35,
         group: 'g2',
         oldRule: 'spin',
         progressionCalls: 0,
         holds: [],
         spinListReads: 0,
         nowIso: EARLY5
      });
      for (const [kind, args] of [
         ['step', { p_step_to: 25 }],
         ['spin', { p_drawn: 5 }]
      ] as const) {
         const db = base();
         expect(applyLoanProgression(db, { p_loan: 'loan-1', p_kind: kind, p_expected_cs: 15, ...args })).toMatchObject({
            status: 'changed',
            reason: 'rule',
            rule: 'budget'
         });
         expect(db.users[0].cs).toBe(15);
         expect(db.loan_progressions).toHaveLength(0);
      }
      const g4db = { ...base(), group: 'g4' as const, ceiling: 60 };
      expect(applyLoanProgression(g4db, { p_loan: 'loan-1', p_kind: 'full', p_expected_cs: 15 })).toMatchObject({
         status: 'changed',
         rule: 'step'
      });
      // A draw bigger than the rules allow is cut by the database, not trusted.
      const big = base();
      expect(applyLoanProgression(big, { p_loan: 'loan-1', p_kind: 'early', p_expected_cs: 15, p_drawn: 50 })).toMatchObject({
         status: 'applied',
         to_limit: 17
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
         'a +10-dollar step',
         after5({ name: 'x', group: 'g4', ceiling: 60, paidAt: SECOND5, expect: { cs: 25, levelUp: null } }),
         25,
         { fromLimit: 15, toLimit: 25, spin: false }
      ],
      [
         'a monthly-budget spin',
         g2({ name: 'x', draw: EARLY_DRAW.one, expect: { cs: 16, levelUp: null } }),
         16,
         { fromLimit: 15, toLimit: 16, spin: true }
      ]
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
   it('S1: the "ask first" read fails: the growth step still answers "already" before it looks at paused; no alert', async () => {
      const first = await run(after5({ name: 'x', group: 'g4', ceiling: 60, paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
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
         g2({
            name: 'x',
            cs: 20,
            paidAt: SECOND5,
            spins: [earlier(5, { daysBefore: 0, at: '2026-12-20T03:00:00.000Z' })],
            expect: { cs: 20, levelUp: null }
         })
      );
      expect(first.db.loan_progressions[0].kind).toBe('none');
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
         after5({
            name: 'x',
            group: 'g4',
            ceiling: 60,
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
         after5({
            name: 'x',
            group: 'g4',
            ceiling: 60,
            paidAt: SECOND5,
            loan: { limit_when_requested: 15 },
            gateAllowed: false,
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(held.result.outcome).toBe('held');
      expect(held.db.holds).toEqual([]);
      expect(held.alerts).toHaveLength(1);
      expect(held.alerts[0]).toContain('before the new growth functions took over');
      expect(held.alerts[0]).toContain('admin_allow_loan_growth');
      expect(held.db.users[0].cs).toBe(15);
   });

   it('fix round 2 M2: before "functions deployed at" is set nothing is raised; the team is told once, not per repayment', async () => {
      const first = await run(
         after5({
            name: 'x',
            group: 'g4',
            ceiling: 60,
            paidAt: SECOND5,
            loan: { limit_when_requested: 15 },
            notDeployed: true,
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(first.result.outcome).toBe('held');
      expect(first.alerts).toHaveLength(1);
      expect(first.alerts[0]).toContain('not switched on yet');
      expect(first.db.holds).toEqual([{ loan: 'loan-1', reason: 'not_deployed' }]);
      expect(first.db.users[0].cs).toBe(15);
      // A second repayment while it is still not set: held again, no second message.
      const alerts: string[] = [];
      const again = await applyCreditProgression(
         fakeAdmin(first.db),
         { ...first.db.loans[0], ...paidLoan(SECOND5) },
         {
            now: () => Date.parse(SECOND5),
            alert: async (content) => {
               alerts.push(content);
            }
         }
      );
      expect(again.outcome).toBe('held');
      expect(alerts).toHaveLength(0);
      expect(first.db.users[0].cs).toBe(15);
   });

   it('fix round S-d: growth that was due but failed is recorded as a hold on the loan', async () => {
      const failed = await run(
         after5({
            name: 'x',
            group: 'g4',
            ceiling: 60,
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
         after5({
            name: 'x',
            group: 'g4',
            ceiling: 60,
            paused: true,
            paidAt: SECOND5,
            loan: { limit_when_requested: 15 },
            expect: { cs: 15, levelUp: null }
         })
      );
      expect(held.result.outcome).toBe('paused');
      expect(held.alerts).toHaveLength(1);
      expect(held.alerts[0]).toContain('Unpause growth');
      expect(held.alerts[0]).toContain(RERUN_HINT);
      expect(held.db.loan_progressions).toHaveLength(0);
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
   it('S2: the re-run tool applies a held monthly-budget raise once (a failed database step, then fixed)', async () => {
      const held = await run(
         g2({ name: 'x', rpcError: { message: 'connection reset' }, draw: EARLY_DRAW.one, expect: { cs: 15, levelUp: null } })
      );
      expect(held.result.outcome).toBe('failed');
      expect(held.alerts[0]).toContain(RERUN_HINT);
      held.db.rpcError = null;
      Object.assign(held.db.loans[0], paidLoan(EARLY5));
      const first = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(EARLY5), rng: () => EARLY_DRAW.one });
      const second = await rerunLoanGrowth(fakeAdmin(held.db), 'loan-1', { now: () => Date.parse(EARLY5), rng: () => EARLY_DRAW.two });
      expect(first).toMatchObject({ ok: true, outcome: 'applied', levelUp: { fromLimit: 15, toLimit: 16, spin: true } });
      expect(second).toMatchObject({ ok: true, outcome: 'already', levelUp: { fromLimit: 15, toLimit: 16 } });
      expect(held.db.users[0].cs).toBe(16);
      expect(held.db.limit_boost_spins).toHaveLength(1);
      expect(held.db.loan_progressions).toHaveLength(1);
   });
   it('S2: the re-run tool refuses a loan that is not fully paid, a refunded loan, and a loan that does not exist', async () => {
      const { db } = await run(
         after5({ name: 'x', group: 'g4', ceiling: 60, paused: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } })
      );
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
         after5({ name: 'paused', group: 'g4', ceiling: 60, paused: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         after5({ name: 'not approved', group: 'g4', ceiling: 60, access: 'rejected', paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         after5({
            name: 'rpc error',
            group: 'g4',
            ceiling: 60,
            rpcError: { message: 'x' },
            paidAt: SECOND5,
            expect: { cs: 15, levelUp: null }
         }),
         after5({ name: 'ceiling', group: 'g4', ceilingError: true, paidAt: SECOND5, expect: { cs: 15, levelUp: null } }),
         after5({
            name: 'changed',
            group: 'g4',
            ceiling: 60,
            cs: 25,
            paidAt: SECOND5,
            beforeProgression: (d, call) => {
               d.users[0].cs = 24 - call;
            },
            expect: { cs: 21, levelUp: null }
         })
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
         after5({
            name: 'x',
            group: 'g4',
            ceiling: 60,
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
   it('S3: not-approved is decided by the database: a step is not applied; a budget spin is saved waiting', async () => {
      const flip = (d: Db) => {
         d.users[0].loan_access_status = 'rejected';
      };
      const step = await run(
         after5({ name: 'x', group: 'g4', ceiling: 60, paidAt: SECOND5, beforeProgression: flip, expect: { cs: 15, levelUp: null } })
      );
      expect(step.result.outcome).toBe('not_approved');
      expect(step.db.users[0].cs).toBe(15);
      expect(step.alerts).toHaveLength(1);
      const spin = await run(g2({ name: 'x', draw: EARLY_DRAW.one, beforeProgression: flip, expect: { cs: 15, levelUp: null } }));
      expect(spin.result.outcome).toBe('waiting');
      expect(spin.db.users[0].cs).toBe(15);
      expect(spin.db.limit_boost_spins[0]).toMatchObject({ applied_at: null, waited: true, to_limit: 16 });
      expect(spin.alerts).toHaveLength(0);
   });
   it("S3: the ceiling used for the write is the database's own, read at that moment", async () => {
      // This code read ceiling 60; the team lowers it to 20 just before the step. The step stops at 20.
      const { db, result } = await run(
         after5({
            name: 'x',
            group: 'g4',
            ceiling: 60,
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
      const { db, result } = await run(after5({ name: 'x', group: 'g4', ceiling: 60, paidAt: SECOND5, expect: { cs: 25, levelUp: null } }));
      // The users rows it was given carried the fields; a successful raise proves the decision did not need them here.
      delete db.users[0].credit_progression_paused;
      expect(result.outcome).toBe('applied');
   });

   it('S5: an older loan (no limit saved at request): the list of spins is read again on every attempt', async () => {
      // Attempt 1 reads no spins. Before the step, an earlier loan's spin opens (15 → 18). Attempt 2 must see
      // it: against 18 a $15 loan would look "smaller than the limit"; with the fresh list it is still full-limit.
      const { db, result, alerts } = await run(
         g2({
            name: 'x',
            amount: 15,
            loan: { limit_when_requested: null },
            draw: EARLY_DRAW.one,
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
            expect: { cs: 18, levelUp: null }
         })
      );
      expect(db.spinListReads).toBe(2);
      expect(alerts).toHaveLength(0);
      // The month has $2 left after that +3; the draw was +1: saved waiting behind the spin that just opened.
      expect(result.levelUp).toMatchObject({ fromLimit: 18, toLimit: 19, spin: true });
      expect(db.limit_boost_spins.find((row) => row.loan_id === 'loan-1')).toMatchObject({ drawn: 1, applied_at: null });
   });
   it('S5: with the limit saved on the loan, the list of spins is not needed and not read', async () => {
      const { db } = await run(
         g2({ name: 'x', loan: { limit_when_requested: 15 }, draw: EARLY_DRAW.one, expect: { cs: 16, levelUp: null } })
      );
      expect(db.spinListReads).toBe(0);
   });
});

// The unlock job, mirrored (app_private.unlock_limit_spins_at, the part that decides the raise), so that the
// budget can be checked over whole months of made-up borrowing. The SQL tests check the real job.
const unlockDue = (db: Db, nowIso: string): void => {
   const now = Date.parse(nowIso);
   const row = db.limit_boost_spins
      .filter((s) => s.applied_at == null && Date.parse(String(s.unlocks_at)) <= now)
      .sort((a, b) => Date.parse(String(a.unlocks_at)) - Date.parse(String(b.unlocks_at)))[0];
   if (!row) return;
   const user = db.users[0];
   const recent = db.limit_boost_spins.some(
      (o) => o !== row && o.applied_at != null && num(o.to_limit) > num(o.from_limit) && Date.parse(String(o.applied_at)) > now - HOURS_72
   );
   if (recent) return;
   const cs = effectiveLimit(user.cs);
   const ceiling = Math.floor(num(db.ceiling));
   let add = num(row.drawn) + num(row.bonus);
   const group = db.group ? SQL_GROUPS[db.group] : null;
   if ((row.kind === 'early' || row.kind === 'full') && group?.mode === 'budget') {
      const usedByOthers = db.limit_boost_spins
         .filter((s) => s !== row && s.applied_at != null && Date.parse(String(s.applied_at)) > now - DAYS_30)
         .reduce((sum, s) => sum + Math.max(num(s.to_limit) - num(s.from_limit), 0), 0);
      add = Math.min(add, (group.budget as number) - usedByOthers);
   }
   const to = Math.max(cs, Math.min(cs + Math.max(Math.floor(add), 0), ceiling, 135));
   Object.assign(row, { applied_at: nowIso, from_limit: cs, to_limit: to });
   user.cs = to;
};

describe('the monthly budget holds over months of borrowing, however fast they repay', () => {
   it.each([
      ['g2', 5, 15, 35],
      ['g1', 2, 10, 25]
   ] as const)(
      '%s: raises opened in any 30 days never pass %i dollars (seeded random borrowing, Shark bonuses included)',
      async (group, budget, start, top) => {
         for (let seed = 1; seed <= 40; seed += 1) {
            let state = seed * 7919;
            const rand = () => ((state = (state * 16807) % 2147483647), state / 2147483647);
            const first = await run(
               (group === 'g1' ? g1 : g2)({
                  name: 'x',
                  cs: start,
                  amount: start,
                  paidAt: HOURS2,
                  draw: rand(),
                  expect: { cs: start, levelUp: null }
               })
            );
            const db = first.db;
            let clock = Date.parse(HOURS2);
            for (let i = 2; i <= 40; i += 1) {
               // Time passes: between 2 hours and 9 days, the unlock job runs every 12 hours on the way.
               const gap = (2 + rand() * 214) * 3_600_000;
               for (let t = clock + 12 * 3_600_000; t <= clock + gap; t += 12 * 3_600_000) unlockDue(db, new Date(t).toISOString());
               clock += gap;
               // Sometimes they beat Shark Chomp: +1 on a waiting spin, or saved for the next one.
               if (rand() < 0.3) {
                  const waiting = db.limit_boost_spins.find((s) => s.applied_at == null && num(s.bonus) === 0);
                  if (waiting) waiting.bonus = 1;
                  else if (!db.limit_spin_bonus_bank.length) db.limit_spin_bonus_bank.push({ user_id: USER });
               }
               // A new full-limit loan, funded 1 to 20 days before this repayment (so: early or 2nd half), and
               // always after the switch: a loan funded before it keeps the old odds, which the budget does not cut.
               const funded = new Date(Math.max(server.LADDER5_FROM, clock - (1 + rand() * 19) * 86_400_000)).toISOString();
               const amount = num(db.users[0].cs);
               const id = `loan-${i}`;
               db.loans.push({ id, borrower_user_id: USER, funded_at: funded, refunded_at: null, limit_when_requested: amount });
               db.nowIso = new Date(clock).toISOString();
               const draw = rand();
               await applyCreditProgression(
                  fakeAdmin(db),
                  {
                     id,
                     tracking_id: id,
                     borrower_user_id: USER,
                     loan_amount: amount,
                     total_repayment_amount: amount * 1.1,
                     repaid_amount: amount * 1.1,
                     repayment_status: 'Paid',
                     due_date: new Date(Date.parse(funded) + 30 * 86_400_000).toISOString(),
                     due_timezone: 'Asia/Manila',
                     funded_at: funded,
                     repaid_at: db.nowIso,
                     limit_when_requested: amount
                  },
                  { now: () => clock, rng: () => draw }
               );
            }
            for (let t = clock; t <= clock + 40 * 86_400_000; t += 12 * 3_600_000) unlockDue(db, new Date(t).toISOString());

            const opened = db.limit_boost_spins.filter((s) => s.applied_at != null && num(s.to_limit) > num(s.from_limit));
            for (const a of opened) {
               const at = Date.parse(String(a.applied_at));
               const inWindow = opened
                  .filter((b) => Date.parse(String(b.applied_at)) <= at && Date.parse(String(b.applied_at)) > at - DAYS_30)
                  .reduce((sum, b) => sum + num(b.to_limit) - num(b.from_limit), 0);
               expect(inWindow, `seed ${seed}: 30 days ending ${a.applied_at}`).toBeLessThanOrEqual(budget);
            }
            // The limit only ever moved by those spins, never past the top, and it did move.
            expect(num(db.users[0].cs)).toBe(start + opened.reduce((sum, s) => sum + num(s.to_limit) - num(s.from_limit), 0));
            expect(num(db.users[0].cs)).toBeLessThanOrEqual(top);
            expect(num(db.users[0].cs)).toBeGreaterThan(start);
            // One marker per loan, at most one spin row per loan.
            expect(new Set(db.loan_progressions.map((p) => p.loan_id)).size).toBe(db.loan_progressions.length);
            expect(new Set(db.limit_boost_spins.map((s) => s.loan_id)).size).toBe(db.limit_boost_spins.length);
         }
      },
      // 40 made-up borrowers x 40 loans each: well under a second alone, slower when the whole suite runs at once.
      60_000
   );
});
