// The three boxes at the top of a person: job, income and identity, proven or not, and why. Every person, employer and
// amount is invented.
import { describe, expect, it } from 'vitest';

import { type ProofItem, proofItems, type ProofReads } from '@/app/admin/proof/proofModel';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import type { Dossier } from '@/app/admin/user/userDossierModel';

const NOW = Date.parse('2026-12-22T05:00:00Z');
const NAME = 'Maria Santos Reyes';

const kyc = (over = {}) => ({
   session_status: 'Approved',
   session_created_at: '2026-10-02T04:00:00Z',
   full_name: NAME,
   date_of_birth: '1995-03-01',
   gender: 'F',
   document_type: 'Driver License',
   warnings: null,
   ...over
});
type Over = { user?: Record<string, unknown> } & Partial<Record<keyof Dossier, unknown>>;
const person = ({ user, ...over }: Over = {}): Dossier =>
   ({
      user: {
         id: 'u1',
         username: 'maria.sample',
         display_name: 'Maria',
         market: 'ph',
         is_didit: 'ACTIVE',
         is_world_id: false,
         profession: 'Cashier',
         monthly_income: null,
         messenger_verified_at: '2026-10-01T00:00:00Z',
         facebook_name: 'Maria S',
         created_at: '2026-09-01T00:00:00Z',
         about_gender: null,
         about_age: null,
         about_kids: null,
         loan_checkin: null,
         screening_papers: null,
         ...user
      },
      loans: [],
      access_requests: [],
      kyc: [kyc()],
      kyc_declines: [],
      face_checks: [],
      call_screenings: [],
      call_transcripts: [],
      call_events: [],
      no_shows: [],
      bot_answers: [],
      prescreens: [],
      income_docs: [],
      risk_scores: [],
      risk_alerts: [],
      linked_alert: null,
      ...over
   }) as unknown as Dossier;

const evidence = (over: Partial<EvidenceLoad> = {}): EvidenceLoad => ({
   rows: [],
   scans: [],
   prescreen: null,
   statements: [],
   proofRequests: [],
   loadedAt: NOW,
   ...over
});
type Docs = NonNullable<ProofReads['docs']>;
const doc = (over: Record<string, unknown>) =>
   ({
      id: 'd1',
      created_at: '2026-12-18T03:00:00Z',
      score: null,
      risk: 'green',
      flags: [],
      verdict: null,
      decision: null,
      doc_type: 'payslip',
      metrics: null,
      extracted: null,
      files: [],
      questions: [],
      answers: null,
      ...over
   }) as unknown as Docs[number];
const payslip = (over: Record<string, unknown> = {}, read: Record<string, unknown> = {}) =>
   doc({
      metrics: { net_pay: 14000, gross_pay: 16000 },
      extracted: {
         doc_type: 'payslip',
         readable: true,
         currency: 'PHP',
         holder_name: NAME,
         period_start: '2026-11-01',
         period_end: '2026-11-30',
         payslip: { employer: 'Sample Foods', gross_pay: 16000, net_pay: 14000, total_deductions: 2000 },
         ...read
      },
      ...over
   });
const STAMP = { code: 'ai_label', severity: 'red', detail: 'slip.jpg is labelled as AI-made (Content Credentials).' };
const SUM_OFF = { code: 'payslip_math', severity: 'red', detail: 'Gross 100 − deductions 10 = 90, but net pay says 80.' };
const history = (amount: number, description = 'PAYROLL SAMPLE FOODS') =>
   doc({
      id: 'd2',
      doc_type: 'gcash_history',
      metrics: { days: 31 },
      extracted: {
         doc_type: 'gcash_history',
         readable: true,
         currency: 'PHP',
         holder_name: NAME,
         period_start: '2026-11-15',
         period_end: '2026-12-16',
         transactions: [{ date: '2026-11-30', amount, description }]
      }
   });
const certificate = (over: Record<string, unknown> = {}) => ({
   page: 1,
   kind: 'coe',
   agreed: true,
   name_matches: true,
   employer: 'Sample Clinic',
   amount: 18000,
   currency: 'PHP',
   per: 'month',
   basis: 'gross',
   issued_on: '2026-11-20',
   effective_on: null,
   warnings: [],
   ...over
});
const papers = { history: true, history_days: 31, pay_paper: true, pay_month_rule: true, income_kind: 'payslip', bill: true };

type Setup = { d?: Dossier; docs?: Docs | null; ev?: EvidenceLoad | null; certificates?: ProofReads['certificates'] };
const boxes = ({ d = person(), docs = [], ev = evidence(), certificates = [] }: Setup = {}) => {
   const [job, income, identity] = proofItems(d, { evidence: ev, docs, certificates }, NOW);
   return { job, income, identity };
};
const facts = (b: ProofItem) => b.parts.map((p) => `${p.state}: ${p.title}: ${p.fact}`).join('\n');

describe('job', () => {
   it('is proven by a recent payslip in their name that names the employer', () => {
      const { job } = boxes({ docs: [payslip()] });
      expect(job).toMatchObject({ state: 'proven', word: 'Proven', big: 'Cashier', small: 'Sample Foods' });
      expect(facts(job)).toContain('yes: Payslip in their name: Sample Foods, Nov 30, 2026');
      // A payslip shows where they work, not that the title they gave is right.
      expect(job.todo).toMatch(/Check that the job they told us fits it/);
   });

   it('is not proven by what they said alone, and says what would prove it', () => {
      const { job } = boxes();
      expect(job).toMatchObject({ state: 'no', word: 'Not proven yet', line: 'Only what they told us' });
      expect(facts(job)).toContain('no: A paper from their work: No payslip or work certificate on file');
      expect(job.todo).toMatch(/payslip from the last 4 months, or a work certificate/);
   });

   it.each([
      ['another person’s name', payslip({}, { holder_name: 'Dante Villamor Cruz' }), 'ask', /another person’s name/],
      ['a photo with an AI stamp', payslip({ risk: 'red', flags: [STAMP] }), 'look', /AI changed this photo, maybe an enhancer app/i],
      ['a payslip whose sum is off', payslip({ risk: 'red', flags: [SUM_OFF] }), 'part', /sum does not add up/],
      ['no name on it', payslip({}, { holder_name: null }), 'part', /no name on it/],
      ['an old one', payslip({}, { period_start: '2026-05-01', period_end: '2026-05-31' }), 'part', /too old/],
      ['no date on it', payslip({}, { period_start: null, period_end: null }), 'part', /could not read its date/],
      [
         'no employer on it',
         payslip({}, { payslip: { employer: 'N/A', gross_pay: 16000, net_pay: 14000 } }),
         'part',
         /does not name the employer/
      ]
   ])('is not proven by %s', (_, paper, state, why) => {
      const { job } = boxes({ docs: [paper] });
      expect(job.state).toBe(state);
      expect(job.line).toMatch(why);
   });

   it('counts a paper a person on the team approved', () => {
      expect(boxes({ docs: [payslip({ risk: 'red', flags: [STAMP], decision: 'approved' })] }).job.state).toBe('proven');
   });

   it.each(['declined', null])('ignores a paper we turned down or sent back (%s)', (decision) => {
      const { job } = boxes({ docs: [payslip({ decision, verdict: decision ? null : 'resend' })] });
      expect(job.state).toBe('no');
   });

   it('reads a work certificate, wherever it came in', () => {
      const sent = doc({ doc_type: 'other', metrics: { pay_papers: [certificate()] }, extracted: { fields: [] } });
      expect(boxes({ docs: [sent] }).job).toMatchObject({ state: 'proven', small: 'Sample Clinic' });
      const signUp = boxes({ certificates: [{ sentAt: '2026-11-25T00:00:00Z', read: certificate() }] }).job;
      expect(signUp).toMatchObject({ state: 'proven', small: 'Sample Clinic' });
      expect(facts(signUp)).toContain('yes: Certificate of employment in their name: Sample Clinic, Nov 20, 2026');
   });

   it('does not take a certificate for a job that ended', () => {
      const fields = [{ key: 'remarks', label: 'Remarks', value: 'Resigned', source_text: 'Resigned' }];
      const { job } = boxes({ docs: [doc({ doc_type: 'other', metrics: { pay_papers: [certificate()] }, extracted: { fields } })] });
      expect(job.state).toBe('ask');
      expect(job.line).toMatch(/the job has ended/);
   });

   it('never says "nothing on file" for a certificate nobody has read', () => {
      const { job } = boxes({ certificates: [{ sentAt: '2026-11-25T00:00:00Z', read: null }] });
      expect(job.state).toBe('part');
      expect(facts(job)).not.toContain('No payslip or work certificate on file');
      expect(job.line).toBe('Work certificate: our reader is not sure of it. A person must look');
   });

   it('says it did not load, not "not proven", when the certificates could not be read', () => {
      expect(boxes({ certificates: null }).job.state).toBe('failed');
      expect(boxes({ certificates: null, docs: [payslip()] }).job.state).toBe('proven');
   });
});

describe('income', () => {
   it('needs a paper that says it AND the money arriving', () => {
      const { income } = boxes({ d: person({ user: { screening_papers: papers } }), docs: [payslip(), history(14000)] });
      expect(income).toMatchObject({ state: 'proven', line: 'A paper says it, and the money arrives' });
      expect(income.big).toBe('₱14,000');
      expect(facts(income)).toMatch(/yes: The money arrives: .*Same amount as the payslip/);
   });

   it('is only partly proven by a payslip alone', () => {
      const { income } = boxes({ d: person({ user: { screening_papers: { ...papers, history: false } } }), docs: [payslip()] });
      expect(income.state).toBe('part');
      expect(income.todo).toBe('A GCash or bank history where that pay arrives.');
   });

   it('is a question, not a red mark, when the pay is not in the history on payday', () => {
      const landing = { status: 'not_landed' };
      const { income } = boxes({
         d: person({ user: { screening_papers: { ...papers, landing } } }),
         docs: [payslip(), history(900, 'Cash in')]
      });
      expect(income).toMatchObject({ state: 'ask', word: 'Ask about it' });
   });

   it('puts what they typed next to the month on their payslip', () => {
      const typed = (net: number) => {
         const pay_answers = { gross: 20000, net, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 };
         const d = person({ user: { screening_papers: papers, pay_answers } as never });
         return boxes({ d, docs: [payslip(), history(14000)] }).income;
      };
      expect(typed(3000)).toMatchObject({ state: 'ask', line: 'They typed ₱3,000 a month, the payslip shows ₱14,000' });
      expect(facts(typed(3000))).toContain('They told us: ₱3,000 a month received');
      expect(typed(13500).state).toBe('proven');
   });

   it('a paper with an AI stamp proves no pay, also when the money arrives', () => {
      const stamped = payslip({ risk: 'red', flags: [STAMP], files: [{ name: 'slip.jpg', path: 'u1/slip.jpg' }] });
      const { income } = boxes({ d: person({ user: { screening_papers: papers } }), docs: [stamped, history(14000)] });
      expect(income).toMatchObject({ state: 'look', word: 'Check the paper', line: 'AI changed this photo, maybe an enhancer app' });
      expect(income.parts[0].worry?.stamped).toEqual([{ name: 'slip.jpg', path: 'u1/slip.jpg' }]);
   });

   it('never counts a payslip in another name', () => {
      const { income } = boxes({
         d: person({ user: { screening_papers: papers } }),
         docs: [payslip({}, { holder_name: 'Dante Villamor Cruz' })]
      });
      expect(income.state).toBe('ask');
      expect(facts(income)).toMatch(/ask: A paper says it: .*another person’s name/);
   });

   it('says when a person must look, and when the check did not load', () => {
      const waiting = { ...papers, pay_paper: false, papers_states: { payslips: 'waiting_team' } };
      expect(boxes({ d: person({ user: { screening_papers: waiting } }) }).income).toMatchObject({ state: 'part', word: 'Waiting for us' });
      expect(boxes().income).toMatchObject({ state: 'failed', word: 'Not checked' });
   });

   it('with nothing on file is not proven, and names both papers', () => {
      const none = { history: false, pay_paper: false, income_kind: null, bill: false };
      const { income } = boxes({ d: person({ user: { screening_papers: none } }) });
      expect(income).toMatchObject({ state: 'no', big: 'Pay not known', line: 'Nothing on file yet' });
      expect(income.todo).toMatch(/^Payslips for the whole month, and a GCash or bank history/);
   });
});

describe('identity', () => {
   it('is proven by a passed ID check, with the day', () => {
      const { identity } = boxes();
      expect(identity).toMatchObject({ state: 'proven', big: 'Driver License', line: 'ID and face checked on Oct 2, 2026' });
   });

   it('is not proven without one', () => {
      const { identity } = boxes({ d: person({ user: { is_didit: 'INACTIVE' }, kyc: [] }) });
      expect(identity).toMatchObject({ state: 'no', big: 'No ID yet', line: 'They have not done it' });
   });

   it('a Facebook nobody confirmed does not take the ID away', () => {
      const { identity } = boxes({ d: person({ user: { messenger_verified_at: null } }) });
      expect(identity.state).toBe('proven');
      expect(facts(identity)).toContain('no: Facebook not confirmed');
   });

   it.each([
      ['two ID checks with different names', { kyc: [kyc(), kyc({ full_name: 'Dante Villamor Cruz' })] }],
      ['an account we turned down', { linked_alert: { detail: null, alerted_at: '2026-12-01', team_cleared_at: null } }],
      ['another age than the ID', { user: { about_age: 52 } }]
   ])('passed, but asks for a look with %s', (_, over) => {
      expect(boxes({ d: person(over) }).identity).toMatchObject({ state: 'look', word: 'ID passed, but look' });
   });

   it('marked verified with no approved check saved: no tick for the check, and it says what was saved', () => {
      const { identity } = boxes({ d: person({ kyc: [kyc({ session_status: 'In Review' })] }) });
      expect(identity).toMatchObject({ state: 'look', word: 'Check the ID', todo: 'Open their check in Didit before you decide.' });
      expect(facts(identity)).toContain('look: No approved ID check saved: Marked verified, but the newest check we saved says: in review');
      expect(facts(identity)).not.toContain('ID check passed');
   });

   it('an account the team cleared is no trouble', () => {
      const linked_alert = { detail: null, alerted_at: '2026-12-01', team_cleared_at: '2026-12-02' };
      expect(boxes({ d: person({ linked_alert }) }).identity.state).toBe('proven');
   });
});

describe('while it loads, and when it fails', () => {
   const states = (items: ProofItem[]) => items.map((i) => i.state);
   it('never reads as not proven', () => {
      expect(states(proofItems(undefined, undefined, NOW))).toEqual(['loading', 'loading', 'loading']);
      expect(states(proofItems(null, undefined, NOW))).toEqual(['failed', 'failed', 'failed']);
      expect(states(proofItems(person(), undefined, NOW))).toEqual(['loading', 'loading', 'proven']);
      expect(states(proofItems(person(), { evidence: null, docs: [], certificates: [] }, NOW))).toEqual(['failed', 'failed', 'proven']);
      expect(states(proofItems(person(), { evidence: evidence(), docs: null, certificates: [] }, NOW))).toEqual([
         'failed',
         'failed',
         'proven'
      ]);
   });

   it('shows the job they told us at once', () => {
      expect(proofItems(person(), undefined, NOW)[0].big).toBe('Cashier');
   });
});
