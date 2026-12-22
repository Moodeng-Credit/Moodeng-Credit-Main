import { useSearchParams } from 'react-router-dom';

import type { MyPapers } from '@/lib/papersStep';
import PapersStep from '@/views/dashboard/components/PapersStep';

/**
 * Dev only: the loan form's papers step (papers_rule) in each state, no account and no calls.
 * ?state=missing|guide|half|seller|wrong|reading|fix|done|pay|account|cash|medical|deel|ask|photo|electric|electricbill|billname|billnoname, &lang=fil for Filipino.
 * The example sheet opens on the first upload tap (once per load here) or a tap on the ✓ / ✗ strip. Made-up papers, no real person.
 */
const HISTORY = {
   id: 'papers_history',
   label: 'One month of GCash or bank history',
   hint: 'The last 30 days, or last month’s full statement, with the dates showing',
   code: null,
   days: null,
   doc: null
} as const;
const PAYSLIPS = {
   id: 'papers_payslips',
   label: 'Payslips for the whole month',
   hint: 'Paid twice a month? Send both payslips. A COE with your pay also works',
   code: null,
   days: null,
   doc: null
} as const;
const BILL = {
   id: 'papers_bill',
   label: 'The bill',
   hint: 'A photo of the bill this loan will pay',
   code: null,
   days: null,
   doc: null
} as const;
const ELECTRIC = {
   id: 'papers_electric',
   label: 'Your electric bill',
   hint: 'The newest one, whole page. Another name on it is fine',
   code: null,
   days: null,
   doc: null
} as const;

const PAY_LANDS = {
   id: 'papers_pay_lands',
   label: 'Where your pay arrives',
   hint: 'The history of the account your pay goes into, showing your last payday',
   code: null,
   days: null,
   doc: null
} as const;
const MEDICAL = {
   ...BILL,
   label: 'The prescription or hospital bill',
   hint: 'A photo of what this loan will pay for',
   kind: 'medical'
} as const;

const STATES: Record<string, Extract<MyPapers, { on: true }>> = {
   // "What to send" guide: the pair card + strips, nothing sent yet (with the pay row: "Same pay. Same account.").
   guide: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'missing' },
         { ...PAYSLIPS, state: 'missing' },
         { ...PAY_LANDS, state: 'missing', cash: 'offer' }
      ]
   },
   // One half-month payslip sent: the fix line + the two-halves strip; a single receipt sent as the history.
   half: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'not_enough', code: 'wrong_paper' },
         { ...PAYSLIPS, state: 'not_enough', code: 'half_month' }
      ]
   },
   // A seller: "Proof of what you earn" (earnings screen on the pair card's left half).
   seller: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'missing' },
         {
            ...PAYSLIPS,
            label: 'Proof of what you earn',
            hint: 'Your earnings or payout screen, or your sales records for the month',
            state: 'missing'
         }
      ]
   },
   // Wrong papers: a history sent as the payslip; a history with no money coming in; the pay sent from another account.
   wrong: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'not_enough', code: 'no_money' },
         { ...PAYSLIPS, state: 'not_enough', code: 'wrong_paper' },
         { ...PAY_LANDS, state: 'not_enough', code: 'wrong_paper', cash: 'offer' }
      ]
   },
   deel: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         {
            ...PAYSLIPS,
            state: 'not_enough',
            code: 'short_earnings',
            ask: {
               doc: 'made-up',
               total: 2,
               open: [
                  { id: 'q1', q: 'Could you please send a Deel statement with 2-3 months of payments?', kind: 'file' },
                  { id: 'q2', q: 'Was the $250 payment for one client or a one-time project?', kind: 'text' }
               ]
            }
         }
      ]
   },
   ask: {
      on: true,
      park: true,
      papers: [
         {
            ...HISTORY,
            state: 'done',
            ask: { doc: 'made-up', total: 1, open: [{ id: 'q1', q: 'Can you add a paper that shows your monthly salary?', kind: 'file' }] }
         },
         { ...PAYSLIPS, state: 'done' }
      ]
   },
   photo: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         {
            ...PAYSLIPS,
            state: 'done',
            ask: {
               doc: 'made-up',
               total: 2,
               open: [
                  {
                     id: 'p2',
                     q: 'Please send a screenshot of the chat or email where you got this payslip, with the date showing.',
                     kind: 'photo'
                  }
               ]
            }
         }
      ]
   },
   electric: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...ELECTRIC, state: 'missing', none: 'offer' }
      ]
   },
   billname: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...ELECTRIC, state: 'done', whose: { key: 'bills:bill', read: true, name: 'LORNA SAMPLE CRUZ', who: null, words: null } }
      ]
   },
   billnoname: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...ELECTRIC, state: 'done', whose: { key: 'bills:bill', read: false, name: null, who: null, words: null } }
      ]
   },
   electricbill: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...BILL, state: 'missing' },
         { ...ELECTRIC, state: 'not_enough', code: 'wrong_paper', none: 'offer' }
      ]
   },
   pay: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...PAY_LANDS, state: 'missing', cash: 'offer' }
      ]
   },
   account: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...PAY_LANDS, hint: 'The history of your BPI, from 1 Dec to today', from: '2026-12-01', state: 'missing', cash: 'offer' }
      ]
   },
   cash: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...PAY_LANDS, state: 'waiting_team', cash: 'said' }
      ]
   },
   medical: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...MEDICAL, state: 'missing' }
      ]
   },
   missing: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'missing' },
         { ...PAYSLIPS, state: 'missing' },
         { ...BILL, state: 'missing' }
      ]
   },
   reading: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'reading' },
         { ...BILL, state: 'missing' }
      ]
   },
   fix: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'not_enough', code: 'short_history', days: 12 },
         { ...PAYSLIPS, state: 'not_enough', code: 'half_month' },
         { ...BILL, state: 'done' }
      ]
   },
   done: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...BILL, state: 'done' }
      ]
   }
};

export default function PapersStepPreview() {
   const [params] = useSearchParams();
   const state = STATES[params.get('state') ?? 'missing'] ?? STATES.missing;
   const language = params.get('lang') === 'fil' || params.get('l') === 'fil' ? 'fil' : 'en';
   const noop = () => undefined;
   return (
      <div className="dashboard-v2 flex min-h-screen flex-col bg-[#F3EEFB] py-6">
         <div className="mx-auto flex min-h-[760px] w-full max-w-[393px] flex-col overflow-hidden rounded-[20px] bg-white">
            <PapersStep
               language={language}
               reason={params.get('state') === 'medical' ? 'Medicine for my mother' : 'Our Meralco bill this month'}
               amount={60}
               repay={66}
               initial={state}
               onSend={noop}
               onBack={noop}
               preview
            />
         </div>
      </div>
   );
}
