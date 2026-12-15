import { describe, expect, it } from 'vitest';

import {
   approvedByBackfill,
   bestKyc,
   callMinutes,
   deciderText,
   jobText,
   kycConflict,
   linkedPeople,
   nextPartText,
   paydayText,
   payslipText,
   plainCode,
   rejectedAt,
   teamPostGroup,
   verifiedConflict
} from '@/app/admin/user/personFacts';
import { samePersonText } from '@/app/admin/user/SamePersonBanner';
import { type Dossier, type DossierLoan, journey, loanOutcome } from '@/app/admin/user/userDossierModel';

// Made-up people only.
const kyc = (over: Record<string, unknown>) =>
   ({
      session_status: 'Approved',
      session_created_at: '2026-11-01T00:00:00Z',
      full_name: null,
      date_of_birth: null,
      ...over
   }) as unknown as Dossier['kyc'][number];
const dossier = (user: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
   ({
      user: { created_at: '2026-11-01T00:00:00Z', loan_access_status: 'none', market: 'ph', ...user },
      loans: [],
      prescreens: [],
      access_requests: [],
      call_screenings: [],
      kyc: [],
      linked_alert: null,
      ...over
   }) as unknown as Dossier;

describe('ID checks', () => {
   it('an expired retry does not hide the approved ID', () => {
      const list = [kyc({ session_status: 'Expired' }), kyc({ full_name: 'Ana Test' })];
      expect(bestKyc(list)?.full_name).toBe('Ana Test');
      expect(bestKyc([])).toBeNull();
   });
   it('warns on two names, not on spelling', () => {
      expect(kycConflict([kyc({ full_name: 'ANA TEST' }), kyc({ full_name: 'Ana  Test' })])).toBeNull();
      expect(kycConflict([kyc({ full_name: 'Ana Test' }), kyc({ full_name: 'Bea Test' })])).toContain('different names');
   });
   it('says when our mark and the saved check disagree', () => {
      expect(verifiedConflict({ is_didit: 'INACTIVE' }, [kyc({})])).toContain('Marked not verified');
      expect(verifiedConflict({ is_didit: 'ACTIVE' }, [kyc({ session_status: 'Declined' })])).toContain('Marked verified');
      expect(verifiedConflict({ is_didit: 'ACTIVE' }, [kyc({ session_status: 'Expired' }), kyc({})])).toBeNull();
      expect(verifiedConflict({ is_didit: 'ACTIVE' }, [])).toBeNull();
   });
});

describe('work and pay', () => {
   it('exact payday beats pre-screening beats the old range', () => {
      const old = { payday_type: 'mid-month', payday_start: 10, payday_end: 15 };
      expect(paydayText(dossier({ ...old, payday_days: [15, 31] }))).toBe('15th and last day of the month (the day they gave us)');
      expect(paydayText(dossier(old, { prescreens: [{ payday: 'd1530' }] }))).toBe('15th and 30th (from pre-screening)');
      expect(paydayText(dossier(old))).toBe('mid month, day 10 to 15 (from sign-up)');
      expect(paydayText(dossier())).toBeNull();
   });
   it('uses the job they typed at pre-screening when nothing else has one', () => {
      expect(jobText(dossier({}, { prescreens: [{ job: 'Cook' }] }))).toBe('Cook (from pre-screening)');
      expect(jobText(dossier({ profession: 'Nurse' }, { prescreens: [{ job: 'Cook' }] }))).toBe('Nurse');
   });
   it('half a month of payslips is never called a month', () => {
      const slip = (status: string) => dossier({}, { prescreens: [{ payslip_month: { gross: 10000, net: 9000, status, months: 0.5 } }] });
      expect(payslipText(slip('full'))).toBe('₱10,000 before deductions, ₱9,000 after, a month');
      expect(payslipText(slip('part'))).toContain('only part of a month');
   });
});

describe('decisions', () => {
   it('names a person, or says the AI or a rule did it', () => {
      expect(deciderText('AI (90/100, no red flags)')).toBe('AI');
      expect(deciderText('auto: linked to a bad account')).toBe('automatic');
      expect(deciderText('Host One (admin panel)')).toBe('Host One');
      expect(deciderText(null)).toBe('team');
   });
   it('finds the rejection date where it was saved', () => {
      expect(rejectedAt(dossier({}, { prescreens: [{ team_decision: 'not_fit', team_decided_at: '2026-11-09T00:00:00Z' }] }))).toBe(
         '2026-11-09T00:00:00Z'
      );
      expect(rejectedAt(dossier())).toBeNull();
   });
   it('raw codes read as words, normal text is left alone', () => {
      expect(plainCode('QR_NOT_DETECTED')).toBe('qr not detected');
      expect(plainCode('ID name differs from A_b account')).toBe('ID name differs from A_b account');
   });
   it('knows the bulk approval date', () => {
      expect(approvedByBackfill('2026-09-24T17:07:08.123+00:00')).toBe(true);
      expect(approvedByBackfill('2026-10-01T00:00:00Z')).toBe(false);
   });
});

describe('part loans', () => {
   const loan = {
      loan_status: 'Lent',
      repayment_status: 'Partial',
      due_date: '2027-04-10T00:00:00Z',
      due_timezone: 'Asia/Manila',
      repaid: 20,
      total: 120,
      schedule: [
         { due: '2026-11-11', amount: 20 },
         { due: '2026-12-11', amount: 20 },
         { due: '2027-04-10', amount: 80 }
      ]
   } as unknown as DossierLoan;
   it('a missed part is overdue, though the last date is months away', () => {
      expect(loanOutcome(loan, Date.parse('2026-12-15T00:00:00Z'))).toBe('overdue');
      expect(loanOutcome(loan, Date.parse('2026-12-10T00:00:00Z'))).toBe('open');
      expect(nextPartText(loan)).toBe('Part 2 of 3: $20 due Dec 11');
   });
   it('caught up again is open, even with the saved late mark', () => {
      const caughtUp = { ...loan, repaid: 40, repayment_schedule_late_at: '2026-12-13T00:00:00Z' } as DossierLoan;
      expect(loanOutcome(caughtUp, Date.parse('2026-12-15T00:00:00Z'))).toBe('open');
   });
});

describe('steps and call', () => {
   it('a missed call and an unfinished pre-screening are not ticked', () => {
      const steps = journey(
         dossier({ video_call_outcome: 'no_show' }, { prescreens: [{ status: 'open', created_at: '2026-11-02T00:00:00Z' }] })
      );
      expect(steps.find((s) => s.label === 'Call')).toMatchObject({ done: false, missed: true });
      expect(steps.find((s) => s.label === 'Pre-screening')).toMatchObject({ done: false, note: 'Started, not finished' });
   });
   it('waiting before the start is not time on the call', () => {
      expect(
         callMinutes({
            video_call_starts_at: '2026-11-02T10:00:00Z',
            video_call_joined_at: '2026-11-02T08:00:00Z',
            video_call_left_at: '2026-11-02T10:12:00Z'
         })
      ).toBe(12);
   });
});

describe('team posts and links', () => {
   it('puts each post in its tab', () => {
      expect(teamPostGroup('👥 Same person? Two accounts')).toBe('alerts');
      expect(teamPostGroup('🚫 Blocked automatically')).toBe('alerts');
      expect(teamPostGroup('✅ Didit ID check approved')).toBe('other');
      expect(teamPostGroup('📞 Book-your-call reminder sent')).toBe('calls');
      expect(teamPostGroup('📄 Proof of income sent')).toBe('screen');
      expect(teamPostGroup('📅 Call booked')).toBe('calls');
   });
   it('an alert with nothing saved gives no people, never "null"', () => {
      expect(linkedPeople(null)).toEqual([]);
      expect(linkedPeople([{ user_id: 'u2', username: 'demo', via: ['same phone'], status: 'none', overdue: 1 }])[0].text).toBe(
         'same phone · not approved · 1 overdue'
      );
   });
});

describe('same person banner', () => {
   const other = {
      user_id: 'u2',
      username: 'demo',
      name: 'Ana Test',
      status: 'approved',
      created_at: '2026-11-30T00:00:00Z',
      via: ['same home internet'],
      loans: 2,
      open_loans: 0
   };
   it('sends you from the empty account to the main one, and never calls it proven', () => {
      const t = samePersonText({ loans: 0, status: 'none' }, other);
      expect(t.goThere).toBe(true);
      expect(t.body).toContain('approved, 2 loans');
      expect(t.body).toContain('Not proven');
   });
   it('on the main account it only mentions the empty one', () => {
      expect(samePersonText({ loans: 2, status: 'approved' }, { ...other, status: 'none', loans: 0 }).goThere).toBe(false);
   });
   it('two real accounts: says so, picks neither', () => {
      expect(samePersonText({ loans: 1, status: 'approved' }, other)).toMatchObject({
         goThere: false,
         title: 'They may have another account'
      });
   });
});
