// "Your money now" — the questions a returning borrower answers before another loan (switch returning_card, default
// off; Emma's 13 questions, 2026-12-15). New people answer these at sign-up (src/lib/intake/cards.ts); people who
// borrowed before those cards existed were never asked. Same answer ids as sign-up, plus hours a day, past lending
// apps and GScore. Pay, payday and why they need the loan are asked elsewhere on the form.
//
// Asked in full once; after each new loan only "Still the same?" plus how they'll repay. Self-reported, for the team
// (admin scorecard): nothing here approves, rejects, grades or changes a limit.
// Server: loan_checkin_state() / save_loan_checkin() (migration 20261215180000), which checks the same shape.
import { OPTIONS } from '@/lib/intake/cards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const CHECKIN_WORK = ['job', 'sell', 'family', 'none'] as const;
export type CheckinWork = (typeof CHECKIN_WORK)[number];
/** Why not (or no longer) that lending app: sign-up's two lists in one, the same ids. */
export const CHECKIN_APP_WHY = ['limit', 'interest', 'no', 'late', 'options', 'rather'] as const;
export const CHECKIN_PAYBACK = ['payday', 'side', 'family', 'unsure'] as const;
export const CHECKIN_BACKUP = ['wait', 'family', 'app', 'pawn', 'dunno'] as const;
export const CHECKIN_MAX_PESOS = 2_000_000;
export const GSCORE_MAX = 1000;

const ids = (list: ReadonlyArray<{ id: string }>) => list.map((x) => x.id);
const JOBSTART = ids(OPTIONS.jobstart);
const WORKTIME = ids(OPTIONS.worktime);
const SIDE_FROM = ids(OPTIONS.sidefrom);
const OWE = ids(OPTIONS.owe);

/** Pesos a month, whole numbers. */
export type CheckinAnswers = {
   work: CheckinWork;
   /** How long in this job, or selling; null for family money and no work. */
   jobstart: string | null;
   /** A job only: full / part / on call, days a week, hours a day. */
   worktime: { type: string; days: number; hours: number } | null;
   side: { has: 'yes' | 'no'; from: string[]; amount: number | null };
   rent: { mode: 'none' | 'pay' | 'share'; amount: number | null };
   /** Water and electricity. */
   bills: { none: boolean; amount: number | null };
   /** Owed now, not counting loans taken from their pay (the pay card asks those). */
   debts: { has: 'yes' | 'no'; who: string[]; monthly: number | null; late: 'yes' | 'no' | null };
   /** A lending app, now or before. total = still owed (0 = paid off); gscore null = they don't know it. */
   app: { used: 'yes' | 'no'; total: number | null; why: string | null; gscore: number | null };
   payback: string;
   backup: string;
};
export type CheckinState = { mode: 'none' | 'full' | 'recheck'; known: Partial<CheckinAnswers> };

const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const peso = (v: unknown, min = 1) => int(v, min, CHECKIN_MAX_PESOS);
const oneOf = (list: readonly string[], v: unknown) => typeof v === 'string' && list.includes(v);
const someOf = (list: readonly string[], v: unknown) =>
   Array.isArray(v) && v.length > 0 && new Set(v).size === v.length && v.every((x) => oneOf(list, x));
const gone = (v: unknown) => v == null;

/** Pure: each part on its own, given the rest. The same rules as save_loan_checkin on the server. */
export const CHECKIN_VALID: { [K in keyof CheckinAnswers]: (a: Partial<CheckinAnswers>) => boolean } = {
   work: (a) => oneOf(CHECKIN_WORK, a.work),
   jobstart: (a) => (a.work === 'job' || a.work === 'sell' ? oneOf(JOBSTART, a.jobstart) : gone(a.jobstart)),
   worktime: (a) =>
      a.work === 'job'
         ? oneOf(WORKTIME, a.worktime?.type) && int(a.worktime?.days, 1, 7) && int(a.worktime?.hours, 1, 24)
         : gone(a.worktime),
   side: (a) =>
      a.side?.has === 'no'
         ? a.side.from?.length === 0 && gone(a.side.amount)
         : a.side?.has === 'yes' && someOf(SIDE_FROM, a.side.from) && peso(a.side.amount),
   rent: (a) => (a.rent?.mode === 'none' ? gone(a.rent.amount) : (a.rent?.mode === 'pay' || a.rent?.mode === 'share') && peso(a.rent.amount)),
   bills: (a) => (a.bills?.none === true ? gone(a.bills.amount) : a.bills?.none === false && peso(a.bills.amount)),
   debts: (a) =>
      a.debts?.has === 'no'
         ? a.debts.who?.length === 0 && gone(a.debts.monthly) && gone(a.debts.late)
         : a.debts?.has === 'yes' && someOf(OWE, a.debts.who) && peso(a.debts.monthly) && oneOf(['yes', 'no'], a.debts.late),
   app: (a) => {
      const owesApp = a.debts?.has === 'yes' && (a.debts.who ?? []).includes('app');
      if (a.app?.used === 'no') return !owesApp && gone(a.app.total) && gone(a.app.why) && gone(a.app.gscore);
      return (
         a.app?.used === 'yes' &&
         peso(a.app.total, owesApp ? 1 : 0) &&
         oneOf(CHECKIN_APP_WHY, a.app.why) &&
         (a.app.gscore === null || int(a.app.gscore, 0, GSCORE_MAX))
      );
   },
   payback: (a) => oneOf(CHECKIN_PAYBACK, a.payback) && (a.payback !== 'side' || a.side?.has === 'yes'),
   backup: (a) => oneOf(CHECKIN_BACKUP, a.backup)
};
const KEYS = Object.keys(CHECKIN_VALID) as Array<keyof CheckinAnswers>;

/** Pure: the whole answer is complete and makes sense. */
export const validCheckin = (a: Partial<CheckinAnswers> | null | undefined): a is CheckinAnswers =>
   Boolean(a) && KEYS.every((k) => CHECKIN_VALID[k](a as Partial<CheckinAnswers>));

/**
 * Pure: what we already have, part by part (a saved answer, or the sign-up cards, whose worktime has no hours yet).
 * A part that does not read is dropped, so it is asked; nothing is guessed.
 */
export const knownCheckin = (raw: unknown): Partial<CheckinAnswers> => {
   const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
   const out: Partial<CheckinAnswers> = {};
   const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
   const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
   const num = (v: unknown) => (typeof v === 'number' ? v : null);
   if (oneOf(CHECKIN_WORK, o.work)) out.work = o.work as CheckinWork;
   if (oneOf(JOBSTART, o.jobstart)) out.jobstart = o.jobstart as string;
   const keep = <K extends keyof CheckinAnswers>(k: K, v: CheckinAnswers[K] | null) => {
      if (v != null && CHECKIN_VALID[k]({ ...out, [k]: v })) out[k] = v;
   };
   const w = obj(o.worktime);
   // Sign-up never asked hours: kept with hours 0 (= not answered), so the type and days are already picked.
   if (w && out.work === 'job' && oneOf(WORKTIME, w.type) && int(w.days, 1, 7))
      out.worktime = { type: w.type as string, days: w.days, hours: int(w.hours, 1, 24) ? w.hours : 0 };
   const s = obj(o.side);
   keep('side', s ? ({ has: s.has, from: s.has === 'yes' ? list(s.from) : [], amount: s.has === 'yes' ? num(s.amount) : null } as CheckinAnswers['side']) : null);
   const r = obj(o.rent);
   keep('rent', r ? ({ mode: r.mode, amount: r.mode === 'none' ? null : num(r.amount) } as CheckinAnswers['rent']) : null);
   const b = obj(o.bills);
   keep('bills', b ? ({ none: b.none, amount: b.none === true ? null : num(b.amount) } as CheckinAnswers['bills']) : null);
   const d = obj(o.debts);
   keep(
      'debts',
      d
         ? ({ has: d.has, who: d.has === 'yes' ? list(d.who) : [], monthly: d.has === 'yes' ? num(d.monthly) : null, late: d.has === 'yes' ? d.late : null } as CheckinAnswers['debts'])
         : null
   );
   const p = obj(o.app);
   keep('app', p ? ({ used: p.used, total: num(p.total), why: (p.why ?? null) as string | null, gscore: num(p.gscore) } as CheckinAnswers['app']) : null);
   if (oneOf(CHECKIN_PAYBACK, o.payback)) out.payback = o.payback as string;
   if (oneOf(CHECKIN_BACKUP, o.backup)) out.backup = o.backup as string;
   return out;
};

/** Signed in: what should the card show? Any failure (offline, older server) = nothing. */
export async function loanCheckinState(): Promise<CheckinState> {
   const none: CheckinState = { mode: 'none', known: {} };
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('loan_checkin_state' as never);
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      if (error || (o.mode !== 'full' && o.mode !== 'recheck')) return none;
      const known = knownCheckin(o.known);
      // "Still the same?" needs a whole saved answer to show; anything less is asked in full.
      return { mode: o.mode === 'recheck' && validCheckin(known) ? 'recheck' : 'full', known };
   } catch {
      return none;
   }
}

/** Never throws — false when it didn't save. `same`: they tapped "Still the same". */
export async function saveLoanCheckin(answers: CheckinAnswers, same: boolean): Promise<boolean> {
   if (!validCheckin(answers)) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('save_loan_checkin' as never, { p_answers: answers, p_same: same } as never);
      return !error && data === true;
   } catch {
      return false;
   }
}
