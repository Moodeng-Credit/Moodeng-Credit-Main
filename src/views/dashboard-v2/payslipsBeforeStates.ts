// Dev preview and tests: the payslips row with nothing sent yet, one per variant of the "before you send" card
// (@/lib/payslipsBefore). Made-up dates, no real person. Look at them with the clock at 30 Dec 2026.
import type { Paper } from '@/lib/papersStep';
import type { BeforeVariant, PayslipsRow } from '@/lib/payslipsBefore';

const ROW = {
   id: 'papers_payslips',
   label: 'Payslips for the whole month',
   hint: 'Paid twice a month? Send both payslips. A COE with your pay also works',
   state: 'missing',
   code: null,
   days: null,
   doc: null
} as const;
const FIRST = { from: '2026-12-01', to: '2026-12-15' };
const SECOND = { from: '2026-12-16', to: '2026-12-31' };
const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };

export const BEFORE_STATES: Record<BeforeVariant, Paper & PayslipsRow> = {
   ask: ROW,
   twice: { ...ROW, paid: 'twice', want: [SECOND, FIRST] },
   have_one: { ...ROW, paid: 'twice', want: [SECOND, { ...FIRST, have: true }] },
   month: { ...ROW, paid: 'month', want: [DECEMBER] },
   week: { ...ROW, paid: 'week', want: [DECEMBER] },
   day: { ...ROW, paid: 'day', want: [DECEMBER] }
};
