import { describe, expect, it } from 'vitest';

import {
   ASK,
   coverText,
   docTitle,
   factsOf,
   helpOf,
   LANDS_NO_PAY_LINE,
   landsDays,
   type MessengerFile,
   metricsById,
   missingAsks,
   proofCards,
   type ProofDoc,
   readAbove,
   roleTag,
   slipLine,
   sortMessengerFiles,
   sourceOf,
   splitAiRead,
   statementCard,
   steps,
   strengthPill
} from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import { incomeStrength } from '@/lib/evidence/docMeaning';
import { incomeParts, type IncomeView } from '@/lib/evidence/teamView';

// Invented figures only.

const view = (docs: Array<{ doc_type: string; monthly_php: number | null }>, monthly: number | null = 20_000): IncomeView =>
   incomeParts({
      incomeDocs: docs.map((d) => ({ ...d, readable: true, holder_match: null, created_at: '2026-12-01T00:00:00Z' })),
      profileMonthly: monthly
   });

describe('strengthPill', () => {
   it('Proven when paper and money landing agree', () => {
      const p = strengthPill(
         view([
            { doc_type: 'payslip', monthly_php: 20_000 },
            { doc_type: 'gcash_history', monthly_php: 19_000 }
         ])
      );
      expect(p).toMatchObject({ level: 'proven', word: 'Proven', tone: 'good' });
   });
   it('Nearly with the gap when the amounts differ', () => {
      const p = strengthPill(
         view([
            { doc_type: 'payslip', monthly_php: 19_700 },
            { doc_type: 'gcash_history', monthly_php: 8_850 }
         ])
      );
      expect(p.level).toBe('nearly');
      // The gap sentence shows on step 4 and in Still missing; the header only names the problem.
      expect(p.note).toBe('paper and money landing do not agree yet');
   });
   it('Paper only, Money only, Nothing yet', () => {
      expect(strengthPill(view([{ doc_type: 'payslip', monthly_php: 19_700 }]))).toMatchObject({
         word: 'Paper only',
         note: 'not seen landing yet'
      });
      expect(strengthPill(view([{ doc_type: 'bank_statement', monthly_php: 9_000 }]))).toMatchObject({
         word: 'Money only',
         note: 'no paper says what it is for'
      });
      expect(strengthPill(view([{ doc_type: 'remittance', monthly_php: 9_000 }])).note).toBe('only family support lands, not pay');
      expect(strengthPill(view([]))).toMatchObject({ level: 'nothing', word: 'Nothing yet', tone: 'muted' });
   });
   it('a gap in an agreeing pair (sender is not the employer) is Nearly', () => {
      const v = view([]);
      const strength = incomeStrength([
         { type: 'payslip', monthly_php: 20_000, employer: 'Bright Star Foods Inc.' },
         { type: 'gcash_history', monthly_php: 20_000, sender: 'Juan Example' }
      ]);
      expect(strengthPill({ ...v, strength }).level).toBe('nearly');
   });
});

describe('steps', () => {
   it('marks done, off (compared and differ) and todo', () => {
      const s = steps(
         view([
            { doc_type: 'payslip', monthly_php: 19_700 },
            { doc_type: 'gcash_history', monthly_php: 8_850 }
         ])
      );
      expect(s.map((x) => x.status)).toEqual(['done', 'done', 'done', 'off']);
      expect(s.map((x) => x.name)).toEqual(['They said what they earn', 'A paper says the pay', LANDS_NO_PAY_LINE, 'The numbers agree']);
      // The amounts agree: that is the pay landing.
      const agree = steps(
         view([
            { doc_type: 'payslip', monthly_php: 20_000 },
            { doc_type: 'gcash_history', monthly_php: 19_000 }
         ])
      );
      expect(agree[2]).toMatchObject({ status: 'done', name: 'Pay seen landing' });
   });
   it('numbers wait (todo, not off) while a side is missing or an amount is unknown', () => {
      expect(steps(view([{ doc_type: 'payslip', monthly_php: 19_700 }]))[3]).toMatchObject({
         status: 'todo',
         text: 'Needs a paper and the money landing first'
      });
      expect(
         steps(
            view([
               { doc_type: 'payslip', monthly_php: 19_700 },
               { doc_type: 'gcash_history', monthly_php: null }
            ])
         )[3].status
      ).toBe('todo');
   });
   it('nothing at all: all four dashed', () => {
      expect(steps(view([], null)).map((x) => x.status)).toEqual(['todo', 'todo', 'todo', 'todo']);
   });
});

describe('missingAsks', () => {
   it('nothing yet: the paper and the history first, then what they earn', () => {
      const v = view([], null);
      expect(missingAsks(v.parts, v.strength)).toEqual([ASK.says, ASK.lands, ASK.stated]);
   });
   it('a short history, and the gap sentence when both exist', () => {
      const v = view([
         { doc_type: 'payslip', monthly_php: 19_700 },
         { doc_type: 'gcash_history', monthly_php: 8_850 }
      ]);
      expect(missingAsks(v.parts, v.strength, { landsDays: 7 })).toEqual([
         'The history covers only 7 days: ask for a full month.',
         'Payslip says ₱19,700, the account shows ₱8,850 landing.'
      ]);
   });
   it('no gap line while the paper is missing', () => {
      const v = view([{ doc_type: 'gcash_history', monthly_php: 8_850 }]);
      expect(missingAsks(v.parts, v.strength, { landsDays: 30 })).toEqual([ASK.says]);
   });
   it('28 days is a full month; 27 is not', () => {
      const v = view([
         { doc_type: 'payslip', monthly_php: 20_000 },
         { doc_type: 'gcash_history', monthly_php: 20_000 }
      ]);
      expect(missingAsks(v.parts, v.strength, { landsDays: 28 })).toEqual([]);
      expect(missingAsks(v.parts, v.strength, { landsDays: 27 })).toEqual([ASK.shortHistory(27)]);
   });
});

describe('landsDays', () => {
   it('takes the longest history from documents and statements', () => {
      const docs = [
         { doc_type: 'gcash_history', metrics: { months_covered: 0.23 } },
         { doc_type: 'payslip', metrics: { months_covered: 3 } },
         { doc_type: 'remittance', metrics: { months_covered: 2 } }
      ];
      expect(Math.round(landsDays(docs, []) ?? 0)).toBe(7);
      expect(landsDays(docs, [{ status: 'complete', days_covered: 30 }])).toBe(30);
      expect(landsDays(docs, [{ status: 'open', days_covered: 30 }])).toBeCloseTo(6.99, 1);
      expect(landsDays([], [])).toBeNull();
   });
});

const doc = (over: Partial<ProofDoc>): ProofDoc => ({
   id: 'd1',
   created_at: '2026-12-03T07:05:00Z',
   status: 'done',
   doc_type: 'payslip',
   score: 85,
   verdict: 'looks_good',
   resend_reason: null,
   ai_note: null,
   error: null,
   flags: [],
   files: [{ path: 'u/messenger-1.jpg', mime: 'image/jpeg' }],
   file_hashes: null,
   ...over
});

describe('cards', () => {
   it('helpfulness bands: 70, 50 and 49', () => {
      expect(helpOf(doc({ score: 70, created_at: '2026-12-13T05:00:00Z' }))).toMatchObject({ level: 'strong', word: 'Strong', filled: 3 });
      expect(helpOf(doc({ score: 69, created_at: '2026-12-13T05:00:00Z' }))).toMatchObject({ level: 'some', filled: 2 });
      expect(helpOf(doc({ score: 50, created_at: '2026-12-13T05:00:00Z' }))).toMatchObject({ level: 'some', word: 'Some help' });
      expect(helpOf(doc({ score: 49, created_at: '2026-12-13T05:00:00Z' }))).toMatchObject({
         level: 'little',
         word: 'Little help',
         filled: 1
      });
   });
   it('could not use it: resend (with the reason), failed or skipped; being read without a score', () => {
      expect(helpOf(doc({ verdict: 'resend', resend_reason: 'password_protected', score: 20 }))).toMatchObject({
         level: 'unusable',
         filled: 0,
         reason: 'the PDF has a password'
      });
      expect(helpOf(doc({ status: 'failed', score: null })).level).toBe('unusable');
      expect(helpOf(doc({ status: 'skipped', score: null })).level).toBe('unusable');
      expect(helpOf(doc({ status: 'pending', score: null })).word).toBe('Being read…');
   });
   it('titles and role tags', () => {
      expect(docTitle(doc({}))).toBe('Payslip');
      expect(docTitle(doc({ doc_type: 'gcash_history' }))).toBe('GCash history');
      expect(docTitle(doc({ doc_type: 'other' }))).toBe('Not an income paper');
      expect(docTitle(doc({ doc_type: 'made_up' }))).toBe('Not an income paper');
      expect(docTitle(doc({ doc_type: null, status: 'pending' }))).toBe('Not read yet');
      expect(docTitle(doc({ doc_type: null, status: 'done' }))).toBe('Not an income paper');
      expect(roleTag(doc({}))?.text).toBe('Says the pay');
      expect(roleTag(doc({ doc_type: 'bank_statement' }))?.text).toBe('Shows money landing');
      expect(roleTag(doc({ doc_type: 'bill' }))?.text).toBe('A record, not pay');
      expect(roleTag(doc({ doc_type: 'other' }))?.text).toBe('Not proof');
      expect(roleTag(doc({ doc_type: null, status: 'processing' }))).toBeNull();
   });
   it('facts: take-home for a paper, all money in for a history, days under a month', () => {
      expect(factsOf(doc({}), { net_pay: 19_700, months_covered: 1 })).toEqual(['₱19,700 take-home pay']);
      expect(factsOf(doc({ doc_type: 'gcash_history' }), { monthly_in: 35_206.4, months_covered: 0.23, pay: { monthly: 8_850 } })).toEqual([
         '₱35,206 a month coming in (all money, not only pay)',
         '₱8,850 a month looks like pay',
         'covers 7 days'
      ]);
      expect(factsOf(doc({ doc_type: 'bank_statement', extracted: { currency: 'IDR' } }), { monthly_in: 4_500_000 })).toEqual([
         'IDR 4,500,000 a month coming in (all money, not only pay)'
      ]);
      expect(coverText(2.1)).toBe('2 months');
      expect(coverText(0.95)).toBe('1 month');
      expect(coverText(0.8)).toBe('24 days');
   });
   it('splits the verdict off the AI read and keeps decimals in the first sentence', () => {
      expect(splitAiRead('LEAN LEND (lend, lend, maybe): Salary of ₱19,700.50 from Bright Star. Only 7 days of history.')).toEqual({
         tag: 'lean lend',
         first: 'Salary of ₱19,700.50 from Bright Star.',
         rest: 'Only 7 days of history.'
      });
      expect(splitAiRead('Asked to send again: the PDF has a password.')).toEqual({
         tag: null,
         first: 'Asked to send again: the PDF has a password.',
         rest: ''
      });
      expect(splitAiRead(null)).toBeNull();
   });
   it('source: Messenger photos vs website uploads', () => {
      expect(sourceOf([{ path: 'u/messenger-abc.jpg' }])).toBe('Messenger');
      expect(sourceOf([{ path: 'u/1733.pdf' }])).toBe('website');
      expect(sourceOf([])).toBeNull();
   });
   it('folds re-sends of the same files into the first send, even a third time; newest card first', () => {
      const a = doc({ id: 'a', created_at: '2026-12-01T05:00:00Z', file_hashes: ['h1'] });
      const b = doc({ id: 'b', created_at: '2026-12-02T05:06:00Z', file_hashes: ['h1'] });
      const c = doc({ id: 'c', created_at: '2026-12-02T09:00:00Z', file_hashes: ['h2'] });
      const d = doc({ id: 'd', created_at: '2026-12-03T05:06:00Z', file_hashes: ['h1'] });
      const cards = proofCards([d, c, b, a]);
      expect(cards.map((x) => x.doc.id)).toEqual(['c', 'a']);
      expect(cards[1].again.map((x) => x.id)).toEqual(['b', 'd']);
   });
   it('matches the dossier metrics on the instant, not the string', () => {
      const m = metricsById(
         [doc({ id: 'a', created_at: '2026-12-03T07:05:00Z' })],
         [{ created_at: '2026-12-03T07:05:00.000+00:00', metrics: { net_pay: 1 } }]
      );
      expect(m.get('a')).toEqual({ net_pay: 1 });
   });
});

describe('statementCard', () => {
   const st = {
      source_app: 'gcash',
      status: 'complete',
      days_covered: 30,
      bet_total_php: 0,
      bet_names: [],
      holder_match: true,
      income_in_php: 45_579
   };
   it('a full month is strong, 14+ days some help, under that little help', () => {
      expect(statementCard(st)).toMatchObject({
         title: 'GCash statement',
         facts: ['30 days', '₱45,579 in (all money, not only pay)', 'betting ₱0'],
         help: { level: 'strong' }
      });
      expect(statementCard({ ...st, status: 'complete', days_covered: 28 }).help.level).toBe('strong');
      expect(statementCard({ ...st, status: 'partial', days_covered: 14 }).help).toMatchObject({ level: 'some', reason: 'only 14 days' });
      expect(statementCard({ ...st, status: 'partial', days_covered: 13 }).help).toMatchObject({ level: 'little', reason: 'only 13 days' });
      expect(statementCard({ ...st, source_app: null }).title).toBe('Bank statement');
   });
   it('names each file so it can be opened, and says if a locked PDF was', () => {
      const card = statementCard({
         ...st,
         unlock: 'typed',
         // 'locked' stays in the problems after the right password: opened wins.
         problems: ['locked'],
         files: [
            { path: 'u/a.pdf', mime: 'application/pdf', from: '2026-12-05', to: '2026-12-11' },
            { path: 'u/b.jpg', mime: 'image/jpeg', from: null, to: null }
         ]
      });
      expect(card.files.map((f) => f.label)).toEqual(['📄 PDF · 5 Dec to 11 Dec', '🖼️ Screenshot']);
      expect(card.lock).toContain('They gave the PDF password');
      expect(statementCard({ ...st, unlock: 'failed' }).lock).toContain('still locked');
      expect(statementCard({ ...st, problems: ['locked'] }).lock).toContain('still locked');
      expect(statementCard(st)).toMatchObject({ files: [], lock: null });
   });
});

describe('Messenger files', () => {
   const f = (id: string, category: string | null, sent_at: string, kind: MessengerFile['kind'] = 'image'): MessengerFile => ({
      id,
      kind,
      path: kind === 'video' ? null : `p/${id}.jpg`,
      mime: kind === 'video' ? null : 'image/jpeg',
      size: 1,
      skipped: kind === 'video' ? 'video' : null,
      category,
      sent_at,
      url: kind === 'video' ? null : `u/${id}`
   });
   it('read above: a document saved up to 12 hours after the picture (3 minutes of slack before)', () => {
      const docs = ['2026-12-03T07:05:00Z'];
      expect(readAbove('2026-12-03T07:08:00Z', docs)).toBe(true);
      expect(readAbove('2026-12-03T07:08:01Z', docs)).toBe(false);
      // Sent in pieces in the evening, saved as one document four hours later (seen live).
      expect(readAbove('2026-12-03T02:50:00Z', docs)).toBe(true);
      expect(readAbove('2026-12-02T19:05:00Z', docs)).toBe(true);
      expect(readAbove('2026-12-02T19:04:59Z', docs)).toBe(false);
   });
   it('a score from before 12 Dec is shown as an older score, with no Strong / Little word', () => {
      expect(helpOf({ ...doc({ score: 35 }), created_at: '2026-12-02T05:06:00Z' })).toMatchObject({
         level: 'old',
         word: 'Older score',
         filled: 0,
         score: 35
      });
      expect(helpOf({ ...doc({ score: 35 }), created_at: '2026-12-12T02:00:00Z' })).toMatchObject({ level: 'little' });
   });
   it('every file lands in exactly one list, labelled, with a breakdown', () => {
      const files = [
         f('1', 'proof_of_income', '2026-12-03T07:04:00Z'),
         f('2', 'work_or_business', '2026-12-01T01:00:00Z'),
         f('3', 'screenshot', '2026-12-02T01:00:00Z'),
         f('4', 'screenshot', '2026-12-02T02:00:00Z'),
         f('5', 'payment_proof', '2026-12-02T03:00:00Z'),
         f('6', 'document', '2026-12-02T04:00:00Z'),
         f('7', 'id', '2026-12-02T05:00:00Z'),
         f('8', 'unchecked', '2026-12-02T06:00:00Z'),
         f('9', null, '2026-12-02T07:00:00Z'),
         f('10', 'something_new', '2026-12-02T08:00:00Z'),
         f('11', 'proof_of_income', '2026-12-02T09:00:00Z', 'video')
      ];
      const s = sortMessengerFiles(files, ['2026-12-03T07:05:00Z']);
      expect(s.income.length + s.other.length).toBe(files.length);
      expect(s.income.map((x) => [x.label, x.readAbove])).toEqual([
         ['Income picture', true],
         ['Work photo', false]
      ]);
      expect(s.other.map((x) => x.label)).toEqual([
         'Video (not saved)',
         'File',
         'Not sorted yet',
         'Not sorted yet',
         'ID',
         'Bill or other document',
         'Repayment receipt',
         'App screenshot',
         'App screenshot'
      ]);
      expect(s.otherSummary).toBe(
         '2 app screenshots · 2 not sorted yet · 1 repayment receipt · 1 bill or document · 1 ID · 1 file · 1 video (not saved)'
      );
   });
});

describe('slipLine (a payslip inside a history send)', () => {
   const history = (payslip: unknown, doc_type = 'bank_statement') =>
      ({ doc_type, extracted: { currency: 'PHP', payslip } }) as unknown as Parameters<typeof slipLine>[0];
   it('is its own line, with the employer when read', () => {
      expect(slipLine(history({ employer: 'Sample Foods', net_pay: 18_000 }), { net_pay: 18_000 })).toBe(
         'Also in this send: payslip from Sample Foods: ₱18,000 take-home pay.'
      );
      expect(slipLine(history({ gross_pay: 20_000 }), { net_pay: null, gross_pay: 20_000 })).toBe(
         'Also in this send: payslip: ₱20,000 gross pay.'
      );
   });
   it('nothing for a history without one, a payslip send, or a remittance', () => {
      expect(slipLine(history(null), { monthly_in: 20_000 })).toBeNull();
      expect(slipLine(history({ net_pay: 18_000 }, 'payslip'), { net_pay: 18_000 })).toBeNull();
      expect(slipLine(history({ net_pay: 18_000 }, 'remittance'), { net_pay: 18_000 })).toBeNull();
   });
});
