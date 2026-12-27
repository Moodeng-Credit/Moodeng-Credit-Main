import type { MyNextStep, NextStepKey, NextStepStage, NextStepWhose } from '@/lib/nextStepModel';

// Made-up answers of public.my_next_step, one for every state the card has words for: the preview page
// (/next-step-preview), the home preview (?next=) and the tests. No real person, no call.

/** The moment the samples are "now": dates in them are written around it, so pictures and tests never drift. */
export const NEXT_STEP_SAMPLE_NOW = Date.parse('2026-12-25T04:00:00Z');
const ago = (hours: number) => new Date(NEXT_STEP_SAMPLE_NOW - hours * 3_600_000).toISOString();

type KnownStep = Extract<MyNextStep, { on: true }>;
const base = (stage: NextStepStage, whose: NextStepWhose, step: NextStepKey | null): KnownStep => ({
   on: true,
   stage,
   whose,
   step,
   since: null,
   items: [],
   have: [],
   callAt: null,
   amount: null,
   link: null,
   usualDays: null,
   progress: null,
   closedKind: null,
   retryAt: null,
   blocker: null
});

const PAYSLIP = { label: 'Your latest payslip', kind: null, hint: 'No payslip? A certificate of employment works too' };
const HISTORY = { label: 'Your GCash history, from Nov 25 to today', kind: null, hint: null };

export const NEXT_STEP_SAMPLES = {
   finish_signup: { ...base('signup', 'them', 'finish_signup'), link: '/continue?via=next_step', blocker: 'no_first_answers' },
   connect: { ...base('contact', 'them', 'connect'), link: '/onboarding/connect', blocker: 'no_messenger' },
   start_interview: { ...base('interview_start', 'them', 'start_interview'), link: '/screen' },
   finish_interview: { ...base('interview_open', 'them', 'finish_interview'), link: '/screen', progress: { done: 3, total: 8 } },
   finish_interview_plain: { ...base('interview_open', 'them', 'finish_interview'), link: '/screen' },
   reading: { ...base('grading', 'system', 'reading'), since: ago(2), usualDays: 1 },
   reading_no_time: { ...base('decision', 'us', 'reading'), since: ago(20) },
   reading_slow: { ...base('decision', 'us', 'reading'), since: ago(5 * 24), usualDays: 1 },
   answer_question: {
      ...base('asked', 'them', 'answer'),
      link: '/proof/sample',
      items: [{ label: 'Who pays you each month?', kind: 'question', hint: null }]
   },
   answer_things: {
      ...base('asked', 'them', 'answer'),
      link: '/proof/sample',
      items: [PAYSLIP, { label: 'Help us open your PDF', kind: 'pdf_password', hint: null }]
   },
   // Sent back by our team: only the hint says what they need.
   answer_one_more: {
      ...base('asked', 'them', 'answer'),
      link: '/proof/sample',
      items: [{ label: 'One more thing for our team', kind: null, hint: 'Please send the page with your name on it' }]
   },
   answer_many: {
      ...base('asked', 'them', 'answer'),
      link: '/proof/sample',
      items: [
         PAYSLIP,
         HISTORY,
         { label: 'Who pays you each month?', kind: 'question', hint: null },
         { label: 'How much is your rent?', kind: 'question', hint: null },
         { label: 'Help us open your PDF', kind: 'pdf_password', hint: null }
      ]
   },
   // With our team, and papers of theirs are still missing: never "nothing to do now".
   answer_papers: {
      ...base('decision', 'them', 'answer'),
      link: '/papers',
      items: [
         { label: 'Payslips for the whole month', kind: 'paper', hint: 'Paid twice a month? Send both payslips. A COE with your pay also works' },
         { label: 'The bill', kind: 'paper', hint: 'A photo of the bill this loan will pay' }
      ],
      have: [{ label: 'One month of GCash or bank history', state: 'done' }],
      blocker: 'paper_missing'
   },
   cannot_get: { ...base('asked', 'us', 'cannot_get'), since: ago(4) },
   cannot_get_request: { ...base('papers', 'us', 'cannot_get'), since: ago(4), amount: 20 },
   answer_again: {
      ...base('asked', 'them', 'answer_again'),
      link: '/proof/sample',
      items: [{ label: 'Who pays you each month?', kind: 'question', hint: null }]
   },
   answers_in: { ...base('decision', 'us', 'answers_in'), since: ago(9 * 24) },
   answer_chat: { ...base('asked', 'them', 'answer_chat'), link: 'messenger' },
   book_call: { ...base('book_call', 'them', 'book_call'), link: '/onboarding/connect' },
   call_released: { ...base('book_call', 'them', 'book_call'), link: '/onboarding/connect', blocker: 'call_slot_released' },
   rebook_call: { ...base('book_call', 'them', 'rebook_call'), link: '/onboarding/connect' },
   call_again: { ...base('call', 'them', 'call_again'), link: '/onboarding/connect', since: ago(3 * 24) },
   call_booked: { ...base('call', 'them', 'call_booked'), link: '/onboarding/connect', callAt: ago(-50) },
   call_now: { ...base('call', 'them', 'call_booked'), link: '/onboarding/connect', callAt: ago(0.1) },
   call_over: { ...base('call', 'us', 'call_over'), since: ago(3) },
   call_done: { ...base('call', 'us', 'call_done'), since: ago(20) },
   request: { ...base('form', 'them', 'request'), link: '/request-board?applyLoan=1' },
   request_ended: { ...base('form', 'them', 'request_ended'), link: '/request-board?applyLoan=1' },
   finish_request: { ...base('form', 'them', 'finish_request'), link: '/request-board?applyLoan=1', amount: 15 },
   finish_request_papers: {
      ...base('papers', 'them', 'finish_request'),
      link: '/request-board?applyLoan=1',
      amount: 15,
      items: [
         { label: 'One month of GCash or bank history', kind: 'paper', hint: null },
         { label: 'Payslips for the whole month', kind: 'paper', hint: null }
      ]
   },
   send_papers: { ...base('papers', 'them', 'send_papers'), link: '/proof/sample', amount: 20, items: [PAYSLIP, HISTORY] },
   send_papers_one: { ...base('team_check', 'them', 'send_papers'), link: '/proof/sample', amount: 20, items: [HISTORY] },
   // What is missing, and in the same list what they already sent.
   send_papers_have: {
      ...base('papers', 'them', 'send_papers'),
      link: '/proof/sample',
      amount: 20,
      items: [HISTORY],
      have: [
         { label: 'Payslips for the whole month', state: 'done' },
         { label: 'Your electric bill', state: 'checking' }
      ]
   },
   send_papers_plain: { ...base('papers', 'them', 'send_papers'), link: '/request-board?continue=1', amount: 20 },
   papers_check: { ...base('papers', 'us', 'papers_check'), since: ago(5), amount: 20 },
   papers_check_have: {
      ...base('papers', 'us', 'papers_check'),
      since: ago(5),
      amount: 20,
      have: [
         { label: 'Payslips for the whole month', state: 'done' },
         { label: 'One month of GCash or bank history', state: 'checking' }
      ]
   },
   team_check: { ...base('team_check', 'us', 'team_check'), since: ago(20), amount: 20 },
   team_check_slow: { ...base('team_check', 'us', 'team_check'), since: ago(6 * 24), amount: 20 },
   on_board: { ...base('board', 'nobody', 'on_board'), since: ago(30), amount: 20 },
   closed_applied: { ...base('closed', 'nobody', 'closed'), closedKind: 'applied' },
   closed_retry: { ...base('closed', 'nobody', 'closed'), closedKind: 'applied', retryAt: ago(-40 * 24) },
   closed_repaid: { ...base('closed', 'nobody', 'closed'), closedKind: 'repaid' },
   closed_owing: { ...base('closed', 'nobody', 'closed'), closedKind: 'owing' },
   closed_old_loan: { ...base('closed', 'nobody', 'closed'), closedKind: 'old_loan' },
   closed_old_loan_retry: { ...base('closed', 'nobody', 'closed'), closedKind: 'old_loan', retryAt: ago(-40 * 24) }
} satisfies Record<string, MyNextStep>;

export type NextStepSampleId = keyof typeof NEXT_STEP_SAMPLES;
export const NEXT_STEP_SAMPLE_IDS = Object.keys(NEXT_STEP_SAMPLES) as NextStepSampleId[];
export const isNextStepSample = (id: string | null): id is NextStepSampleId => id !== null && id in NEXT_STEP_SAMPLES;
