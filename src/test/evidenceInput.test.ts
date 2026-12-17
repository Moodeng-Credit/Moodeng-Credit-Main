// evidenceInput: what the Evidence section says is on file, the profile's income band, and what only the
// income_documents rows carry. Invented data only.
import { describe, expect, it } from 'vitest';

import {
   type EvidenceDossierPart,
   type EvidenceRaw,
   onFileLine,
   profileBand,
   toClaimsInput,
   withReads
} from '@/app/admin/user/evidenceInput';

const part = (over: Partial<EvidenceDossierPart> = {}, user: Partial<EvidenceDossierPart['user']> = {}): EvidenceDossierPart => ({
   user: { is_didit: null, is_world_id: false, monthly_income: null, market: 'ph', ...user },
   income_docs: [],
   ...over
});
const raw = (over: Partial<EvidenceRaw> = {}): EvidenceRaw => ({ rows: [], prescreen: null, statements: [], proofRequests: [], ...over });
const AT = '2026-12-01T02:00:00Z';

describe('onFileLine', () => {
   it('nothing at all: null', () => {
      expect(onFileLine(part(), raw())).toBeNull();
      expect(onFileLine(part(), raw({ prescreen: { intake: null, draft_intake: {}, intake_reads: {} } }))).toBeNull();
   });
   it('names what there is', () => {
      const docs = [1, 2].map(() => ({ created_at: AT, doc_type: 'payslip', metrics: null }));
      expect(onFileLine(part({ income_docs: docs }, { is_didit: 'ACTIVE' }), raw({ proofRequests: [{ status: 'open', items: [] }] }))).toBe(
         '2 income documents, 1 proof request, ID passed'
      );
      expect(onFileLine(part(), raw({ prescreen: { intake: { work: 'job' }, draft_intake: null, intake_reads: null } }))).toBe(
         'sign-up answers'
      );
   });
});

describe('profileBand', () => {
   it('a band code as words; a number or nothing is no band', () => {
      expect(profileBand(part({}, { monthly_income: '700_plus' }))).toBe('₱41k+');
      // A band we placed them in is not their word; their sign-up answer is.
      expect(profileBand(part({}, { monthly_income: '10_14k' }))).toBeNull();
      expect(profileBand(part({}, { monthly_income: '10_14k', loan_checkin: { sign_up: { band: 'b25' } } }))).toBe('₱25k+');
      expect(profileBand(part({}, { monthly_income: 25_000 }))).toBeNull();
      expect(profileBand(part())).toBeNull();
   });
   it('not pesos for Indonesia', () => {
      expect(profileBand(part({}, { monthly_income: '200_400', market: 'id' }))).toBe('$200–400');
      expect(profileBand(part({}, { monthly_income: '700_plus', market: 'id' }))).toBe('$700+');
   });
});

describe('withReads', () => {
   it('matches on the instant, however the time is written', () => {
      const d = part({ income_docs: [{ created_at: AT, doc_type: 'gcash_history', metrics: null }] });
      const rows = [
         {
            created_at: '2026-12-01T02:00:00.000+00:00',
            extracted: { currency: 'USD', transactions: [{ amount: 100, description: 'TEST SALARY' }] }
         }
      ];
      expect(withReads(d, rows).income_docs[0]).toMatchObject({ currency: 'USD', pay_line: true });
      expect(withReads(d, null)).toBe(d);
   });
   it('a payslip in somebody else’s name carries no pay, and is no paper that says their pay', () => {
      const d = part({
         income_docs: [{ created_at: AT, doc_type: 'payslip', metrics: { net_pay: 19000, gross_pay: 30000, months_covered: 1 } }],
         kyc: [{ session_status: 'Approved', full_name: 'Andres Demo Reyes' }]
      });
      const rows = [{ created_at: AT, extracted: { holder_name: 'LORNA S CRUZ', payslip: { net_pay: 19000 } } }];
      const out = withReads(d, rows);
      expect(out.income_docs[0]).toMatchObject({ other_name: true, metrics: { months_covered: 1 } });
      expect(out.income_docs[0].metrics).not.toHaveProperty('net_pay');
      expect(toClaimsInput(out, raw()).incomeDocs?.[0]).toMatchObject({ readable: false, monthly_php: null });
      // Approved by the team, or no ID check to hold it against: as before.
      const approved = { ...d, income_docs: [{ ...d.income_docs[0], decision: 'approved' }] };
      expect(withReads(approved, rows).income_docs[0].other_name).toBeUndefined();
      expect(withReads({ ...d, kyc: [] }, rows).income_docs[0].other_name).toBeUndefined();
   });
   it('pay in another currency has no peso figure', () => {
      const d = part({
         income_docs: [{ created_at: AT, doc_type: 'payslip', metrics: { net_pay: 300, months_covered: 1 }, currency: 'USD' }]
      });
      expect(toClaimsInput(d, raw()).incomeDocs?.[0]).toMatchObject({ monthly_php: null, pay_text: 'USD 300 a month' });
   });
});
