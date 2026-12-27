// Made-up people for the Stuck people page's tests and its look check. No real borrower data: every name, amount and
// date here is invented. One person for each place someone can stop, and the odd cases the page must not break on.
// last_told_at is only there where the database fills it: never for a decision, a call or a form that was not opened.
import type { PathFacts, Paths, StuckFacts, StuckReach } from '@/app/admin/stuck/stuckModel';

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
      blocker: 'team_decision',
      detail: { flags: ['Free text from our AI that must never show'], asked_at: '2026-12-22T09:00:00Z', answered: true },
      reach: reach({ messenger: true, push: true, email: true }),
      last_seen_at: '2026-12-24T11:20:00Z',
      team_line: 'Waiting 2 days for your yes or no. To look at: their pay is not clear from the papers.',
      missing: 'Missing from them: payslips for the whole month (they sent a different paper). Not asked for yet: the bill.',
      chat: 'They asked us something (Dec 24, 6:20 PM), nobody answered yet.',
      risk: {
         group: 'new_pay_proven',
         label: 'New, pay proven',
         evidence: ['Payslip Dec 15, ₱9,200', 'Employer on the payslip matches what they said']
      }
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
      blocker: 'team_check_papers',
      detail: {
         request_id: 'r-bea',
         amount: 15,
         hold: 'awaiting_proof',
         sent_at: '2026-12-19T03:00:00Z',
         missing: [],
         waiting_on_us: ['Electric bill'],
         answered_at: '2026-12-20T09:30:00Z',
         asked_at: '2026-12-19T03:05:00Z',
         opened: true,
         reminded: false
      },
      reach: reach({ messenger: true, messenger_open: true, push: true, email: true }),
      last_seen_at: '2026-12-25T01:00:00Z',
      last_told_at: '2026-12-19T03:05:00Z',
      last_told_via: 'push+messenger',
      team_line: 'Request for $15 held: they sent back what we asked Dec 20, nobody has looked (5 days).',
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
      blocker: 'call_done_no_decision',
      detail: { call_at: '2026-12-24T06:30:00Z', confirmed: true },
      reach: reach({ messenger: true, email: true }),
      last_seen_at: '2026-12-24T06:58:00Z',
      team_line: 'Call done Dec 24, not approved or turned down yet.'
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
      blocker: 'ai_not_graded',
      detail: { too_long: true, tries: 1 },
      reach: reach({ push: true }),
      last_seen_at: '2026-12-25T02:01:00Z',
      team_line: 'Sent the interview 3 hours ago, our AI has not graded it: too long, our system is stuck.'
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
      blocker: 'call_not_booked',
      detail: { reminders: 2 },
      reach: reach({ messenger: true, email: true }),
      last_seen_at: '2026-12-19T12:00:00Z',
      last_told_at: '2026-12-21T02:00:00Z',
      last_told_via: 'text',
      team_line: 'Good fit since Dec 18, told to book a call, none booked. Reminded Dec 21 (text).'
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
      blocker: 'paper_missing',
      detail: {
         amount: 20,
         stopped_at: 'papers',
         form_opened_at: '2026-12-22T12:40:00Z',
         missing: ['Electric bill', 'Payslip'],
         waiting_on_us: []
      },
      reach: reach({ push: true, email: true }),
      last_seen_at: '2026-12-22T13:05:00Z',
      last_told_at: '2026-12-23T01:00:00Z',
      last_told_via: 'push',
      team_line: 'Loan form for $20 not sent: Electric bill and Payslip missing, 3 days.',
      missing: 'Missing from them: payslips for the whole month and electric bill.',
      gaps: {
         them: ['payslips for the whole month', 'electric bill'],
         items: [
            { id: 'papers_payslips', who: 'them', words: 'payslips for the whole month' },
            { id: 'papers_electric', who: 'them', words: 'electric bill' }
         ]
      }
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
      blocker: 'videos_left',
      detail: { answered: 2, total: 5, next: 'job', next_kind: 'video', part: 'questions', last_answer_at: '2026-12-22T09:41:00Z' },
      reach: reach({ email: true }),
      last_seen_at: '2026-12-22T09:41:00Z',
      team_line:
         'Interview started 3 days ago, stopped at a video (2 of 5 answered, last one Dec 22). No reminder: we have no way to reach them.'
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
      blocker: 'no_contact',
      detail: { skipped: false, tried_messenger: true },
      reach: reach(),
      last_seen_at: '2026-12-23T15:07:00Z',
      team_line: 'First questions done 38 hours ago, Messenger not connected (they started, it did not finish). We cannot reach them.'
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
      detail: { about_you: false, household: false },
      team_line: 'Signed up 40 days ago, first questions not finished. No reminder: we have no way to reach them.'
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
      blocker: 'team_question_open',
      detail: { asked_at: '2026-12-24T02:00:00Z', opened: true, reminded: false, asked_by: 'Emma', things: 1 },
      reach: reach({ messenger: true }),
      last_seen_at: '2026-12-24T01:00:00Z',
      last_told_at: '2026-12-24T02:00:00Z',
      last_told_via: 'messenger',
      team_line: 'Emma asked them for 1 thing 27 hours ago: opened, no answer.',
      missing: 'Missing from them: one month of GCash or bank history (only 12 days came). Not asked for yet: electric bill.',
      gaps: {
         them: ['one month of GCash or bank history (only 12 days came)'],
         later: ['electric bill'],
         items: [
            { id: 'papers_history', who: 'them', words: 'one month of GCash or bank history (only 12 days came)' },
            { id: 'papers_electric', who: 'later', words: 'electric bill' }
         ]
      }
   },
   // Approved, never opened the loan form.
   {
      ...blank,
      user_id: 'u-kara',
      username: 'borrower-k',
      name: 'Kara Soriano',
      joined_at: '2026-12-01T03:00:00Z',
      stage: 'form',
      since: '2026-12-16T05:00:00Z',
      whose: 'them',
      blocker: 'form_not_opened',
      reach: reach({ messenger: true, push: true, email: true }),
      last_seen_at: '2026-12-16T05:10:00Z',
      detail: { id_check: true },
      team_line: 'Approved 9 days ago, never opened the loan form.'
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
      detail: { reminders: 1 },
      team_line: 'Ready for the interview for 19 hours, never opened it. Reminded Dec 24 (messenger).'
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

const paper = (id: string, name: string, tone: string, words: string, asked = false) => ({ id, name, tone, words, asked });
const HISTORY = (tone = 'done', words = 'here') => paper('papers_history', 'one month of GCash or bank history', tone, words);
const PAYSLIPS = (tone = 'done', words = 'here') => paper('papers_payslips', 'payslips for the whole month', tone, words);
const BILL = (tone = 'done', words = 'here') => paper('papers_electric', 'electric bill', tone, words);
const EARLY = [HISTORY('theirs', 'not here yet'), PAYSLIPS('theirs', 'not here yet')];

/** The facts behind the dots of the same made-up people, except the last one: their step is not known here either. */
export const STUCK_PATHS: Paths = Object.fromEntries(
   (
      [
         { user_id: 'u-ana', papers: [HISTORY(), PAYSLIPS('ours', 'sent, nobody has looked yet')] },
         {
            user_id: 'u-bea',
            papers: [HISTORY(), PAYSLIPS(), BILL('ours', 'sent, nobody has looked yet')],
            yes: true,
            id_ok: true,
            request: true,
            had_loan: true
         },
         { user_id: 'u-carlo', papers: [HISTORY(), PAYSLIPS()], yes: true, call_at: '2026-12-24T06:30:00Z', call_outcome: 'attended' },
         { user_id: 'u-dina', interview_graded: false, papers: [HISTORY('reading', 'our AI is reading it'), PAYSLIPS()] },
         {
            user_id: 'u-elmer',
            papers: [HISTORY(), PAYSLIPS()],
            yes: true,
            update: { at: '2026-12-25T02:00:00Z', by: 'Rosa', ways: ['Messenger', 'push'] }
         },
         {
            user_id: 'u-faye',
            papers: [HISTORY(), PAYSLIPS('theirs', 'not here yet'), BILL('theirs', 'not here yet')],
            yes: true,
            call_at: '2026-12-10T06:30:00Z',
            call_outcome: 'attended',
            id_ok: true
         },
         { user_id: 'u-gino', interview_sent: false, interview_graded: false, answered: 2, total: 5, papers: EARLY },
         { user_id: 'u-hana', contact: null, interview_sent: false, interview_graded: false, papers: EARLY },
         { user_id: 'u-ivy', contact: null, interview_sent: false, interview_graded: false, papers: EARLY },
         { user_id: 'u-jun', papers: [HISTORY('theirs', 'only 12 days'), PAYSLIPS()] },
         { user_id: 'u-kara', papers: [HISTORY(), PAYSLIPS()], yes: true },
         { user_id: 'u-leo', interview_sent: false, interview_graded: false, papers: EARLY }
      ] satisfies Array<Omit<PathFacts, 'stage'>>
   ).map((f): [string, PathFacts] => {
      const row = STUCK_FIXTURES.find((s) => s.user_id === f.user_id);
      return [
         f.user_id,
         {
            stage: row?.stage ?? '',
            blocker: row?.blocker,
            whose: row?.whose,
            contact: 'messenger',
            interview_sent: true,
            interview_graded: true,
            papers_known: true,
            ...f
         }
      ];
   })
);
