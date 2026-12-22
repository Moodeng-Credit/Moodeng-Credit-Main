import { describe, expect, it } from 'vitest';

import type { PaperFiles } from '@/app/admin/documentChecks';
import { currentStep, type PipelineRow } from '@/app/admin/requestPipeline';
import { type AnswerRow, answerRows, countRows, dueWords, loanHistory, loansOf, moveOf } from '@/app/admin/requestWalkModel';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import type { Dossier } from '@/app/admin/user/userDossierModel';

const NOW = Date.parse('2026-12-18T05:00:00Z');

type Loan = Dossier['loans'][number];
const loan = (id: string, sent: string, amount: number, due: string, paid: string | null, more: Partial<Loan> = {}) =>
   ({
      id,
      amount,
      total: amount * 1.1,
      repaid: paid ? amount * 1.1 : 0,
      loan_status: 'Lent',
      repayment_status: paid ? 'Paid' : 'Unpaid',
      reason: null,
      created_at: `${sent}T03:00:00Z`,
      funded_at: `${sent}T05:00:00Z`,
      due_date: due,
      due_timezone: 'Asia/Manila',
      repaid_at: paid ? `${paid}T05:00:00Z` : null,
      refunded_at: null,
      offplatform_settled_at: null,
      is_test: false,
      schedule: null,
      ...more
   }) as unknown as Loan;
const onTime = loan('a', '2026-11-21', 35, '2026-12-05', '2026-12-04');
const late = loan('b', '2026-10-18', 30, '2026-11-01', '2026-11-04');

const dossier = (user: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
   ({ user, loans: [], prescreens: [], call_screenings: [], ...more }) as unknown as Dossier;
const paper = (id: string, tone: PaperFiles['paper']['tone'], words: string, items: SentItem[] = [], label = id) =>
   ({ paper: { id, label, tone, words }, items }) as unknown as PaperFiles;
const file = (key: string, label: string) => ({ key, label, name: key, at: '2026-12-17T03:00:00Z', files: [] }) as unknown as SentItem;
const rowsOf = (papers: PaperFiles[], d: Dossier | null | undefined = dossier(), more = {}, closed = false) =>
   answerRows({ papers, answers: [], items: papers.flatMap((p) => p.items), ...more }, d, NOW, closed);
const at = (rows: AnswerRow[], key: string) => rows.find((r) => r.key === key)!;

describe('loanHistory', () => {
   it('says each loan in plain words, newest first', () => {
      const h = loanHistory([late, onTime], NOW);
      expect(h.count).toBe(2);
      expect(h.lines.map((l) => [l.day, l.amount, l.state, l.words])).toEqual([
         ['Nov 21', '$35', 'good', 'Paid on time'],
         ['Oct 18', '$30', 'late', 'Paid 3 days late']
      ]);
      expect(h.summary).toBe('1 paid on time, 1 paid late');
   });

   it('an open loan and one past its day are not called paid', () => {
      const h = loanHistory([loan('c', '2026-12-10', 40, '2026-12-24', null), loan('d', '2026-12-02', 60, '2026-12-16', null)], NOW);
      expect(h.lines.map((l) => l.words)).toEqual(['Open, due Dec 24', 'Overdue, was due Dec 16']);
      expect(h.summary).toBe('1 open, 1 overdue now');
   });

   it('one day late is "1 day"', () => {
      expect(loanHistory([loan('e', '2026-10-18', 30, '2026-11-01', '2026-11-02')], NOW).lines[0].words).toBe('Paid 1 day late');
   });

   it('a request nobody funded is not a loan', () => {
      expect(loanHistory([loan('f', '2026-12-10', 40, '2026-12-24', null, { funded_at: null, loan_status: 'Requested' })], NOW).count).toBe(
         0
      );
   });
});

describe('loansOf', () => {
   it('not loaded is never "no loans"', () => {
      expect(loansOf(undefined, NOW)).toBe('loading');
      expect(loansOf(null, NOW)).toBe('failed');
      expect(loansOf({ user: {} } as unknown as Dossier, NOW)).toBe('failed');
      expect(loansOf(dossier(), NOW)).toMatchObject({ count: 0 });
   });
});

describe('answerRows', () => {
   it('what needs us first, then missing, then their move, then the rest in the order we ask', () => {
      const rows = rowsOf([
         paper('papers_history', 'good', 'OK'),
         paper('papers_gscore', 'warn', 'Sent, not enough: cut off'),
         paper('papers_electric', 'bad', 'Not sent'),
         paper('papers_payslips', 'wait', 'Sent, our read failed: a person must look', [file('slip', 'payslip')])
      ]);
      expect(rows.map((r) => [r.key, r.tone])).toEqual([
         ['pay', 'need'],
         ['papers_electric', 'missing'],
         ['papers_gscore', 'theirs'],
         ['papers_history', 'ok'],
         ['job', 'plain'],
         ['call', 'plain']
      ]);
      expect(at(rows, 'pay').words).toBe('Our read failed: a person must look');
      expect(countRows(rows, 'missing')).toBe(1);
   });

   it('what we never asked is never missing', () => {
      const rows = rowsOf([]);
      expect(rows.map((r) => r.key)).toEqual(['pay', 'job', 'call']);
      expect(rows.every((r) => r.tone === 'plain')).toBe(true);
      expect(at(rows, 'pay')).toMatchObject({ answer: 'No answer saved', dim: true, files: null });
   });

   it('not loaded says so, and still loading says nothing yet', () => {
      for (const key of ['pay', 'job', 'call']) {
         expect(at(rowsOf([], null), key)).toMatchObject({ answer: 'Not loaded', dim: true, tone: 'plain' });
         expect(at(answerRows({ papers: [], answers: [], items: [] }, undefined, NOW), key)).toMatchObject({
            answer: null,
            loading: true,
            tone: 'plain'
         });
      }
   });

   it('a file that does not count is not called "nothing sent"', () => {
      const row = at(rowsOf([paper('papers_electric', 'bad', 'Not sent', [file('old', 'bill')])]), 'papers_electric');
      expect(row).toMatchObject({ tone: 'missing', words: 'They sent this, but it does not count for this loan' });
      expect(at(rowsOf([paper('papers_electric', 'bad', 'Not sent')]), 'papers_electric').words).toBeNull();
   });

   it('a paper being read needs nobody, and nothing on a closed request needs us', () => {
      expect(at(rowsOf([paper('papers_history', 'wait', 'Sent, being read')]), 'papers_history').tone).toBe('wait');
      const failed = [paper('papers_history', 'wait', 'Sent, our read failed: a person must look')];
      expect(at(rowsOf(failed), 'papers_history').tone).toBe('need');
      expect(at(rowsOf(failed, dossier(), {}, true), 'papers_history').tone).toBe('wait');
   });

   it('an answer nobody has read needs us, one we looked at does not show', () => {
      const answer = { key: 'x', asked: 'Your latest payslip', text: 'We get none', at: null, cant: true, looked: false };
      expect(rowsOf([], dossier(), { answers: [answer] })[0]).toMatchObject({ key: 'x', tone: 'need', answer: '“We get none”' });
      expect(rowsOf([], dossier(), { answers: [{ ...answer, looked: true }] }).some((r) => r.key === 'x')).toBe(false);
   });

   it('a work certificate stands with the job, unless it is already the paper shown for their pay', () => {
      const coe = file('coe', 'coe');
      const slip = file('slip', 'payslip');
      expect(at(rowsOf([paper('papers_payslips', 'good', 'OK', [slip, coe])]), 'job').files).toEqual([coe]);
      expect(at(rowsOf([paper('papers_payslips', 'good', 'OK', [coe])]), 'job').files).toBeNull();
   });
});

describe('the purple box', () => {
   it('the pay back day is the calendar day, wherever it is read', () => {
      expect(dueWords('2027-01-06')).toBe('Jan 6');
      expect(dueWords(null)).toBeNull();
      expect(dueWords('soon')).toBeNull();
   });

   const row = (o: Partial<PipelineRow>) =>
      ({ stage: 'check', whose: 'us', since: '2026-12-17T16:00:00Z', steps: [], ...o }) as PipelineRow;
   it('says whose move it is and for how long', () => {
      expect(moveOf(row({}), NOW)).toEqual({ tone: 'warn', words: 'Our move, waiting 13 h' });
      expect(moveOf(row({ whose: 'borrower' }), NOW).words).toBe('Their move, waiting 13 h');
   });

   it('our check is the step it stands on when a paper is missing too', () => {
      const steps = [
         { key: 'papers', state: 'now', words: 'Missing: Electric bill' },
         { key: 'check', state: 'now', words: 'A person must look' }
      ] as PipelineRow['steps'];
      expect(currentStep(row({ steps }))?.key).toBe('check');
      expect(currentStep(row({ steps, whose: 'borrower' }))?.key).toBe('papers');
   });
});
