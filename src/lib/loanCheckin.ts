// "Your money now" — the questions a returning borrower answers before another loan (switch returning_card, default
// off; Emma's 13 questions, 2026-12-15). New people answer these at sign-up (src/lib/intake/cards.ts); people who
// borrowed before those cards existed were never asked. Same answer ids as sign-up, plus hours a day, past lending
// apps and GScore. Pay, payday and why they need the loan are asked elsewhere on the form.
//
// Asked in full once; after each new loan only "Still the same?" plus how they'll repay. Self-reported, for the team
// (admin scorecard): nothing here approves, rejects, grades or changes a limit.
// Server: loan_checkin_state() / save_loan_checkin() (migration 20261215205000), which checks the same shape.
import {
   backupOptions,
   type IntakeAnswers,
   isRentHome,
   type Lang,
   OPTIONS,
   paybackOptions,
   type RentHome,
   type Text
} from '@/lib/intake/cards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const CHECKIN_WORK = ['job', 'sell', 'family', 'none'] as const;
export type CheckinWork = (typeof CHECKIN_WORK)[number];
/** Why not (or no longer) that lending app: sign-up's two lists in one, the same ids. */
export const CHECKIN_APP_WHY = ['limit', 'interest', 'no', 'late', 'options', 'rather'] as const;
export const CHECKIN_PAYBACK = ['payday', 'side', 'family', 'unsure'] as const;
export const CHECKIN_BACKUP = ['wait', 'family', 'app', 'pawn', 'dunno'] as const;
/** Hours a day: the chips (4 = "4 or less", 12 = "12 or more"); the server takes any whole hour 1-24. */
export const CHECKIN_HOURS = [4, 6, 8, 10, 12] as const;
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
   /** home: why there is no rent (mode 'none' only); left out on older answers, and by a server that does not keep it. */
   rent: { mode: 'none' | 'pay' | 'share'; amount: number | null; home?: RentHome };
   /** Water and electricity. */
   bills: { none: boolean; amount: number | null };
   /** Owed now, not counting loans taken from their pay (the pay card asks those). */
   debts: { has: 'yes' | 'no'; who: string[]; monthly: number | null; late: 'yes' | 'no' | null };
   /**
    * A lending app, now or before. total = still owed (0 = paid off); gscore null = they don't know it. In what we
    * already know (`known`) a gscore that was never asked is left out (undefined), so it is asked: never read as null.
    */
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

/** They said a lending app is one of the debts they pay now: then "Ever used a lending app?" is a yes, not asked. */
export const owesApp = (a: Partial<CheckinAnswers>) => a.debts?.has === 'yes' && (a.debts.who ?? []).includes('app');

export type CheckinOpt = { id: string; label: Text };
const SIDE_PAYBACK: CheckinOpt = { id: 'side', label: { en: 'From my extra income', fil: 'Sa extra income ko' } }; // FIL: native check

/**
 * "How will you pay it back?": sign-up's list (its words follow the work: payday, sales, family money), except that
 * extra income is offered whenever they said they have some, and no work has no payday to pay from.
 */
export const checkinPaybackOptions = (a: Partial<CheckinAnswers>): CheckinOpt[] => {
   const base = paybackOptions({ work: a.work } as IntakeAnswers).filter((x) => x.id !== 'side');
   const own = a.work === 'none' ? [] : base.filter((x) => x.id === 'payday');
   const rest = base.filter((x) => x.id !== 'payday');
   return [...own, ...(a.side?.has === 'yes' ? [SIDE_PAYBACK] : []), ...rest];
};
/** "If we can't lend now, what will you do?": sign-up's list; no work has no payday or sales to wait for. */
export const checkinBackupOptions = (a: Partial<CheckinAnswers>): CheckinOpt[] =>
   backupOptions({ work: a.work } as IntakeAnswers).filter((x) => !(a.work === 'none' && x.id === 'wait'));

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
         ? Array.isArray(a.side.from) && a.side.from.length === 0 && gone(a.side.amount)
         : a.side?.has === 'yes' && someOf(SIDE_FROM, a.side.from) && peso(a.side.amount),
   rent: (a) =>
      a.rent?.mode === 'none'
         ? gone(a.rent.amount) && (gone(a.rent.home) || isRentHome(a.rent.home))
         : (a.rent?.mode === 'pay' || a.rent?.mode === 'share') && peso(a.rent.amount),
   bills: (a) => (a.bills?.none === true ? gone(a.bills.amount) : a.bills?.none === false && peso(a.bills.amount)),
   debts: (a) =>
      a.debts?.has === 'no'
         ? Array.isArray(a.debts.who) && a.debts.who.length === 0 && gone(a.debts.monthly) && gone(a.debts.late)
         : a.debts?.has === 'yes' && someOf(OWE, a.debts.who) && peso(a.debts.monthly) && oneOf(['yes', 'no'], a.debts.late),
   app: (a) => {
      if (a.app?.used === 'no') return !owesApp(a) && gone(a.app.total) && gone(a.app.why) && gone(a.app.gscore);
      return (
         a.app?.used === 'yes' &&
         peso(a.app.total, owesApp(a) ? 1 : 0) &&
         oneOf(CHECKIN_APP_WHY, a.app.why) &&
         (a.app.gscore === null || int(a.app.gscore, 0, GSCORE_MAX))
      );
   },
   payback: (a) => oneOf(ids(checkinPaybackOptions(a)), a.payback),
   backup: (a) => oneOf(ids(checkinBackupOptions(a)), a.backup)
};
const KEYS = Object.keys(CHECKIN_VALID) as Array<keyof CheckinAnswers>;

/** Pure: the whole answer is complete and makes sense. */
export const validCheckin = (a: Partial<CheckinAnswers> | null | undefined): a is CheckinAnswers =>
   Boolean(a) && KEYS.every((k) => CHECKIN_VALID[k](a as Partial<CheckinAnswers>));

/**
 * Pure: after a change on an earlier screen, drop what no longer applies, so it is asked (or left out) again:
 * time in the job and work hours when they no longer have a job, a repay or backup choice the new work does not
 * offer, and "never used a lending app" once a lending app is one of their debts.
 */
export const fitCheckin = (a: Partial<CheckinAnswers>): Partial<CheckinAnswers> => {
   const out = { ...a };
   if (out.work !== 'job' && out.work !== 'sell') out.jobstart = null;
   if (out.work !== 'job') out.worktime = null;
   if (out.payback != null && !ids(checkinPaybackOptions(out)).includes(out.payback)) delete out.payback;
   if (out.backup != null && !ids(checkinBackupOptions(out)).includes(out.backup)) delete out.backup;
   if (owesApp(out) && out.app?.used !== 'yes') out.app = { used: 'yes', total: null, why: null } as CheckinAnswers['app'];
   return out;
};

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

/**
 * A lending-app answer as far as it reads: used, what is still owed, why not there now, GScore. Parts that do not
 * read are left empty (why = null, gscore left out) so they are asked again; a used of "no" carries nothing else.
 */
const appPart = (used: unknown, total: unknown, why: unknown, gscore: { has: boolean; v: unknown }): CheckinAnswers['app'] | null => {
   if (used === 'no') return { used: 'no', total: null, why: null, gscore: null };
   if (used !== 'yes') return null;
   const out = {
      used: 'yes',
      total: int(total, 0, CHECKIN_MAX_PESOS) ? total : null,
      why: oneOf(CHECKIN_APP_WHY, why) ? (why as string) : null
   } as CheckinAnswers['app'];
   // null = they said they don't know it; a GScore never asked stays out, so it is asked.
   if (gscore.has && (gscore.v === null || int(gscore.v, 0, GSCORE_MAX))) out.gscore = gscore.v as number | null;
   return out;
};

/**
 * Pure: what we already have, part by part: their last answer here (check-in shape), else what they said at sign-up
 * (pre_screenings.intake: worktime with or without hours, jobstart, apphist {used, why, gscore}, appdebt
 * {total, why, gscore}). A part that does not read is dropped, so it is asked; nothing is guessed. Work hours or days
 * that were never asked are kept as 0 (= not answered) so the type of work is already picked.
 */
export const knownCheckin = (raw: unknown): Partial<CheckinAnswers> => {
   const o = obj(raw) ?? {};
   const out: Partial<CheckinAnswers> = {};
   if (oneOf(CHECKIN_WORK, o.work)) out.work = o.work as CheckinWork;
   if ((out.work === 'job' || out.work === 'sell') && oneOf(JOBSTART, o.jobstart)) out.jobstart = o.jobstart as string;
   const keep = <K extends keyof CheckinAnswers>(k: K, v: CheckinAnswers[K] | null) => {
      if (v != null && CHECKIN_VALID[k]({ ...out, [k]: v })) out[k] = v;
   };
   const w = obj(o.worktime);
   if (w && out.work === 'job' && oneOf(WORKTIME, w.type))
      out.worktime = {
         type: w.type as string,
         days: int(w.days, 1, 7) ? w.days : 0,
         // Only a chip's hour is pre-picked; any other hour is asked again rather than moved to a chip.
         hours: (CHECKIN_HOURS as readonly unknown[]).includes(w.hours) ? (w.hours as number) : 0
      };
   const s = obj(o.side);
   keep(
      'side',
      s
         ? ({
              has: s.has,
              from: s.has === 'yes' ? list(s.from) : [],
              amount: s.has === 'yes' ? num(s.amount) : null
           } as CheckinAnswers['side'])
         : null
   );
   const r = obj(o.rent);
   keep(
      'rent',
      r
         ? ({
              mode: r.mode,
              amount: r.mode === 'none' ? null : num(r.amount),
              ...(r.mode === 'none' && isRentHome(r.home) ? { home: r.home } : {})
           } as CheckinAnswers['rent'])
         : null
   );
   const b = obj(o.bills);
   keep('bills', b ? ({ none: b.none, amount: b.none === true ? null : num(b.amount) } as CheckinAnswers['bills']) : null);
   const d = obj(o.debts);
   keep(
      'debts',
      d
         ? ({
              has: d.has,
              who: d.has === 'yes' ? list(d.who) : [],
              monthly: d.has === 'yes' ? num(d.monthly) : null,
              late: d.has === 'yes' ? d.late : null
           } as CheckinAnswers['debts'])
         : null
   );

   const p = obj(o.app);
   const hist = obj(o.apphist);
   const debt = obj(o.appdebt);
   const gs = (x: Record<string, unknown> | null) => ({ has: Boolean(x && 'gscore' in x), v: x?.gscore });
   let app: CheckinAnswers['app'] | null = null;
   if (p) app = appPart(p.used, p.total, p.why, gs(p));
   else if (owesApp(out) && debt) app = appPart('yes', debt.total, debt.why, gs(debt));
   // apphist is asked only of people who owe no app now; what they still owe there is appdebt's, else nothing.
   else if (hist) app = appPart(hist.used, hist.used === 'yes' ? (debt ? debt.total : 0) : null, hist.why, gs(hist));
   // A "never used one" that contradicts a lending-app debt is dropped (asked again), never kept.
   if (app && !(app.used === 'no' && owesApp(out))) out.app = app;

   if (oneOf(CHECKIN_PAYBACK, o.payback)) out.payback = o.payback as string;
   if (oneOf(CHECKIN_BACKUP, o.backup)) out.backup = o.backup as string;
   return out;
};

/** The words of one option, in their language. */
export const optText = (opts: readonly CheckinOpt[], id: string | null | undefined, lang: Lang) =>
   opts.find((x) => x.id === id)?.label[lang] ?? null;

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
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'save_loan_checkin' as never,
         { p_answers: answers, p_same: same } as never
      );
      return !error && data === true;
   } catch {
      return false;
   }
}

/**
 * The dashboard card "A few questions about your money" (switch returning_card_home, migration 20261215260000): shown
 * to approved borrowers who never answered, also while a loan is open (never with one past due). `known` pre-fills
 * MoneyNowStep in full. Any failure (offline, older server) = no card.
 */
export async function homeCheckinCard(): Promise<{ show: boolean; known: Partial<CheckinAnswers> }> {
   const none = { show: false, known: {} };
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('home_checkin_card' as never);
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      if (error || o.show !== true) return none;
      return { show: true, known: knownCheckin(o.known) };
   } catch {
      return none;
   }
}
