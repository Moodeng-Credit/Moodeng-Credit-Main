import { describe, expect, it, vi } from 'vitest';

import { claimsAfterClaim } from '@/hooks/useLimitClaims';

import { getLimitClaimCardView, proofItems } from '@/views/dashboard-v2/components/LimitClaimCard';
import { parseClaimProofParts, parseClaimResult, parseLimitClaims } from '@/views/dashboard-v2/limitSpinDisplay';

// A raise needs THREE proofs (raise_proof_need three, migration 20261214140000): the card shows three rows, a tick
// for each one on file and a gold button for each one missing. Made-up numbers.
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }));

const parts = (over: Partial<{ income: boolean; history: boolean; bill: boolean; incomeKind: 'payslip' | 'earnings' }> = {}) => ({
   income: false,
   history: false,
   bill: false,
   incomeKind: 'payslip' as const,
   ...over
});
const view = (over: Partial<Parameters<typeof getLimitClaimCardView>[0]> = {}) =>
   getLimitClaimCardView({ total: 2, claimedLimit: null, busy: false, failed: false, ...over });

describe('the three proof rows', () => {
   it('names one document per button, and where it goes', () => {
      expect(proofItems(parts())).toEqual([
         { id: 'income', label: 'Send payslip', done: false, href: '/documents?again=1&send=payslip' },
         { id: 'history', label: 'Send 1 month of GCash history', done: false, href: '/documents?again=1&send=wallet_history' },
         { id: 'bill', label: 'Photo of electric bill', done: false, href: null }
      ]);
   });
   it('no employer: an earnings screen, on the Documents page', () => {
      expect(proofItems(parts({ incomeKind: 'earnings' }))[0]).toEqual({
         id: 'income',
         label: 'Send earnings screen',
         done: false,
         href: '/documents?again=1'
      });
   });
   it('on file: the short name and a tick', () => {
      const rows = proofItems(parts({ income: true, bill: true }));
      expect(rows.map((r) => [r.label, r.done])).toEqual([
         ['Payslip', true],
         ['Send 1 month of GCash history', false],
         ['Electric bill', true]
      ]);
   });
   it('Filipino words exist for every row', () => {
      for (const row of proofItems(parts(), 'fil')) expect(row.label.length).toBeGreaterThan(3);
   });
});

describe('the raise card with three proofs', () => {
   it('counts what is done and never offers the claim', () => {
      const v = view({ proof: 'send', parts: parts({ income: true }) });
      expect(v).toMatchObject({ kind: 'proof', title: 'You earned +$2', line: 'Send 3 things to get it. 1 of 3 done.' });
      expect(v.kind === 'proof' ? v.items?.length : 0).toBe(3);
   });
   it('something is being read: the rows stay, with a reading line', () => {
      expect(view({ proof: 'checking', parts: parts({ history: true, bill: true }) })).toMatchObject({
         kind: 'proof',
         line: 'We are reading what you sent. 2 of 3 done.'
      });
   });
   it('the server said it only after the tap: the same rows', () => {
      expect(view({ wait: { reason: 'proof', remaining: 2 }, parts: parts() })).toMatchObject({
         kind: 'proof',
         line: 'Send 3 things to get it. 0 of 3 done.'
      });
   });
   it('no parts from the server: the one-button card, as before', () => {
      const v = view({ proof: 'send' });
      expect(v).toMatchObject({ kind: 'proof', href: '/documents' });
      expect(v.kind === 'proof' ? v.items : 'x').toBeUndefined();
   });
   it('parts without a proof word (proof is fine): the claim button', () => {
      expect(view({ parts: parts({ income: true, history: true, bill: true }) }).kind).toBe('claim');
      expect(view({ parts: parts() }).kind).toBe('claim');
   });
});

describe('reading the server', () => {
   const raw = { income: true, history: false, bill: false, checking: false, income_kind: 'earnings' };
   it('the parts', () => {
      expect(parseClaimProofParts(raw)).toEqual({ income: true, history: false, bill: false, incomeKind: 'earnings' });
      expect(parseClaimProofParts({ ...raw, income_kind: 'x' })?.incomeKind).toBe('payslip');
      for (const bad of [null, undefined, 'x', [], { income: true }, { income: 'yes', history: false, bill: false }]) {
         expect(parseClaimProofParts(bad)).toBeNull();
      }
   });
   it('what is waiting', () => {
      expect(parseLimitClaims({ total: 2, items: [], proof: 'send', proof_parts: raw }).parts).toEqual(parseClaimProofParts(raw));
      expect(parseLimitClaims({ total: 2, items: [], proof: 'ok', proof_parts: raw })).not.toHaveProperty('parts');
      expect(parseLimitClaims({ total: 2, items: [], proof: 'send' })).not.toHaveProperty('parts');
   });
   it('a refused claim, and what stays on the card', () => {
      const refused = parseClaimResult({ claimed: 0, new_limit: 15, remaining: 2, waiting: true, reason: 'proof', proof: 'send', proof_parts: raw });
      expect(refused?.parts).toEqual(parseClaimProofParts(raw));
      expect(claimsAfterClaim({ total: 2, sureWaiting: false }, refused)).toEqual({
         total: 2,
         sureWaiting: false,
         proof: 'send',
         parts: parseClaimProofParts(raw)
      });
   });
});
