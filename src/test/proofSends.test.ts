import { describe, expect, it } from 'vitest';

import { aiAskOf, aiReadOf, contactOf, loanForSend, sameFilesAs } from '@/app/admin/user/proofSends';

const loans = [
   { id: 'L1', amount: 15, loan_status: 'Lent', created_at: '2026-11-16T14:16:00Z' },
   { id: 'L2', amount: 15, loan_status: 'Lent', created_at: '2026-11-19T08:58:00Z' },
   { id: 'L3', amount: 17, loan_status: 'Requested', created_at: '2026-12-02T02:31:00Z' }
];

describe('loanForSend', () => {
   it('uses the stored loan when there is one', () => {
      expect(loanForSend({ created_at: '2026-12-02T02:00:00Z', loan_id: 'L1', requested_amount: null }, loans)?.loan.id).toBe('L1');
   });
   it('goes with the first request made after the send', () => {
      expect(loanForSend({ created_at: '2026-11-19T06:29:00Z', loan_id: null, requested_amount: null }, loans)).toEqual({
         loan: loans[1],
         how: 'sent_before'
      });
      expect(loanForSend({ created_at: '2026-12-02T02:21:00Z', loan_id: null, requested_amount: null }, loans)?.loan.id).toBe('L3');
      expect(loanForSend({ created_at: '2026-12-02T02:29:00Z', loan_id: null, requested_amount: 17 }, loans)?.loan.id).toBe('L3');
   });
   it('skips a request of another amount, and nothing after 3 days', () => {
      expect(loanForSend({ created_at: '2026-11-19T06:29:00Z', loan_id: null, requested_amount: 17 }, loans)).toBeNull();
      expect(loanForSend({ created_at: '2026-11-25T00:00:00Z', loan_id: null, requested_amount: null }, loans)).toBeNull();
   });
});

describe('send summary', () => {
   it('finds an earlier send of the same files', () => {
      const a = { id: 'a', created_at: '2026-11-19T06:29:00Z', file_hashes: ['h1'] };
      const b = { id: 'b', created_at: '2026-12-02T02:21:00Z', file_hashes: ['h2'] };
      const c = { id: 'c', created_at: '2026-12-02T02:29:00Z', file_hashes: ['h1'] };
      expect(sameFilesAs(c, [a, b, c])?.id).toBe('a');
      expect(sameFilesAs(a, [a, b, c])).toBeNull();
   });
   it('reads the AI note, or the resend reason when there is no note', () => {
      const note = 'DECLINE (decline, decline): Only money going out. Ask: Who sent this? Can you send 2 months?';
      expect(aiReadOf({ verdict: 'needs_review', ai_note: note, error: null, resend_reason: null, status: 'done' })).toBe(
         'DECLINE (decline, decline): Only money going out.'
      );
      expect(aiAskOf({ ai_note: note })).toBe('Who sent this? Can you send 2 months?');
      expect(
         aiReadOf({
            verdict: 'resend',
            ai_note: '',
            error: 'not income: a GCash inbox screen',
            resend_reason: 'not_financial',
            status: 'failed'
         })
      ).toBe('a GCash inbox screen');
      expect(aiReadOf({ verdict: 'resend', ai_note: null, error: null, resend_reason: 'not_financial', status: 'failed' })).toBe(
         'Asked to send again: not proof of income.'
      );
   });
   it('says why nobody asked them anything', () => {
      const base = {
         verdict: 'needs_review' as const,
         notified_at: null,
         questions: null,
         answers: null,
         decision: null,
         decided_by: null,
         status: 'done' as const
      };
      expect(contactOf({ ...base, risk: 'red' }).tone).toBe('bad');
      expect(contactOf({ ...base, risk: 'orange' }).text).toMatch(/AI had none/);
      expect(contactOf({ ...base, verdict: 'resend', risk: null, notified_at: '2026-12-02T02:22:00Z' }).text).toMatch(/told to send/);
      const q = { id: 'q1', team: 't', en: 'e', local: null, kind: 'text' as const };
      expect(contactOf({ ...base, risk: 'orange', questions: [q], answers: [] }).text).toBe('Asked 1 question · 0 answered');
   });
});
