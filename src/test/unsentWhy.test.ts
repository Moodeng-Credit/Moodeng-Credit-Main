import { describe, expect, it } from 'vitest';

import { paperLine, unsentVerdict, type UnsentWhy } from '@/app/admin/unsentWhy';
import { loanRequestStopStep, loanRequestStopStepLabel } from '@/lib/loanRequestDraftSync';

const base: UnsentWhy = { access: 'approved', limit: 25, rule_on: true, park: true, pass: null, papers: [], sent: null, out: null };
const done = (label: string) => ({ id: label, label, state: 'done' });

describe('unsentVerdict', () => {
   it('names the paper that stops the send, and offers Approve', () => {
      const v = unsentVerdict(
         {
            ...base,
            papers: [done('Your GScore'), { id: 'papers_electric', label: 'Your electric bill', state: 'missing', none: 'offer' }]
         },
         25
      );
      expect(v?.headline).toBe('Can’t send yet: your electric bill (not sent).');
      expect(v?.tone).toBe('bad');
      expect(v?.approve?.label).toBe('Approve: let them send without it');
      expect(v?.sentId).toBeNull();
      expect(v?.turnDown).toBe(true);
   });

   it('a request already sent and parked: says so, Approve puts it on the board, Reject opens it', () => {
      const v = unsentVerdict(
         {
            ...base,
            papers: [{ id: 'papers_payslips', label: 'Payslips for the whole month', state: 'waiting_team' }],
            sent: { id: 'L1', amount: 14.9, hold: 'awaiting_proof', hold_since: '2026-12-17T11:43:38Z', created_at: '2026-12-17T11:43:38Z' }
         },
         0.1
      );
      expect(v?.headline).toContain('Sent $14.9 on Dec 17. Off the board, waiting on papers: payslips for the whole month');
      expect(v?.approve?.label).toBe('Approve: put it on the board');
      expect(v?.sentId).toBe('L1');
      // A sent request is removed in Loan request review (its own message), not turned down here.
      expect(v?.turnDown).toBe(false);
   });

   it('rejected account, loan still out, empty amount: no Approve', () => {
      expect(unsentVerdict({ ...base, access: 'rejected' }, 15)?.approve).toBeNull();
      expect(unsentVerdict({ ...base, access: 'rejected' }, 15)?.turnDown).toBe(false);
      expect(unsentVerdict({ ...base, access: 'pending' }, 15)?.turnDown).toBe(false);
      const out = unsentVerdict({ ...base, out: { id: 'L', amount: 15, repay: 16.5, due_date: '2026-12-27T00:00:00+00:00' } }, 20);
      expect(out?.headline).toBe('Still owes $16.5 (due Dec 27): no new loan until it’s paid');
      expect(out?.approve).toBeNull();
      expect(unsentVerdict(base, 0.1)?.headline).toContain('The amount is $0.1');
   });
   it('a yes for a call says the call is next, not "decide on their page first"', () => {
      const stuck = { stage: 'book_call', whose: 'them', blocker: 'call_not_booked', since: null, line: 'Good fit since Dec 17, none booked.' };
      expect(unsentVerdict({ ...base, access: 'none', stuck }, 15)).toMatchObject({ headline: stuck.line, tone: 'wait', approve: null, turnDown: false });
      expect(unsentVerdict({ ...base, access: 'none' }, 15)?.headline).toContain('decide on their page first');
   });

   it('a pass already given: no second Approve; nothing missing: they just did not tap Send', () => {
      const v = unsentVerdict({ ...base, pass: { reason: 'cash', ends_at: '2026-12-25', by: 'Emma' }, papers: null }, 20);
      expect(v?.approve).toBeNull();
      expect(v?.headline).toBe('Nothing stops them: they just didn’t tap Send. Pass given by Emma: “cash”.');
   });

   it('an open AI question beats the paper state', () => {
      expect(paperLine({ id: 'x', label: 'X', state: 'done', ask: { open: [{ q: 'a' }, { q: 'b' }] } }).words).toBe(
         'Our AI asked 2 questions, not answered'
      );
   });
});

describe('photos nobody checked for betting, on the card with the Approve button', () => {
   const not_checked = [
      { paper: 'statement' as const, app: 'maya', sent_at: '2026-01-09T03:00:00Z', gambling_photos: 7, gambling_unchecked: 7, auto: true }
   ];
   const why: UnsentWhy = { ...base, papers: [{ id: 'papers_electric', label: 'Your electric bill', state: 'missing' }] };
   it('are listed, and Approve stays possible', () => {
      const v = unsentVerdict({ ...why, not_checked }, 15);
      expect(v?.checks.map((c) => [c.label, c.tone, c.open])).toEqual([
         ['Maya history, Jan 9', 'wait', '7 of 7 photos not checked for betting yet']
      ]);
      expect({ ...v, checks: [] }).toEqual({ ...unsentVerdict(why, 15), checks: [] });
      expect(v?.approve).not.toBeNull();
   });
   it('all read: no line', () => {
      expect(unsentVerdict(why, 15)?.checks).toEqual([]);
   });
   it('a bill our AI could not read already has its own row, never "OK"', () => {
      const bill = paperLine({ id: 'papers_electric', label: 'Your electric bill', state: 'waiting_team' });
      expect(bill).toEqual({ label: 'Your electric bill', words: 'Sent, our read failed: a person must look', tone: 'wait' });
   });
});

describe('loanRequestStopStep', () => {
   const flags = {
      showIncomeGate: false,
      showReferralStep: false,
      isLoanAccessGated: false,
      showSocialStep: false,
      showJobStep: false,
      showContactsStep: false,
      showVideoCallStep: false,
      showBorrowerContextStep: false,
      bioPage: 1 as const
   };
   it('the papers step and the video questions are no longer "Amount & terms"', () => {
      expect(loanRequestStopStep(flags)).toBe('terms');
      expect(loanRequestStopStep({ ...flags, showPapersStep: true })).toBe('papers');
      expect(loanRequestStopStep({ ...flags, showVideoAnswers: true })).toBe('video_answers');
      expect(loanRequestStopStep({ ...flags, showSickStep: true })).toBe('sick');
      expect(loanRequestStopStepLabel('papers')).toBe('Papers (the form wants a paper first)');
   });
});
