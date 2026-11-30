import { describe, expect, it } from 'vitest';

import { type CashoutCheckin, summarizeCheckins } from '@/app/admin/user/cashoutCheckins';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const row = (p: Partial<CashoutCheckin>): CashoutCheckin => ({
   id: 1,
   cashout_at: '2026-11-20T00:00:00Z',
   amount: 15,
   exchange: 'GCrypto',
   status: 'sent',
   channel: 'messenger',
   sent_at: '2026-11-20T01:00:00Z',
   replied_at: null,
   reply_channel: null,
   response_minutes: null,
   answer: null,
   reply_text: null,
   no_reply_at: null,
   ...p
});

describe('summarizeCheckins', () => {
   it('counts replies, median time, and leaves fresh and unreachable ones out', () => {
      const s = summarizeCheckins(
         [
            row({ replied_at: '2026-11-20T01:10:00Z', response_minutes: 10, answer: 'yes' }),
            row({ replied_at: '2026-11-21T03:00:00Z', response_minutes: 120, answer: 'other' }),
            row({ no_reply_at: '2026-11-22T01:00:00Z' }),
            row({ sent_at: '2026-11-30T11:00:00Z' }),
            row({ status: 'unreachable', sent_at: null, channel: null })
         ],
         NOW
      );
      expect(s).toMatchObject({ asked: 3, replied: 2, medianMinutes: 10, pending: 1, unreachable: 1, tone: 'warn' });
   });

   it('is neutral with nothing asked yet', () => {
      expect(summarizeCheckins([row({ sent_at: '2026-11-30T11:30:00Z' })], NOW).tone).toBe('default');
   });
});
