// Dev preview and tests: the payslips row before its first payslip, as the server sends it (made-up dates, no real person), and the
// card each one gets (@/lib/payslipsBefore). null = no card: the row stays as it is.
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
const [OLDER, NEWER] = [
   { from: '2026-11-26', to: '2026-12-10' },
   { from: '2026-12-11', to: '2026-12-25' }
];
const [NOV, DEC] = [
   { from: '2026-11-16', to: '2026-11-30' },
   { from: '2026-12-01', to: '2026-12-15' }
];

export const BEFORE_STATES: Record<string, { card: BeforeVariant | null; paper: Paper & PayslipsRow }> = {
   ask: { card: 'ask', paper: ROW },
   twice: { card: 'twice', paper: { ...ROW, paid: 'twice' } },
   'twice-none-held': { card: 'twice', paper: { ...ROW, paid: 'twice', want: [NEWER, OLDER] } },
   'have-older': { card: 'have_one', paper: { ...ROW, paid: 'twice', want: [DEC, { ...NOV, have: true }] } },
   'have-newer': { card: 'have_one', paper: { ...ROW, paid: 'twice', want: [{ ...NEWER, have: true }, OLDER] } },
   month: { card: 'month', paper: { ...ROW, paid: 'month', want: [{ from: '2026-12-01', to: '2026-12-31' }] } },
   'month-not-sure': { card: null, paper: { ...ROW, paid: 'month' } },
   week: { card: 'week', paper: { ...ROW, paid: 'week' } },
   day: { card: 'day', paper: { ...ROW, paid: 'day' } },
   'came-another-way': {
      card: null,
      paper: { ...ROW, paid: 'twice', want: [NEWER, OLDER], received: { at: '2026-12-30T03:00:00+00:00', files: 1 } }
   },
   'with-the-team': { card: null, paper: { ...ROW, state: 'waiting_team', paid: 'twice', want: [NEWER, OLDER] } }
};
