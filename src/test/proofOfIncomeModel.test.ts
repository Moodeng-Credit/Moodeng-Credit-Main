import { describe, expect, it } from 'vitest';

import {
   coverText,
   docTitle,
   factsOf,
   helpOf,
   metricsById,
   proofCards,
   type ProofDoc,
   slipLine,
   sourceOf,
   splitAiRead,
   statementCard
} from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';

// Invented figures only.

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
   it('a paper that waits for Claude’s batch did not fail', () => {
      const error = 'read failed, our AI will try again by itself: photo reader: gemini 529: waits for Claude';
      const waits = doc({ status: 'failed', verdict: 'needs_review', score: null, error });
      expect(helpOf(waits)).toEqual({ level: 'reading', word: 'Waits for Claude', filled: 0, score: null, reason: null });
      expect(helpOf({ ...waits, status: 'processing' }).word).toBe('Being read…');
      expect(helpOf({ ...waits, error: 'read failed: it took too long' })).toMatchObject({
         word: 'Could not use it',
         reason: 'the read failed'
      });
   });
   it('titles', () => {
      expect(docTitle(doc({}))).toBe('Payslip');
      expect(docTitle(doc({ doc_type: 'gcash_history' }))).toBe('GCash history');
      expect(docTitle(doc({ doc_type: 'other' }))).toBe('Not an income paper');
      expect(docTitle(doc({ doc_type: 'made_up' }))).toBe('Not an income paper');
      expect(docTitle(doc({ doc_type: null, status: 'pending' }))).toBe('Not read yet');
      expect(docTitle(doc({ doc_type: null, status: 'done' }))).toBe('Not an income paper');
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
      income_in_php: 46_380
   };
   it('a full month is strong, 14+ days some help, under that little help', () => {
      expect(statementCard(st)).toMatchObject({
         title: 'GCash statement',
         facts: ['30 days', '₱46,380 in (all money, not only pay)'],
         help: { level: 'strong' }
      });
      expect(statementCard({ ...st, status: 'complete', days_covered: 28 }).help.level).toBe('strong');
      expect(statementCard({ ...st, status: 'partial', days_covered: 14 }).help).toMatchObject({ level: 'some', reason: 'only 14 days' });
      expect(statementCard({ ...st, status: 'partial', days_covered: 13 }).help).toMatchObject({ level: 'little', reason: 'only 13 days' });
      expect(statementCard({ ...st, source_app: null }).title).toBe('Bank statement');
   });
   it('says when a photo could not be checked for gambling, and a listed name found without an amount', () => {
      const photo = (gambling: { ok: boolean; names?: string[] }) => [{ path: 'u/1.jpg', mime: 'image/jpeg', gambling }];
      expect(statementCard({ ...st, files: photo({ ok: true }) }).facts).toHaveLength(2);
      expect(statementCard({ ...st, files: photo({ ok: false }) }).facts).toContain('the photo couldn’t be checked for gambling');
      expect(statementCard({ ...st, bet_names: ['ArionPlay'], files: photo({ ok: true, names: ['ArionPlay'] }) }).facts).toContain(
         'betting found: ArionPlay (amount not read)'
      );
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
      expect(card.files.map((f) => f.label)).toEqual(['PDF · 5 Dec to 11 Dec', 'Screenshot']);
      expect(card.lock).toContain('They gave the PDF password');
      expect(statementCard({ ...st, unlock: 'failed' }).lock).toContain('still locked');
      expect(statementCard({ ...st, problems: ['locked'] }).lock).toContain('still locked');
      expect(statementCard(st)).toMatchObject({ files: [], lock: null });
   });
});

describe('older scores', () => {
   it('a score from before 12 Dec is shown as an older score, with no Strong / Little word', () => {
      expect(helpOf({ ...doc({ score: 35 }), created_at: '2026-12-02T05:06:00Z' })).toMatchObject({
         level: 'old',
         word: 'Older score',
         filled: 0,
         score: 35
      });
      expect(helpOf({ ...doc({ score: 35 }), created_at: '2026-12-12T02:00:00Z' })).toMatchObject({ level: 'little' });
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
