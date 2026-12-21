import { describe, expect, it } from 'vitest';

import { fileChecks, onTheFile, papersSummary, requestDocuments, sentButNotCounted } from '@/app/admin/documentChecks';
import type { RowPaper } from '@/app/admin/requestPipeline';
import type { SentItem } from '@/app/admin/user/files/filesModel';

// Admin → Requests, an opened request: which paper each file belongs to, and what we say about it. All made up.
const paper = (id: string, tone: RowPaper['tone'] = 'good'): RowPaper => ({ id, label: id, words: '', tone });
const file = (key: string, over: Partial<SentItem> = {}): SentItem => ({
   key,
   files: [],
   at: '2026-12-10T05:00:00.000Z',
   place: 'Loan form',
   sentAs: null,
   label: 'payslip',
   name: 'Payslip',
   was: null,
   how: '',
   why: null,
   whyText: null,
   facts: [],
   mark: null,
   docId: null,
   group: 'pay',
   readGroup: null,
   again: [],
   read: 'read',
   slot: null,
   help: null,
   helpWhy: null,
   ...over
});
const bank = (key: string, over: Partial<SentItem> = {}) =>
   file(key, { label: 'bank_statement', name: 'Bank statement', group: 'history', ...over });
const words = (i: SentItem, p: string | null) => fileChecks(i, p).map((c) => `${c.mark}: ${c.words}`);

describe('which paper a file belongs to', () => {
   const papers = [paper('papers_pay_lands', 'bad'), paper('papers_history'), paper('papers_payslips', 'warn')];
   const under = (items: SentItem[], from = papers) => {
      const d = requestDocuments(from, items);
      return { ...Object.fromEntries(d.papers.map((p) => [p.paper.id, p.items.map((i) => i.key)])), others: d.others.map((i) => i.key) };
   };

   it('the one it was sent for, also when it is the wrong kind; else the paper that needs its kind', () => {
      expect(under([bank('a', { slot: 'papers_payslips' }), file('b'), bank('c'), file('d', { group: 'person' })])).toEqual({
         papers_pay_lands: [],
         papers_history: ['c'],
         papers_payslips: ['a', 'b'],
         others: ['d']
      });
   });

   it('a hospital bill is never put under the electric bill', () => {
      const bill = (key: string, slot: string | null) => file(key, { label: 'bill', group: 'bill', slot });
      const from = [paper('papers_electric', 'bad')];
      expect(under([bill('med', 'papers_bill'), bill('elec', 'papers_electric'), bill('old', null)], from)).toEqual({
         papers_electric: ['elec', 'old'],
         others: ['med']
      });
   });

   it('a file sent for a paper this loan does not ask for still goes where its kind fits', () => {
      expect(under([bank('a', { slot: 'papers_electric' })])).toMatchObject({ papers_history: ['a'], others: [] });
   });

   it('a history goes to "where your pay arrives" when that is the only paper it fits', () => {
      expect(under([bank('a')], [paper('papers_pay_lands')])).toEqual({ papers_pay_lands: ['a'], others: [] });
   });

   it('no file is ever dropped', () => {
      const items = [file('a'), bank('b'), file('c', { group: 'other', label: null })];
      const d = requestDocuments([], items);
      expect(d.others).toHaveLength(3);
   });
});

describe('what we say about a file', () => {
   it('right kind, readable, strong', () => {
      expect(words(file('a', { help: 'strong' }), 'papers_payslips')).toEqual([
         'yes: Right kind of document',
         'yes: Clear enough to read',
         'yes: Strong proof of income'
      ]);
   });

   it('wrong kind, and why it cannot be used', () => {
      expect(words(bank('a', { help: 'unusable', helpWhy: 'too old' }), 'papers_payslips')).toEqual([
         'no: Wrong kind: read as bank statement',
         'yes: Clear enough to read',
         'no: Can’t be used as proof of income: too old'
      ]);
   });

   it('never calls a file right that nobody could read or check', () => {
      const unread = words(file('a', { read: 'failed', why: 'unread', help: 'unusable' }), 'papers_payslips');
      expect(unread).toEqual(['ask: Open it to see if it is a payslip or pay paper', 'no: Our AI could not read it']);
      expect(words(file('b', { label: 'bill', group: 'bill', why: 'not_checked', read: 'not_read' }), 'papers_electric')).toEqual([
         'ask: Nobody checked that it is a bill',
         'ask: No AI has read it'
      ]);
      expect(words(file('c', { read: 'reading', label: null }), 'papers_payslips')).toEqual(['ask: Our AI is still reading it']);
   });

   it('no green tick when our two reads disagree, or when the chat only sorted the picture', () => {
      const whyText = 'Labelled payslip, read as bank statement';
      expect(words(file('a', { why: 'differs', whyText }), 'papers_payslips')[0]).toBe(`no: ${whyText}`);
      expect(words(file('b', { label: 'bill', group: 'bill', read: 'not_read' }), 'papers_electric')).toEqual([
         'ask: Nobody checked that it is a bill',
         'ask: No AI has read it'
      ]);
   });

   it('the team said the label is right: it is the right kind, also when no AI read it', () => {
      const mark = { path: 'b', shown: 'bill', verdict: 'right' as const, correct: null, by: 'Team', at: '2026-12-10T05:00:00.000Z' };
      expect(words(file('b', { label: 'bill', group: 'bill', read: 'not_read', mark }), 'papers_electric')[0]).toBe(
         'yes: Right kind of document'
      );
   });

   it('a payslip sent as a work photo and read as a payslip is the right kind for the payslips', () => {
      const x = file('a', { why: 'differs', whyText: 'Sent as work or business photo, read as payslip', readGroup: 'pay' });
      expect(words(x, 'papers_payslips')[0]).toBe('yes: Right kind of document');
   });

   it('says the proof words once', () => {
      expect(
         onTheFile(file('a', { facts: ['₱8,400 take-home pay', 'Strong proof of income', 'Could not be used as proof of income: old'] }))
      ).toEqual(['₱8,400 take-home pay']);
   });
});

it('the summary counts every paper once', () => {
   const row = (p: RowPaper, items: SentItem[] = []) => ({ paper: p, items });
   expect(papersSummary([row(paper('a')), row(paper('b', 'bad')), row(paper('c', 'warn')), row(paper('d', 'wait'))])).toBe(
      '1 of 4 OK, 1 not sent, 1 they must fix, 1 for us to check'
   );
   // Sent, but it doesn't count: never "not sent" over a list of files.
   expect(papersSummary([row(paper('a', 'bad'), [file('x')]), row(paper('b', 'bad'))])).toBe('0 of 2 OK, 1 not sent, 1 still needed');
   expect(papersSummary([row(paper('a', 'bad'), [file('x')])])).toBe('0 of 1 OK, 1 still needed');
   expect([sentButNotCounted(row(paper('a', 'bad'))), sentButNotCounted(row(paper('a'), [file('x')]))]).toEqual([false, false]);
});
