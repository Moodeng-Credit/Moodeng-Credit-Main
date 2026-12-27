import { describe, expect, it } from 'vitest';

import type { AdminIncomeDocument, AdminProofRequest } from '@/app/admin/adminSupabase';
import type { EvidenceStatement } from '@/app/admin/user/evidenceInput';
import {
   type FilesInput,
   filesTheySent,
   LABEL_CHOICES,
   type LabelCheck,
   labelName,
   type PrescreenFiles,
   shownLabel
} from '@/app/admin/user/files/filesModel';
import type { MessengerFile } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { ScanRow } from '@/lib/evidence/teamView';

// "Files they sent": one list, each file once, with the label it carries and whether a person should check it.
// Everyone and everything here is made up.

const AT = '2026-12-10T05:00:00.000Z';
const empty: FilesInput = {
   docs: [],
   dossierDocs: [],
   proofs: [],
   statements: [],
   prescreens: [],
   messenger: [],
   scans: [],
   checks: [],
   sentFor: {}
};
const doc = (id: string, over: Partial<AdminIncomeDocument> = {}) =>
   ({
      id,
      files: [{ path: `u1/${id}.jpg`, name: `${id}.jpg`, mime: 'image/jpeg', size: 111 }],
      status: 'done',
      doc_type: 'payslip',
      verdict: 'looks_good',
      risk: 'green',
      score: 80,
      flags: [],
      extracted: null,
      ai_note: null,
      error: null,
      questions: null,
      answers: null,
      decision: null,
      notified_at: null,
      created_at: AT,
      ...over
   }) as unknown as AdminIncomeDocument;
const scan = (paths: string[], doc_type: string | null, over: Partial<ScanRow> = {}) =>
   ({
      id: paths.join(),
      origin: 'income_doc',
      slot: null,
      paths,
      doc_type,
      readable: true,
      model: 'deepseek-flash',
      created_at: AT,
      ...over
   }) as ScanRow;
const proof = (files: AdminProofRequest['files']) =>
   ({
      id: 'p1',
      items: [{ id: 'cf_bills', kind: 'file', label: 'Your electric bill' }],
      files,
      created_at: AT,
      submitted_at: AT
   }) as unknown as AdminProofRequest;
const statement = (files: string[], over: Partial<EvidenceStatement> = {}) =>
   ({
      id: 's1',
      status: 'complete',
      source_app: 'gcash',
      days_covered: 35,
      submitted_at: AT,
      created_at: AT,
      files: files.map((path) => ({ path })),
      problems: [],
      ...over
   }) as unknown as EvidenceStatement;
const chat = (id: string, over: Partial<MessengerFile> = {}) =>
   ({
      id,
      kind: 'image',
      path: `psid/${id}.jpg`,
      mime: 'image/jpeg',
      size: 500,
      skipped: null,
      category: null,
      sent_at: AT,
      url: 'https://x.test/a.jpg',
      ...over
   }) as MessengerFile;
const prescreen = (over: Partial<PrescreenFiles>) =>
   ({
      id: 'ps1',
      created_at: AT,
      files_removed_at: null,
      income_files: null,
      answers: null,
      questions: null,
      intake_reads: null,
      ...over
   }) as PrescreenFiles;
const list = (over: Partial<FilesInput>) => filesTheySent({ ...empty, ...over });
const one = (over: Partial<FilesInput>) => {
   const { items } = list(over);
   expect(items).toHaveLength(1);
   return items[0];
};

describe('what a file is labelled', () => {
   it('a payslip sent as proof of income: named, read by whom, nothing to check', () => {
      const x = one({ docs: [doc('a')], scans: [scan(['u1/a.jpg'], 'payslip')] });
      expect(x).toMatchObject({ name: 'Payslip', group: 'pay', how: 'Read by DeepSeek', why: null, place: 'Proof page' });
   });

   it('sent as a payslip on the loan form, read as GCash history: the two differ, so check it', () => {
      const x = one({ docs: [doc('a', { doc_type: 'gcash_history' })], sentFor: { a: 'papers_payslips' } });
      expect(x).toMatchObject({ place: 'Loan form', sentAs: 'pay_paper', name: 'GCash history', group: 'history', why: 'differs' });
      expect(x.whyText).toBe('Sent as payslip or pay paper, read as GCash history');
   });

   it('the right kind for what they were asked: nothing to check', () => {
      expect(one({ docs: [doc('a')], sentFor: { a: 'papers_payslips' } }).why).toBeNull();
      expect(one({ docs: [doc('a', { doc_type: 'maya_history' })], sentFor: { a: 'papers_pay_lands' } }).why).toBeNull();
   });

   it('waits for Claude’s batch: says so, stays under the paper it was sent for, nothing to check', () => {
      const error = 'read failed, our AI will try again by itself: photo reader: gemini 529: waits for Claude';
      const x = one({
         docs: [doc('a', { doc_type: null, status: 'failed', verdict: 'needs_review', score: null, error })],
         sentFor: { a: 'papers_payslips' }
      });
      expect(x).toMatchObject({ why: null, whyText: 'Waits for Claude', read: 'not_read', group: 'pay', help: 'reading' });
      expect(x.facts.join(' ')).not.toMatch(/could not|failed/i);
   });

   it('the AI could not read it, and is still reading it', () => {
      expect(one({ docs: [doc('a', { doc_type: null, status: 'failed', verdict: null })] })).toMatchObject({
         why: 'unread',
         whyText: 'The AI could not read this'
      });
      expect(one({ docs: [doc('a', { doc_type: null, status: 'processing', verdict: null })] })).toMatchObject({
         why: null,
         whyText: 'The AI is still reading this',
         name: 'No label'
      });
   });

   it('a paper asked for again for another reason keeps its label', () => {
      expect(one({ docs: [doc('a', { verdict: 'resend', resend_reason: 'old_document' })] })).toMatchObject({ name: 'Payslip', why: null });
   });

   it('the reader has no word for a bill: it is named by what they sent it as, and says the AI did not name it', () => {
      const files = [{ item: 'cf_bills', path: 'u1/bill.jpg', name: 'bill.jpg', mime: 'image/jpeg' }] as AdminProofRequest['files'];
      const x = one({ proofs: [proof(files)], scans: [scan(['u1/bill.jpg'], 'other', { origin: 'proof_request' })] });
      expect(x).toMatchObject({ name: 'Bill', group: 'bill', why: 'not_checked', facts: ['Asked for: Your electric bill'] });
      expect(x).toMatchObject({
         how: 'Read by DeepSeek',
         whyText: 'Named by what they sent it as. The AI read it but did not say what it is'
      });
      expect(one({ proofs: [proof(files)] }).whyText).toBe('Named by what they sent it as. No AI checked it');
   });

   it('emailed to support@: says so, and never "Asked for"', () => {
      const files = [
         { item: 'papers_history', path: 't/email-1-statement.pdf', name: 'statement.pdf', mime: 'application/pdf' }
      ] as AdminProofRequest['files'];
      const mailed = {
         ...proof(files),
         created_by: 'Email',
         items: [{ id: 'papers_history', kind: 'proof', label: 'One month of GCash or bank history' }]
      } as AdminProofRequest;
      expect(one({ proofs: [mailed] })).toMatchObject({ place: 'Sent by email', facts: [] });
      expect(one({ proofs: [{ ...mailed, created_by: 'Emma' }] })).toMatchObject({
         place: 'Proof link',
         facts: ['Asked for: One month of GCash or bank history']
      });
      expect(
         one({ cards: [{ path: 'u1/evidence/bill-elec-mail-abcdef12-2.jpg', card: 'bill', readable: true, failed: false, at: AT }] })
      ).toMatchObject({ place: 'Sent by email', group: 'bill' });
      expect(
         one({ cards: [{ path: 'u1/evidence/bill-elec-abc.jpg', card: 'bill', readable: true, failed: false, at: AT }] })
      ).toMatchObject({ place: 'Loan form' });
   });

   it('sent as a bill, read as a payslip: check it', () => {
      const files = [{ item: 'cf_bills', path: 'u1/bill.jpg', name: 'bill.jpg', mime: 'image/jpeg' }] as AdminProofRequest['files'];
      expect(one({ proofs: [proof(files)], scans: [scan(['u1/bill.jpg'], 'payslip', { origin: 'proof_request' })] })).toMatchObject({
         name: 'Payslip',
         why: 'differs'
      });
   });

   it('one odd page in a statement stands on its own', () => {
      const { items } = list({
         statements: [statement(['u1/1.jpg', 'u1/2.jpg', 'u1/3.jpg'])],
         scans: [
            scan(['u1/1.jpg', 'u1/2.jpg'], 'gcash_history', { origin: 'statement' }),
            scan(['u1/3.jpg'], 'other', { origin: 'statement' })
         ]
      });
      expect(items).toHaveLength(2);
      expect(items.find((i) => i.files.length === 2)).toMatchObject({ name: 'GCash history', why: null });
      expect(items.find((i) => i.files.length === 1)).toMatchObject({ why: 'differs' });
   });
});

describe('each file once', () => {
   it('the same path from two places is one entry', () => {
      const x = one({ docs: [doc('a')], statements: [statement(['u1/a.jpg'])], scans: [scan(['u1/a.jpg'], 'payslip')] });
      expect(x.place).toBe('Proof page');
   });

   it('a chat picture that became a paper is counted, not listed twice', () => {
      const v = list({
         docs: [
            doc('a', { files: [{ path: 'u1/messenger-1.jpg', name: 'x', mime: 'image/jpeg', size: 500 }] as AdminIncomeDocument['files'] })
         ],
         messenger: [chat('m1')]
      });
      expect(v.items).toHaveLength(1);
      expect(v.items[0].place).toBe('Messenger');
      expect(v.same).toBe(1);
   });

   it('a chat picture of the same size is kept when no paper came from the chat', () => {
      expect(
         list({
            docs: [doc('a', { files: [{ path: 'u1/a.jpg', name: 'x', mime: 'image/jpeg', size: 500 }] as AdminIncomeDocument['files'] })],
            messenger: [chat('m1')]
         }).items
      ).toHaveLength(2);
   });

   it('deleted sign-up files are counted, never listed', () => {
      const v = list({
         prescreens: [prescreen({ files_removed_at: AT, income_files: [{ path: 'tok/1.jpg' }] })],
         scans: [scan(['tok/1.jpg'], 'payslip', { origin: 'prescreen_grade' })]
      });
      expect(v.items).toHaveLength(0);
      expect(v.removed).toBe(1);
   });

   it('a GScore photo from the loan form is listed, also when the AI could not read it, and a bill already listed is not listed twice', () => {
      const card = (path: string, kind: string, readable: boolean | null) => ({
         path,
         card: kind,
         readable,
         failed: readable === null,
         at: AT
      });
      expect(one({ cards: [card('u1/s.jpg', 'gscore', true)] })).toMatchObject({
         name: 'GScore screenshot',
         group: 'lending',
         slot: 'papers_gscore',
         read: 'read',
         why: null
      });
      expect(one({ cards: [card('u1/s.jpg', 'gscore', null)] })).toMatchObject({ group: 'lending', read: 'failed', why: 'unread' });
      expect(one({ scans: [scan(['u1/c.jpg'], 'other', { slot: 'dashboard_bill' })], cards: [card('u1/c.jpg', 'bill', true)] }).name).toBe(
         'Bill'
      );
   });

   it('a bill photo from the loan form keeps the paper it was sent for', () => {
      const bill = (path: string) => one({ scans: [scan([path], 'other', { slot: 'dashboard_bill' })] }).slot;
      expect([bill('u1/evidence/bill-elec-1.jpg'), bill('u1/evidence/bill-med-1.jpg'), bill('u1/evidence/bill-1.jpg')]).toEqual([
         'papers_electric',
         'papers_bill',
         null
      ]);
   });

   it('a chat picture that was only sorted is not called read', () => {
      expect(one({ messenger: [chat('m1', { category: 'bill' })] })).toMatchObject({ name: 'Bill', group: 'bill', read: 'not_read' });
      expect(one({ messenger: [chat('m1', { category: 'document' })] })).toMatchObject({
         name: 'Letter, form or other paper',
         group: 'other'
      });
   });

   it('a bill known only from its read is listed', () => {
      expect(one({ scans: [scan(['u1/c.jpg'], 'other', { slot: 'dashboard_bill' })] })).toMatchObject({ name: 'Bill', group: 'bill' });
   });

   it('a photo they sent and then left out says so, with what the gambling check saw, and is listed once', () => {
      const left = (f: object) =>
         one({
            prescreens: [prescreen({ left_out: { files: [{ path: 'tok/intake-gcash-1.jpg', ok: true, ...f }] } })],
            scans: [scan(['tok/intake-gcash-1.jpg'], 'gcash_history', { origin: 'intake_card' })]
         });
      expect(left({ names: ['BingoPlus'] })).toMatchObject({
         name: 'GCash history',
         group: 'history',
         facts: ['They sent this during sign-up, then left it out', 'Gambling on it: BingoPlus']
      });
      expect(left({ ai: ['Test Lucky Site'] }).facts).toContain('May be betting: Test Lucky Site');
      expect(left({ ok: false }).facts).toContain('Couldn’t be checked for gambling');
      expect(left({}).facts).toEqual(['They sent this during sign-up, then left it out']);
   });

   it('sign-up files take the read of their card', () => {
      const x = one({
         prescreens: [
            prescreen({
               income_files: [{ path: 'tok/g.jpg', kind: 'gcash' }],
               intake_reads: { gcash: { path: 'tok/g.jpg', doc_type: 'gcash_history', readable: true } }
            })
         ]
      });
      expect(x).toMatchObject({ name: 'GCash history', place: 'Sign-up questions', why: null });
   });
});

describe('chat pictures', () => {
   it('sorted ones keep their word, "proof of income" still needs a paper name, unsorted ones say so', () => {
      expect(one({ messenger: [chat('m', { category: 'payment_proof' })] })).toMatchObject({
         name: 'Payment receipt',
         group: 'receipt',
         why: null
      });
      expect(one({ messenger: [chat('m', { category: 'proof_of_income' })] })).toMatchObject({
         name: 'Proof of income',
         group: 'pay',
         why: 'not_checked'
      });
      expect(one({ messenger: [chat('m', { category: 'unsorted' })] })).toMatchObject({ label: null, why: 'unknown' });
      expect(one({ messenger: [chat('m')] })).toMatchObject({ label: null, why: 'unknown', whyText: 'No AI looked at this yet' });
      expect(one({ messenger: [chat('m', { kind: 'video', url: null })] })).toMatchObject({ name: 'Video', why: null });
   });

   it('two AIs sorted a chat picture: checked only when they name different kinds', () => {
      const two = (category: string, second_category: string | null) => one({ messenger: [chat('m', { category, second_category })] });
      expect(two('payslip', 'id')).toMatchObject({
         name: 'Payslip',
         why: 'differs',
         whyText: 'The two AIs disagree: payslip or ID, visa or contract'
      });
      expect(two('wallet_screen', 'money_history')).toMatchObject({ why: 'differs' });
      expect(two('screenshot', 'wallet_screen')).toMatchObject({ why: null });
      expect(two('id', 'id')).toMatchObject({ why: null, how: 'Two AIs looked at the picture and agree' });
      expect(two('id', null)).toMatchObject({ why: null, how: 'Sorted by the AI from the picture' });
   });
});

describe('what a chat picture is filed under', () => {
   const of = (category: string) => one({ messenger: [chat('m', { category })] });
   it('a wallet balance is not proof of income, and not a payslip', () => {
      expect(of('wallet_screen')).toMatchObject({ name: 'Wallet balance screen', group: 'other', why: null });
   });
   it('each income paper has its own name and place, and still needs a read', () => {
      expect(of('payslip')).toMatchObject({ name: 'Payslip', group: 'pay', why: 'not_checked' });
      expect(of('job_paper')).toMatchObject({ name: 'Job contract or salary notice', group: 'pay', why: 'not_checked' });
      expect(of('money_history')).toMatchObject({ name: 'Bank or wallet history', group: 'history', why: 'not_checked' });
      expect(of('remittance')).toMatchObject({ name: 'Remittance', group: 'history', why: 'not_checked' });
   });
});

describe('the team mark', () => {
   const docs = [doc('a')];
   const mark = (over: Partial<LabelCheck>): LabelCheck => ({
      path: 'u1/a.jpg',
      shown: 'payslip',
      verdict: 'right',
      correct: null,
      by: 'Team Person',
      at: AT,
      ...over
   });

   it('right: nothing left to check', () => {
      const x = one({ docs, sentFor: { a: 'papers_history' }, checks: [mark({})] });
      expect(x.why).toBeNull();
      expect(x.mark?.by).toBe('Team Person');
   });

   it('wrong: shows the team’s word, what the AI called it, and moves group', () => {
      const x = one({ docs, checks: [mark({ verdict: 'wrong', correct: 'bank_statement' })] });
      expect(x).toMatchObject({ name: 'Bank statement', was: 'Payslip', group: 'history', why: null });
      // Marked again or taken back: still against the AI's label.
      expect(shownLabel(x)).toBe('payslip');
   });

   it('a mark on an older label is not shown', () => {
      const x = one({ docs, checks: [mark({ shown: 'coe', verdict: 'wrong', correct: 'bill' })] });
      expect(x).toMatchObject({ name: 'Payslip', mark: null });
   });

   it('every choice has a name and can be saved', () => {
      for (const k of LABEL_CHOICES) {
         expect(k).toMatch(/^[a-z_]{2,40}$/);
         expect(labelName(k)).not.toMatch(/_/);
      }
      expect(new Set(LABEL_CHOICES.map(labelName)).size).toBe(LABEL_CHOICES.length);
   });
});

describe('the list', () => {
   it('papers first, newest first, and counts what needs a person', () => {
      const v = list({ docs: [doc('old', { created_at: '2026-12-01T00:00:00Z' }), doc('new')], messenger: [chat('m')] });
      expect(v.groups.map((g) => g.name)).toEqual(['Payslips and pay papers', 'Everything else']);
      expect(v.groups[0].items.map((i) => i.docId)).toEqual(['new', 'old']);
      expect(v).toMatchObject({ files: 3, toCheck: 1 });
   });

   it('nothing sent', () => {
      expect(list({})).toMatchObject({ items: [], groups: [], files: 0, toCheck: 0 });
   });
});
