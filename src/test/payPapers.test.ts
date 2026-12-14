// Pay papers found in a history send (metrics.pay_papers). The client copy of usablePaper / paperMonthly is tested
// with the same cases as the server copy (supabase/functions/_shared/incomeDocPapers.test.ts), then the account page's
// use of it: evidenceInput (the four parts), the card lines, and the scorecard staying as it is.
// Every person, employer and figure here is invented.
import { describe, expect, it } from 'vitest';

import { buildScorecard, incomeViewOf } from '@/app/admin/scorecard/scorecardModel';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import { toClaimsInput } from '@/app/admin/user/evidenceInput';
import { alonePaperOf, docTitle, helpOf, paperLines, roleTag, steps } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import { buildClaims } from '@/lib/evidence/claims';
import { paperMonthly, paperMonthlyPhp, paperWhyNot, type PayPaper, payPapersOf, usablePaper } from '@/lib/evidence/payPapers';
import { incomeParts } from '@/lib/evidence/teamView';

const paper = (over: Partial<PayPaper> = {}): PayPaper => ({
   page: 1,
   kind: 'salary_notice',
   agreed: true,
   name_matches: true,
   employer: 'Municipal Office of Sampleton',
   amount: 23_456,
   currency: 'PHP',
   per: 'month',
   basis: 'basic',
   issued_on: '2026-11-03',
   effective_on: '2026-01-01',
   warnings: [],
   ...over
});

describe('usablePaper (same cases as the server copy)', () => {
   it('agreed, theirs, pay + period + currency printed, a paper kind', () => {
      expect(usablePaper(paper())).toBe(true);
      expect(usablePaper(paper({ kind: 'coe' }))).toBe(true);
      expect(usablePaper(paper({ agreed: false }))).toBe(false);
      expect(usablePaper(paper({ name_matches: false }))).toBe(false);
      expect(usablePaper(paper({ amount: null }))).toBe(false);
      expect(usablePaper(paper({ per: null }))).toBe(false);
      expect(usablePaper(paper({ currency: null }))).toBe(false);
      expect(usablePaper({ ...paper(), kind: 'other' as PayPaper['kind'] })).toBe(false);
      expect(usablePaper(null)).toBe(false);
   });
});

describe('paperMonthly (same cases as the server copy)', () => {
   it('month as printed, half ×2, year ÷13, day/hour none (no ×0.85)', () => {
      expect(paperMonthly(paper({ amount: 23_456, per: 'month' }))).toBe(23_456);
      expect(paperMonthly(paper({ amount: 11_000, per: 'half_month' }))).toBe(22_000);
      expect(paperMonthly(paper({ amount: 260_000, per: 'year' }))).toBe(20_000);
      expect(paperMonthly(paper({ amount: 650, per: 'day' }))).toBeNull();
      expect(paperMonthly(paper({ amount: 80, per: 'hour' }))).toBeNull();
      expect(paperMonthly(paper({ amount: null }))).toBeNull();
      expect(paperMonthly(null)).toBeNull();
   });
   it('pesos only for the four parts', () => {
      expect(paperMonthlyPhp(paper())).toBe(23_456);
      expect(paperMonthlyPhp(paper({ currency: 'IDR' }))).toBeNull();
   });
});

describe('payPapersOf / paperWhyNot', () => {
   it('reads the saved list defensively', () => {
      expect(payPapersOf(null)).toEqual([]);
      expect(payPapersOf({ pay_papers: 'x' })).toEqual([]);
      expect(payPapersOf({ pay_papers: [paper(), { kind: 'other', page: 2 }, { kind: 'coe' }, null] })).toEqual([paper()]);
      expect(payPapersOf({ pay_papers: [{ ...paper(), basis: 'weird', per: 'week' }] })[0]).toMatchObject({ basis: 'unknown', per: null });
   });
   it('says why a paper could not be used', () => {
      expect(paperWhyNot(paper())).toBeNull();
      expect(paperWhyNot(paper({ agreed: false }))).toBe('the reads did not agree');
      expect(paperWhyNot(paper({ agreed: false, name_matches: false }))).toBe('the name does not match');
      expect(paperWhyNot(paper({ agreed: false, amount: null }))).toBe('no pay printed');
      // A contract is read for pay now (shown only): one that did not agree is like any other.
      expect(paperWhyNot(paper({ kind: 'contract' }))).toBeNull();
      expect(paperWhyNot(paper({ agreed: false, kind: 'contract' }))).toBe('the reads did not agree');
      expect(paperWhyNot(paper({ agreed: false, kind: 'payslip' }))).toBe('a payslip is not read for pay here yet');
   });
});

describe('paperLines (the card)', () => {
   it('a usable paper: kind, employer, monthly pay with its basis, page', () => {
      expect(paperLines({ pay_papers: [paper()] })).toEqual([
         { usable: true, text: 'Also in this send: salary notice from Municipal Office of Sampleton: ₱23,456 a month (basic pay), page 1.' }
      ]);
      expect(
         paperLines({ pay_papers: [paper({ kind: 'coe', employer: null, per: 'half_month', amount: 11_000, basis: 'unknown', page: 2 })] })
      ).toEqual([
         {
            usable: true,
            text: 'Also in this send: certificate of employment: ₱22,000 a month (₱11,000 each half month as printed), page 2.'
         }
      ]);
   });
   it('a paper that could not be used is named with why', () => {
      expect(paperLines({ pay_papers: [paper({ agreed: false })] })).toEqual([
         { usable: false, text: 'A salary notice is in this send (page 1) but could not be used: the reads did not agree.' }
      ]);
      expect(paperLines({ pay_papers: [paper({ kind: 'payslip', agreed: false })] })[0].text).toBe(
         'A payslip is in this send (page 1) but could not be used: a payslip is not read for pay here yet.'
      );
   });
   it('nothing when none was found', () => {
      expect(paperLines(null)).toEqual([]);
      expect(paperLines({ monthly_in: 18_000 })).toEqual([]);
   });
});

describe('a pay paper sent alone (the send IS the paper)', () => {
   // The row the server saves (incomeDocs.ts paperAlonePatch): typed "other", done, waiting for the team, no score.
   const row = { doc_type: 'other', status: 'done', verdict: 'needs_review', score: null, resend_reason: null, error: null } as const;
   const metrics = { income_in: null, monthly_in: 0, pay_papers: [paper({ kind: 'coe' })] };
   it('is named by its kind, says the pay, and has no score (never "Being read…")', () => {
      expect(alonePaperOf(row, metrics)?.kind).toBe('coe');
      expect(docTitle(row, metrics)).toBe('Certificate of employment');
      expect(roleTag(row, metrics)).toEqual({ role: 'says', text: 'Says the pay' });
      expect(helpOf(row, metrics)).toEqual({ level: 'paper', word: 'No score', filled: 0, score: null, reason: null });
      expect(paperLines(metrics, true)).toEqual([
         {
            usable: true,
            text: 'Says ₱23,456 a month (basic pay), from Municipal Office of Sampleton. Sent alone: no money history in this send.'
         }
      ]);
   });
   it('a contract is named a contract', () => {
      expect(docTitle(row, { pay_papers: [paper({ kind: 'contract', employer: null })] })).toBe('Contract');
   });
   it('not for a send asked to resend, one with no usable paper, a history, or without metrics', () => {
      expect(alonePaperOf({ ...row, verdict: 'resend' }, metrics)).toBeNull();
      expect(alonePaperOf(row, { pay_papers: [paper({ agreed: false })] })).toBeNull();
      expect(alonePaperOf({ ...row, doc_type: 'gcash_history' }, metrics)).toBeNull();
      expect(alonePaperOf({ ...row, status: 'processing' }, metrics)).toBeNull();
      expect(docTitle(row)).toBe('Not an income paper');
      expect(docTitle(row, null)).toBe('Not an income paper');
      expect(roleTag(row)?.role).toBe('none');
      expect(helpOf(row).level).toBe('reading');
      expect(helpOf({ ...row, verdict: 'resend', resend_reason: 'not_financial' }, metrics).level).toBe('unusable');
      // A history with a paper inside keeps its own title and score.
      expect(docTitle({ ...row, doc_type: 'gcash_history' }, metrics)).toBe('GCash history');
   });
});

// ── evidenceInput: the four parts ───────────────────────────────────────────────────────────────────────────
const AT = '2026-12-10T02:00:00Z';
const historyDoc = (metrics: Record<string, unknown>) => ({ created_at: AT, doc_type: 'gcash_history', metrics });
const HISTORY_METRICS = { monthly_in: 30_000, months_covered: 1.2, pay: { monthly: 22_900 } };
const raw = { rows: [], prescreen: null, statements: [], proofRequests: [] };
const part = (docs: Array<ReturnType<typeof historyDoc>>) => ({
   user: { is_didit: null, is_world_id: false, monthly_income: 25_000 },
   income_docs: docs
});
const partsOf = (docs: Array<ReturnType<typeof historyDoc>>, payPapers = true) => {
   const input = toClaimsInput(part(docs), raw, { payPapers });
   return incomeParts({ incomeDocs: input.incomeDocs, profileMonthly: 25_000 });
};

describe('evidenceInput: a history send with a pay paper', () => {
   it('a usable paper: the send says the pay AND shows it landing, and step 4 compares', () => {
      const v = partsOf([historyDoc({ ...HISTORY_METRICS, pay_papers: [paper()] })]);
      expect(v.strength.says).toEqual(['coe']);
      expect(v.strength.lands).toEqual(['gcash_history']);
      expect(v.parts.find((p) => p.key === 'says')).toMatchObject({ ok: true, text: 'Salary notice' });
      expect(v.parts.find((p) => p.key === 'lands')?.ok).toBe(true);
      expect(v.docs).toContainEqual({ type: 'coe', monthly_php: 23_456 });
      // ₱23,456 said vs ₱22,900 landing: within 25%, so they agree.
      expect(steps(v).find((s) => s.key === 'adds_up')?.status).toBe('done');
   });
   it('a paper that is not usable: lands only', () => {
      const v = partsOf([historyDoc({ ...HISTORY_METRICS, pay_papers: [paper({ agreed: false })] })]);
      expect(v.strength.says).toEqual([]);
      expect(v.strength.lands).toEqual(['gcash_history']);
      expect(v.parts.find((p) => p.key === 'says')?.ok).toBe(false);
   });
   it('no pay_papers: exactly as before, with or without the option', () => {
      const docs = [historyDoc(HISTORY_METRICS)];
      expect(toClaimsInput(part(docs), raw, { payPapers: true })).toEqual(toClaimsInput(part(docs), raw));
      expect(partsOf(docs)).toEqual(partsOf(docs, false));
   });
   it('off by default (the scorecard): the paper is not counted', () => {
      const docs = [historyDoc({ ...HISTORY_METRICS, pay_papers: [paper()] })];
      expect(toClaimsInput(part(docs), raw)).toEqual(toClaimsInput(part([historyDoc(HISTORY_METRICS)]), raw));
   });
   it('the claims stay the same when the option is on', () => {
      const docs = [historyDoc({ ...HISTORY_METRICS, pay_papers: [paper()] })];
      expect(buildClaims(toClaimsInput(part(docs), raw, { payPapers: true }))).toEqual(buildClaims(toClaimsInput(part(docs), raw)));
   });
   it('a non-peso paper says the pay with no monthly figure', () => {
      const v = partsOf([historyDoc({ ...HISTORY_METRICS, pay_papers: [paper({ currency: 'IDR' })] })]);
      expect(v.docs).toContainEqual({ type: 'coe', monthly_php: null });
   });
});

// ── The scorecard does not move; the proof section does ─────────────────────────────────────────────────────
const NOW = Date.parse('2026-12-13T05:00:00.000Z');
const dossierWith = (metrics: Record<string, unknown>): Dossier =>
   ({
      user: {
         id: 'u-test-2',
         username: 'test_borrower_two',
         display_name: 'Test Borrower Two',
         created_at: '2026-11-20T00:00:00Z',
         profession: null,
         monthly_income: 25_000,
         market: 'ph',
         is_didit: 'ACTIVE',
         is_world_id: false,
         messenger_verified_at: null,
         about_gender: null,
         about_age: null,
         about_kids: null,
         video_call_outcome: null,
         video_call_starts_at: null,
         loan_access_status: 'none',
         loan_access_reject_reason: null,
         current_risk_score: null,
         current_risk_band: null
      },
      loans: [],
      access_requests: [],
      kyc: [],
      kyc_declines: [],
      call_screenings: [],
      call_transcripts: [],
      no_shows: [],
      prescreens: [],
      income_docs: [{ created_at: AT, doc_type: 'gcash_history', verdict: 'looks_good', score: 75, risk: null, decision: null, metrics }],
      linked_alert: null
   }) as unknown as Dossier;
const ev: EvidenceLoad = { rows: [], scans: [], prescreen: null, statements: [], proofRequests: [], loadedAt: NOW };

describe('scorecard vs proof section', () => {
   it('the scorecard is the same with or without pay_papers', () => {
      const card = (metrics: Record<string, unknown>) =>
         buildScorecard({ dossier: dossierWith(metrics), evidence: ev, incomeDocs: null, risk: null, now: NOW });
      expect(card({ ...HISTORY_METRICS, pay_papers: [paper()] })).toEqual(card(HISTORY_METRICS));
   });
   it('the proof section counts the paper', () => {
      const d = dossierWith({ ...HISTORY_METRICS, pay_papers: [paper()] });
      expect(incomeViewOf(d, ev).strength.says).toEqual([]);
      expect(incomeViewOf(d, ev, { payPapers: true }).strength.says).toEqual(['coe']);
   });
});
