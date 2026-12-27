import { describe, expect, it } from 'vitest';

import { incomeDocWaiting, paperWaitsForClaude, waitsForClaude } from '@/app/admin/incomeDocModel';

import { WAITS_WORDS } from '../../supabase/functions/_shared/claudeLine';
import { settledError, waitingError } from '../../supabase/functions/_shared/paperWait';

describe('income docs waiting on a decision', () => {
   const doc = { decision: null, verdict: 'needs_review', risk: 'orange', user: { loan_access_status: 'approved' } };

   it('counts undecided sends', () => {
      expect(incomeDocWaiting(doc)).toBe(true);
      expect(incomeDocWaiting({ ...doc, decision: 'approved' })).toBe(false);
   });

   it('leaves out accounts already rejected (rejected is final)', () => {
      expect(incomeDocWaiting({ ...doc, user: { loan_access_status: 'rejected' } })).toBe(false);
   });

   it('leaves out sends back with the borrower to fix, unless they look risky', () => {
      expect(incomeDocWaiting({ ...doc, verdict: 'resend', risk: 'orange' })).toBe(false);
      expect(incomeDocWaiting({ ...doc, verdict: 'resend', risk: 'red' })).toBe(true);
   });
});

describe('a paper that waits for Claude’s next batch', () => {
   // What incomeDocs.ts saves: the reader's own answer, then paperWait.ts adds that it is tried again.
   const failed = `read failed: photo reader: gemini 529: {"error":{"code":529,"message":"${WAITS_WORDS}: it is read at the next batch"}}`;
   const waiting = waitingError(failed);

   it('goes by the words the server saves', () => {
      expect(WAITS_WORDS).toBe('waits for Claude');
      expect(waitsForClaude(waiting)).toBe(true);
      expect(paperWaitsForClaude({ error: waiting })).toBe(true);
   });

   it('a read that broke does not wait for Claude', () => {
      for (const error of [
         null,
         undefined,
         '',
         'read failed: it took too long',
         waitingError('read failed: photo reader: gemini 503: overloaded')
      ]) {
         expect(waitsForClaude(error)).toBe(false);
         expect(paperWaitsForClaude({ error })).toBe(false);
      }
   });

   it('a decided one, or one the server stopped waiting for, does not wait any more', () => {
      expect(paperWaitsForClaude({ error: waiting, decision: 'approved' })).toBe(false);
      expect(waitsForClaude(settledError(waiting))).toBe(true);
      expect(paperWaitsForClaude({ error: settledError(waiting) })).toBe(false);
      expect(paperWaitsForClaude({ error: failed })).toBe(false);
   });
});
