// The worker's side of the agency flow (migrations 20261223040000_agency_flow.sql, 20261223050000 = limit + pesos): she types her company's
// staff code, reads the exact words, and agrees that each repayment comes out of her pay. Her agreement is
// saved with the time and the wording she saw. No agreement, no pay-day repayment. Then the company confirms
// she works there. Her own checks stay exactly as they are: this never skips papers or the video.
//
// Switch: telegram_bot_settings 'agency_flow' (off | test | on), off by default. While it is off for her,
// public.my_agency() answers {on:false} and nothing renders.
import { type ListCurrency, longDay, money, paydaysLabel, shortDay } from '@/lib/agency/company';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

export type MyAgencyState = 'none' | 'asked' | 'confirmed' | 'declined' | 'left' | 'withdrawn';
export type MyAgencyLoan = {
   loanId: string;
   /** listed = on the company's list | not_taken = the company could not take it | self = she pays it herself. */
   state: 'listed' | 'not_taken' | 'self';
   reason: string | null;
   /** The pay day it comes out on (the new one when the company moved it). */
   payOn: string | null;
   moved: boolean;
   sent: boolean;
   /** All she still owes on it, in dollars. */
   amount: number;
   dueOn: string | null;
   /** The money her company's list is in. */
   currency: ListCurrency;
   /** What comes out of her pay on that pay day, in `currency` (0 = nothing: the company's limit is used up).
    *  Null = the server did not say, or the peso rate is not here yet (waiting). */
   take: number | null;
   takeUsd: number | null;
   /** What her company's limit leaves for her to pay herself, in dollars. */
   rest: number;
   waiting: boolean;
};
export type MyAgency = {
   state: MyAgencyState;
   /** The version of the wording she would agree to now. */
   version: string;
   company: string | null;
   /** The company pays in USDC: the repayment comes out by itself. */
   auto: boolean;
   paydayDays: number[] | null;
   askedOn: string | null;
   consent: { agreedAt: string; wording: string; withdrawnAt: string | null } | null;
   loans: MyAgencyLoan[];
};

export const WORKER_COPY = {
   title: 'Pay from your pay',
   noneBody: 'Does your company work with Moodeng? Type its staff code.',
   enterCode: 'Enter staff code',
   codeLabel: 'Staff code',
   codeHelp: 'Ask the person who runs payroll.',
   next: 'Next',
   wrongCode: 'That code is not right. Check it and try again.',
   notNow: 'This is not open for you right now.',
   agreeTitle: 'Read this first',
   agree: 'I agree',
   waitingTitle: 'Waiting for your company',
   waitingBody: 'They confirm that you work there. Nothing changes until they do.',
   cancelAsk: 'Cancel my ask',
   onTitle: 'Repayments come out of your pay',
   noLoans: 'Your next loan comes out of your pay on pay day.',
   stillYours: 'If your pay is late or not enough, you still pay Moodeng yourself.',
   turnOff: 'Turn this off',
   turnOffTitle: 'Turn this off?',
   turnOffBody: 'You pay every loan yourself again, by its due date.',
   turnOffYes: 'Yes, turn it off',
   keep: 'Keep it on',
   declined: 'did not confirm you. You pay your loans yourself.',
   close: 'Close',
   failed: 'That did not work. Try again.'
} as const;

/** Tidy what she typed: letters and digits only, upper case, at most 8. */
export const cleanStaffCode = (typed: string): string =>
   typed
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);

/** 'NW7K4M2Q' → 'NW7K-4M2Q' while she types. */
export const showStaffCode = (code: string): string => (code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

/** One loan's line on her card. */
export const loanLine = (loan: MyAgencyLoan, company: string | null): { text: string; warn: boolean } => {
   const due = loan.dueOn ? ` by ${shortDay(loan.dueOn)}` : '';
   if (loan.state === 'listed' && loan.payOn) {
      const on = `on ${longDay(loan.payOn)}`;
      const moved = loan.moved ? ' Your company moved pay day.' : '';
      if (loan.waiting) {
         return { text: `Your repayment comes out of your pay ${on}. The peso amount shows here soon.${moved}`, warn: false };
      }
      if (loan.take === 0) {
         return { text: `Nothing comes out of your pay ${on} for this loan. Pay ${money(loan.amount)} yourself${due}.`, warn: true };
      }
      const take =
         loan.take === null
            ? money(loan.amount)
            : loan.currency === 'PHP' && loan.takeUsd !== null
              ? `${money(loan.take, 'PHP')} (${money(loan.takeUsd)})`
              : money(loan.take, loan.currency);
      const rest = loan.rest > 0 ? ` You pay the other ${money(loan.rest)} yourself${due}.` : '';
      return { text: `${take} comes out of your pay ${on}.${moved}${rest}`, warn: loan.rest > 0 };
   }
   if (loan.state === 'not_taken') {
      return {
         text: `${company ?? 'Your company'} could not take ${money(loan.amount)} from your pay. Pay it yourself${due}.`,
         warn: true
      };
   }
   return { text: `Pay ${money(loan.amount)} yourself${due}. It is not on your company's list.`, warn: true };
};

/** 'Northwind Staffing · paid on the 15th and the last day'. */
export const companyLine = (mine: MyAgency): string => {
   const days = paydaysLabel(mine.paydayDays);
   return [mine.company, days ? `paid on ${days}` : null].filter(Boolean).join(' · ');
};

// ── Reading the server's answers ─────────────────────────────────────────────────────────────────────────
const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => {
   const n = typeof v === 'string' && v.trim() ? Number(v) : v;
   return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const day = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const STATES = ['none', 'asked', 'confirmed', 'declined', 'left', 'withdrawn'] as const;

/** my_agency() → her state, or null when the switch is off for her (nothing renders). */
export const parseMyAgency = (raw: unknown): MyAgency | null => {
   const v = obj(raw);
   if (v.on !== true) return null;
   const state = STATES.find((s) => s === v.state);
   const version = str(v.version);
   if (!state || !version) return null;
   const consent = obj(v.consent);
   const [agreedAt, wording] = [str(consent.agreed_at), str(consent.wording)];
   const paydayDays = Array.isArray(v.payday_days)
      ? v.payday_days.filter((d): d is number => typeof d === 'number' && d >= 1 && d <= 31)
      : [];
   return {
      state,
      version,
      company: str(v.company),
      auto: v.auto === true,
      paydayDays: paydayDays.length ? paydayDays : null,
      askedOn: day(v.asked_on),
      consent: agreedAt && wording ? { agreedAt, wording, withdrawnAt: str(consent.withdrawn_at) } : null,
      loans: (Array.isArray(v.loans) ? v.loans : []).flatMap((item) => {
         const l = obj(item);
         const loanState = (['listed', 'not_taken', 'self'] as const).find((s) => s === l.state);
         const amount = typeof l.amount === 'number' ? l.amount : Number(l.amount);
         if (!loanState || l.loan_id == null || !Number.isFinite(amount)) return [];
         return [
            {
               loanId: String(l.loan_id),
               state: loanState,
               reason: str(l.reason),
               payOn: day(l.pay_on),
               moved: l.moved === true,
               sent: l.sent === true,
               amount,
               dueOn: day(l.due_on),
               currency: l.currency === 'PHP' ? 'PHP' : 'USD',
               take: num(l.take),
               takeUsd: num(l.take_usd),
               rest: num(l.rest) ?? 0,
               waiting: l.waiting === true
            }
         ];
      })
   };
};

export type CodeCheck = { ok: true; company: string; auto: boolean; wording: string; version: string } | { ok: false; off: boolean };
export const parseCodeCheck = (raw: unknown): CodeCheck => {
   const v = obj(raw);
   const [company, wording, version] = [str(v.company), str(v.wording), str(v.version)];
   if (v.ok === true && company && wording && version) return { ok: true, company, auto: v.auto === true, wording, version };
   return { ok: false, off: v.off === true };
};

export type JoinReply = { status: 'asked' | 'already' | 'wrong_code' | 'off' } | { status: 'changed'; wording: string; version: string };
export const parseJoinReply = (raw: unknown): JoinReply => {
   const v = obj(raw);
   const [wording, version] = [str(v.wording), str(v.version)];
   if (v.status === 'changed' && wording && version) return { status: 'changed', wording, version };
   const status = (['asked', 'already', 'wrong_code', 'off'] as const).find((s) => s === v.status);
   return { status: status ?? 'off' };
};

// ── Calls ────────────────────────────────────────────────────────────────────────────────────────────────
export const MY_AGENCY_QUERY_KEY = ['my-agency'] as const;

/** Her state, or null: switch off, signed out, a failed read, or a database without the functions yet.
 *  It never throws, so the card renders nothing and the read is not tried again. */
export const fetchMyAgency = async (): Promise<MyAgency | null> => {
   if (!isSupabaseBrowserConfigured()) return null;
   const { data, error } = await getSupabaseBrowserClient().rpc('my_agency' as never);
   return error ? null : parseMyAgency(data);
};

/** The company behind a staff code and the exact words she would agree to. Throws when the read itself failed. */
export const checkStaffCode = async (code: string): Promise<CodeCheck> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('agency_code_check' as never, { p_code: cleanStaffCode(code) } as never);
   if (error) throw new Error('agency_code_check failed');
   return parseCodeCheck(data);
};

/** "I agree": saves her agreement (the time, and the wording version she read) and asks the company. */
export const joinCompany = async (code: string, version: string): Promise<JoinReply> => {
   const { data, error } = await getSupabaseBrowserClient().rpc(
      'agency_join' as never,
      { p_code: cleanStaffCode(code), p_version: version } as never
   );
   if (error) throw new Error('agency_join failed');
   return parseJoinReply(data);
};

/** She turns it off (always works): her open loans leave the company's list and she pays them herself. Due dates stay as they are. */
export const leaveCompany = async (): Promise<boolean> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('agency_leave' as never);
   return !error && obj(data).status === 'off';
};
