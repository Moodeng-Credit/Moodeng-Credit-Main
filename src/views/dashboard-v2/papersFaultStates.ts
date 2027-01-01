// Dev preview and tests: one made-up paper per variant of the fix cards (@/lib/paperFaults), as "<code>-<name>". Made-up dates,
// no real person. Look at them with the clock at 30 Dec 2026: "today" in them is that day.
import type { FaultVariant } from '@/lib/paperFaults';
import type { Paper, PaperCode, PaperSaw } from '@/lib/papersStep';

const TWO_MONTHS_FROM = '2026-10-30';
const ROWS = {
   history: {
      id: 'papers_history',
      label: 'One month of GCash or bank history',
      hint: 'The last 30 days, or last month’s full statement, with the dates showing'
   },
   two: {
      id: 'papers_history',
      label: 'Two months of GCash or bank history',
      hint: 'From 30 Oct to today, or the last two months’ full statements',
      from: TWO_MONTHS_FROM
   },
   payslips: {
      id: 'papers_payslips',
      label: 'Payslips for the whole month',
      hint: 'Paid twice a month? Send both payslips. A COE with your pay also works'
   },
   earnings: {
      id: 'papers_payslips',
      label: 'Proof of what you earn',
      hint: 'Your earnings or payout screen, or your sales records for the month'
   },
   lands: {
      id: 'papers_pay_lands',
      label: 'Where your pay arrives',
      hint: 'The history of the account your pay goes into, from 30 Nov to today',
      from: '2026-11-30',
      cash: 'offer'
   },
   bill: { id: 'papers_bill', label: 'The bill', hint: 'A photo of the bill this loan will pay' },
   medical: {
      id: 'papers_bill',
      label: 'The prescription or hospital bill',
      hint: 'A photo of what this loan will pay for',
      kind: 'medical'
   },
   electric: { id: 'papers_electric', label: 'Your electric bill', hint: 'The newest one, whole page', none: 'offer' },
   gscore: { id: 'papers_gscore', label: 'Your GScore', hint: 'A screenshot of the GScore screen in your GCash app' }
} as const satisfies Record<string, Partial<Paper>>;

export type FaultState = { code: PaperCode; variant: FaultVariant; paper: Paper };
const one = (
   row: keyof typeof ROWS,
   code: PaperCode,
   variant: FaultVariant,
   saw?: PaperSaw,
   extra: Partial<Pick<Paper, 'days' | 'window' | 'from' | 'cash' | 'want'>> = {}
): FaultState => ({
   code,
   variant,
   paper: {
      ...ROWS[row],
      state: 'not_enough',
      code,
      days: null,
      doc: code === 'locked_pdf' ? 'made-up' : null,
      ...extra,
      ...(saw ? { saw } : {})
   }
});

const gcash = { provider: 'gcash' } as const;
const DEC = { first: { from: '2026-12-01', to: '2026-12-15' }, week: { from: '2026-12-01', to: '2026-12-07' } };

export const FAULT_STATES: Record<string, FaultState> = {
   'short_history-dates': one(
      'history',
      'short_history',
      'dates',
      { ...gcash, from: '2026-12-03', to: '2026-12-14', adds_up: true },
      { days: 12 }
   ),
   'short_history-dates-in-one-go': one(
      'history',
      'short_history',
      'dates',
      { ...gcash, from: '2026-12-03', to: '2026-12-14' },
      { days: 12 }
   ),
   'short_history-gap': one('two', 'short_history', 'gap', gcash, {
      days: 53,
      window: {
         from: TWO_MONTHS_FROM,
         to: '2026-12-30',
         seen: [
            { from: TWO_MONTHS_FROM, to: '2026-12-10' },
            { from: '2026-12-20', to: '2026-12-30' }
         ]
      }
   }),
   'short_history-so_far': one('two', 'short_history', 'so_far', gcash, { days: 34 }),
   'short_history-one_screen': one('history', 'short_history', 'one_screen', { ...gcash, shape: 'one_screen' }, { days: 3 }),
   'short_history-no_dates': one('two', 'short_history', 'no_dates', gcash),
   'short_history-plain': one('history', 'short_history', 'plain', undefined, { days: 12 }),

   // The rows as the server gives them for four of the made-up test papers (20261231150000).
   'short_history-accounts': one(
      'history',
      'short_history',
      'accounts',
      {
         as: 'pdf',
         accounts: 2,
         account_days: [
            { last4: '4417', from: '2026-11-01', to: '2026-11-15', days: 15 },
            { last4: '6620', from: '2026-11-16', to: '2026-11-30', days: 15 }
         ]
      },
      { days: 15, window: { from: '2026-11-01', to: '2026-11-30', seen: [{ from: '2026-11-01', to: '2026-11-15' }], as: 'pdf' } }
   ),
   'short_history-middle': one(
      'history',
      'short_history',
      'middle',
      { ...gcash, as: 'photos', top: 'not_shown', from: '2026-12-02', to: '2026-12-25', adds_up: true },
      {
         days: 24,
         window: { from: '2026-12-02', to: '2026-12-31', seen: [{ from: '2026-12-02', to: '2026-12-25' }], app: 'gcash', as: 'photos' }
      }
   ),
   'short_history-pages': one(
      'history',
      'short_history',
      'pages',
      { as: 'pdf', cut: 'pages', from: '2026-11-01', to: '2026-11-14', adds_up: true },
      { days: 14, window: { from: '2026-11-01', to: '2026-11-30', seen: [{ from: '2026-11-01', to: '2026-11-14' }], as: 'pdf' } }
   ),

   'old_history-ends': one('history', 'old_history', 'ends', { from: '2026-09-14', to: '2026-10-12' }),
   'old_history-quiet': one('history', 'old_history', 'quiet', {
      from: '2026-09-14',
      to: '2026-10-12',
      quiet_since: '2026-10-12'
   }),
   'old_history-payslip': one('payslips', 'old_history', 'ends', { to: '2026-09-15' }),
   'old_history-earnings': one('earnings', 'old_history', 'ends', { to: '2026-09-30' }),
   'old_history-lands': one('lands', 'old_history', 'ends', { to: '2026-11-28' }),
   'old_history-plain': one('history', 'old_history', 'plain'),
   'old_history-lands-plain': one('lands', 'old_history', 'plain'),

   'half_month-first_half': one('payslips', 'half_month', 'first_half', { slips: [DEC.first] }),
   'half_month-second_half': one('payslips', 'half_month', 'second_half', { slips: [{ from: '2026-11-16', to: '2026-11-30' }] }),
   'half_month-weekly': one('payslips', 'half_month', 'weekly', { slips: [DEC.week] }),
   'half_month-same': one('payslips', 'half_month', 'same', { slips: [DEC.first], same: true }),
   // The rows as the server gives them for the second set of made-up test papers (20261231160000).
   'half_month-employers': one(
      'payslips',
      'half_month',
      'employers',
      {
         slips: [
            { from: '2026-11-01', to: '2026-11-15' },
            { from: '2026-11-16', to: '2026-11-30' }
         ],
         employers: 2,
         employer_slips: [
            { from: '2026-11-16', to: '2026-11-30', n: 1 },
            { from: '2026-11-01', to: '2026-11-15', n: 1 }
         ]
      },
      {
         want: [
            { from: '2026-11-16', to: '2026-11-30', have: true },
            { from: '2026-11-01', to: '2026-11-15' }
         ]
      }
   ),
   'half_month-plain': one('payslips', 'half_month', 'plain'),

   'wrong_paper-payslip': one('history', 'wrong_paper', 'payslip', { kind: 'payslip' }),
   'wrong_paper-receipt': one('history', 'wrong_paper', 'receipt', { kind: 'receipt' }),
   'wrong_paper-home_screen': one('history', 'wrong_paper', 'home_screen', { kind: 'home_screen' }),
   'wrong_paper-id_card': one('payslips', 'wrong_paper', 'id_card', { kind: 'id_card' }),
   'wrong_paper-credit_card': one('payslips', 'wrong_paper', 'credit_card', { kind: 'credit_card' }),
   'wrong_paper-loan_schedule': one('history', 'wrong_paper', 'loan_schedule', { kind: 'loan_schedule' }),
   'wrong_paper-photo': one('payslips', 'wrong_paper', 'photo', { kind: 'photo' }),
   'wrong_paper-photo-history': one('history', 'wrong_paper', 'photo', { kind: 'photo' }),
   'wrong_paper-chat': one('history', 'wrong_paper', 'chat', { kind: 'chat' }),
   'wrong_paper-history': one('payslips', 'wrong_paper', 'history', { kind: 'history', ...gcash }),
   'wrong_paper-other_name': one('payslips', 'wrong_paper', 'other_name', { other_name: true }),
   'wrong_paper-plain': one('history', 'wrong_paper', 'plain'),
   'wrong_paper-not-payslip': one('payslips', 'wrong_paper', 'plain', { kind: 'other' }),
   'wrong_paper-earnings': one('earnings', 'wrong_paper', 'plain'),
   'wrong_paper-lands': one('lands', 'wrong_paper', 'plain'),
   'wrong_paper-bill': one('bill', 'wrong_paper', 'plain'),
   'wrong_paper-medical': one('medical', 'wrong_paper', 'plain'),
   'wrong_paper-electric': one('electric', 'wrong_paper', 'plain'),
   'wrong_paper-gscore': one('gscore', 'wrong_paper', 'plain'),

   'cut_off-top': one('history', 'cut_off', 'top', { cut: 'top' }),
   'cut_off-corners': one('payslips', 'cut_off', 'corners', { cut: 'corners' }),
   'cut_off-pages': one('history', 'cut_off', 'pages', { pages: { missing: [2], of: 3 } }),
   'cut_off-plain': one('history', 'cut_off', 'plain'),

   'unreadable-blur': one('payslips', 'unreadable', 'blur', { why: 'blur' }),
   'unreadable-covered': one('payslips', 'unreadable', 'covered', { why: 'covered' }),
   'unreadable-low_res': one('history', 'unreadable', 'low_res', { why: 'low_res' }),
   'unreadable-dark': one('payslips', 'unreadable', 'dark', { why: 'dark' }),
   'unreadable-glare': one('history', 'unreadable', 'glare', { why: 'glare' }),
   'unreadable-small': one('payslips', 'unreadable', 'small', { why: 'small' }),
   'unreadable-file': one('history', 'unreadable', 'file', { why: 'file' }),
   'unreadable-plain': one('history', 'unreadable', 'plain'),

   'locked_pdf-gcash': one('history', 'locked_pdf', 'gcash', gcash),
   'locked_pdf-bank': one('history', 'locked_pdf', 'bank', { provider: 'bpi' }),
   'locked_pdf-tried': one('history', 'locked_pdf', 'tried', { ...gcash, tries: 1 }),
   'locked_pdf-give_up': one('history', 'locked_pdf', 'give_up', { ...gcash, tries: 2 }),
   'locked_pdf-many': one('payslips', 'locked_pdf', 'many', { files: 3 }),
   'locked_pdf-plain': one('history', 'locked_pdf', 'plain'),

   'no_money-out_only': one('history', 'no_money', 'out_only', { flow: 'out_only' }),
   'no_money-small_in': one('history', 'no_money', 'small_in', { flow: 'small' }),
   'no_money-empty': one('history', 'no_money', 'empty', { flow: 'empty' }),
   'no_money-summary': one('history', 'no_money', 'summary', { why: 'no_rows' }),
   'no_money-cash': one('lands', 'no_money', 'cash'),
   'no_money-plain': one('history', 'no_money', 'plain'),

   'garbled_print-file': one('payslips', 'garbled_print', 'file', { is_file: true }),
   'garbled_print-plain': one('payslips', 'garbled_print', 'plain'),

   'short_earnings-months': one('earnings', 'short_earnings', 'months', { from: '2026-12-01', to: '2026-12-30' }),
   'short_earnings-one_day': one('earnings', 'short_earnings', 'one_day', { shape: 'one_day' }),
   'short_earnings-orders': one('earnings', 'short_earnings', 'orders', { kind: 'orders' }),
   'short_earnings-plain': one('earnings', 'short_earnings', 'plain')
};
