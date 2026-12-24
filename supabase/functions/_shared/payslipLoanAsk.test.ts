// Invented people only.
import { assertEquals } from 'jsr:@std/assert@1';

import type { DoubtInput } from './notAddingUp.ts';
import { askOnPayslip, payslipLoanQuestions, withoutSameAsk } from './payslipLoanAsk.ts';

const NOW = Date.parse('2026-12-16T09:00:00+08:00');
const paper = (over: Record<string, unknown> = {}, lines: Array<[string, number]> = [['SSS Contribution', 600], ['Demo Salary Loan', 1000]]) => ({
   doc_type: 'payslip',
   created_at: '2026-12-15T02:00:00Z',
   files: [{ path: 'u/slip.jpg' }],
   extracted: {
      currency: 'PHP',
      period_end: '2026-11-30',
      payslip: { gross_pay: 10000, net_pay: 8400, total_deductions: 1600, deduction_lines: lines.map(([label, amount]) => ({ label, amount })) }
   },
   ...over
});
const input = (over: Partial<DoubtInput> = {}): DoubtInput => ({
   now: NOW,
   idName: 'Andres Demo Reyes',
   evidence: [],
   docs: [],
   scans: [],
   loanForm: undefined,
   signUp: { at: '2026-12-10T02:00:00Z', answers: { debts: { has: 'no', who: [] } } },
   calls: [],
   video: undefined,
   ...over
});
const ids = (i: DoubtInput, p: ReturnType<typeof paper> | null = paper()) => payslipLoanQuestions(i, p).map((q) => q.id);

Deno.test('"no debts" at sign-up and a loan on the payslip just read: asked now, with no loan request', () => {
   const [q, ...rest] = payslipLoanQuestions(input(), paper());
   assertEquals([q.id, q.kind, rest.length], ['d_debts_payslip', 'text', 0]);
   assertEquals(q.en, 'Your payslip shows ₱1,000 taken for “Demo Salary Loan”. How much is left to pay, and when is the last payment?');
});

Deno.test('they told us about a debt, or the payslip takes no loan: nothing is asked', () => {
   assertEquals(ids(input({ signUp: { at: null, answers: { debts: { has: 'yes', who: ['bank'] } } } })), []);
   assertEquals(ids(input(), paper({}, [['SSS Contribution', 1600]])), []);
});

Deno.test('only what is on the payslip is asked here: the other lines wait for a loan request, as before', () => {
   const spend = { doc_type: 'bank_statement', created_at: '2026-12-15T02:00:00Z', files: [], extracted: { currency: 'PHP', holder_name: 'ANDRES D REYES', transactions: [{ date: '2026-12-01', amount: -900, description: 'Bills Payment to HOME CREDIT' }] } };
   assertEquals(ids(input({ docs: [spend] }), paper({}, [['SSS Contribution', 1600]])), []);
});

Deno.test('answered: never asked again. Left open on an older send: asked on the new one, the only one the app shows', () => {
   const asked = { questions: [{ id: 'd_debts_payslip', team: 'x', en: 'How much is left?', local: null, kind: 'text' }] };
   assertEquals(ids(input({ docs: [paper({ ...asked, answers: [{ id: 'd_debts_payslip', a: '₱3,000 left' }] })] })), []);
   assertEquals(ids(input({ docs: [paper({ ...asked, answers: [] })] })), ['d_debts_payslip']);
});

Deno.test('papers that could not be loaded, or a database that fails: nothing is asked, and nothing breaks', async () => {
   assertEquals(ids(input({ docs: null })), []);
   assertEquals(await askOnPayslip({ from: () => { throw new Error('down'); } }, 'u', paper()), []);
});

Deno.test('the AI asks the same thing in other words: left out; its other questions stay', () => {
   const ours = payslipLoanQuestions(input(), paper());
   const ai = [{ en: 'How much is left to pay on your Demo Salary Loan, and when is the last payment?' }, { en: 'Which account receives your salary?' }];
   assertEquals(withoutSameAsk(ai, ours), [ai[1]]);
   assertEquals(withoutSameAsk(ai, []), ai);
});
