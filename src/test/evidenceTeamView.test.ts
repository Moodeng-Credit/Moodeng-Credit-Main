import { describe, expect, it } from 'vitest';

import { toClaimsInput } from '@/app/admin/user/evidenceInput';
import { CALL_ITEM, callOpenItems } from '@/lib/evidence/callItems';
import { buildClaims, type Claim, type ClaimId, type ClaimsEvidenceRow, type ClaimStatus } from '@/lib/evidence/claims';
import {
   claimLabel,
   evidenceReading,
   incomeParts,
   isStoragePath,
   modelsByPath,
   paperFigure,
   parseScanFacts,
   partMonth,
   pathsOf,
   payslipAddsUp,
   type ScanRow,
   under4Months
} from '@/lib/evidence/teamView';
import type { IntakeRead } from '@/lib/intake/cards';

// Made-up people and papers only.
const row = (claim: ClaimId, key: string, value: Record<string, unknown> = {}, source = 'signup'): ClaimsEvidenceRow => ({
   claim,
   key,
   value,
   source
});
const claim = (id: ClaimId, status: ClaimStatus, counts = true): Claim => ({
   id,
   status,
   said: null,
   sources: [],
   reads: [],
   flags: [],
   counts
});
const read = (path: string, over: Partial<IntakeRead> = {}): IntakeRead => ({
   path,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: 28_400,
   period_days: 15,
   currency: 'PHP',
   warnings: [],
   ...over
});
const PAYSLIP_FACTS = {
   top_in: [],
   cash_in: [],
   senders: [],
   pay_sender: null,
   months_with_pay: [],
   payslip: {
      employer: 'Bayside Foods Inc',
      gross_pay: 18_000,
      net_pay: 14_200,
      total_deductions: 3_800,
      deductions: [
         { label: 'SSS loan', amount: 1_800, kind: 'loan_advance' },
         { label: 'Tax', amount: 2_000, kind: 'tax_contribution' }
      ],
      hire_date: null,
      ytd_gross: null,
      period_start: '2026-11-01',
      period_end: '2026-11-15'
   },
   sss: null
};
const scan = (over: Partial<ScanRow> = {}): ScanRow => ({
   id: 's1',
   origin: 'intake_card',
   slot: 'proof',
   paths: ['0123456789abcdef0123456789abcdef/proof-1.jpg'],
   doc_type: 'payslip',
   readable: true,
   facts: PAYSLIP_FACTS,
   model: 'sample-reader-1',
   created_at: '2026-12-01T03:00:00Z',
   ...over
});

describe('evidenceReading (team-only strength)', () => {
   it('counts shown + checked of the claims that count, and checked apart', () => {
      const r = evidenceReading([
         claim('identity', 'checked'),
         claim('job', 'shown'),
         claim('job_start', 'said'),
         claim('pay', 'checked'),
         claim('pay_lands', 'none'),
         claim('bills', 'shown'),
         claim('debts', 'shown', false)
      ]);
      expect(r).toMatchObject({ total: 6, shown: 4, checked: 2, off: 0, label: 'Shown 4 of 6 · Checked 2' });
      expect(r.segments.map((s) => s.id)).toEqual(['identity', 'job', 'job_start', 'pay', 'pay_lands', 'bills']);
   });
   it("an 'off' claim is neither missing nor shown, and is named apart", () => {
      const r = evidenceReading([claim('identity', 'checked'), claim('pay', 'off'), claim('bills', 'none')]);
      expect(r).toMatchObject({ total: 2, shown: 1, checked: 1, off: 1 });
      expect(r.label).toBe('Shown 1 of 2 · Checked 1 · Doesn’t fit 1');
   });
   it('nothing on file reads as 0 of n', () => {
      expect(evidenceReading(buildClaims({ answers: { work: 'job' } })).label).toMatch(/^Shown 0 of \d+ · Checked 0$/);
   });
});

describe('incomeParts (the four parts, in code)', () => {
   it('nothing at all: never "no income proof", each part says what is missing', () => {
      const v = incomeParts({});
      expect(v.line).toBe('Income: nothing yet that says the pay or shows it landing.');
      expect(v.parts.map((p) => [p.key, p.ok])).toEqual([
         ['stated', false],
         ['says', false],
         ['lands', false],
         ['adds_up', false]
      ]);
      expect(v.line).not.toMatch(/no income proof|looks good/i);
   });
   it('payslip only: stated and says are present, landing is missing', () => {
      const v = incomeParts({
         answers: { work: 'job', band: 'b25', proof: { files: [{ path: 'p1', name: 'p1.jpg', mime: 'image/jpeg', size: 1 }] } },
         reads: { proof: read('p1') }
      });
      expect(v.line).toBe('Income: payslip only. Not yet seen landing in an account.');
      expect(v.parts.find((p) => p.key === 'stated')?.ok).toBe(true);
      expect(v.parts.find((p) => p.key === 'says')).toMatchObject({ ok: true, text: 'Payslip' });
      expect(v.parts.find((p) => p.key === 'lands')).toMatchObject({ ok: false, text: 'Not yet seen landing in an account' });
   });
   it('payslip and a GCash history paying the same month from the employer: agrees, numbers add up', () => {
      const v = incomeParts({
         reads: {
            proof: read('p1', { pay_halves: { got: ['Nov 1–15', 'Nov 16–30'], full: true } }),
            gcash: read('g1', { doc_type: 'gcash_history', monthly_php: 40_000, pay_source: 'money_in', payday_php: { d1530: 28_400 } })
         },
         scans: [
            scan({ paths: ['p1'] }),
            scan({ id: 's2', paths: ['g1'], doc_type: 'gcash_history', facts: { pay_sender: 'BAYSIDE FOODS INC' } })
         ],
         profileMonthly: 28_000
      });
      expect(v.strength.level).toBe('agrees');
      expect(v.parts.find((p) => p.key === 'adds_up')).toMatchObject({ ok: true });
      expect(v.parts.find((p) => p.key === 'adds_up')?.text).toContain('gross ₱18,000 − deductions ₱3,800 = net ₱14,200');
      expect(v.parts.find((p) => p.key === 'stated')?.text).toBe('₱28,000 a month');
   });
   it('a half-month payslip is never compared with a month of money landing', () => {
      const v = incomeParts({
         reads: {
            proof: read('p1', { monthly_php: 14_200, pay_halves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' } }),
            gcash: read('g1', { doc_type: 'gcash_history', payday_php: { d1530: 28_400 } })
         }
      });
      expect(v.strength.level).toBe('says_and_lands');
      expect(v.parts.find((p) => p.key === 'adds_up')).toMatchObject({ ok: false });
      expect(v.parts.find((p) => p.key === 'adds_up')?.text).toContain('Half-month payslip only (waiting for Nov 16–30)');
   });
   it('a payslip whose gross minus deductions is not its net: numbers do not add up, whatever the level', () => {
      const bad = { ...PAYSLIP_FACTS, payslip: { ...PAYSLIP_FACTS.payslip, net_pay: 16_000 } };
      const v = incomeParts({ scans: [scan({ facts: bad })] });
      expect(v.parts.find((p) => p.key === 'adds_up')).toMatchObject({
         ok: false,
         text: 'Payslip: gross ₱18,000 − deductions ₱3,800 ≠ net ₱16,000'
      });
   });
   it('tax printed under its own heading, outside total deductions, still adds up', () => {
      const payslip = {
         ...PAYSLIP_FACTS.payslip,
         gross_pay: 30_000,
         net_pay: 24_000,
         total_deductions: 4_000,
         deductions: [
            { label: 'Deductions', amount: 4_000, kind: 'other' },
            { label: 'TAXES', amount: 2_000, kind: 'tax_contribution' }
         ]
      };
      const v = incomeParts({ scans: [scan({ facts: { ...PAYSLIP_FACTS, payslip } })] });
      expect(v.parts.find((p) => p.key === 'adds_up')?.text).not.toContain('≠');
      // A net that really is off is still said.
      const off = incomeParts({ scans: [scan({ facts: { ...PAYSLIP_FACTS, payslip: { ...payslip, net_pay: 27_000 } } })] });
      expect(off.parts.find((p) => p.key === 'adds_up')?.text).toContain('≠');
   });
   it('a statement shows money landing but its money in is not counted as pay', () => {
      const v = incomeParts({
         statements: [{ source_app: 'gcash', status: 'complete', days_covered: 30, bet_total_php: 0, bet_names: [], holder_match: true }]
      });
      expect(v.docs).toEqual([{ type: 'gcash_history', monthly_php: null }]);
      expect(v.parts.find((p) => p.key === 'lands')).toMatchObject({
         ok: true,
         payFound: false,
         text: 'GCash history, no line named as pay'
      });
   });
   it('a line named as pay (not a salary loan) makes it pay found', () => {
      const lands = (text: string) =>
         incomeParts({
            scans: [scan({ doc_type: 'gcash_history', facts: { top_in: [{ php: 9_000, date: '2026-11-15', sender: null, text }] } })]
         }).parts.find((p) => p.key === 'lands');
      expect(lands('TEST PAYROLL')).toMatchObject({ ok: true, payFound: true, text: 'GCash history' });
      expect(lands('SALARY LOAN')).toMatchObject({ ok: true, payFound: false });
   });
   it('a profile income band counts as said, and only as said', () => {
      const v = incomeParts({ profileBand: '₱12k–23k' });
      expect(v.parts[0]).toMatchObject({ ok: true, text: '₱12k–23k a month (only what they said)' });
      expect(v.parts.slice(1).every((p) => !p.ok)).toBe(true);
      expect(v.strength.level).toBe('none');
   });
   it('a remittance alone is not pay landing', () => {
      const v = incomeParts({ scans: [scan({ doc_type: 'remittance', facts: {} })] });
      expect(v.parts.find((p) => p.key === 'lands')).toMatchObject({ ok: false, text: 'Only a remittance (family support, not pay)' });
   });
});

describe('partMonth and paperFigure', () => {
   it('under 0.9 of a month is its days; a joined full month is a month', () => {
      expect(partMonth({ months_covered: 0.49 })).toBe('15 days');
      expect(partMonth({ months_covered: 0.25 })).toBe('up to 7 days');
      expect(partMonth({ months_covered: 0.9 })).toBeNull();
      expect(partMonth({ months_covered: 0.89, pay_month: { status: 'full', count: 2 } })).toBeNull();
      expect(partMonth({ months_covered: 1, pay_month: { status: 'part', count: 1 } })).toBe('less than a month');
      expect(partMonth(null)).toBeNull();
   });
   it('a short history shows its real money in, never the amount scaled up to a month', () => {
      expect(paperFigure('gcash_history', { total_in: 5_000, monthly_in: 20_000, months_covered: 0.25 })).toEqual({
         amount: 5_000,
         kind: 'money_in',
         span: 'up to 7 days'
      });
      expect(paperFigure('gcash_history', { monthly_in: 20_000, months_covered: 0.25 })).toBeNull();
      expect(paperFigure('gcash_history', { net_pay: 18_000, monthly_in: 20_000, months_covered: 1 })?.kind).toBe('slip_inside');
   });
});

describe('payslipAddsUp', () => {
   it('within ₱1 or 1% of gross adds up; sums the lines when there is no total', () => {
      expect(payslipAddsUp(parseScanFacts(PAYSLIP_FACTS).payslip)?.ok).toBe(true);
      const noTotal = parseScanFacts({ payslip: { ...PAYSLIP_FACTS.payslip, total_deductions: null } }).payslip;
      expect(payslipAddsUp(noTotal)?.ok).toBe(true);
      expect(payslipAddsUp(parseScanFacts({ payslip: { gross_pay: 1000 } }).payslip)).toBeNull();
      expect(payslipAddsUp(null)).toBeNull();
   });
});

describe('parseScanFacts', () => {
   it('never throws and drops odd rows', () => {
      for (const raw of [null, undefined, 'x', 3, [], { top_in: 'no' }]) expect(() => parseScanFacts(raw)).not.toThrow();
      const f = parseScanFacts({
         top_in: [{ php: 8400, date: '2026-11-15', sender: 'Bayside Foods Inc', text: 'Received' }, { php: 'x' }],
         payslip: { deductions: [{ label: 'Cash advance', amount: 500, kind: 'weird' }] }
      });
      expect(f.top_in).toHaveLength(1);
      expect(f.payslip?.deductions[0].kind).toBe('other');
   });
});

describe('under4Months (note only)', () => {
   it('by what they said or by what a paper printed', () => {
      expect(under4Months([row('job_start', 'job_start:band', { band: 'lt4' })])).toMatchObject({ said: true, paper: false });
      expect(
         under4Months([
            row('job_start', 'job_start:band', { band: '4to12' }),
            row('job_start', 'job_start:paper', { date: '2026-10-01', months: 2 }, 'system')
         ])
      ).toMatchObject({ said: false, paper: true, paperMonths: 2, paperDate: '2026-10-01' });
      expect(under4Months([row('job_start', 'job_start:paper', { date: '2025-01-01', months: 23 }, 'system')])).toMatchObject({
         said: false,
         paper: false
      });
   });
});

describe('files and readers behind a claim', () => {
   it('only real storage paths, from document sources and from the rows that carry a read file', () => {
      expect(isStoragePath('2026-12-01T03:00:00Z')).toBe(false);
      expect(isStoragePath('signup')).toBe(false);
      expect(isStoragePath('abc/def.jpg')).toBe(true);
      const rows = [
         row('pay', 'income:sender:gcash:0', { kind: 'sender', option: 'employer', php: 8400, path: 'u1/g1.pdf' }),
         row('job_start', 'job_start:paper', { date: '2026-10-01', months: 2, path: 'u1/p1.jpg' }, 'system')
      ];
      const claims = buildClaims({ evidenceRows: rows });
      const pay = claims.find((c) => c.id === 'pay') as Claim;
      const start = claims.find((c) => c.id === 'job_start') as Claim;
      expect(pathsOf(pay, rows)).toEqual(['u1/g1.pdf']);
      expect(pathsOf(start, rows)).toEqual(['u1/p1.jpg']);
   });
   it('the newest reader per path', () => {
      const m = modelsByPath([
         scan({ paths: ['a/1'], model: 'old-reader', created_at: '2026-11-01T00:00:00Z' }),
         scan({ id: 's2', paths: ['a/1'], model: 'new-reader', created_at: '2026-12-01T00:00:00Z' })
      ]);
      expect(m.get('a/1')).toBe('new-reader');
   });
   it('a claim kind this page does not know yet still gets a label', () => {
      expect(claimLabel('job_start')).toBe('Time in this work');
      expect(claimLabel('market_stall')).toBe('Market stall');
   });
});

describe('callOpenItems (call sheet, code only)', () => {
   it('nothing open = no lines', () => {
      expect(callOpenItems([])).toEqual([]);
      expect(callOpenItems(null)).toEqual([]);
      expect(callOpenItems([row('debts', 'debts:gscore', { status: 'read', score: 600 }, 'system')])).toEqual([]);
   });
   it('lists each open item in a fixed order', () => {
      const rows = [
         row('pay', 'income:cash_in:gcash:1', { kind: 'cash_in', option: 'lent', php: 5000, date: '2026-11-20' }),
         row('pay', 'income:sender:gcash:0', {
            kind: 'sender',
            option: 'other',
            text: 'my cousin pays me back',
            php: 8400,
            date: '2026-11-15',
            label: 'J. Dela Cruz'
         }),
         row('pay', 'seen:proof', { answer: 'wrong', tries: 1 }),
         row('job_start', 'job_start:band', { band: 'lt4' }),
         row('debts', 'debts:gscore', { status: 'call', shown_in_call_needed: true })
      ];
      expect(callOpenItems(rows)).toEqual([
         CALL_ITEM.gscore,
         `${CALL_ITEM.under4} (they said less than 4 months)`,
         CALL_ITEM.seenWrong,
         'Ask who lent ₱5,000 (cash in on 2026-11-20) and when it is due',
         'Ask who sent ₱8,400 on 2026-11-15 (from J. Dela Cruz). They said: "my cousin pays me back"'
      ]);
      // Deterministic: same rows in any order give the same list.
      expect(callOpenItems([...rows].reverse())).toEqual(callOpenItems(rows));
   });
   it('a paper start date under 4 months is enough; GScore "I can\'t" is an item; a sender they named is not', () => {
      const items = callOpenItems([
         row('job_start', 'job_start:paper', { date: '2026-10-01', months: 2 }, 'system'),
         row('debts', 'debts:gscore', { status: 'cant', shown_in_call_needed: true }),
         row('pay', 'income:sender:gcash:0', { kind: 'sender', option: 'employer', php: 8400 })
      ]);
      expect(items).toEqual([CALL_ITEM.gscore, `${CALL_ITEM.under4} (a paper says they started 2026-10-01, 2 months before)`]);
   });
});

describe('toClaimsInput', () => {
   it('sent answers over the draft, identity as the Truth funnel reads it, an income document monthly as the reader counts it', () => {
      const input = toClaimsInput(
         {
            user: { is_didit: 'ACTIVE', is_world_id: false },
            income_docs: [{ created_at: '2026-11-02T00:00:00Z', doc_type: 'payslip', metrics: { net_pay: 14_200 } }]
         },
         {
            rows: [],
            prescreen: { intake: { work: 'job' }, draft_intake: { work: 'sell' }, intake_reads: null },
            statements: [],
            proofRequests: [{ status: 'submitted', items: [{ id: 'payslip' }], ai_read: { worry: 'none' } }]
         }
      );
      expect(input.answers).toEqual({ work: 'job' });
      expect(input.identityVerified).toBe(true);
      expect(input.incomeDocs?.[0]).toMatchObject({ doc_type: 'payslip', readable: true, monthly_php: 14_200 });
      expect(input.proofRequests).toEqual([{ status: 'submitted', item_ids: ['payslip'], worry: 'none' }]);
      const draft = toClaimsInput(
         { user: { is_didit: null, is_world_id: false }, income_docs: [] },
         { rows: [], prescreen: { intake: null, draft_intake: { work: 'sell' }, intake_reads: {} }, statements: [], proofRequests: [] }
      );
      expect(draft.answers).toEqual({ work: 'sell' });
      // All money in is not pay: a history-type income document with only monthly_in gives no monthly figure.
      const history = toClaimsInput(
         {
            user: { is_didit: null, is_world_id: false },
            income_docs: [{ created_at: '2026-11-02T00:00:00Z', doc_type: 'gcash_history', metrics: { monthly_in: 40_000 } }]
         },
         { rows: [], prescreen: null, statements: [], proofRequests: [] }
      );
      expect(history.incomeDocs?.[0].monthly_php).toBeNull();
      expect(draft.identityVerified).toBe(false);
   });
});
