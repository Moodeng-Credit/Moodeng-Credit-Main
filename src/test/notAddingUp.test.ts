import { describe, expect, it } from 'vitest';

import type { EmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { withJobDoubt } from '@/app/admin/scorecard/notAddingUpInput';

import { freshQuestions, mayAsk, requestQuestions } from '../../supabase/functions/_shared/askMore';
import { deductionType } from '../../supabase/functions/_shared/deductionType';
import {
   couldBeTheirs,
   type DoubtInput,
   doubtPostLines,
   jobSentence,
   lenderOn,
   monthsSaid,
   notAddingUp,
   othersPaper,
   othersScan,
   payslipNotTheirs
} from '../../supabase/functions/_shared/notAddingUp';

// Invented people only.
const NOW = Date.parse('2026-12-16T09:00:00+08:00');
const base: DoubtInput = {
   now: NOW,
   idName: 'Andres Demo Reyes',
   evidence: [],
   docs: [],
   scans: [],
   loanForm: undefined,
   signUp: undefined,
   calls: [],
   video: undefined
};
const form = (answers: Record<string, unknown>) => ({ at: '2026-12-16T02:00:00Z', answers });
const history = (rows: Array<[string, number, string, number?]>, over: Record<string, unknown> = {}) => ({
   doc_type: 'bank_statement',
   created_at: '2026-12-16T02:00:00Z',
   files: [{ path: 'u/one.png' }, { path: 'u/two.png' }],
   extracted: {
      holder_name: 'ANDRES D REYES',
      currency: 'PHP',
      transactions: rows.map(([date, amount, description, page]) => ({ date, amount, description, page })),
      ...over
   }
});
const slip = (deductions: Array<[string, number]>, over: Record<string, unknown> = {}) => ({
   doc_type: 'payslip',
   created_at: '2026-12-10T02:00:00Z',
   origin: 'income_doc',
   paths: ['u/slip.jpg'],
   facts: {
      payslip: {
         gross_pay: 10000,
         net_pay: 8400,
         total_deductions: 1600,
         period_end: '2026-11-30',
         deductions: deductions.map(([label, amount]) => ({ label, amount })),
         ...over
      }
   }
});
const clip = (n: number, kind: string, read: Record<string, unknown>, paper = '') => ({ n, kind, paper, path: `u/set/${n}-a.mp4`, read });
/** A paper that carries one of our questions, and what came back (null = no answer yet). */
const asked = (key: string, a: string | null, round = '') => ({
   questions: [{ id: `${round}d_${key}`, en: 'x' }],
   answers: a == null ? [] : [{ id: `${round}d_${key}`, a }]
});
const keys = (input: DoubtInput) => notAddingUp(input).lines.map((l) => l.key);

describe('the name on their proof of income', () => {
   const paper = (holder: string | null, over: Record<string, unknown> = {}, extracted: Record<string, unknown> = {}) => ({
      doc_type: 'payslip',
      created_at: '2026-12-16T02:00:00Z',
      files: [{ path: 'u/slip.jpg' }],
      extracted: { holder_name: holder, ...extracted },
      ...over
   });
   const on = (...docs: DoubtInput['docs'] & object) => notAddingUp({ ...base, docs });

   it('says whose name is on the payslip, next to their ID, first of all, and opens it', () => {
      const d = on(paper('LORNA S CRUZ'));
      expect(d.lines[0]).toMatchObject({
         key: 'paper_name',
         label: 'Name',
         text: 'The payslip they sent on 16 Dec is in the name of LORNA S CRUZ. Their ID says Andres Demo Reyes.',
         ask: 'Its pay is not counted. Ask whose it is and why they sent it.',
         file: { kind: 'paper', path: 'u/slip.jpg', label: 'Open the paper' }
      });
      expect(payslipNotTheirs(d)).toBe(true);
      expect(doubtPostLines(d)[0]).toContain('• Name: The payslip they sent on 16 Dec is in the name of LORNA S CRUZ.');
   });
   it('asked in the app: waits for the answer, then shows it in their words', () => {
      const line = (over: Record<string, unknown>) => on({ ...paper('LORNA S CRUZ'), questions: [{ id: 'n1' }], ...over }).lines[0];
      expect(line({}).ask).toBe('Its pay is not counted. The app asked them whose it is and why they sent it. No answer yet.');
      const answers = [{ id: 'n1', a: 'My name before I got married' }];
      expect(line({ answers }).text).toContain('They say: “My name before I got married”');
      expect(line({ answers }).ask).toBe('Its pay is not counted. If their answer explains it, approve the paper and its pay counts.');
      expect(line({ answers, decision: 'approved' }).ask).toBe('The paper is approved.');
      expect(line({ answers: [{ id: 'p1', a: 'No' }] }).text).not.toContain('They say');
   });
   it('stays quiet for their own name, however it is printed', () => {
      for (const name of ['REYES, ANDRES D.', 'Andrés Reyes', 'AN**** RE***', 'ANDRES REYES CRUZ']) {
         expect(on(paper(name)).clear, name).toContain('name');
         expect(payslipNotTheirs(on(paper(name)))).toBe(false);
      }
   });
   it('says it once for each other name, the newest paper first, and sees a second account in one send', () => {
      const d = on(
         paper('LORNA S CRUZ', { created_at: '2026-12-01T02:00:00Z' }),
         paper('CRUZ, LORNA S.'),
         paper(
            'ANDRES REYES',
            { doc_type: 'gcash_history' },
            { accounts: [{ doc_type: 'maya_history', holder_name: 'Pedro Sample Reyes' }] }
         )
      );
      const said = d.lines.filter((l) => l.topic === 'name').map((l) => l.text);
      expect(said).toHaveLength(2);
      expect(said[0]).toContain('payslip they sent on 16 Dec');
      expect(said[1]).toContain('Maya history');
      expect(said[1]).toContain('Same last name as theirs.');
   });
   it('an old one says how old, with the year; one the team approved still counts', () => {
      const old = on(paper('LORNA S CRUZ', {}, { period_end: '2025-11-30' })).lines[0];
      expect(old.text).toContain('It is also old: up to 30 Nov 2025.');
      expect(on(paper('LORNA S CRUZ', {}, { period_end: '2026-11-30' })).lines[0].text).not.toContain('old');
      expect(on(paper('LORNA S CRUZ', { decision: 'approved' })).lines[0].ask).toBe('Ask whose it is and why they sent it.');
   });
   it('a form’s own label read as the name is nobody’s name', () => {
      for (const label of ['Emri Mbiemri I Klientit', 'Account Holder Name', 'Nama Pelanggan'])
         expect(on(paper(label, { doc_type: 'remittance' })).lines, label).toEqual([]);
      // A person whose name has such a word in it is still a person.
      expect(on(paper('HOLDER LORNA CRUZ')).lines).toHaveLength(1);
   });
   it('whose pay it is: not theirs on another name, unless the team approved it', () => {
      const id = 'Andres Demo Reyes';
      expect(othersPaper(paper('LORNA S CRUZ'), id)).toBe(true);
      expect(othersPaper(paper('LORNA S CRUZ', { decision: 'declined' }), id)).toBe(true);
      expect(othersPaper(paper('LORNA S CRUZ', { decision: 'approved' }), id)).toBe(false);
      expect(othersPaper(paper('ANDRES REYES'), id)).toBe(false);
      for (const p of [paper(null), paper('LORNA'), null, undefined]) expect(othersPaper(p, id)).toBe(false);
      expect(othersPaper(paper('LORNA S CRUZ'), null)).toBe(false);
      // A photo's own read has no name on it: it goes with the paper it is a photo of.
      const photo = slip([]);
      expect(othersScan(photo, [paper('LORNA S CRUZ')], id)).toBe(true);
      expect(othersScan({ ...photo, paths: ['u/else.jpg'] }, [paper('LORNA S CRUZ')], id)).toBe(false);
      expect(othersScan(photo, [paper('LORNA S CRUZ', { decision: 'approved' })], id)).toBe(false);
   });
   it('a deduction on somebody else’s payslip is no question for them', () => {
      const lines = { ...slip([['Mystery Fund', 1500]]) };
      expect(keys({ ...base, docs: [], scans: [lines] })).toEqual(['payslip_unexplained']);
      expect(keys({ ...base, docs: [paper('LORNA S CRUZ')], scans: [lines] })).toEqual(['paper_name']);
   });
   it('a history in another name does not touch the payslip row', () => {
      expect(payslipNotTheirs(on(paper('LORNA S CRUZ', { doc_type: 'bank_statement' })))).toBe(false);
   });
   it('leaves out what says nothing: a business name, one word, a declined paper, no name, no ID yet', () => {
      for (const d of [
         paper('Sample Trading Corp', { doc_type: 'business_permit' }),
         paper('LORNA'),
         paper('LORNA S CRUZ', { decision: 'declined' }),
         paper(null)
      ])
         expect(on(d).lines.filter((l) => l.topic === 'name')).toEqual([]);
      const noId = notAddingUp({ ...base, idName: null, docs: [paper('LORNA S CRUZ')] });
      expect(noId.lines).toEqual([]);
      expect(noId.clear).not.toContain('name');
   });
   it('papers that did not load are said, never called fine', () => {
      expect(notAddingUp({ ...base, docs: null }).unread).toContain('name');
   });
});

describe('the name on the bill', () => {
   const bill = (value: Record<string, unknown>) => ({
      ...base,
      evidence: [{ key: 'bills:bill', value: { readable: true, path: 'u/evidence/bill.jpg', ...value } }]
   });

   it('names the other person, asks who it is and opens the bill', () => {
      const [line] = notAddingUp(bill({ name: 'Lorna Sample Cruz' })).lines;
      expect(line.text).toBe('It is in the name of Lorna Sample Cruz, not theirs.');
      expect(line.ask).toBe('Ask who that is to them.');
      expect(line.file).toEqual({ kind: 'paper', path: 'u/evidence/bill.jpg', origin: null, label: 'Open the bill' });
   });
   it('says when the last name is the same, and shows what they wrote themselves', () => {
      const [line] = notAddingUp({ ...bill({ name: 'LORNA SAMPLE REYES' }), billNote: 'My mother pays the light bill' }).lines;
      expect(line.text).toContain('Same last name as theirs.');
      expect(line.text).toContain('My mother pays the light bill');
      expect(line.ask).toBe('Check that this explains it.');
   });
   it('stays quiet for their own name, however it is printed', () => {
      for (const name of ['REYES, ANDRES D.', 'Andrés Reyes', 'AN**** RE***', 'A***** D*** R****', 'Reyes'])
         expect(notAddingUp(bill({ name })), name).toEqual({ lines: [], clear: ['bill'], unread: [] });
   });
   it('a masked name that cannot be theirs is still somebody else', () => {
      expect(couldBeTheirs('LO*** CR**', 'Andres Demo Reyes')).toBe(false);
   });
   it('one word is no name: "House" is the kind of account', () => {
      expect(notAddingUp(bill({ name: 'House' }))).toEqual({ lines: [], clear: [], unread: [] });
   });
   it('a bill for something the call note says is paid for them', () => {
      const calls = [{ created_at: '2026-11-30T13:00:00Z', notes: 'Works in Cebu. The wifi and water are paid by the company.' }];
      const lines = notAddingUp({ ...bill({ name: 'Andres Reyes', biller: 'Converge ICT' }), calls }).lines;
      expect(lines.map((l) => l.text)).toEqual([
         'They sent a bill from Converge ICT, but the call note (30 Nov) says “The wifi and water are paid by the company”.'
      ]);
      expect(keys({ ...bill({ name: 'Andres Reyes', biller: 'Sample Electric' }), calls })).toEqual([]);
   });
   it('compares nothing without a name on both sides, or on a bill that could not be read', () => {
      expect(notAddingUp(bill({ name: null })).clear).toEqual([]);
      expect(notAddingUp({ ...bill({ name: 'Lorna Cruz' }), idName: null }).lines).toEqual([]);
      expect(notAddingUp(bill({ name: 'Lorna Cruz', readable: false })).lines).toEqual([]);
   });
});

describe('the payslip', () => {
   const heard = (english: string, paper = 'Payslip: ₱10,000 before deductions, ₱8,400 take-home, ₱1,600 taken off.') => ({
      answers: [clip(2, 'slip_deductions', { answers: true, english, fit: 'fits', why: 'ok' }, paper)]
   });

   it('puts what they said next to a deduction nobody can name', () => {
      const [line] = notAddingUp({
         ...base,
         scans: [
            slip([
               ['SSS', 69],
               ['Other Company Charge', 1440]
            ])
         ],
         video: heard('Government deductions and tax.')
      }).lines;
      expect(line.key).toBe('payslip_unexplained');
      expect(line.text).toBe(
         'On video they said “Government deductions and tax”, but ₱1,440 of the ₱1,600 taken off is “Other Company Charge”.'
      );
      expect(line.file?.path).toBe('u/slip.jpg');
      // Asked in the app too (2026-12-24): what it is, never what they said on video.
      expect(line.borrower?.en).toBe(
         'Your payslip shows ₱1,440 taken for “Other Company Charge”. What is it for? If it is a loan, how much is left?'
      );
      expect(line.borrower?.local).toContain('Para saan ito?');
   });
   it('is quiet when they named it, when it is small, or when every line has a kind', () => {
      const scans = [
         slip([
            ['Uniform Plan XYZ', 100],
            ['Bayanihan Plan', 1400]
         ])
      ];
      expect(keys({ ...base, scans })).toEqual(['payslip_unexplained']);
      expect(keys({ ...base, scans, video: heard('That is my Bayanihan plan and the uniform') })).toEqual([]);
      expect(keys({ ...base, scans: [slip([['Bayanihan Plan', 250]])] })).toEqual([]);
      expect(
         notAddingUp({
            ...base,
            scans: [
               slip([
                  ['SSS', 900],
                  ['Withholding Tax', 700]
               ])
            ]
         }).clear
      ).toEqual(['payslip']);
   });
   it('puts the call note next to it when the host wrote what is taken from the pay', () => {
      const calls = [
         {
            created_at: '2026-11-30T13:00:00Z',
            notes: 'Good call. Rent of 3K is deducted from the salary by the company. 22,000 after deductions.'
         }
      ];
      const [line] = notAddingUp({ ...base, calls, scans: [slip([['Other Company Charge', 1440]])] }).lines;
      expect(line.text).toBe(
         '₱1,440 of the ₱1,600 taken off is “Other Company Charge”. The call note (30 Nov) says “Rent of 3K is deducted from the salary by the company”.'
      );
      // The note may explain it already: the team looks, they are not asked.
      expect(line.borrower).toBeUndefined();
      expect(line.ask).toBe('Ask if that is it.');
   });
   it('quotes only the part of a long note that says it', () => {
      const calls = [
         { created_at: '2026-11-30T13:00:00Z', notes: 'Rent of 3K is deducted from the salary by the company, while wifi is paid by them' }
      ];
      expect(notAddingUp({ ...base, calls, scans: [slip([['Other Company Charge', 1440]])] }).lines[0].text).toContain(
         'says “Rent of 3K is deducted from the salary by the company”.'
      );
   });
   it('keeps the whole sentence when the part alone would not say what it is about', () => {
      const calls = [{ created_at: '2026-11-30T13:00:00Z', notes: 'Rents for 3K a month, deducted from the salary.' }];
      expect(notAddingUp({ ...base, calls, scans: [slip([['Other Company Charge', 1440]])] }).lines[0].text).toContain(
         'says “Rents for 3K a month, deducted from the salary”.'
      );
   });
   it('compares no amounts for Indonesia: a photo does not say its currency', () => {
      expect(keys({ ...base, market: 'ID', scans: [slip([['Other Company Charge', 1440]])] })).toEqual([]);
   });
   it('never calls other money pesos', () => {
      const docs = [
         { doc_type: 'bank_statement', created_at: '2026-12-10T02:00:00Z', files: [], decision: null, extracted: { currency: 'QAR' } }
      ];
      expect(keys({ ...base, docs, scans: [slip([['Other Company Charge', 1440]])] })).toEqual([]);
   });
   it('a printed total that leaves the tax out does not make the lines untrusted', () => {
      const scans = [
         slip(
            [
               ['SSS', 1000],
               ['Sample Canteen', 900],
               ['Withholding tax', 2000]
            ],
            { gross_pay: 20000, net_pay: 16100, total_deductions: 1900 }
         )
      ];
      expect(notAddingUp({ ...base, scans }).lines.map((l) => l.key)).toEqual([]);
      expect(notAddingUp({ ...base, scans }).clear).toEqual(['payslip']);
   });
   it('trusts no lines that come to more than was taken', () => {
      expect(
         notAddingUp({
            ...base,
            scans: [
               slip([
                  ['Plan A', 1600],
                  ['Plan A', 1600]
               ])
            ]
         }).lines
      ).toEqual([]);
   });
   it('says an answer was not checked when only the total was read', () => {
      const [line] = notAddingUp({ ...base, video: heard('Government deductions and tax.') }).lines;
      expect(line.key).toBe('payslip_total_only');
      expect(line.text).toContain('only the total taken off (₱1,600) was read');
      expect(line.file?.kind).toBe('files');
   });
   it('opens the payslip only when it is the one picture in that send, and never guesses between several', () => {
      const sent = (...paths: string[]) =>
         notAddingUp({
            ...base,
            docs: [
               {
                  doc_type: 'bank_statement',
                  created_at: '2026-12-10T02:00:00Z',
                  files: paths.map((path) => ({ path })),
                  extracted: {
                     currency: 'PHP',
                     period_end: '2026-11-30',
                     payslip: { gross_pay: 10000, net_pay: 8400, total_deductions: 1600 }
                  }
               }
            ],
            video: heard('Government deductions and tax.')
         }).lines[0].file;
      expect(sent('u/slip.jpg')).toEqual({ kind: 'paper', path: 'u/slip.jpg', origin: null, label: 'Open the payslip' });
      expect(sent('u/bank.jpg', 'u/slip.jpg')).toEqual({ kind: 'files', path: '', origin: null, label: 'See their files' });
      expect(
         notAddingUp({
            ...base,
            scans: [{ ...slip([['Other Company Charge', 1440]]), paths: ['u/a.jpg', 'u/b.jpg'] }],
            video: heard('Only tax.')
         }).lines[0].file?.kind
      ).toBe('files');
   });
   it('does not say the same twice when the video answer differs too', () => {
      const input = {
         ...base,
         scans: [slip([['Other Company Charge', 1440]])],
         video: { answers: [clip(2, 'slip_deductions', { answers: true, english: 'Only tax', fit: 'differs', why: 'Says tax only.' })] }
      };
      expect(keys(input)).toEqual(['payslip_unexplained']);
   });
   it('knows the labels real payslips print', () => {
      expect(deductionType('Pag-ibig MP Ln')).toBe('loans');
      expect(deductionType('Social Security System')).toBe('government');
      expect(deductionType('Total Deductions')).toBeNull();
      expect(deductionType('Example Cooperative Deduction')).toBe('unexplained');
   });
});

describe('"no debts"', () => {
   const none = form({ debts: { has: 'no', who: [] } });

   it('shows a lender paid twice, counted once across two papers, and opens the right photo', () => {
      const [line] = notAddingUp({
         ...base,
         loanForm: none,
         docs: [
            history([
               ['2026-11-10', -1280, 'QPAY — Bill - Finance', 1],
               ['2026-11-25', -1280, 'QPAY Bill - Finance', 2]
            ]),
            history([['2026-11-10', -1280, 'QPAY Bill - Finance Ref No. 123456789']])
         ]
      }).lines;
      expect(line.text).toBe('They say they owe nobody, but “QPAY Bill - Finance” took ₱1,280 on 10 Nov and again on 25 Nov.');
      expect(line.ask).toBe('Ask if it is a loan, and how much is left.');
      expect(line.file?.path).toBe('u/two.png');
   });
   it('does not take a page number inside a PDF for a photo number', () => {
      const rows: Array<[string, number, string, number?]> = [
         ['2026-11-10', -1280, 'QPAY Bill - Finance', 2],
         ['2026-11-25', -1280, 'QPAY Bill - Finance', 2]
      ];
      const opened = (...paths: string[]) =>
         notAddingUp({ ...base, loanForm: none, docs: [{ ...history(rows), files: paths.map((path) => ({ path })) }] }).lines[0].file;
      expect(opened('u/one.pdf', 'u/two.png')?.kind).toBe('files');
      expect(opened('u/one.pdf')?.path).toBe('u/one.pdf');
      expect(opened('u/one.png', 'u/two.png')?.path).toBe('u/two.png');
   });
   it('names a lender we know', () => {
      const [line] = notAddingUp({
         ...base,
         loanForm: none,
         docs: [history([['2026-12-05', -546, 'GLoan Auto Repayment with Reference No. GL000000']])]
      }).lines;
      expect(line.text).toBe('They say they owe nobody, but GLoan took ₱546 on 5 Dec.');
      expect(line.ask).toBe('Ask if it is paid off.');
   });
   it('never takes a person, a bank, an insurance or money that came back for a lender', () => {
      for (const text of [
         'Lendel Sample Cruz Transfer',
         'Transfer to Tala Sample',
         'Sent GCash to Tonik',
         'Payment to Sample Life Finance Insurance',
         'GLoan reversal',
         'Meralco'
      ])
         expect(lenderOn(text), text).toBeNull();
      expect(lenderOn('Payment to Tala')?.name).toBe('Tala');
      expect(lenderOn('Tonik loan payment')?.known).toBe(true);
   });
   it('ignores old payments, money coming in and somebody else’s history', () => {
      const quiet = (docs: DoubtInput['docs']) => expect(keys({ ...base, loanForm: none, docs })).toEqual([]);
      quiet([history([['2026-08-01', -546, 'GLoan Auto Repayment']])]);
      quiet([history([['2026-12-01', 546, 'GLoan']])]);
      // The other name is said; the loan payments in it are not called theirs.
      const other = [history([['2026-12-01', -546, 'GLoan Auto Repayment']], { holder_name: 'LORNA SAMPLE CRUZ' })];
      expect(keys({ ...base, loanForm: none, docs: other })).toEqual(['paper_name']);
   });
   it('says when far more goes to lenders in a month than they told us', () => {
      const owes = (monthly?: number) => ({
         at: '2026-12-01T02:00:00Z',
         answers: { debts: { has: 'yes', who: ['p56'], ...(monthly == null ? {} : { monthly }) } }
      });
      const paid = [
         history([
            ['2026-11-20', -2000, 'Bills Payment to Dragon Loans'],
            ['2026-11-28', -1500, 'Bills Payment to Dragon Loans'],
            ['2026-12-05', -2500, 'Bills Payment to Dragon Loans'],
            ['2026-12-05', -800, 'Sent to Atome']
         ])
      ];
      const [line] = notAddingUp({ ...base, loanForm: null, signUp: null, docs: paid }).lines.filter((l) => l.topic === 'debts');
      expect(line).toBeUndefined();
      const more = notAddingUp({ ...base, loanForm: owes(2000), signUp: owes(2000), docs: paid }).lines.filter((l) => l.topic === 'debts');
      expect(more.map((l) => l.key)).toEqual(['debts_more']);
      expect(more[0].text).toBe(
         'They said they pay ₱2,000 a month on loans, but ₱6,800 went to lenders in one month: Dragon Loans took ₱6,000 in 3 payments (20 Nov to 5 Dec), and Atome took ₱800 on 5 Dec.'
      );
      expect(more[0].borrower?.en).toBe(
         'Your history shows ₱6,800 paid to loans in one month, the most to Dragon Loans. Which loans are these, and how much is left on each?'
      );
      // They answered: their words are on the line, and it is not asked again. Asked and still open: not again either.
      const again = (a: string | null) =>
         notAddingUp({ ...base, loanForm: owes(2000), signUp: owes(2000), docs: [{ ...paid[0], ...asked('debts_more', a) }] }).lines[0];
      expect(again('Dragon Loans, 3 months left').text).toMatch(/on 5 Dec\. Asked in the app, they said “Dragon Loans, 3 months left”\.$/);
      expect([again('Dragon Loans').ask, again('Dragon Loans').borrower]).toEqual(['See if that explains it.', undefined]);
      expect([again(null).ask, again(null).borrower]).toEqual(['The app asked them. No answer yet.', undefined]);
      // The loan form left the amount out: the one from sign-up counts.
      expect(keys({ ...base, loanForm: owes(), signUp: owes(2000), docs: paid })).toEqual(['debts_more']);
      // No amount given, or about what they said: nothing to ask.
      expect(keys({ ...base, loanForm: owes(), signUp: owes(), docs: paid })).toEqual([]);
      expect(keys({ ...base, loanForm: owes(5000), signUp: owes(2000), docs: paid })).toEqual([]);
      // Two months of the same payment is not one month of double.
      const steady = [
         history([
            ['2026-11-04', -2000, 'Bills Payment to Dragon Loans'],
            ['2026-12-05', -2000, 'Bills Payment to Dragon Loans']
         ])
      ];
      expect(keys({ ...base, loanForm: owes(2000), signUp: owes(2000), docs: steady })).toEqual([]);
   });
   it('looks in the second account of one send too', () => {
      const second = {
         doc_type: 'gcash_history',
         currency: 'PHP',
         transactions: [{ date: '2026-12-02', amount: -300, description: 'Payment to Sample Lending' }]
      };
      expect(keys({ ...base, loanForm: none, docs: [history([], { accounts: [second] })] })).toEqual(['debts_paid']);
   });
   it('shows loans on the payslip, unless they told us about them', () => {
      const scans = [
         slip([
            ['SSS Loan', 900],
            ['Coop Loan', 700]
         ])
      ];
      expect(notAddingUp({ ...base, loanForm: none, scans }).lines[0].text).toBe(
         'They say they owe nobody, but the payslip takes ₱900 for “SSS Loan” and ₱700 for “Coop Loan”.'
      );
      expect(keys({ ...base, loanForm: none, scans, payAnswers: { loans: ['sss', 'coop'] } })).toEqual([]);
   });
   it('says when they owed someone at sign-up', () => {
      const signUp = { at: '2026-11-01T02:00:00Z', answers: { debts: { has: 'yes', who: ['app'], monthly: 900 } } };
      expect(notAddingUp({ ...base, loanForm: none, signUp }).lines[0].text).toBe(
         'They say they owe nobody now. At sign-up they owed a lending app, ₱900 a month.'
      );
   });
   it('a debt they told us about is nothing to hold against them', () => {
      const docs = [history([['2026-12-05', -546, 'GLoan Auto Repayment']])];
      expect(keys({ ...base, loanForm: form({ debts: { has: 'yes', who: ['app'] } }), docs })).toEqual([]);
   });
});

describe('time at work', () => {
   const call = (notes: string, at = '2026-11-30T13:00:00Z', answers: unknown = {}) => [
      { created_at: at, call_starts_at: at, notes, answers }
   ];

   it('puts the call note next to the answer on the loan form', () => {
      const [line] = notAddingUp({
         ...base,
         loanForm: form({ jobstart: 'gt12' }),
         calls: call('Nice call. They have been working for Sample Corp for 5 months. Paid twice a month.')
      }).lines;
      expect(line.text).toBe(
         'On the loan form (16 Dec) they said over a year, but the call note (30 Nov) says “They have been working for Sample Corp for 5 months”.'
      );
      expect(line.ask).toBe('Ask for the start date.');
   });
   it('lets time pass, and allows for rounding', () => {
      const says = (band: string, note: string, at?: string) =>
         keys({ ...base, loanForm: form({ jobstart: band }), calls: call(note, at) });
      expect(says('gt12', 'Working for 1 year.')).toEqual([]);
      expect(says('gt12', 'Working there for almost a year.')).toEqual([]);
      expect(says('gt12', 'Working there for 10 months.')).toEqual([]);
      expect(says('4to12', 'Working there for 2 months.', '2026-09-01T03:00:00Z')).toEqual([]);
      expect(says('lt4', 'Working there for 3 years.')).toEqual(['job_time']);
      expect(says('4to12', 'Working there for 11 years.')).toEqual(['job_time']);
   });
   it('uses the start date on the payslip first, and opens it', () => {
      const [line] = notAddingUp({ ...base, loanForm: form({ jobstart: 'gt12' }), scans: [slip([], { hire_date: '2026-08-03' })] }).lines;
      expect(line.text).toContain('the payslip says they were hired on 3 Aug.');
      expect(line.file?.label).toBe('Open the payslip');
   });
   it('holds what they said in pre-screening against the printed date', () => {
      const pre = {
         ...base,
         prescreenAt: '2026-12-13T04:00:00Z',
         jobQuote: { quote: 'I moved to Sample Corp for about a year', from: 'pre-screening' }
      };
      expect(notAddingUp({ ...pre, scans: [slip([], { hire_date: '2026-07-06' })] }).lines[0].text).toBe(
         'In pre-screening (13 Dec) they said “I moved to Sample Corp for about a year”, but the payslip says they were hired on 6 Jul.'
      );
      expect(notAddingUp({ ...pre, scans: [slip([], { hire_date: '2025-12-02' })] }).clear).toEqual(['job']);
   });
   it('uses the host’s tap on the call', () => {
      expect(keys({ ...base, loanForm: form({ jobstart: 'gt12' }), calls: call('', undefined, { jobTime: 'lt4' }) })).toEqual(['job_time']);
   });
   it('compares sign-up with the call too, and says nothing with one side only', () => {
      const signUp = { at: '2026-11-20T03:00:00Z', answers: { jobstart: 'gt12' } };
      expect(notAddingUp({ ...base, signUp, calls: call('Just started the job, 2 months.') }).lines[0].text).toContain(
         'but at sign-up (20 Nov) they said'
      );
      expect(notAddingUp({ ...base, signUp })).toEqual({ lines: [], clear: [], unread: [] });
   });
   it('reads the ways people say it', () => {
      const at = Date.parse('2026-12-01T00:00:00Z');
      const r = (s: string) => {
         const x = monthsSaid(s, at);
         return x ? [Math.round(x.min), x.max === Infinity ? 'more' : Math.round(x.max)] : null;
      };
      expect(r('for 4 months')).toEqual([4, 5]);
      expect(r('4-5 months')).toEqual([4, 6]);
      expect(r('employed 1 and a half year')).toEqual([18, 19]);
      expect(r('almost 2 years')).toEqual([18, 24]);
      expect(r('more than 2 years')).toEqual([24, 'more']);
      expect(r('for two months')).toEqual([2, 3]);
      expect(r('31 years old. 9 years.')).toEqual([108, 119]);
      expect(r('48 year old, at Sample Corp for almost 2 years')).toEqual([18, 24]);
      expect(r('Store cashier since June 2026')).toEqual([5, 6]);
      expect(r('Just newly hired on November 16, 2026.')).toEqual([0, 1]);
      expect(r('Baker here since March 2022')?.[0]).toBeGreaterThan(50);
      expect(r('31 years old')).toBeNull();
      expect(r('paid on the 15th and 30th')).toBeNull();
   });
   it('takes only a sentence about this job from the notes', () => {
      expect(jobSentence('Married for 5 years. Loan for 4 months. Previously worked 2 years at Sample.')).toBeNull();
      expect(jobSentence('Good call.\nHas been an agent for 8 months. Rent due.')).toBe('Has been an agent for 8 months.');
   });
});

describe('the "Time in the job" row under the box', () => {
   const calls = [{ created_at: '2026-11-30T13:00:00Z', notes: 'Working at Sample Corp for 4 months.' }];
   const doubts = notAddingUp({ ...base, loanForm: form({ jobstart: 'gt12' }), calls });
   const list = (check?: { mark: string; text: string }) =>
      ({
         answers: [
            { key: 'pay', status: 'ok', text: 'x' },
            { key: 'jobstart', status: 'ok', text: 'Over a year', ...(check && { check }) }
         ]
      }) as unknown as EmmaChecklist;
   const row = (c: EmmaChecklist | null) => c?.answers[1].check;

   it('says the other side too, never "only what they said"', () => {
      const said = { mark: 'said', text: 'Says over a year · Only what they said' };
      const check = { mark: 'not_seen', text: 'Says over a year, but the call note (30 Nov) says “Working at Sample Corp for 4 months”' };
      expect(row(withJobDoubt(list(said), doubts))).toEqual(check);
      expect(row(withJobDoubt(list(), doubts))?.text).toContain('Says over a year, but the call note');
   });
   it('leaves a row a paper answers, and a row with nothing against it', () => {
      const proven = { mark: 'proven', text: 'Says over a year · Payslip: hired in 2024' };
      expect(row(withJobDoubt(list(proven), doubts))).toEqual(proven);
      const same = list();
      expect(withJobDoubt(same, notAddingUp(base))).toBe(same);
      expect(withJobDoubt(null, doubts)).toBeNull();
   });
});

describe('rent', () => {
   const calls = [{ created_at: '2026-11-30T13:00:00Z', notes: 'Rents an apartment for 3K a month. Nice person.' }];
   it('"no rent" next to a call note that says they rent', () => {
      expect(notAddingUp({ ...base, loanForm: form({ rent: { mode: 'none' } }), calls }).lines[0].text).toBe(
         'They say they pay no rent, but the call note (30 Nov) says “Rents an apartment for 3K a month”.'
      );
      expect(keys({ ...base, loanForm: form({ rent: { mode: 'pay', amount: 1000 } }), calls })).toEqual([]);
      expect(keys({ ...base, loanForm: form({ rent: { mode: 'none' } }), calls: [{ ...calls[0], notes: 'No rent, 3 kids.' }] })).toEqual(
         []
      );
   });
});

describe('the pay itself', () => {
   const route = { who: 'employer', when: 'twice', days: [15, 30], amount: 20000, from: 'Sample Trading' };
   const told = { gross: 20000, net: 10000 };
   const month = { at: '2026-12-01T00:00:00Z', month: { status: 'full', gross: 19600, net: 16000, months: 1 } };
   const landing = { status: 'landed', payslip_net: 8000, landed_on: '2026-11-30', landed_in: 'Sample Bank' };
   const own: [string, number, string, number] = ['2026-11-30', 7990, 'Andres Demo Reyes — Transfer', 2];
   const said = (english: string) => ({
      answers: [
         clip(1, 'money_in', { answers: true, english, fit: 'fits' }, 'History: 30 November, +₱7,990, “Andres Demo Reyes — Transfer”.')
      ]
   });

   it('what they typed next to what the payslips say, and the likely mix-up', () => {
      const [line, ...rest] = notAddingUp({ ...base, payRoute: route, payAnswers: told, payslipMonth: month, landing }).lines;
      expect(rest).toEqual([]);
      expect(line).toMatchObject({ key: 'pay_amount', label: 'Pay' });
      expect(line.text).toBe(
         'They typed ₱20,000 each payday, but the payslip shows ₱8,000. They said ₱10,000 a month is left after deductions, but the payslips add up to ₱16,000.'
      );
      expect(line.ask).toBe('Ask how much arrives each payday. ₱20,000 looks like their whole month before deductions.');
   });
   it('what they said at sign-up is one more story next to the amounts they typed', () => {
      const input = { ...base, payRoute: route, payAnswers: told, payslipMonth: month, landing, signUp: form({ band: 'u10' }) };
      const [line, ...rest] = notAddingUp(input).lines;
      expect(rest).toEqual([]);
      expect(line.text).toBe(
         'They typed ₱20,000 each payday, but the payslip shows ₱8,000. They said ₱10,000 a month is left after deductions, but the payslips add up to ₱16,000. At sign-up they said under ₱10k a month.'
      );
      // Whole in the team's post too, which cuts a line at 240.
      expect(doubtPostLines(notAddingUp(input))[0]).toContain('At sign-up they said under ₱10k a month.');
   });
   it('said far more than a month of payslips: a line by itself; said less is none', () => {
      const at = (monthlyIncome: string, answers?: Record<string, unknown>) =>
         notAddingUp({ ...base, payslipMonth: month, monthlyIncome, signUp: answers ? form(answers) : undefined });
      const [line] = at('10_14k', { band: 'b25' }).lines;
      expect(line).toMatchObject({
         key: 'pay_amount',
         text: 'At sign-up they said ₱25k+ a month, but the payslips add up to ₱16,000 after deductions.',
         ask: 'Ask how much they really take home in a month.'
      });
      // Less than the payslips, about the same, or the pay before deductions: nothing to ask.
      expect(at('under_200')).toEqual({ lines: [], clear: ['pay'], unread: [] });
      expect(at('10_14k', { band: 'b20' })).toEqual({ lines: [], clear: ['pay'], unread: [] });
      // Only our own band, or the sign-up answers did not load: what they said is not known.
      expect(at('25k_plus')).toEqual({ lines: [], clear: [], unread: [] });
      expect(keys({ ...base, payslipMonth: month, monthlyIncome: '700_plus', signUp: null })).toEqual([]);
   });
   it('a rounded amount is the same pay, and is said to fit', () => {
      const input = {
         ...base,
         payRoute: { ...route, amount: 8500 },
         payAnswers: { gross: 20000, net: 15000 },
         payslipMonth: month,
         landing
      };
      expect(notAddingUp(input)).toEqual({ lines: [], clear: ['pay'], unread: [] });
   });
   it('one payslip alone cannot call a smaller amount wrong: it can be for a whole month', () => {
      expect(keys({ ...base, payRoute: { ...route, amount: 4000 }, landing })).toEqual([]);
      expect(keys({ ...base, payRoute: route, landing })).toEqual(['pay_amount']);
   });
   it('says nothing on an old payslip, pay that changes, customers, or an incomplete month', () => {
      const old = { ...month, at: '2026-06-01T00:00:00Z' };
      const part = { ...month, month: { ...month.month, status: 'part' } };
      for (const over of [
         { payRoute: route, payAnswers: told, payslipMonth: old },
         { payRoute: route, payAnswers: told, payslipMonth: part },
         { payRoute: { ...route, when: 'changes' }, payslipMonth: month },
         { payRoute: { ...route, who: 'customers' }, payslipMonth: month }
      ])
         expect(notAddingUp({ ...base, ...over })).toEqual({ lines: [], clear: [], unread: [] });
   });
   it('the pay that landed came in under their own name: the video answer is put next to it, with the photo', () => {
      const docs = [history([own])];
      const [line] = notAddingUp({ ...base, docs, landing, video: said('It is my salary, my employer sent it.') }).lines;
      expect(line.text).toBe(
         'On video they said “It is my salary, my employer sent it”, but the ₱7,990 on 30 Nov came in under their own name, “Andres Demo Reyes”.'
      );
      expect(line).toMatchObject({ key: 'pay_from_self', file: { path: 'u/two.png', label: 'Open the history' } });
      const [quiet] = notAddingUp({ ...base, docs, landing, video: said('I moved my salary from my other account.') }).lines;
      expect(quiet.text).toBe(
         'The ₱7,990 on 30 Nov is about the payslip’s take-home, ₱8,000, so the pay did land. It came in under their own name, “Andres Demo Reyes”: moved from an account we have not seen, often a payroll bank.'
      );
      expect(quiet.borrower?.en).toBe(
         'Your pay of ₱7,990 on 30 Nov came in from an account in your own name. Where does your employer send your pay first: which bank or app?'
      );
      // The same to the peso, and they answered: their words, and no second question.
      const same = history([['2026-11-30', 8000, 'Andres Demo Reyes — Transfer', 2]], {});
      const [answered] = notAddingUp({ ...base, docs: [{ ...same, ...asked('pay_from_self', 'Sample Payroll Bank') }], landing }).lines;
      expect(answered.text).toContain('The ₱8,000 on 30 Nov is the payslip’s take-home to the peso, so the pay did land.');
      expect(answered.text).toMatch(/Asked in the app, they said “Sample Payroll Bank”\.$/);
      expect([answered.ask, answered.borrower]).toEqual(['Ask for that account’s history.', undefined]);
   });
   it('a payroll line that prints the worker’s name, another sender, or two matches is no question', () => {
      const row = (text: string): [string, number, string] => ['2026-11-30', 7990, text];
      for (const rows of [
         [row('PAYROLL CREDIT ANDRES DEMO REYES')],
         [row('Sample Trading Corp')],
         [row('Andres Demo Reyes'), row('Sample Trading Corp')],
         [row('A*** D*** R****')],
         // A brother or a family shop shares two of the names.
         [row('Jo Demo Reyes')],
         [row('Demo Reyes Trading')]
      ])
         expect(notAddingUp({ ...base, docs: [history(rows)], landing })).toEqual({ lines: [], clear: ['unnamed', 'name', 'pay'], unread: [] });
   });
});

describe('the name on a bill, next to a call note about the family', () => {
   const bill = { key: 'bills:bill', value: { readable: true, name: 'Lorna Sample Cruz', biller: 'Converge ICT' } };
   it('is one line with the sentence that may explain it, and never a second line that reads it as a clash', () => {
      const calls = [{ created_at: '2026-11-30T13:00:00Z', notes: 'Siblings also help with the wifi, and the food is free.' }];
      const { lines } = notAddingUp({ ...base, evidence: [bill], calls });
      expect(lines).toHaveLength(1);
      expect(lines[0].text).toContain('not theirs. The call note (30 Nov) says “Siblings also help with the wifi');
      expect(lines[0].ask).toBe('Ask if that is who it is.');
   });
   it('comes after everything that really clashes', () => {
      const calls = [{ created_at: '2026-11-30T13:00:00Z', notes: 'Rents an apartment for 3K a month.' }];
      const rentAnswer = form({ rent: { mode: 'none' } });
      expect(keys({ ...base, evidence: [bill], calls, loanForm: rentAnswer })).toEqual(['rent_note', 'bill_name']);
   });
});

describe('the video answers', () => {
   const answers = [
      clip(1, 'money_in', { answers: true, english: 'My pay', fit: 'fits', why: 'It fits.' }),
      clip(3, 'money_out', {
         answers: true,
         english: 'My pay',
         fit: 'differs',
         why: 'They said it was pay, but the paper shows a transfer to a person.'
      })
   ];

   it('shows the one that differs, as the AI’s read, with its clip', () => {
      const [line, ...rest] = notAddingUp({ ...base, video: { answers } }).lines;
      expect(rest).toEqual([]);
      expect(line).toMatchObject({ label: 'Video answer 3', ai: true, file: { kind: 'clip', path: 'u/set/3-a.mp4' } });
   });
   it('is settled once a person watched them and said they fit', () => {
      expect(notAddingUp({ ...base, video: { decision: 'ok', answers } })).toEqual({ lines: [], clear: ['video'], unread: [] });
   });
});

describe('pay that landed once and then stopped', () => {
   const landing = { status: 'landed', payslip_net: 11400, landed_on: '2026-11-10', landed_in: 'Sample Bank' };
   const later = Date.parse('2026-12-27T09:00:00+08:00');
   /** Their bank, small payments from 1 Nov to `to`, and what else came in. */
   const bank = (to: string, rows: Array<[string, number, string, number?]> = [], over: Record<string, unknown> = {}) =>
      history([['2026-11-01', -100, 'Load'], ['2026-11-10', 11400, 'Sample Trading Corp'], ...rows, [to, -100, 'Load']], {
         institution: 'Sample Bank',
         ...over
      });
   const wallet = (...rows: Array<[string, number, string]>) => ({ ...history(rows), doc_type: 'gcash_history' });
   const stopped = (docs: DoubtInput['docs'], over: Partial<DoubtInput> = {}) =>
      notAddingUp({ ...base, now: later, landing, docs, ...over }).lines.find((l) => l.key === 'pay_stopped');

   it('their own bank covers the day and no pay came anywhere: the team sees the days, they are asked plainly', () => {
      const line = stopped([bank('2026-12-21')]);
      expect(line?.text).toBe(
         'Their pay of ₱11,400 landed on 10 Nov. Their Sample Bank history covers 10 Dec (it runs to 21 Dec) and no pay like it is there, or in their other histories.'
      );
      expect(line?.ask).toBe('Ask where the December pay went, or if the job changed.');
      expect(line?.borrower?.en).toBe('Your pay came in on 10 Nov. Which account did your December pay go to?');
      expect(line?.borrower?.local).toBe('Pumasok ang sahod mo noong 10 Nov. Saang account pumasok ang sahod mo para sa December?');
   });
   it('the bank’s history ends in November and only GCash covers December: nothing is said', () => {
      const gcash = wallet(['2026-11-01', -50, 'Load'], ['2026-12-22', -50, 'Load']);
      expect(stopped([bank('2026-11-28'), gcash])).toBeUndefined();
   });
   it('two papers of that bank with a hole over the payday are no cover; two that overlap are', () => {
      const second = (from: string) =>
         history(
            [
               [from, -80, 'Load'],
               ['2026-12-23', -80, 'Load']
            ],
            { institution: 'Sample Bank' }
         );
      expect(stopped([bank('2026-11-28'), second('2026-12-14')])).toBeUndefined();
      expect(stopped([bank('2026-12-08'), second('2026-12-07')])).toBeDefined();
   });
   it('the bank covers it, but pay came into GCash that month: nothing', () => {
      expect(stopped([bank('2026-12-21'), wallet(['2026-12-12', 6000, 'Sample Trading Corp'])])).toBeUndefined();
      expect(stopped([bank('2026-12-21'), wallet(['2026-12-12', 5000, 'Sample Trading Corp'])])).toBeDefined();
   });
   it('a loan, a refund or money they moved themselves is no pay; the payslip’s own amount is', () => {
      for (const text of ['GLoan proceeds', 'Refund for card payment', 'Transfer from GoalSave', 'Andres Demo Reyes — Transfer'])
         expect(stopped([bank('2026-12-21', [['2026-12-11', 9000, text]])]), text).toBeDefined();
      expect(stopped([bank('2026-12-21', [['2026-12-11', 9000, 'Andres Demo Reyes — Transfer']])])?.text).toContain(
         '₱9,000 on 11 Dec came from an account of their own.'
      );
      expect(stopped([bank('2026-12-21', [['2026-12-11', 11400, 'Andres Demo Reyes — Transfer']])])).toBeUndefined();
   });
   it('says nothing when it cannot tell', () => {
      const covered = [bank('2026-12-21')];
      // Not known where it landed, another bank, dollars, or the ten days after the payday are not over yet.
      expect(stopped(covered, { landing: { ...landing, landed_in: null } })).toBeUndefined();
      expect(stopped(covered, { landing: { ...landing, landed_in: 'Other Rural Bank' } })).toBeUndefined();
      expect(stopped(covered, { landing: { ...landing, currency: 'USD' } })).toBeUndefined();
      expect(stopped(covered, { now: Date.parse('2026-12-15T09:00:00+08:00') })).toBeUndefined();
      // It ends too soon, photos are missing in between, or a pay-sized row has no sure day.
      expect(stopped([bank('2026-12-12')])).toBeUndefined();
      expect(stopped([bank('2026-12-21', [], { unseen: [{ from: '2026-12-08', to: '2026-12-16' }] })])).toBeUndefined();
      expect(stopped([bank('2026-12-21', [['', 11400, 'Credit']])])).toBeUndefined();
   });
   it('one month came and the next did not: that one is named, whatever name the bank goes by', () => {
      const rcbc = history(
         [
            ['2026-10-01', -100, 'Load'],
            ['2026-10-10', 11400, 'Sample Trading Corp'],
            ['2026-11-09', 11000, 'Sample Trading Corp'],
            ['2026-12-21', -100, 'Load']
         ],
         { institution: 'Rizal Commercial Banking' }
      );
      const line = stopped([rcbc], { landing: { ...landing, landed_on: '2026-10-10', landed_in: 'RCBC' } });
      expect(line?.borrower?.en).toBe('Your pay came in on 10 Oct. Which account did your December pay go to?');
   });
   it('answered or asked already: their words, and no second question', () => {
      const line = stopped([{ ...bank('2026-12-21'), ...asked('pay_stopped', 'Sa Maya po, nagpalit kami') }]);
      expect(line?.text).toMatch(/Asked in the app, they said “Sa Maya po, nagpalit kami”\.$/);
      expect(line?.borrower).toBeUndefined();
      const open = stopped([{ ...bank('2026-12-21'), ...asked('pay_stopped', null) }]);
      expect([open?.borrower, open?.ask]).toEqual([undefined, 'The app asked them. No answer yet.']);
   });
});

describe('other money when pay is low', () => {
   const month = (net: number) => ({ at: '2026-12-01T00:00:00Z', month: { status: 'full', gross: net + 1000, net, months: 1 } });
   const low = { ...base, payslipMonth: month(11400) };
   const says = (english: string) => ({ answers: [clip(1, 'payback', { answers: true, english, fit: 'fits' })] });
   const told = (...papers: Array<ReturnType<typeof asked>>) =>
      papers.map((p) => ({ doc_type: 'payslip', created_at: '2026-12-16T02:00:00Z', ...p }));
   const help = (input: DoubtInput) => notAddingUp(input).lines.filter((l) => l.topic === 'help');
   const at = (input: DoubtInput) => help(input).map((l) => `${l.key}${l.borrower ? '?' : ''}`);
   const PARTNER =
      'Will a partner or family member help you pay this loan? If yes, about how much do they earn, and how often are they paid?';

   it('nothing named yet: asked once, openly', () => {
      const [line, ...rest] = help({ ...low, signUp: form({ payback: 'payday' }) });
      expect(rest).toEqual([]);
      expect(line).toMatchObject({
         key: 'help_any',
         label: 'Other money',
         text: 'Proven pay ₱11,400 a month (payslips). Nobody asked about other money.'
      });
      expect(line.borrower?.en).toMatch(/^Does any other money come in besides your pay/);
   });
   it('"only me" is a plain fact and asks nothing more', () => {
      for (const a of ['ako lang', 'Only me po', 'Wala po', 'None', 'Just my salary']) {
         const [line, ...rest] = help({ ...low, docs: told(asked('help_any', a)) });
         expect([line.key, line.borrower, line.ask, rest], a).toEqual(['help_any', undefined, 'No other money, they say.', []]);
      }
      // Something else comes in: said only, never counted. Asked and still open: not asked again.
      expect(help({ ...low, docs: told(asked('help_any', 'I rent out a room, 2,000 a month')) })[0].ask).toBe('Said only: not counted.');
      expect(at({ ...low, docs: told(asked('help_any', null)) })).toEqual(['help_any']);
   });
   it('low only when the month is known: one of two paydays is half of it', () => {
      const landing = { status: 'landed', payslip_net: 11400, landed_on: '2026-11-30', landed_in: 'Sample Bank' };
      const route = (when: string) => ({ who: 'employer', when, days: [30] });
      expect(at({ ...base, landing, payRoute: route('twice') })).toEqual([]);
      expect(help({ ...base, landing, payRoute: route('once') })[0].text).toContain('Proven pay ₱11,400 a month (the pay seen landing).');
      // How often they are paid is not known: one pay is no month.
      expect(at({ ...base, landing })).toEqual([]);
   });
   it('a relative in the video is asked about in neutral words, never as "you told us"', () => {
      const video = says('My husband will pay, he is a rider, paid daily.');
      const [line, ...rest] = help({ ...low, video });
      expect(rest).toEqual([]);
      expect(line.text).toBe(
         'Proven pay ₱11,400 a month (payslips). On video they mentioned a partner or family: “My husband will pay, he is a rider, paid daily”.'
      );
      expect(line.borrower?.en).toBe(PARTNER);
      const side = help({ ...low, video: says('From my salary, and my sideline.') })[0];
      expect(side.borrower?.en).toBe(
         'Do you have side income that will help you pay? If yes, what is it, about how much a month, and when did it last come in?'
      );
      // Saying there is none names nobody.
      for (const no of ['My partner has no job.', 'Wala akong sideline.', 'I don’t have a side job, only my salary.'])
         expect(at({ ...low, video: says(no) }), no).toEqual(['help_any?']);
      expect(at({ ...low, video: says('My pay is not enough, so my sister will help.') })).toEqual(['help_partner?']);
   });
   it('they picked family: "you told us", then whether that person knows, and never a third time', () => {
      const picked = { ...low, loanForm: form({ payback: 'family' }) };
      expect(help(picked)[0].borrower?.en).toMatch(
         /^You told us a partner or family member will help you pay\. About how much do they earn/
      );
      const two = help({ ...picked, docs: told(asked('help_partner', '₱700 a day')) });
      expect(two.map((l) => [l.key, l.borrower?.en])).toEqual([
         ['help_partner', undefined],
         ['help_agree', 'Do they know about this loan, and are they OK with helping?']
      ]);
      expect(two[0].text).toContain('they said “₱700 a day”');
      expect(two[1].ask).toBe('We never contact them. They owe nothing.');
      // The answer came in a later round, on another paper: the same question all the same.
      const three = help({ ...picked, docs: told(asked('help_agree', 'Opo, alam niya', 'r2_'), asked('help_partner', 'photo:u/x.png')) });
      expect(three.map((l) => l.borrower)).toEqual([undefined, undefined]);
      expect(three[0].text).toContain('they sent a screenshot');
      expect(three[1].text).toContain('they said “Opo, alam niya”');
      for (const no of ['only me, he can’t', 'My husband has no job', 'Wala po'])
         expect(at({ ...picked, docs: told(asked('help_partner', no)) }), no).toEqual(['help_partner']);
      expect(at({ ...picked, docs: told(asked('help_partner', 'Hindi ko sure, mga 500 a day')) })).toEqual(['help_partner', 'help_agree?']);
   });
   it('a typed answer that names somebody leads to the next question, in neutral words', () => {
      const [line] = help({ ...low, docs: told(asked('help_any', 'Asawa ko, 5,000 a month')) });
      expect([line.key, line.borrower?.en]).toEqual(['help_partner', PARTNER]);
      expect(line.text).toContain('Asked about other money, they said “Asawa ko, 5,000 a month”.');
      const [side] = help({ ...low, docs: told(asked('help_any', 'Online selling, 3,000 a month')) });
      expect(side.borrower?.en).toBe(
         'If you have side income that will help you pay, when did it last come in, and into which GCash, Maya or bank?'
      );
   });
   it('side income they gave at sign-up: only what is missing', () => {
      const [line, ...rest] = help({ ...low, signUp: form({ payback: 'side', side: { has: 'yes', from: ['sell'], amount: 3000 } }) });
      expect(rest).toEqual([]);
      expect(line.text).toBe('Proven pay ₱11,400 a month (payslips). They say they have side income of ₱3,000 a month (selling things).');
      expect(line.borrower?.en).toBe(
         'You told us about side income of about ₱3,000 a month. When did it last come in, and into which GCash, Maya or bank?'
      );
      const none = help({ ...low, signUp: form({ payback: 'side' }), docs: told(asked('help_side', 'Wala na po')) })[0];
      expect([none.ask, none.borrower]).toEqual(['It reads as no side income.', undefined]);
      expect(help({ ...low, signUp: form({ payback: 'side' }) })[0].borrower?.en).toBe(
         'You told us about side income. What is it, about how much a month, and when did it last come in?'
      );
   });
   it('they said there is no side income: a note, after everything else', () => {
      const [line] = help({ ...low, signUp: form({ payback: 'payday', side: { has: 'no', from: [], amount: null } }) });
      expect([line.key, line.text, line.ask, line.borrower]).toEqual([
         'help_none',
         'Proven pay ₱11,400 a month (payslips). They said they have no side income.',
         'Nothing to ask.',
         undefined
      ]);
   });
   it('pay not proven: only when they picked others to repay', () => {
      expect(help({ ...base, signUp: form({ payback: 'family' }) })[0].text).toMatch(/^Pay not proven yet\. They picked/);
      expect(at({ ...base, signUp: form({ payback: 'payday' }) })).toEqual([]);
      expect(at({ ...base, video: says('My husband will pay.') })).toEqual([]);
   });
   it('pay not proven, and they told us themselves that they earn little: asked too, with their own words', () => {
      const [line] = help({ ...base, monthlyIncome: 'under_200', signUp: form({ payback: 'payday' }) });
      expect([line.key, line.text]).toEqual([
         'help_any',
         'They said they earn under ₱12k a month, not proven yet. Nobody asked about other money.'
      ]);
      expect(at({ ...base, signUp: form({ band: 'b10' }) })).toEqual(['help_any?']);
      expect(at({ ...base, signUp: form({ band: 'b14' }) })).toEqual([]);
      // The band we placed them in is not what they said.
      expect(at({ ...base, monthlyIncome: '10_14k', signUp: form({ payback: 'payday' }) })).toEqual([]);
      // A side job alone is no reason to ask while the pay is only not proven yet.
      const side = { has: 'yes', from: ['sell'], amount: 3000 };
      expect(at({ ...base, signUp: form({ payback: 'payday', side }) })).toEqual([]);
      expect(at({ ...base, signUp: form({ payback: 'side', side }) })).toEqual(['help_side?']);
   });
   it('money their family sends is not called side income', () => {
      const side = { has: 'yes', from: ['family'], amount: 4000 };
      const [line] = help({ ...low, signUp: form({ payback: 'payday', side }) });
      expect(line.text).toBe('Proven pay ₱11,400 a month (payslips). They say their family sends them ₱4,000 a month.');
      expect(line.borrower?.en).toBe(
         'You told us your family sends you about ₱4,000 a month. When did it last come in, and into which GCash, Maya or bank?'
      );
      expect(help({ ...low, signUp: form({ side: { ...side, amount: null } }) })[0].borrower?.en).toBe(
         'You told us your family sends you money. About how much a month, and when did it last come in?'
      );
      expect(help({ ...low, signUp: form({ side: { ...side, from: ['family', 'sell'] } }) })[0].borrower?.en).toContain(
         'about side income'
      );
   });
   it('good payslips, but the pay stopped: whoever they named to pay is asked about, and nothing else', () => {
      const gone = {
         ...base,
         now: Date.parse('2026-12-27T09:00:00+08:00'),
         payslipMonth: month(22800),
         landing: { status: 'landed', payslip_net: 11400, landed_on: '2026-11-10', landed_in: 'Sample Bank' },
         docs: [
            history(
               [
                  ['2026-11-01', -100, 'Load'],
                  ['2026-12-21', -100, 'Load']
               ],
               { institution: 'Sample Bank' }
            )
         ]
      };
      const [line] = help({ ...gone, video: says('My husband will pay, he is a rider, paid daily.') });
      expect(line.key).toBe('help_partner');
      expect(line.text).toMatch(/^Their last pay we saw came on 10 Nov\. On video they mentioned a partner or family/);
      expect(line.borrower?.en).toBe(PARTNER);
      expect(at(gone)).toEqual([]);
      const asks = requestQuestions(notAddingUp({ ...gone, video: says('My husband will pay.') }), [], []);
      expect(asks.map((q) => q.id)).toEqual(['d_pay_stopped', 'd_help_partner']);
   });
   it('enough pay, Indonesia, or money from family as their work: nothing', () => {
      const signUp = form({ payback: 'family' });
      expect(at({ ...base, payslipMonth: month(25000), signUp })).toEqual([]);
      expect(at({ ...low, signUp, market: 'ID' })).toEqual([]);
      expect(at({ ...low, signUp: form({ payback: 'family', work: 'family' }) })).toEqual([]);
   });
   it('two questions at most, and pay and debts come first at a request', () => {
      const both = { payback: 'family', side: { has: 'yes', from: ['sell'], amount: 3000 } };
      const input = { ...low, loanForm: form(both), docs: told(asked('help_partner', '₱700 a day')) };
      expect(at(input)).toEqual(['help_partner', 'help_agree?', 'help_side?']);
      expect(requestQuestions(notAddingUp({ ...low, loanForm: form(both) }), [], []).map((q) => q.id)).toEqual([
         'd_help_partner',
         'd_help_side'
      ]);
      const debts = { has: 'no', who: [] };
      const paid = history([['2026-12-05', -800, 'Sent to Atome']]);
      const all = notAddingUp({
         ...low,
         payRoute: { who: 'employer', when: 'once', days: [30], amount: 30000 },
         docs: [paid],
         loanForm: form({ ...both, debts })
      });
      expect(requestQuestions(all, [], []).map((q) => q.id)).toEqual(['d_pay_amount', 'd_debts_paid', 'd_help_partner']);
      // No difference, only what they said: after everything that does not add up, in the post too.
      expect(
         notAddingUp({ ...low, video: { answers: [clip(2, 'work', { fit: 'differs', why: 'x' })] } }).lines.map((l) => l.topic)
      ).toEqual(['video', 'help']);
   });
   it('every question may be asked, and the next one is not taken for the one before it', () => {
      const ask = (l: ReturnType<typeof help>[number]) => ({
         id: `d_${l.key}`,
         team: `${l.text} ${l.ask}`,
         en: l.borrower?.en ?? '',
         local: l.borrower?.local ?? null,
         kind: 'text' as const
      });
      const any = ask(help(low)[0]);
      const anyPartner = ask(help({ ...low, docs: told(asked('help_any', 'Asawa ko, 5,000')) })[0]);
      const anySide = ask(help({ ...low, docs: told(asked('help_any', 'Online selling, 3,000')) })[0]);
      const video = help({ ...low, video: says('My husband will pay, and my sideline.') }).map(ask);
      const family = { ...low, loanForm: form({ payback: 'family' }) };
      const picked = help({ ...low, loanForm: form({ payback: 'family', side: { has: 'yes', from: [], amount: 3000 } }) }).map(ask);
      const agree = ask(help({ ...family, docs: told(asked('help_partner', '₱700 a day')) })[1]);
      const noAmount = ask(help({ ...low, loanForm: form({ payback: 'side' }) })[0]);
      for (const q of [any, anyPartner, anySide, agree, noAmount, ...video, ...picked]) expect([q.en, mayAsk(q)]).toEqual([q.en, true]);
      for (const [before, next] of [
         [any, anyPartner],
         [any, anySide],
         [any, agree],
         [anyPartner, agree],
         [video[0], agree],
         [picked[0], agree],
         [video[0], video[1]],
         [picked[0], picked[1]],
         [picked[0], noAmount]
      ])
         expect(freshQuestions([next], [before]), `${before.en} → ${next.en}`).toHaveLength(1);
   });
});

describe('what could not be loaded, and the post', () => {
   it('is listed as not loaded, never as fine', () => {
      const down = { evidence: null, docs: null, scans: null, loanForm: null, signUp: null, calls: null, video: null, landing: null };
      const d = notAddingUp({ ...base, ...down });
      expect(d).toEqual({
         lines: [],
         clear: [],
         unread: ['unnamed', 'name', 'pay', 'payslip', 'debts', 'help', 'job', 'video', 'rent', 'bill']
      });
   });
   it('odd data gives no line and no error', () => {
      const odd = {
         ...base,
         evidence: [{ key: 'bills:bill', value: 7 }],
         docs: [{ doc_type: null, created_at: 'x', files: 'no', extracted: [] }],
         scans: [{ doc_type: null, created_at: '', facts: 'x' }]
      };
      expect(notAddingUp(odd as unknown as DoubtInput).lines).toEqual([]);
   });
   it('adds nothing to the post when nothing was found, and the same words when something was', () => {
      expect(doubtPostLines(notAddingUp(base))).toEqual([]);
      const d = notAddingUp({ ...base, evidence: [{ key: 'bills:bill', value: { readable: true, name: 'Lorna Sample Cruz' } }] });
      expect(doubtPostLines(d)).toEqual([
         '🔎 What doesn’t add up\n• Bill: It is in the name of Lorna Sample Cruz, not theirs. Ask who that is to them.'
      ]);
   });
});

// They told us on the loan form who the name on the bill is (20261218020000).
describe('a bill in another name, and who that is', () => {
   const value = { readable: true, name: 'Lorna Sample Cruz', biller: 'Sample Electric', path: 'u/evidence/bill-elec-1.jpg' };
   const of = (over: Record<string, unknown>, more: Array<{ key: string; value: unknown }> = []) =>
      notAddingUp({ ...base, evidence: [{ key: 'bills:bill', value: { ...value, ...over } }, ...more] }).lines.filter(
         (l) => l.topic === 'bill'
      );
   it('says who it is, and that it is normal', () => {
      expect(of({ whose: { who: 'landlord', name: 'Lorna Sample Cruz' } })).toMatchObject([
         { key: 'bill_name', text: 'It is in the name of Lorna Sample Cruz. They said that is their landlord.', ask: 'This is normal.' }
      ]);
      expect(of({ whose: { who: 'other', words: 'my aunt' } })[0].text).toBe(
         'It is in the name of Lorna Sample Cruz. They said that is “my aunt”.'
      );
   });
   it('a name we could not read and they typed', () => {
      expect(of({ name: null, whose: { who: 'parent', name: 'Rosa Cruz' } })[0].text).toBe(
         'It is in the name of Rosa Cruz. They said that is their parent.'
      );
   });
   it('"That’s me" on another name is the one to check; no answer is asked as before', () => {
      expect(of({ whose: { who: 'me' } })[0]).toMatchObject({ ask: 'Check it against their ID.' });
      expect(of({})[0]).toMatchObject({ ask: 'Ask who that is to them.' });
      expect(of({ whose: { who: 'boss' } })[0]).toMatchObject({ ask: 'Ask who that is to them.' });
   });
   it('the bill the loan will pay is looked at too; one name on both is said once', () => {
      const loan = (name: string) => [{ key: 'bills:loan_bill', value: { ...value, name, path: 'u/evidence/bill-2.jpg' } }];
      expect(of({}, loan('Pedro Other Reyes')).map((l) => l.key)).toEqual(['bill_name', 'bill_name_2']);
      expect(of({}, loan('Lorna Sample Cruz'))).toHaveLength(1);
   });
});

// George, 2026-12-24: a payslip took a loan every payday, they had said "no loan", and the box called their debts clear.
describe('a loan on the payslip next to "no loan"', () => {
   const no = { payAnswers: { loans: [] }, loanForm: form({ debts: { has: 'no', who: [] } }) };
   const claim: Array<[string, number]> = [
      ['SSS Contribution', 600],
      ['Demo Salary Loan', 1000],
      ['Claim from previous month', 700]
   ];
   it('one line that is no deduction does not hide the loan', () => {
      const found = notAddingUp({ ...base, ...no, scans: [slip(claim)] });
      const line = found.lines.find((l) => l.key === 'debts_payslip');
      expect(line?.text).toContain('₱1,000 for “Demo Salary Loan”');
      expect(line?.borrower?.en).toBe(
         'Your payslip shows ₱1,000 taken for “Demo Salary Loan”. How much is left to pay, and when is the last payment?'
      );
      expect(found.clear).not.toContain('debts');
   });
   // The same day: "a one time deduction", and two payslips took it. Nobody noticed.
   it('their answer about the loan is held against all their payslips', () => {
      const scans = [slip(claim), slip(claim, { period_end: '2026-11-15' })];
      const said = (a: string) => ({
         doc_type: 'payslip',
         created_at: '2026-12-10T02:00:00Z',
         files: [{ path: 'u/slip.jpg' }],
         extracted: { period_end: '2026-11-30', payslip: { gross_pay: 10000, net_pay: 8400, total_deductions: 1600 } },
         answers: [{ id: 'd_debts_payslip', a }]
      });
      const debtsOf = (input: Record<string, unknown>) =>
         notAddingUp({ ...base, ...no, ...input }).lines.filter((l) => l.topic === 'debts');
      const once = 'Nothing left. It was a one time deduction.';
      const [line, ...rest] = debtsOf({ scans, docs: [said(once)] });
      expect([line.key, rest.length]).toEqual(['debts_answer', 0]);
      expect(line.text).toBe(
         'Asked about “Demo Salary Loan”, they said “Nothing left. It was a one time deduction”. But 2 payslips each take ₱1,000 for it.'
      );
      expect(line.borrower?.kind).toBe('photo');
      // One payslip, also when it was read twice: nothing speaks against it. The team sees what they said.
      for (const one of [[slip(claim)], [slip(claim), slip(claim)]]) {
         const [l] = debtsOf({ scans: one, docs: [said(once)] });
         expect([l.key, l.borrower]).toEqual(['debts_payslip', undefined]);
         expect(l.text).toContain('Asked in the app, they said “Nothing left.');
      }
      // Another amount is another deduction, and an answer that fits is not doubted.
      const other = slip([...claim.slice(0, 1), ['Demo Salary Loan', 400]], { period_end: '2026-11-15' });
      expect(debtsOf({ scans: [slip(claim), other], docs: [said(once)] })[0].key).toBe('debts_payslip');
      expect(debtsOf({ scans, docs: [said('₱3,000 left, last payment in January')] })[0].key).toBe('debts_payslip');
      // Not asked yet: the question says on how many payslips it is.
      expect(debtsOf({ scans, docs: [] })[0].borrower?.en).toContain('2 of your payslips each show ₱1,000');
   });
   it('only subtotals were read: the paper’s own check knows the loan', () => {
      const doc = {
         doc_type: 'payslip',
         created_at: '2026-12-10T02:00:00Z',
         files: [{ path: 'u/slip.jpg' }],
         extracted: {
            period_end: '2026-11-30',
            payslip: {
               gross_pay: 10000,
               net_pay: 8400,
               total_deductions: 1600,
               deduction_sections: [{ label: 'AFTER TAX DEDUCTIONS', amount: 1600 }]
            }
         }
      };
      const loans = { taken: 1000, not_taken: 0, lines: [{ label: 'Demo Salary Loan', amount: 1000, taken: true }] };
      expect(notAddingUp({ ...base, ...no, docs: [{ ...doc, doc_checks: { loans } }] }).lines.map((l) => l.key)).toContain('debts_payslip');
      // Nobody could read the lines: said as not compared, never as clear.
      const blind = notAddingUp({ ...base, ...no, docs: [doc] });
      expect(blind.clear).not.toContain('debts');
      expect(blind.unread).toContain('debts');
   });
});

// George, 2026-12-24: four banks took half of somebody's pay, and the app asked about one of them.
describe('every loan and bank on the payslip', () => {
   const no = { loanForm: form({ debts: { has: 'no', who: [] } }) };
   const banks: Array<[string, number]> = [
      ['SSS Contribution', 400],
      ['SUNNYBANK', 400],
      ['EASTERN DEMO BANK', 350],
      ['SUNNY SAVINGS BANK', 450]
   ];
   it('names each bank, biggest first, also one called a savings bank and one under 5% of the pay', () => {
      const input = { ...base, ...no, payAnswers: { loans: ['coop'] }, scans: [slip(banks)] };
      const found = notAddingUp(input);
      const [line] = found.lines;
      expect([line.key, found.lines.length]).toEqual(['payslip_unexplained', 1]);
      expect(line.text).toBe('Of the ₱1,600 taken off, ₱450 is “SUNNY SAVINGS BANK”, ₱400 is “SUNNYBANK” and ₱350 is “EASTERN DEMO BANK”.');
      expect(line.borrower?.en).toBe(
         'Your payslip shows money taken for 3 things: ₱450 for “SUNNY SAVINGS BANK”, ₱400 for “SUNNYBANK” and ₱350 for “EASTERN DEMO BANK”. What are they for? If they are loans, how much is left on each?'
      );
      // They said "no debts": never called clear while the banks are open.
      expect(found.clear).not.toContain('debts');
   });
   it('a few pesos to a bank is not worth a question', () => {
      const found = notAddingUp({ ...base, scans: [slip([['SSS Contribution', 1400], ['SUNNYBANK', 200]])] });
      expect(found.lines).toEqual([]);
   });
   it('one bank or one loan keeps the words it had', () => {
      const one = notAddingUp({ ...base, scans: [slip([['SSS Contribution', 600], ['SUNNYBANK', 1000]])] }).lines[0];
      expect(one.text).toBe('₱1,000 of the ₱1,600 taken off is “SUNNYBANK”.');
      expect(one.borrower?.en).toBe('Your payslip shows ₱1,000 taken for “SUNNYBANK”. What is it for? If it is a loan, how much is left?');
   });
   it('"no debts" next to several loans: all of them are named and asked about', () => {
      const loans: Array<[string, number]> = [
         ['Demo Safe Loan', 100],
         ['Demo Coop Loan', 200],
         ['SSS SLOAN', 300],
         ['Demo Salary Loan', 400],
         ['Pag-IBIG MP Ln', 500]
      ];
      const line = notAddingUp({ ...base, ...no, scans: [slip([['SSS Contribution', 100], ...loans])] }).lines.find((l) => l.key === 'debts_payslip');
      expect(line?.text).toContain('₱500 for “Pag-IBIG MP Ln”, ₱400 for “Demo Salary Loan”, ₱300 for “SSS SLOAN”, ₱200 for “Demo Coop Loan” and 1 more.');
      expect(line?.borrower?.en).toBe(
         'Your payslip shows money taken for 5 loans: ₱500 for “Pag-IBIG MP Ln”, ₱400 for “Demo Salary Loan”, ₱300 for “SSS SLOAN”, ₱200 for “Demo Coop Loan” and 1 more. How much is left on each, and when is the last payment?'
      );
   });
});
