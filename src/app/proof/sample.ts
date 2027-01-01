import type { ProofPagePreview } from '@/app/proof/page';

import { agentItems } from '../../../supabase/functions/_shared/agentProof';

// Sample data for /proof-preview (design check only, never writes).
export const PROOF_PAGE_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Ana',
      message: 'You said you work as a nurse in Dubai. Please send your work visa and a payslip so we can approve you.',
      stage: 'open',
      ask_again: null,
      file_counts: {},
      answers: { q_abroad: { text: 'Dubai, UAE. My contract ends March 2028.' } },
      items: [
         {
            id: 'visa',
            kind: 'proof',
            label: 'Your work visa or permit abroad',
            hint: 'Photo of your visa page, work permit, OEC, or job contract'
         },
         {
            id: 'work',
            kind: 'proof',
            label: 'Proof you work at your company',
            hint: 'Company ID, latest payslip, or certificate of employment'
         },
         { id: 'q_abroad', kind: 'question', label: 'Which country do you work in, and when does your contract end?' },
         { id: 'q_company', kind: 'question', label: 'What is the name of your company?' }
      ]
   },
   picked: [{ item: 'visa', name: 'visa-page.pdf' }]
};

// Their GCash history as a PDF (/proof-preview/web-pay).
export const PROOF_PAGE_WEB_PAY_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Ana',
      message: null,
      stage: 'open',
      ask_again: null,
      file_counts: {},
      answers: {},
      items: [
         {
            id: 'web_pay_pdf',
            kind: 'proof',
            label: 'Your GCash history as a PDF, last 30 days',
            hint: 'Some payments in your GCash screenshots do not show who got the money. The PDF from GCash does. In GCash: Transactions, then Request transaction history. GCash emails it to you.'
         }
      ]
   }
};

// On its way (/proof-preview/sending).
export const PROOF_PAGE_SENDING_SAMPLE: ProofPagePreview = {
   ...PROOF_PAGE_SAMPLE,
   stage: 'sending',
   picked: ['payslip-1.jpg', 'payslip-2.jpg', 'visa-page.pdf'].map((name) => ({ item: 'work', name }))
};

// Sent, and our AI has two questions about it (/proof-preview/questions).
export const PROOF_PAGE_QUESTIONS_SAMPLE: ProofPagePreview = {
   ...PROOF_PAGE_SAMPLE,
   stage: 'submitted',
   ask: {
      doc: 'sample',
      total: 2,
      open: [
         { id: 'q1', q: 'Can you send the payslip for the first half of November too?', kind: 'file' },
         { id: 'q2', q: 'Your electric bill has the name Maria Cruz on it. Who is that, and how are you related?', kind: 'text' }
      ]
   }
};

// Sent, nothing to ask: what we got, and a quiet way to add one more (/proof-preview/sent).
export const PROOF_PAGE_SENT_SAMPLE: ProofPagePreview = {
   stage: 'submitted',
   canAdd: true,
   request: {
      ...PROOF_PAGE_SAMPLE.request!,
      stage: 'submitted',
      answers: { q_company: { text: 'Sample Trading' } },
      file_counts: { work: 1, wallet: 3 },
      items: [
         {
            id: 'work',
            kind: 'proof',
            label: 'Proof you work at your company',
            hint: 'Company ID, latest payslip, or certificate of employment'
         },
         { id: 'wallet', kind: 'proof', label: 'GCash or Maya history', hint: 'Screenshots of the last 2–3 months' },
         { id: 'q_company', kind: 'question', label: 'What is the name of your company?' }
      ]
   }
};

// Sent and read: a history of a few hours, a bill that is fine, and one paper she told us she can't get. Made up.
const MARIA_SENT = {
   first_name: 'Maria',
   message: null,
   stage: 'submitted' as const,
   ask_again: null,
   papers_rule: true,
   file_counts: { papers_history: 2, papers_bill: 3 },
   answers: { papers_pay_lands: { text: 'My pay is in cash', missing: true } },
   items: [
      {
         id: 'papers_history',
         kind: 'proof' as const,
         label: 'One month of GCash or bank history',
         hint: 'Every day of the last 30 days, all pages'
      },
      { id: 'papers_bill', kind: 'proof' as const, label: 'The prescription or hospital bill', hint: null },
      { id: 'papers_pay_lands', kind: 'proof' as const, label: 'Where your pay arrives', hint: null }
   ]
};
const sentRows = (history: 'ok' | 'more' | 'reading', over: Partial<ProofPagePreview> = {}): ProofPagePreview => ({
   stage: 'submitted',
   canAdd: true,
   request: { ...MARIA_SENT, rows: { papers_history: history, papers_bill: 'ok', papers_pay_lands: 'told' } },
   ...over
});
/** The history is not enough: /proof-preview/sent-more. With ?row=short_history-gap: signed in, so the card names the days. */
export const PROOF_PAGE_SENT_MORE_SAMPLE = sentRows('more');
/** The same on a link that takes nothing after the send (the papers rule's own): /proof-preview/sent-more-closed. */
export const PROOF_PAGE_SENT_MORE_CLOSED_SAMPLE = sentRows('more', { canAdd: false });
/** Everything is enough: /proof-preview/sent-ok. */
export const PROOF_PAGE_SENT_OK_SAMPLE = sentRows('ok');
/** The history is being read: /proof-preview/sent-reading. */
export const PROOF_PAGE_SENT_READING_SAMPLE = sentRows('reading', { reading: true });

// Betting we accepted before, new betting now (migration 20261223150000): /proof-preview/betting and /proof-preview/promise.
export const PROOF_PAGE_BETTING_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Ana',
      message: null,
      stage: 'open',
      ask_again: null,
      file_counts: {},
      answers: {},
      request_waits: true,
      items: [
         {
            id: 'bet_business',
            kind: 'proof',
            label: 'Where the money for these payments came from',
            hint: 'Some payments in your history went out to apps and sites. Show us where that money came from: receipts, or your chats with the people who sent it.'
         }
      ]
   }
};
/** Works for a betting site: the receipts behind payments we picked from the history (/proof-preview/agent). */
export const PROOF_PAGE_AGENT_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Ana',
      message: null,
      stage: 'open',
      ask_again: null,
      file_counts: {},
      answers: {},
      items: agentItems({
         paid: [
            { php: 500, who: 'Play Zone', day: '2026-11-22', at: '14:14' },
            { php: 1200, who: 'Casino Plus', day: '2026-11-25', at: '20:05' },
            { php: 350, who: 'ArionPlay', day: '2026-12-01', at: null }
         ],
         back: [{ php: 900, who: 'ArionPlay', day: '2026-11-26', at: '09:41' }]
      })!
   }
};
export const PROOF_PAGE_PROMISE_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Ana',
      message: null,
      stage: 'open',
      ask_again: null,
      file_counts: {},
      answers: {},
      request_waits: true,
      items: [{ id: 'bet_promise', kind: 'promise', label: 'Sign your promise', hint: 'Read it, then type your full name.' }],
      promise: {
         en: `I swear to Moodeng Credit that:
1. I do not gamble.
2. The payments to betting and game sites in my history were for my customers. They sent me the money for it.
3. The proof I sent is real.
4. I will not use a Moodeng loan for gambling.

If Moodeng finds out this is not true, my account will be closed for good and I can never borrow again. I must still pay back any loan I have.`,
         fil: `Nangangako ako sa Moodeng Credit na:
1. Hindi ako nagsusugal.
2. Para sa mga customer ko ang mga bayad sa betting at game sites sa history ko. Sila ang nagpadala ng pera para dito.
3. Totoo ang proof na ipinadala ko.
4. Hindi ko gagamitin sa sugal ang loan mula sa Moodeng.

Kapag nalaman ng Moodeng na hindi ito totoo, isasara ang account ko habambuhay at hindi na ako makakahiram ulit. Kailangan ko pa ring bayaran ang loan na meron ako.`
      }
   }
};

// A link made by the papers rule (a loan request waits for papers): /proof-preview/papers.
export const PROOF_PAGE_PAPERS_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Ana',
      message: null,
      stage: 'open',
      ask_again: null,
      file_counts: {},
      answers: {},
      papers_rule: true,
      on_file: ['One month of GCash or bank history'],
      items: [
         {
            id: 'papers_payslips',
            kind: 'proof',
            label: 'Payslips for the whole month',
            hint: 'Paid twice a month? Send both payslips. A COE with your pay also works'
         },
         { id: 'papers_bill', kind: 'proof', label: 'The bill', hint: 'A photo of the bill this loan will pay' }
      ]
   },
   picked: [{ item: 'papers_payslips', name: 'payslip-nov-1-15.pdf' }]
};

// The same link with everything added: the button says "Send now" (/proof-preview/papers-ready).
export const PROOF_PAGE_PAPERS_READY_SAMPLE: ProofPagePreview = {
   ...PROOF_PAGE_PAPERS_SAMPLE,
   picked: [
      { item: 'papers_payslips', name: 'payslip-nov-1-15.pdf' },
      { item: 'papers_bill', name: 'meralco-bill.jpg' }
   ],
   request: { ...PROOF_PAGE_PAPERS_SAMPLE.request!, answers: { papers_bill: { text: 'Name on it: Maria Cruz, my mother' } } }
};

/** A loan over $20: two months of history (/proof-preview/two-months). */
export const PROOF_PAGE_TWO_MONTHS_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      ...PROOF_PAGE_PAPERS_SAMPLE.request!,
      on_file: [],
      items: [
         {
            id: 'papers_history',
            kind: 'proof',
            label: 'Two months of GCash or bank history',
            hint: 'From 23 Oct to today, or the last two months’ full statements'
         }
      ]
   }
};

/** Their own link, signed in, with a request that waits and a locked PDF. */
export const PROOF_PAGE_LOCKED_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Ana',
      message: null,
      stage: 'open',
      ask_again: null,
      file_counts: {},
      answers: {},
      items: [
         {
            id: 'work',
            kind: 'proof',
            label: 'Your latest payslip',
            hint: 'No payslip? A certificate of employment or your job contract works too'
         }
      ]
   },
   info: { amount: 40, token: 'sample', items: [], locked: { doc: 'sample', files: ['Bank-Transactions_2026-12.pdf'], triesLeft: 5 } }
};

/** The same link opened from the email without signing in, after sending the payslip. */
export const PROOF_PAGE_LOCKED_SENT_SAMPLE: ProofPagePreview = {
   ...PROOF_PAGE_LOCKED_SAMPLE,
   stage: 'submitted',
   info: undefined,
   pdfLocked: true
};

/** They sent a payslip through the link and the PDF is locked: the box is right here, no sign-in. */
export const PROOF_PAGE_LINK_LOCKED_SAMPLE: ProofPagePreview = {
   ...PROOF_PAGE_LOCKED_SAMPLE,
   stage: 'submitted',
   info: undefined,
   lockedLink: { token: 'sample', files: ['Your latest payslip'], triesLeft: 10 }
};

/** Asked again after a first send: the old files are still with us, and one new thing is needed. */
export const PROOF_PAGE_ASKED_AGAIN_SAMPLE: ProofPagePreview = {
   stage: 'open',
   request: {
      first_name: 'Maria',
      message: null,
      items: [
         {
            id: 'work',
            kind: 'proof',
            label: 'Proof you work at your company',
            hint: 'Company ID, latest payslip, or certificate of employment'
         },
         { id: 'wallet', kind: 'proof', label: 'GCash or Maya history', hint: 'Screenshots of the last 2–3 months' }
      ],
      stage: 'open',
      ask_again: 'We only see Nov 1–6. Please send all pages of your November bank statement, or the PDF.',
      answers: {},
      file_counts: { work: 1, wallet: 3 }
   }
};
