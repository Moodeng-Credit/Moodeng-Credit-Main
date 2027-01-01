import { useState } from 'react';

import { X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import { type MyPapers, SAW_APPS, type SawApp } from '@/lib/papersStep';
import { useBadPhone } from '@/views/dashboard-v2/badPhone';
import { HELD_STATES } from '@/views/dashboard-v2/heldMonthStates';
import { MONTH_STATES } from '@/views/dashboard-v2/monthStates';
import { sampleQuestions } from '@/views/dashboard-v2/paperQuestionStates';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';
import { BEFORE_STATES } from '@/views/dashboard-v2/payslipsBeforeStates';
import PapersStep from '@/views/dashboard/components/PapersStep';

/**
 * Dev only: the loan form's papers step (papers_rule) in each state, no account and no calls.
 * ?state=missing|two|twomix|twohalf|twostatement|twogaps|twosame|guide|half|seller|wrong|reading|waiting|fix|done|pay|account|cash|cashshot|gscore|medical|deel|ask|photo|electric|electricbill|billname|billnoname, &lang=fil for Filipino.
 * ?state=<code>-<variant>: every fix card (papersFaultStates.ts), with the clock at 30 Dec 2026.
 * ?state=payslips-before-<name> (payslipsBeforeStates.ts): which payslips to send, before the first one goes.
 * ?state=history-held-<name> (heldMonthStates.ts): one month asked, some of its days are here already. Clock at 31 Dec 2026.
 * ?state=question-<name>+<name> (paperQuestionStates.ts): what we ask about a paper that is in. &again=1: they sent it twice.
 * ?state=history-month-<1–12> (monthStates.ts): days of that month are missing. Clock at the 28th of it, 2026.
 * &as=photos|pdf: how that history was sent ("Easier: get the PDF …" shows after photos only).
 * &app=<id of SAW_APPS>: the card's history comes from that app.
 * &choice=1: with "Send something else" and "Keep my limit" behind "I can't get this".
 * &form=1: in the form's own frame, with the progress pill in its top bar.
 * The sorter reads a made-up picture from its file name: "money_history maribank 2026-12-01 2026-12-02.png", "payslip.png".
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
// Loans over $20: two months (history_two_months).
const OVER_20 = { over: 20, have: false };
const TWO_MONTHS = {
   ...HISTORY,
   label: 'Two months of GCash or bank history',
   hint: 'From 23 Oct to today, or the last two months’ full statements',
   from: '2026-10-23'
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

const BEFORE = 'payslips-before-';
const HELD = 'history-held-';
const MONTH = 'history-month-';
/** A fix card (papersFaultStates.ts) or a "which payslips" card (payslipsBeforeStates.ts), with the other pay paper already in. */
const faultState = (key: string | null, app: string | null): Extract<MyPapers, { on: true }> | null => {
   const before = key?.startsWith(BEFORE) ? BEFORE_STATES[key.slice(BEFORE.length)]?.paper : undefined;
   const held = key?.startsWith(HELD) ? HELD_STATES[key.slice(HELD.length)] : undefined;
   const month = key?.startsWith(MONTH) ? MONTH_STATES[key.slice(MONTH.length)]?.paper : undefined;
   const found = before ?? held ?? month ?? (key ? FAULT_STATES[key]?.paper : undefined);
   // &app=bpi: the same paper from another app.
   const paper = found && app && app in SAW_APPS ? { ...found, saw: { ...found.saw, provider: app as SawApp } } : found;
   if (!paper) return null;
   return {
      on: true,
      park: true,
      ...(paper.label === TWO_MONTHS.label ? { twoMonths: OVER_20 } : {}),
      papers: [paper, paper.id === 'papers_payslips' ? { ...HISTORY, state: 'done' } : { ...PAYSLIPS, state: 'done' }]
   };
};

const STATES: Record<string, Extract<MyPapers, { on: true }>> = {
   // The most the pill has to hold.
   four: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...ELECTRIC, state: 'missing' },
         { ...BILL, state: 'missing' }
      ]
   },
   // Over $20: nothing sent yet · one month sent · the same app as last time (they signed a betting limit).
   two: { on: true, park: true, twoMonths: OVER_20, papers: [{ ...TWO_MONTHS, state: 'missing' }] },
   twohalf: {
      on: true,
      park: true,
      twoMonths: OVER_20,
      papers: [
         {
            ...TWO_MONTHS,
            state: 'not_enough',
            code: 'short_history',
            days: 31,
            window: { from: '2026-10-23', to: '2026-12-23', seen: [{ from: '2026-11-23', to: '2026-12-23' }] }
         }
      ]
   },
   // Two papers, one of them a long history: the sorter takes them all at once.
   twomix: {
      on: true,
      park: true,
      twoMonths: OVER_20,
      papers: [
         { ...TWO_MONTHS, state: 'missing' },
         { ...PAYSLIPS, state: 'missing' }
      ]
   },
   // Last month's statement and nothing else; gaps in the middle.
   twostatement: {
      on: true,
      park: true,
      twoMonths: OVER_20,
      papers: [
         {
            ...TWO_MONTHS,
            state: 'missing',
            window: { from: '2026-09-30', to: '2026-11-30', seen: [{ from: '2026-11-01', to: '2026-11-30' }] }
         }
      ]
   },
   twogaps: {
      on: true,
      park: true,
      twoMonths: OVER_20,
      papers: [
         {
            ...TWO_MONTHS,
            state: 'not_enough',
            code: 'short_history',
            days: 30,
            window: {
               from: '2026-10-23',
               to: '2026-12-23',
               seen: [
                  { from: '2026-11-01', to: '2026-11-20' },
                  { from: '2026-12-14', to: '2026-12-23' }
               ]
            }
         }
      ]
   },
   twosame: {
      on: true,
      park: true,
      twoMonths: OVER_20,
      papers: [{ ...TWO_MONTHS, hint: 'From the same GCash as last time, from 23 Oct to today', state: 'missing' }]
   },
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
                     q: 'Where did you get this payslip? Please send a screenshot of that place, with the date showing: the email, the chat, or your company’s payslip page. One screenshot is enough for all your payslips.',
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
   // They said "paid in cash" but had named a bank: one screenshot of it is still asked for.
   cashshot: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         { ...PAYSLIPS, state: 'done' },
         { ...PAY_LANDS, hint: 'A screenshot of your BPI showing your pay for 30 Nov', state: 'missing' }
      ]
   },
   gscore: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'done' },
         {
            id: 'papers_gscore',
            label: 'Your GScore',
            hint: 'A screenshot of the GScore screen in your GCash app',
            code: null,
            days: null,
            doc: null,
            state: 'missing'
         }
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
   waiting: {
      on: true,
      park: true,
      papers: [
         { ...HISTORY, state: 'reading' },
         { ...PAYSLIPS, state: 'done' },
         { ...BILL, state: 'done' }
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

const ASKS = 'question-';
/** question-<name>+<name>: a payslip that is in, with those questions open (paperQuestionStates.ts). */
function asked(key: string | null, lang: 'en' | 'fil', again: boolean): Extract<MyPapers, { on: true }> | null {
   const open = key?.startsWith(ASKS) ? sampleQuestions(key.slice(ASKS.length), lang) : [];
   if (!open.length) return null;
   const ask = { doc: 'made-up', total: open.length, open, ...(again ? { again: true as const } : {}) };
   return {
      on: true,
      park: true,
      papers: [
         { ...PAYSLIPS, state: 'done', ask },
         { ...HISTORY, state: 'done' }
      ]
   };
}

export default function PapersStepPreview() {
   useBadPhone();
   const [params] = useSearchParams();
   const language = params.get('lang') === 'fil' || params.get('l') === 'fil' ? 'fil' : 'en';
   const state =
      asked(params.get('state'), language, params.get('again') === '1') ??
      faultState(params.get('state'), params.get('app')) ??
      STATES[params.get('state') ?? 'missing'] ??
      STATES.missing;
   const noop = () => undefined;
   const [pillSlot, setPillSlot] = useState<HTMLElement | null>(null);
   // &form=1: in the form's own frame (LoanRequestModal), with its top bar: there the progress pill shows.
   const form = params.get('form') === '1';
   return (
      <div className={`dashboard-v2 flex flex-col ${form ? 'fixed inset-0 justify-end bg-[#8f8a99]' : 'min-h-screen bg-[#F3EEFB] py-6'}`}>
         <div
            className={`mx-auto flex w-full flex-col overflow-hidden ${
               form
                  ? 'relative max-h-[94dvh] max-w-[440px] rounded-t-[28px] bg-[#fdfcfd]'
                  : 'min-h-[760px] max-w-[393px] rounded-[20px] bg-white'
            }`}
         >
            {form ? (
               <>
                  <div className="absolute bottom-0 left-0 top-0 z-10 w-8" data-testid="swipe-strip" />
                  <div className="absolute left-1/2 top-2 z-20 h-1 w-11 -translate-x-1/2 rounded-full bg-[#cec6d7]" />
                  <header className="flex items-center justify-between border-b border-[#e7e0ec] px-5 pb-4 pt-6">
                     <div className="flex min-w-0 flex-1 items-center pr-3">
                        <div className="relative z-[11] min-w-0 flex-1" ref={setPillSlot} />
                     </div>
                     <span className="flex size-10 shrink-0 items-center justify-center text-md-neutral-1200">
                        <X aria-hidden="true" className="h-6 w-6" strokeWidth={2} />
                     </span>
                  </header>
               </>
            ) : null}
            <PapersStep
               language={language}
               reason={params.get('state') === 'medical' ? 'Medicine for my mother' : 'Our Meralco bill this month'}
               amount={60}
               repay={66}
               initial={state}
               onSend={noop}
               onBack={noop}
               pillSlot={pillSlot}
               // &net=real: it really calls the server (block the network to see what a phone without signal shows).
               preview={params.get('net') !== 'real'}
               // &slide=1: the send control is the slide.
               sendsNow={params.get('slide') === '1'}
               // &choice=1: a good repeat borrower, who may send something else or keep the limit they have.
               previewChoice={params.get('choice') === '1' ? { usd: 60, kept: false, other: true } : undefined}
               previewSentAs={params.get('as') === 'photos' ? 'photos' : params.get('as') === 'pdf' ? 'pdf' : undefined}
            />
         </div>
      </div>
   );
}
