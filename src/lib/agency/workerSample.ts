// Made-up states of the worker's "Pay from your pay" card, for /dashboard-v2-preview?agency=<name>.
// No real person, company or loan.
import type { MyAgency } from '@/lib/agency/worker';

const WORDING =
   'I agree that Northwind Support Co. takes each Moodeng repayment from my pay on pay day and sends it to Moodeng. Northwind Support Co. sees my name, the amount and the date. It never sees why I borrow, my papers or my record. If my pay is late or not enough, I still pay Moodeng myself. I can turn this off at any time.';

const base: MyAgency = {
   state: 'none',
   version: '2026-12-22',
   company: null,
   auto: false,
   paydayDays: null,
   askedOn: null,
   consent: null,
   loans: []
};
const joined: MyAgency = {
   ...base,
   state: 'confirmed',
   company: 'Northwind Support Co.',
   paydayDays: [15, 30],
   askedOn: '2026-12-20',
   consent: { agreedAt: '2026-12-20T09:12:00+08:00', wording: WORDING, withdrawnAt: null }
};
const loan = { loanId: 'sample-1', reason: null, payOn: '2027-01-15', moved: false, sent: false, amount: 16.5, dueOn: '2027-01-16' };

export const MY_AGENCY_SAMPLES: Record<string, MyAgency> = {
   none: base,
   asked: { ...joined, state: 'asked' },
   on: { ...joined, loans: [{ ...loan, state: 'listed' }] },
   empty: joined,
   moved: { ...joined, loans: [{ ...loan, state: 'listed', payOn: '2027-01-18', moved: true, dueOn: '2027-01-19' }] },
   nottaken: { ...joined, loans: [{ ...loan, state: 'not_taken', reason: 'no_pay' }] },
   self: { ...joined, loans: [{ ...loan, state: 'self', reason: 'before_payday', payOn: null }] },
   declined: { ...joined, state: 'declined' }
};

export const myAgencySample = (name: string | null): MyAgency => MY_AGENCY_SAMPLES[name ?? ''] ?? MY_AGENCY_SAMPLES.none;

/** What the staff-code step answers in a preview: any 8 characters open the sample company's words; a code that
 *  starts with USDC opens the words of a company that pays in USDC. */
const SAMPLE_CODE_CHECK = {
   ok: true as const,
   company: 'Northwind Support Co.',
   auto: false,
   wording: WORDING,
   version: '2026-12-22'
};
const USDC_CODE_CHECK = {
   ...SAMPLE_CODE_CHECK,
   auto: true,
   wording: WORDING.replace(
      'Northwind Support Co. takes each Moodeng repayment from my pay on pay day and sends it to Moodeng.',
      'each Moodeng repayment comes out of my Moodeng wallet by itself when Northwind Support Co. pays me on pay day.'
   ),
   version: '2026-12-22 usdc'
};
export const sampleCodeCheck = (code: string) => (code.startsWith('USDC') ? USDC_CODE_CHECK : SAMPLE_CODE_CHECK);
