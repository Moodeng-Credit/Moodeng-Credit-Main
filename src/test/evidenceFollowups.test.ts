// EVIDENCE read-then-ask follow-ups (switch evidence_signup, phase 2b). The server keeps the lines a read cannot explain
// on the saved read (asksOf); the phone builds at most 3 tap questions per document from them (followupsFor). With the
// switch off no read carries asks: the cards, the end and everything the page / interview get are as before.
// Everyone here is made up.
import { createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { EVIDENCE, followupTitle } from '@/app/screen/intake/copy';
import { FollowupCard } from '@/app/screen/intake/EvidenceBits';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import { buildClaims, type ClaimsEvidenceRow, followupLine } from '@/lib/evidence/claims';
import { type IntakeRead, type IntakeReads, visibleCards } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { withEvidenceRule, withoutEvidence } from '@/lib/intake/evidence';
import {
   answerOk,
   type AskFacts,
   asksOf,
   FOLLOWUP_OPTIONS,
   followupsFor,
   kindOfAskId,
   MAX_ASKS,
   pgJsonLength,
   READ_CAP,
   type ReadAsks,
   type ReadWithAsks,
   sameName,
   withAsks,
   withoutAsks
} from '@/lib/intake/followups';
import { BORROWERS } from '@/test/evidenceSignupFixtures';

import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';

const NO_FACTS: AskFacts = { top_in: [], cash_in: [], payslip: null };
const history = (extra: Partial<AskFacts> = {}): AskFacts => ({
   ...NO_FACTS,
   top_in: [
      { php: 8400, date: '2026-11-15', sender: 'Juan Dela Cruz' },
      { php: 3000, date: '2026-11-02', sender: 'JUAN DELA CRUZ' },
      { php: 12000, date: '2026-11-30', sender: 'ACME Trading Corp' },
      { php: 600, date: '2026-11-08', sender: 'Liza Reyes' },
      { php: 5000, date: null, sender: 'Rosa Lim' },
      { php: 4000, date: '2026-11-10', sender: null }
   ],
   cash_in: [{ php: 5000, date: '2026-11-20' }],
   ...extra
});
const payslip = (p: Partial<NonNullable<AskFacts['payslip']>>): AskFacts => ({
   ...NO_FACTS,
   payslip: { employer: 'ACME Trading', gross_pay: 12000, net_pay: 9750, total_deductions: 2250, deductions: [], ...p }
});
const read = (card: string, asks: ReadAsks | null, extra: Partial<IntakeRead> = {}): ReadWithAsks => ({
   path: `t/intake-${card}-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'gcash_history',
   monthly_php: 17_000,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...extra,
   ...(asks ? { asks } : {})
});

describe('asksOf (server): the lines a read cannot explain', () => {
   it('senders: biggest first, one per sender, dated, ₱1,000 or more; then cash in; at most 3, ids in that order', () => {
      const a = asksOf('gcash', history(), { lines: false })!;
      expect(a.list).toEqual([
         { id: 'gcash:s0', kind: 'sender', php: 12000, date: '2026-11-30', text: 'ACME Trading Corp' },
         { id: 'gcash:s1', kind: 'sender', php: 8400, date: '2026-11-15', text: 'Juan Dela Cruz' },
         { id: 'gcash:c0', kind: 'cash_in', php: 5000, date: '2026-11-20', text: null }
      ]);
      expect(a.list.length).toBe(MAX_ASKS);
      expect(a.employer).toBeNull();
   });
   it('a payslip: each loan / advance line (lines listed), and the employer to remember', () => {
      const a = asksOf(
         'proof',
         payslip({
            deductions: [
               { label: 'SSS Contribution', amount: 450, kind: 'tax_contribution' },
               { label: 'SSS Loan', amount: 1200, kind: 'loan_advance' },
               { label: 'Cash Advance', amount: 1800, kind: 'loan_advance' }
            ]
         }),
         { lines: true }
      )!;
      expect(a.list).toEqual([
         { id: 'proof:d0', kind: 'deduct', php: 1800, date: null, text: 'Cash Advance' },
         { id: 'proof:d1', kind: 'deduct', php: 1200, date: null, text: 'SSS Loan' }
      ]);
      expect(a.employer).toBe('ACME Trading');
   });
   it('a payslip with only block subtotals: never a deduction line; one lump when over 20% of gross', () => {
      const sections = [{ label: 'Loan Deductions', amount: 1200, kind: 'loan_advance' }];
      expect(asksOf('proof', payslip({ deductions: sections, total_deductions: 3000 }), { lines: false })!.list).toEqual([
         { id: 'proof:lump', kind: 'lump', php: 3000, date: null, text: null }
      ]);
      // 20% exactly is normal: nothing to ask, only the employer kept.
      expect(asksOf('proof', payslip({ total_deductions: 2400 }), { lines: false })).toEqual({ list: [], employer: 'ACME Trading' });
      // No total printed: gross − net.
      expect(asksOf('proof', payslip({ total_deductions: null, net_pay: 8000 }), { lines: false })!.list[0]).toMatchObject({
         kind: 'lump',
         php: 4000
      });
      // Lines listed but none is a loan: no lump either (the read labelled them).
      expect(
         asksOf(
            'proof',
            payslip({ total_deductions: 5000, deductions: [{ label: 'Withholding Tax', amount: 5000, kind: 'tax_contribution' }] }),
            { lines: true }
         )!.list
      ).toEqual([]);
   });
   it('nothing to ask and no employer: null', () => {
      expect(asksOf('gcash', NO_FACTS, { lines: false })).toBeNull();
      expect(
         asksOf('gcash', { ...NO_FACTS, top_in: [{ php: 900, date: '2026-11-01', sender: 'Liza Reyes' }] }, { lines: false })
      ).toBeNull();
   });
   it('a printed "*" never becomes bold on the card', () => {
      const a = asksOf('gcash', { ...NO_FACTS, top_in: [{ php: 2000, date: '2026-11-01', sender: '0917***1234' }] }, { lines: false })!;
      expect(a.list[0].text).toBe('0917•••1234');
   });
   it('sameName: words of the shorter in the longer; short single words never match', () => {
      expect(sameName('ACME', 'ACME Trading Corp')).toBe(true);
      expect(sameName('Juan Dela Cruz', 'JUAN DELA CRUZ')).toBe(true);
      expect(sameName('Jo', 'Jo Santos')).toBe(false);
      expect(sameName('Maria Santos', 'Ana Santos')).toBe(false);
   });
});

describe('the saved read stays under the 8000 cap', () => {
   it('pgJsonLength never under-counts Postgres jsonb text (a space after every ":" and ",")', () => {
      const v = { a: 1, b: [1, 2], c: 'x: y, z' };
      const pg = '{"a": 1, "b": [1, 2], "c": "x: y, z"}'.length;
      expect(pgJsonLength(v)).toBeGreaterThanOrEqual(pg);
   });
   it('drops the smallest asks until it fits, else saves the read without asks', () => {
      const asks = asksOf('gcash', history(), { lines: false })!;
      const base = read('gcash', null);
      expect(withAsks(base, asks).asks?.list.length).toBe(3);
      const big = read('gcash', null, { warnings: ['x'.repeat(READ_CAP - 200 - pgJsonLength(base) - 250)] });
      const trimmed = withAsks(big, asks);
      expect(pgJsonLength(trimmed)).toBeLessThanOrEqual(READ_CAP - 200);
      expect(trimmed.asks!.list.length).toBeLessThan(3);
      expect(trimmed.asks!.list.map((x) => x.id)).toEqual(asks.list.slice(0, trimmed.asks!.list.length).map((x) => x.id));
      const huge = read('gcash', null, { warnings: ['x'.repeat(READ_CAP)] });
      expect(withAsks(huge, asks)).toBe(huge);
      expect(withoutAsks(withAsks(base, asks))).toEqual(base);
   });
});

describe('followupsFor (phone): the questions still to ask', () => {
   const gcash = read('gcash', asksOf('gcash', history(), { lines: false }));
   it('the read’s asks, in order, with the options and "Something else" only on sender / cash in', () => {
      const list = followupsFor('gcash', gcash);
      expect(list.map((f) => f.id)).toEqual(['gcash:s0', 'gcash:s1', 'gcash:c0']);
      expect(list[0].options.map((o) => o.id)).toEqual(['employer', 'customer', 'family', 'me', 'unsure']);
      expect(list.every((f) => f.other)).toBe(true);
      const slip = read(
         'proof',
         { list: [{ id: 'proof:d0', kind: 'deduct', php: 1200, date: null, text: 'SSS Loan' }], employer: null },
         { doc_type: 'payslip' }
      );
      expect(followupsFor('proof', slip)[0]).toMatchObject({ kind: 'deduct', other: false });
   });
   it('a sender who is the employer on a payslip already read is not asked', () => {
      const proof = read('proof', { list: [], employer: 'ACME Trading' }, { doc_type: 'payslip' });
      expect(followupsFor('gcash', gcash, {}, { proof }).map((f) => f.id)).toEqual(['gcash:s1', 'gcash:c0']);
   });
   it('a sender they already called their employer, or already answered about elsewhere, is not asked again', () => {
      const asked = { 'proof:s0': { path: 't/intake-proof-1.jpg', option: 'family', sender: 'Juan Dela Cruz' } };
      expect(followupsFor('gcash', gcash, asked).map((f) => f.id)).toEqual(['gcash:s0', 'gcash:c0']);
      const boss = { 'proof:s0': { path: 't/intake-proof-1.jpg', option: 'employer', sender: 'ACME' } };
      expect(followupsFor('gcash', gcash, boss).map((f) => f.id)).toEqual(['gcash:s1', 'gcash:c0']);
   });
   it('answered for this read: not asked again; a new read of the card: asked again', () => {
      const soFar = { 'gcash:s0': { path: gcash.path, option: 'customer', sender: 'ACME Trading Corp' } };
      expect(followupsFor('gcash', gcash, soFar).map((f) => f.id)).toEqual(['gcash:s1', 'gcash:c0']);
      expect(followupsFor('gcash', { ...gcash, path: 't/intake-gcash-2.jpg' }, soFar).map((f) => f.id)).toEqual([
         'gcash:s0',
         'gcash:s1',
         'gcash:c0'
      ]);
   });
   it('no asks (switch off), an unreadable read, or a tampered list: nothing', () => {
      expect(followupsFor('gcash', read('gcash', null))).toEqual([]);
      expect(followupsFor('gcash', { ...gcash, status: 'unreadable', readable: false })).toEqual([]);
      expect(followupsFor('gcash', undefined)).toEqual([]);
      const odd = read('gcash', {
         list: [
            { id: 'proof:s0', kind: 'sender', php: 9, date: null, text: 'X Y' },
            { id: 'gcash:c0', kind: 'sender', php: 9, date: null, text: 'X Y' }
         ],
         employer: null
      });
      expect(followupsFor('gcash', odd)).toEqual([]);
   });
   it('answerOk: the same rules as the database', () => {
      expect(answerOk('sender', 'family')).toBe(true);
      expect(answerOk('sender', 'lent')).toBe(false);
      expect(answerOk('sender', 'other', 'My aunt in Cebu')).toBe(true);
      expect(answerOk('sender', 'other', ' ')).toBe(false);
      expect(answerOk('sender', 'other', 'a'.repeat(81))).toBe(false);
      expect(answerOk('deduct', 'other', 'x')).toBe(false);
      expect(answerOk('sender', 'family', 'words')).toBe(false);
      expect(answerOk('lump', 'loan', null, 1500)).toBe(true);
      expect(answerOk('lump', 'tax', null, 1500)).toBe(false);
      expect(answerOk('lump', 'loan', null, 0)).toBe(false);
      expect(kindOfAskId('extra:lump')).toBe('lump');
      expect(kindOfAskId('proof:c2')).toBe('cash_in');
      expect(kindOfAskId('proof:s3')).toBeNull();
      expect(kindOfAskId('bill:s0')).toBeNull();
   });
});

describe('switch off: nothing changes', () => {
   const withAsksOn = (r: IntakeReads): IntakeReads => {
      const out: IntakeReads = { ...r };
      for (const c of ['proof', 'gcash', 'extra'] as const)
         if (out[c])
            out[c] = {
               ...out[c]!,
               asks: { list: [{ id: `${c}:s0`, kind: 'sender', php: 9000, date: '2026-11-15', text: 'Juan Dela Cruz' }], employer: 'ACME' }
            } as IntakeRead;
      return out;
   };
   for (const b of BORROWERS) {
      it(`${b.name}: reads carrying asks give the same cards and end, phone and server`, () => {
         const r = withAsksOn(b.r);
         const ids = visibleCards(b.a, b.r).map((c) => c.id);
         expect(visibleCards(b.a, r).map((c) => c.id)).toEqual(ids);
         expect(srvCards.visibleCards(b.a, r).map((c) => c.id)).toEqual(ids);
         expect(JSON.parse(JSON.stringify(evaluateIntake(b.a, r)))).toEqual(JSON.parse(JSON.stringify(evaluateIntake(b.a, b.r))));
         expect(JSON.parse(JSON.stringify(srvEval.evaluateIntake(b.a, r)))).toEqual(JSON.parse(JSON.stringify(evaluateIntake(b.a, b.r))));
         // On, too: the questions are not cards (no card list change, no end change).
         expect(visibleCards(b.a, withEvidenceRule(r, true)).map((c) => c.id)).toEqual(
            visibleCards(b.a, withEvidenceRule(b.r, true)).map((c) => c.id)
         );
      });
   }
   it('what the page, the interview and the statement step get never carries asks', () => {
      const r = withAsksOn(BORROWERS[1].r);
      const plain = withoutEvidence(BORROWERS[1].a, r).reads;
      expect(JSON.stringify(plain)).not.toContain('asks');
      expect(plain).toEqual(withoutEvidence(BORROWERS[1].a, BORROWERS[1].r).reads);
      // No asks to begin with: the same objects' contents as before.
      expect(withoutEvidence(BORROWERS[0].a, BORROWERS[0].r).reads.proof).toBe(BORROWERS[0].r.proof);
   });
});

describe('words', () => {
   const BANNED = /gambl|sugal|desperate|lying|loan shark|wallet|pitaka|score|tier|rejected/i;
   it('the questions, word for word (spec section 4)', () => {
      expect(followupTitle({ kind: 'sender', php: 8400, date: '2026-11-15', text: 'Juan Dela Cruz' }, 'en')).toBe(
         '**₱8,400** came in on **Nov 15** from **Juan Dela Cruz**. Who is that?'
      );
      expect(followupTitle({ kind: 'cash_in', php: 5000, date: '2026-11-20', text: null }, 'en')).toBe(
         'You put in **₱5,000 cash** on **Nov 20**. Where was it from?'
      );
      expect(followupTitle({ kind: 'deduct', php: 1800, date: null, text: 'SSS Loan' }, 'en')).toBe(
         '**₱1,800** goes to **SSS Loan** each payday. Still paying it?'
      );
      expect(followupTitle({ kind: 'lump', php: 3000, date: null, text: null }, 'en')).toBe(
         '**₱3,000** was taken from your pay. What is the **biggest part**?'
      );
      expect(EVIDENCE.askLumpAmount.en).toBe('How much goes to it each payday?');
      expect(EVIDENCE.half('Nov 1–15', 'Nov 16–30').en).toBe('This payslip is **Nov 1–15**. Now send **Nov 16–30**.');
      expect(EVIDENCE.halfButton.en).toBe('Send the other half');
      expect(EVIDENCE.halfOnce.en).toBe('I am paid once a month');
      expect(FOLLOWUP_OPTIONS.sender.map((o) => o.label.en)).toEqual(['My employer', 'A customer', 'Family', 'Me. I put cash in', 'Not sure']);
      expect(FOLLOWUP_OPTIONS.cash_in.map((o) => o.label.en)).toEqual([
         'My pay, given in cash',
         'Sales from my business',
         'Someone lent it to me',
         'Savings at home',
         'Not sure'
      ]);
      expect(FOLLOWUP_OPTIONS.deduct.map((o) => o.label.en)).toEqual(['Yes, for a while', 'It ends soon', 'It is finished', 'Not sure']);
      expect(FOLLOWUP_OPTIONS.lump.map((o) => o.label.en)).toEqual([
         'Tax, SSS, PhilHealth',
         'A loan I am paying',
         'A cash advance',
         'Not sure'
      ]);
   });
   it('English and Filipino for every option, never a banned word, every Filipino line marked', () => {
      for (const list of Object.values(FOLLOWUP_OPTIONS))
         for (const o of list) {
            expect(o.label.fil.length).toBeGreaterThan(0);
            expect(`${o.label.en} ${o.label.fil}`).not.toMatch(BANNED);
         }
      for (const lang of ['en', 'fil'] as const)
         for (const k of ['sender', 'cash_in', 'deduct', 'lump'] as const)
            expect(followupTitle({ kind: k, php: 1000, date: '2026-11-01', text: 'Rosa Lim' }, lang)).not.toMatch(BANNED);
      const src = readFileSync('src/lib/intake/followups.ts', 'utf8');
      const block = src.slice(src.indexOf('export const FOLLOWUP_OPTIONS'), src.indexOf('export const otherAllowed'));
      expect(block.match(/FIL: native check/g)?.length ?? 0).toBeGreaterThanOrEqual(15);
   });
});

describe('the cards draw (switch on)', () => {
   const noop = () => undefined;
   const ask = (kind: 'sender' | 'cash_in' | 'deduct' | 'lump') =>
      followupsFor(
         'gcash',
         read('gcash', {
            list: [
               {
                  id: `gcash:${kind === 'lump' ? 'lump' : `${kind[0] === 'd' ? 'd' : kind[0] === 'c' ? 'c' : 's'}0`}`,
                  kind,
                  php: 5000,
                  date: '2026-11-20',
                  text: 'Rosa Lim'
               }
            ],
            employer: null
         })
      )[0];
   it('sender: four taps, the "Something else" link, then "Not sure"', () => {
      const html = renderToStaticMarkup(h(FollowupCard, { ask: ask('sender'), lang: 'en', onAnswer: noop }));
      expect(html.match(/role="radio"/g)?.length).toBe(4);
      expect(html).toContain('Something else');
   });
   it('deduction: three taps and "Not sure", no typing', () => {
      const html = renderToStaticMarkup(h(FollowupCard, { ask: ask('deduct'), lang: 'en', onAnswer: noop }));
      expect(html.match(/role="radio"/g)?.length).toBe(4);
      expect(html).not.toContain('Something else');
   });
   it('"Something else": one short line of at most 80 characters', () => {
      const html = renderToStaticMarkup(h(FollowupCard, { ask: ask('cash_in'), lang: 'en', onAnswer: noop, startStep: 'other' }));
      expect(html).toContain('maxLength="80"');
      expect(html).toContain('Where was it from?');
   });
   it('lump loan: the peso box and a way on without a number', () => {
      const html = renderToStaticMarkup(h(FollowupCard, { ask: ask('lump'), lang: 'en', onAnswer: noop, startStep: 'amount' }));
      expect(html).toContain('How much goes to it each payday?');
      expect(html).toContain('Not sure');
   });
   const proofCard = (evidence?: Parameters<typeof IntakeCard>[0]['evidence']) =>
      renderToStaticMarkup(
         h(IntakeCard, {
            answers: {
               work: 'job',
               band: 'b14',
               proof: { files: [{ path: 't/intake-proof-1.jpg', name: 'p.jpg', mime: 'image/jpeg', size: 1 }] }
            },
            card: 'proof',
            lang: 'en',
            onCommit: noop,
            onSkipUpload: noop,
            onUpload: noop,
            onAddMore: noop,
            payHalves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' },
            uploadError: null,
            uploadState: 'done',
            evidence
         })
      );
   it('F-HALF: the spec’s words with the switch on; today’s words with it off', () => {
      const on = proofCard({ half: true });
      expect(on).toContain('This payslip is <strong>Nov 1–15</strong>. Now send <strong>Nov 16–30</strong>.');
      expect(on).toContain('Send the other half');
      expect(on).toContain('I am paid once a month');
      const off = proofCard();
      expect(off).toContain('That’s half a month. Now send the other half: Nov 16–30');
      expect(off).toContain('Add Nov 16–30 payslip');
      expect(off).not.toContain('Send the other half');
      // Sign-up variety: the line is in the speech bubble, so the card does not say it twice.
      const bubble = proofCard({ half: true, halfInBubble: true });
      expect(bubble).not.toContain('Now send <strong>Nov 16–30</strong>');
      expect(bubble).toContain('Send the other half');
      expect(bubble).toContain('I am paid once a month');
   });
});

describe('the record (team only)', () => {
   const row = (key: string, claim: ClaimsEvidenceRow['claim'], value: Record<string, unknown>): ClaimsEvidenceRow => ({
      key,
      claim,
      value,
      source: 'signup'
   });
   const rows: ClaimsEvidenceRow[] = [
      row('income:sender:gcash:0', 'pay', { kind: 'sender', option: 'family', php: 8400, date: '2026-11-15', label: 'Juan Dela Cruz' }),
      row('income:sender:gcash:1', 'pay', {
         kind: 'sender',
         option: 'other',
         text: 'My cousin pays me back',
         php: 3000,
         date: '2026-11-02',
         label: 'Rosa Lim'
      }),
      row('income:cash_in:gcash:0', 'debts', { kind: 'cash_in', option: 'lent', php: 5000, date: '2026-11-20', label: null }),
      row('debts:deduction:proof:0', 'debts', { kind: 'deduct', option: 'ongoing', php: 1200, label: 'SSS Loan' }),
      row('debts:deduction:proof:1', 'debts', { kind: 'deduct', option: 'finished', php: 800, label: 'Cash Advance' }),
      row('debts:deduction_lump:extra', 'debts', { kind: 'lump', option: 'loan', php: 4000, each_payday: 1500 })
   ];
   const claims = buildClaims({ answers: { work: 'job', band: 'b14' }, evidenceRows: rows });
   const byId = (id: string) => claims.find((c) => c.id === id)!;
   it('who a sender is and their own words (in quotes) go under pay, listed only', () => {
      const pay = byId('pay');
      expect(pay.status).toBe('said');
      expect(pay.sources.map((s) => s.label)).toEqual([
         'Pay answer',
         '₱8,400 in on 2026-11-15 from Juan Dela Cruz: Family',
         '₱3,000 in on 2026-11-02 from Rosa Lim: Something else: "My cousin pays me back"'
      ]);
      expect(pay.flags).toEqual([]);
   });
   it('money lent, a loan deduction still paid and a lump loan are debt flags; "It is finished" is not', () => {
      const debts = byId('debts');
      expect(debts.flags).toEqual([
         'Cash in ₱5,000 on 2026-11-20: Someone lent it to me',
         'Payslip deduction ₱1,200 to "SSS Loan" each payday. Still paying: Yes, for a while',
         'Payslip deductions ₱4,000, biggest part: A loan I am paying (₱1,500 each payday)'
      ]);
      expect(debts.sources.some((s) => s.label.includes('It is finished'))).toBe(true);
      expect(debts.flags.some((f) => f.startsWith('Debt noted'))).toBe(false);
   });
   it('job start: "Paper says" next to what they said; a paper alone is shown', () => {
      const paper = row('job_start:paper', 'job_start', { date: '2025-02-01', months: 22, card: 'proof' });
      const both = buildClaims({
         answers: { work: 'job' },
         evidenceRows: [row('job_start:band', 'job_start', { band: 'lt4' }), { ...paper, source: 'system' }]
      }).find((c) => c.id === 'job_start')!;
      expect(both.status).toBe('said');
      expect(both.said).toBe('Less than 4 months');
      expect(both.reads).toEqual([{ by: 'Paper says', summary: 'Started 2025-02-01 (22 months before the read)' }]);
      expect(both.flags).toEqual(['Under 4 months in this work']);
      const alone = buildClaims({ answers: { work: 'job' }, evidenceRows: [paper] }).find((c) => c.id === 'job_start')!;
      expect(alone.status).toBe('shown');
   });
   it('followupLine: one line per answer', () => {
      expect(followupLine(rows[3])).toBe('Payslip deduction ₱1,200 to "SSS Loan" each payday. Still paying: Yes, for a while');
   });
});
