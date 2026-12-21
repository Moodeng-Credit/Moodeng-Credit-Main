import { describe, expect, it } from 'vitest';

import { type CashoutCheckin, followupText, summarizeCheckins } from '@/app/admin/user/cashoutCheckins';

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

describe('followupText', () => {
   const now = Date.parse('2026-12-02T12:00:00Z');
   it('shows the pesos answer and the next-day answer', () => {
      expect(
         followupText(
            row({
               pesos_asked_at: '2026-12-01T05:00:00Z',
               pesos_replied_at: '2026-12-01T05:05:00Z',
               pesos_minutes: 5,
               pesos_answer: 'yes',
               extras_status: 'sent',
               extras_sent_at: '2026-12-02T01:00:00Z',
               extras_replied_at: '2026-12-02T03:00:00Z',
               extras_minutes: 120,
               extras_answer: 'try'
            }),
            now
         )
      ).toBe('pesos: ✅ in pesos in 5 min · next day: 🎮 will try in 2h 0m');
   });
   it('says when nothing came back, or why it was not sent', () => {
      expect(
         followupText(
            row({ pesos_asked_at: '2026-11-30T05:00:00Z', extras_status: 'skipped', extras_detail: 'Messenger outside 24h' }),
            now
         )
      ).toBe('pesos: 🔕 no reply · next day: not sent (Messenger outside 24h)');
      expect(followupText(row({}), now)).toBeNull();
   });
});
