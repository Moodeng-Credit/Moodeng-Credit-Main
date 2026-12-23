// The bio answers as the form keeps them, and how they are saved. Apart from the loan form, so the request board can
// save them without downloading the form.
import type { BorrowerContextState } from '@/lib/borrowerContextFit';
import { readPaydayWindow } from '@/lib/paydayDates';

export const emptyBorrowerContext: BorrowerContextState = {
   incomeSetup: '',
   paydayWindow: '',
   cashGaps: [],
   monthlyIncome: '',
   monthlyExpenses: ''
};

export type PaydayConfig = { type: string; start: number | null; end: number | null };
export const PAYDAY_WINDOW_TO_CONFIG: Record<string, PaydayConfig> = {
   '1_5': { type: 'mid-month', start: 1, end: 5 },
   '10_15': { type: 'mid-month', start: 10, end: 15 },
   '15_20': { type: 'mid-month', start: 15, end: 20 },
   '25_30': { type: 'end-of-month', start: 25, end: 30 },
   varies: { type: 'irregular', start: null, end: null }
};
export const INCOME_SETUP_TO_TYPE: Record<string, string> = {
   full_time: 'full-time',
   self_employed: 'freelance',
   irregular: 'none',
   contract: 'part-time'
};
export const mapBorrowerContextForSave = (ctx: BorrowerContextState) => {
   // The day picker ('days:20', 'days:15,31', 'varies'; src/lib/paydayDates.ts) also fills the old range columns, so
   // everything that still reads payday_type / payday_start / payday_end (Messenger booking bot, team views) keeps working.
   const exact = readPaydayWindow(ctx.paydayWindow);
   const payday: PaydayConfig | undefined = exact.exact
      ? exact.noFixed
         ? PAYDAY_WINDOW_TO_CONFIG.varies
         : {
              type: Math.max(...exact.paydays) >= 25 && exact.paydays.length === 1 ? 'end-of-month' : 'mid-month',
              start: exact.paydays[0],
              end: exact.paydays[exact.paydays.length - 1]
           }
      : PAYDAY_WINDOW_TO_CONFIG[ctx.paydayWindow];
   return {
      incomeType: INCOME_SETUP_TO_TYPE[ctx.incomeSetup] ?? ctx.incomeSetup,
      paydayType: payday?.type ?? ctx.paydayWindow,
      paydayStart: payday?.start ?? null,
      paydayEnd: payday?.end ?? null,
      ...(exact.exact ? { paydayDays: exact.paydays } : {}),
      gapReasons: ctx.cashGaps,
      monthlyIncome: ctx.monthlyIncome,
      monthlyExpenses: ctx.monthlyExpenses,
      otherIncome: ctx.otherIncome || undefined,
      profession: ctx.profession || undefined,
      incomeDescription: ctx.incomeDescription || undefined
   };
};
