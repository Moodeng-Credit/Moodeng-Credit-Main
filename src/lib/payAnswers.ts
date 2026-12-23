// "Your pay" — one card (three short screens) asked once over the loan request form (switch pay_card, default off;
// Jimmy 2026-12-14): gross pay and what lands, loans taken from pay, and the other money that leaves each month
// (cash advance, paluwagan, money sent to family). Self-reported, pesos a month. Team only on the way out (admin
// scorecard); nothing here approves, rejects, grades or changes a limit.
//
// Not asked here because sign-up already asks: lending apps, 5-6, bank loans, money owed to family or a store (the
// debts card, src/lib/intake/cards.ts), and whether a payslip's loan line is still running (src/lib/intake/followups.ts).
// Server: pay_card_state() / save_pay_answers() (migration 20261214190000). The server checks the same shape.
import { inPesos, otherCurrency, typedOk } from '@/lib/payCurrency';
import { MAX_PESOS } from '@/lib/pesos';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { typedMoney } from '../../supabase/functions/_shared/foreignPay';

export const PAY_LOANS = ['sss', 'pagibig', 'company', 'coop'] as const;
export type PayLoan = (typeof PAY_LOANS)[number];
export const MONTHS_LEFT = ['lt4', '4to12', 'gt12', 'unsure'] as const;
export type MonthsLeft = (typeof MONTHS_LEFT)[number];

/** Pesos a month, whole numbers. 0 = none. */
export type PayAnswers = {
   gross: number;
   /** What lands in their account or hand: never above gross. */
   net: number;
   /** Loans taken from their pay before it reaches them; empty = none. */
   loans: PayLoan[];
   /** What those loans take a month, all together; 0 when there are none. */
   loan_month: number;
   months_left: MonthsLeft | null;
   /** A cash advance from the employer this month. */
   advance: number;
   paluwagan: number;
   /** Money sent to family elsewhere (the province, abroad). */
   remit: number;
   /** Asked in another currency (payCurrency.ts): JPY = `typed` is what they typed; PHP = they chose pesos. Missing = never offered. */
   currency?: string;
   /** The same six amounts as they typed them, in `currency`; the ones above are always pesos. */
   typed?: PayAmounts;
};

const AMOUNTS = ['gross', 'net', 'loan_month', 'advance', 'paluwagan', 'remit'] as const;
export type PayAmounts = Record<(typeof AMOUNTS)[number], number>;

export { MAX_PESOS };
const pesos = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_PESOS;

/** Pure: the whole answer makes sense (the same checks as save_pay_answers on the server). */
export const validPayAnswers = (a: Partial<PayAnswers> | null | undefined): a is PayAnswers => {
   if (!a || !pesos(a.gross) || !pesos(a.net) || a.gross <= 0 || a.net <= 0 || a.net > a.gross) return false;
   if (!Array.isArray(a.loans) || new Set(a.loans).size !== a.loans.length) return false;
   if (!a.loans.every((l) => (PAY_LOANS as readonly string[]).includes(l))) return false;
   if (!pesos(a.loan_month) || !pesos(a.advance) || !pesos(a.paluwagan) || !pesos(a.remit)) return false;
   if (a.currency == null || a.currency === 'PHP') {
      if (a.typed != null) return false;
   } else if (!a.typed || !AMOUNTS.every((k) => a.typed?.[k] === 0 || typedOk(a.currency, a.typed?.[k]))) return false;
   if (a.loans.length === 0) return a.loan_month === 0 && a.months_left == null;
   return (
      a.loan_month > 0 && a.loan_month <= a.gross && a.months_left != null && (MONTHS_LEFT as readonly string[]).includes(a.months_left)
   );
};

/** Pure: a saved answer as the team's pages read it; null when it is missing or not one. */
export const payAnswersFrom = (v: unknown): PayAnswers | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<PayAnswers>) : null;
   return validPayAnswers(o) ? o : null;
};

/** Pure: what they typed in another currency, as the answer we save: every amount in pesos, their own words beside it. */
export const answersIn = (typed: PayAnswers, currency: string | null): PayAnswers => {
   if (!currency) return typed;
   const each = (to: (n: number) => number) => Object.fromEntries(AMOUNTS.map((k) => [k, to(typed[k])])) as PayAmounts;
   return { ...typed, ...each((n) => inPesos(n, currency)), currency, typed: each((n) => n) };
};

/** One amount for the team: "₱40,000", or "JPY 260,000 (about ₱89,818)" when they typed it in another currency. Pure. */
export const paySaid = (a: PayAnswers, key: keyof PayAmounts): string =>
   typedMoney({ amount: a[key], typed: a.typed?.[key], currency: a.currency });

export type PayCardState = { show: boolean; /** Offer this currency instead of pesos: the country they are in. */ currency: string | null };

/** Signed in: should the card show? Any failure (offline, older server) = no. */
export async function payCardState(): Promise<PayCardState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('pay_card_state' as never);
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      return error ? { show: false, currency: null } : { show: o.show === true, currency: otherCurrency(o.currency) };
   } catch {
      return { show: false, currency: null };
   }
}

/** Never throws — false when it didn't save. */
export async function savePayAnswers(answers: PayAnswers): Promise<boolean> {
   if (!validPayAnswers(answers)) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('save_pay_answers' as never, { p_answers: answers } as never);
      return !error && data === true;
   } catch {
      return false;
   }
}
