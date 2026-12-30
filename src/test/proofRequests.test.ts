import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
   ALSO_WALLET_LABEL,
   askAgainNote,
   asksWhoseName,
   BILL_MINE,
   BILL_OTHER,
   missingItems,
   nameOnBill,
   openProofLinkStatus,
   PROOF_PRESETS,
   type ProofItem,
   proofLinkMessage
} from '@/lib/proofRequests';

const items: ProofItem[] = [
   { id: 'visa', kind: 'proof', label: 'Visa' },
   { id: 'work', kind: 'proof', label: 'Work' },
   { id: 'q', kind: 'question', label: 'Company?' }
];

describe('proof request page', () => {
   it('needs a file, or "I don\'t have this" with a reason, for each proof and an answer for each question', () => {
      expect(missingItems(items, {}, {}).map((i) => i.id)).toEqual(['visa', 'work', 'q']);
      expect(missingItems(items, { work: { missing: true, text: '' }, q: { text: '  ' } }, { visa: 1 }).map((i) => i.id)).toEqual([
         'work',
         'q'
      ]);
      expect(missingItems(items, { work: { missing: true, text: 'Not yet issued' }, q: { text: 'Acme' } }, { visa: 2 })).toEqual([]);
   });

   it('counts files sent before an "Ask again"', () => {
      expect(missingItems([items[0]], {}, { visa: 1 })).toEqual([]);
   });

   it('writes the Messenger message with their first name and the link', () => {
      expect(proofLinkMessage('Ana', 'abc')).toContain('Hi Ana!');
      expect(proofLinkMessage(null, 'abc')).toMatch(/^Hi! .*\nhttps:\/\/moodeng\.app\/proof\/abc$/s);
   });

   it('speaks of a call only on a link made on the call sheet', () => {
      const hand = [{ id: 'work', kind: 'proof' as const, label: 'Work' }];
      for (const rows of [undefined, hand]) {
         const text = proofLinkMessage('Ana', 'abc', rows);
         expect(text).toContain('please send what we ask for here');
         expect(text).not.toMatch(/\bcall\b|talked/);
      }
      expect(proofLinkMessage('Ana', 'abc', [{ id: 'cf_bank', kind: 'proof', label: 'Bank' }])).toContain('Thanks for the call');
   });

   it('the history is two rows, and the database knows the second one by the same words', () => {
      expect(PROOF_PRESETS.some((p) => p.label === 'GCash or Maya history')).toBe(false);
      expect(PROOF_PRESETS.filter((p) => ['papers_history', 'wallet'].includes(p.id)).map((p) => [p.id, p.label])).toEqual([
         ['papers_history', 'The account your pay goes into'],
         ['wallet', 'Your GCash or Maya, last 30 days']
      ]);
      expect(readFileSync('supabase/migrations/20261230070000_team_link_no_repeat.sql', 'utf8')).toContain(
         `i ->> 'label' = '${ALSO_WALLET_LABEL}'`
      );
   });
});

describe('open link status line', () => {
   const base = {
      id: 'r1',
      token: 'tok123',
      created_at: '2026-11-17T03:00:00Z',
      expires_at: '2026-12-01T03:00:00Z',
      sent_at: null,
      sent_via: null,
      opened_at: null
   };
   it('says when it was made in Bangkok time and that we have not sent it', () => {
      expect(openProofLinkStatus(base)).toBe('Made Nov 17, 10:00 AM · not sent by us yet · not opened yet · works until Dec 1, 10:00 AM');
   });
   it('names where it was sent and when they opened it', () => {
      expect(
         openProofLinkStatus({
            ...base,
            sent_at: '2026-11-17T03:01:00Z',
            sent_via: ['messenger', 'push'],
            opened_at: '2026-11-17T12:30:00Z'
         })
      ).toBe('Made Nov 17, 10:00 AM · sent on messenger, push · opened Nov 17, 7:30 PM · works until Dec 1, 10:00 AM');
   });
});

describe('whose name is on a bill', () => {
   const bill: ProofItem = { id: 'papers_bill', kind: 'proof', label: 'The bill' };
   const one = { papers_bill: 1 };
   it('a bill waits until they say whose name is on it', () => {
      expect(missingItems([bill], {}, one)).toHaveLength(1);
      expect(missingItems([bill], { papers_bill: { text: BILL_MINE } }, one)).toEqual([]);
      expect(missingItems([bill], { papers_bill: { text: BILL_OTHER } }, one)).toHaveLength(1);
      expect(missingItems([bill], { papers_bill: { text: `${BILL_OTHER}Maria Cruz, my mother` } }, one)).toEqual([]);
   });
   it('only bills and proofs of address ask', () => {
      expect(asksWhoseName({ id: 'x', kind: 'proof', label: 'Proof of address' })).toBe(true);
      for (const label of ['Hospital bills', 'Latest electric and water bills', 'Billing statement'])
         expect(asksWhoseName({ id: 'x', kind: 'proof', label })).toBe(true);
      expect(asksWhoseName({ id: 'x', kind: 'proof', label: 'Your latest payslip' })).toBe(false);
      expect(asksWhoseName({ id: 'x', kind: 'question', label: 'Which bill is it?' })).toBe(false);
   });
   it('reads back what they typed, spaces and all', () => {
      expect(nameOnBill(`${BILL_OTHER}Maria `)).toEqual({ whose: 'other', who: 'Maria ' });
      expect(nameOnBill('an old note')).toEqual({ whose: null, who: '' });
   });
});

describe('askAgainNote', () => {
   it('one question stands alone, more are numbered, and it always fits', () => {
      expect(askAgainNote([{ ask: 'Send A.' }, {}])).toBe('Send A.');
      expect(askAgainNote([{ ask: 'Send A.' }, { ask: 'Who is B?' }, { ask: 'Send A.' }])).toBe('1. Send A.\n2. Who is B?');
      expect(askAgainNote([{ ask: 'x'.repeat(300) }, { ask: 'y'.repeat(300) }]).length).toBeLessThanOrEqual(500);
      expect(askAgainNote([{ ask: 'A?' }, { ask: 'y'.repeat(600) }, { ask: 'B?' }])).toBe('1. A?\n2. B?');
      expect(askAgainNote(undefined)).toBe('');
   });
});
