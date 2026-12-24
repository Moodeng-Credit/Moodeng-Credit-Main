// Made-up people for the Stuck people page's tests and its look check. No real borrower data: every name, amount and
// date here is invented. One person for each place someone can stop, and the odd cases the page must not break on.
import type { StuckFacts, StuckReach } from '@/app/admin/stuck/stuckModel';

export const STUCK_NOW = Date.parse('2026-12-25T05:00:00Z');

const reach = (ways: StuckReach = {}): StuckReach => ({
   push: false,
   messenger: false,
   messenger_open: false,
   whatsapp: false,
   viber: false,
   telegram: false,
   email: false,
   ...ways
});

const blank = {
   market: 'PH',
   blocker: null,
   detail: {},
   last_seen_at: null,
   last_told_at: null,
   last_told_via: null,
   request: null,
   risk: null
} satisfies Partial<StuckFacts>;

export const STUCK_FIXTURES: StuckFacts[] = [
   // Graded by the AI two days ago, nobody on the team has said yes or no.
   {
      ...blank,
      user_id: 'u-ana',
      username: 'borrower-a',
      name: 'Ana Reyes',
      joined_at: '2026-12-21T02:10:00Z',
      stage: 'decision',
      since: '2026-12-23T03:00:00Z',
      whose: 'us',
      blocker: 'no_decision',
      detail: { videos_done: 5, videos_total: 5, papers_sent: ['payslip', 'GCash history'] },
      reach: reach({ messenger: true, push: true, email: true }),
      last_seen_at: '2026-12-24T11:20:00Z',
      last_told_at: '2026-12-23T03:05:00Z',
      last_told_via: 'messenger',
      team_line: 'Interview graded 2 days ago. Nobody has decided yet: approve, ask or reject.',
      risk: { group: 'new_pay_proven', label: 'New, pay proven', evidence: ['Payslip Dec 15, ₱9,200', 'Employer on the payslip matches what they said'] }
   },
   // Sent a request; the electric bill is in, a person has to look at it.
   {
      ...blank,
      user_id: 'u-bea',
      username: 'borrower-b',
      name: 'Bea Cruz',
      joined_at: '2026-11-28T06:00:00Z',
      stage: 'team_check',
      since: '2026-12-20T09:30:00Z',
      whose: 'us',
      blocker: 'team_check',
      detail: { hold: 'awaiting_proof', sent_back: '2026-12-20T09:30:00Z' },
      reach: reach({ messenger: true, messenger_open: true, push: true, email: true }),
      last_seen_at: '2026-12-25T01:00:00Z',
      last_told_at: '2026-12-20T09:31:00Z',
      last_told_via: 'push',
      team_line: 'Request of $15 is held. They sent the electric bill we asked for 5 days ago and nobody has looked.',
      request: { amount: 15, hold: 'awaiting_proof' },
      risk: { group: 'repaid_once', label: 'Repaid 1 loan on time', evidence: ['$10 loan paid Dec 12, 2 days early'] }
   },
   // Had the call yesterday, no yes or no yet.
   {
      ...blank,
      user_id: 'u-carlo',
      username: 'borrower-c',
      name: 'Carlo Mendoza',
      joined_at: '2026-12-15T04:00:00Z',
      stage: 'call',
      since: '2026-12-24T07:00:00Z',
      whose: 'us',
      blocker: 'call_done',
      detail: { call_time: '2026-12-24T06:30:00Z', call_host: 'Emma' },
      reach: reach({ messenger: true, email: true }),
      last_seen_at: '2026-12-24T06:58:00Z',
      last_told_at: '2026-12-22T10:00:00Z',
      last_told_via: 'messenger',
      team_line: 'Call done yesterday with Emma. No decision yet.'
   },
   // Our own software is stuck: sent 3 hours ago, never graded.
   {
      ...blank,
      user_id: 'u-dina',
      username: 'borrower-d',
      name: 'Dina Santos',
      joined_at: '2026-12-25T01:30:00Z',
      stage: 'grading',
      since: '2026-12-25T02:00:00Z',
      whose: 'system',
      blocker: 'not_graded',
      detail: { sent_at: '2026-12-25T02:00:00Z' },
      reach: reach({ push: true }),
      last_seen_at: '2026-12-25T02:01:00Z',
      team_line: 'Interview sent 3 hours ago and the AI has not graded it. Our system is stuck.'
   },
   // Told to book a call a week ago.
   {
      ...blank,
      user_id: 'u-elmer',
      username: 'borrower-e',
      name: 'Elmer Dela Cruz',
      joined_at: '2026-12-12T08:00:00Z',
      stage: 'book_call',
      since: '2026-12-18T05:00:00Z',
      whose: 'them',
      blocker: 'no_booking',
      detail: { reminders_sent: 2 },
      reach: reach({ messenger: true, email: true }),
      last_seen_at: '2026-12-19T12:00:00Z',
      last_told_at: '2026-12-21T02:00:00Z',
      last_told_via: 'messenger',
      team_line: 'Told to book a call 7 days ago. None booked. Reminded 2 times.'
   },
   // Draft stopped at the papers step.
   {
      ...blank,
      user_id: 'u-faye',
      username: 'borrower-f',
      name: 'Faye Villanueva',
      joined_at: '2026-11-20T08:00:00Z',
      stage: 'papers',
      since: '2026-12-22T13:00:00Z',
      whose: 'them',
      blocker: 'papers_missing',
      detail: { missing_papers: ['electric bill', 'payslip'], last_step: 'Papers' },
      reach: reach({ push: true, email: true }),
      last_seen_at: '2026-12-22T13:05:00Z',
      last_told_at: '2026-12-23T01:00:00Z',
      last_told_via: 'push',
      team_line: 'Loan form stopped at the papers step 3 days ago. Missing: electric bill, payslip.',
      request: { amount: 20, hold: null }
   },
   // Started the interview, recorded two videos, never sent.
   {
      ...blank,
      user_id: 'u-gino',
      username: 'borrower-g',
      name: 'Gino Ramos',
      joined_at: '2026-12-22T09:00:00Z',
      stage: 'interview_open',
      since: '2026-12-22T09:40:00Z',
      whose: 'them',
      blocker: 'videos_missing',
      detail: { videos_done: 2, videos_total: 5, last_step: 'Job questions' },
      reach: reach({ email: true }),
      last_seen_at: '2026-12-22T09:41:00Z',
      team_line: 'Interview started 3 days ago, 2 of 5 videos recorded, not sent.'
   },
   // First questions done, Messenger never opened, nothing else to reach them with.
   {
      ...blank,
      user_id: 'u-hana',
      username: 'borrower-h',
      name: null,
      joined_at: '2026-12-23T15:00:00Z',
      stage: 'contact',
      since: '2026-12-23T15:06:00Z',
      whose: 'them',
      blocker: 'messenger_not_opened',
      detail: { reason: 'Messenger did not open', tried: 2 },
      reach: reach(),
      last_seen_at: '2026-12-23T15:07:00Z',
      team_line: 'Stopped at the contact step 2 days ago: Messenger did not open. We have no way to reach them.'
   },
   // Signed up, answered nothing.
   {
      ...blank,
      user_id: 'u-ivy',
      username: 'borrower-i',
      name: 'Ivy Navarro',
      joined_at: '2026-11-15T03:00:00Z',
      stage: 'signup',
      since: '2026-11-15T03:00:00Z',
      whose: 'them',
      blocker: 'first_questions',
      reach: reach({ email: true }),
      team_line: 'Signed up 40 days ago and answered nothing.'
   },
   // We asked a question on Messenger and wait for the answer.
   {
      ...blank,
      user_id: 'u-jun',
      username: 'borrower-j',
      name: 'Jun Bautista',
      joined_at: '2026-12-19T03:00:00Z',
      stage: 'asked',
      since: '2026-12-24T02:00:00Z',
      whose: 'them',
      blocker: 'no_answer',
      detail: { asked: 'Who pays the electric bill at home?' },
      reach: reach({ messenger: true }),
      last_seen_at: '2026-12-24T01:00:00Z',
      last_told_at: '2026-12-24T02:00:00Z',
      last_told_via: 'messenger',
      team_line: 'We asked “Who pays the electric bill at home?” yesterday. No answer yet.'
   },
   // Approved, never opened the loan form.
   {
      ...blank,
      user_id: 'u-kaye',
      username: 'borrower-k',
      name: 'Kaye Soriano',
      joined_at: '2026-12-01T03:00:00Z',
      stage: 'form',
      since: '2026-12-16T05:00:00Z',
      whose: 'them',
      blocker: 'form_not_opened',
      reach: reach({ messenger: true, push: true, email: true }),
      last_seen_at: '2026-12-16T05:10:00Z',
      last_told_at: '2026-12-16T05:00:00Z',
      last_told_via: 'messenger',
      team_line: 'Approved 9 days ago. Never opened the loan form.'
   },
   // Ready for the interview, never started it.
   {
      ...blank,
      user_id: 'u-leo',
      username: 'borrower-l',
      name: 'Leo Garcia',
      joined_at: '2026-12-24T10:00:00Z',
      stage: 'interview_start',
      since: '2026-12-24T10:12:00Z',
      whose: 'them',
      blocker: 'not_started',
      reach: reach({ messenger: true, messenger_open: true }),
      last_seen_at: '2026-12-24T10:13:00Z',
      last_told_at: '2026-12-24T10:12:00Z',
      last_told_via: 'messenger',
      team_line: 'Messenger connected yesterday. Interview never started.'
   },
   // A step and a reason this page has never heard of, and no sentence: the keys are shown, nothing breaks.
   {
      ...blank,
      user_id: 'u-mara',
      username: 'borrower-m',
      name: 'Mara Lim',
      joined_at: '2026-12-20T10:00:00Z',
      stage: 'wallet_setup',
      since: '2026-12-23T10:00:00Z',
      whose: 'them',
      blocker: 'wallet_not_made',
      reach: null,
      team_line: null
   }
];
