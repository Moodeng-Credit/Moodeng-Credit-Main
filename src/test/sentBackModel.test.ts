// Calls list 📥 badge: what each person sent back since their call, and how much is new to this browser.
import { describe, expect, it } from 'vitest';

import { SENT_BACK_FALLBACK_MS, SENT_BACK_LEAD_MS, sentBackWindowStart, summarizeSentBack } from '@/app/admin/sentBackModel';

describe('sentBackWindowStart', () => {
   it('starts an hour before the call', () => {
      const call = '2026-12-02T05:00:00.000Z';
      expect(sentBackWindowStart(call, Date.now())).toEqual({ start: Date.parse(call) - SENT_BACK_LEAD_MS, fallback: false });
   });
   it('falls back to the last 3 days without a call time', () => {
      expect(sentBackWindowStart(null, 1_000_000_000_000)).toEqual({ start: 1_000_000_000_000 - SENT_BACK_FALLBACK_MS, fallback: true });
   });
});

describe('summarizeSentBack', () => {
   const start = new Map([
      ['a', Date.parse('2026-12-02T04:00:00.000Z')],
      ['b', Date.parse('2026-12-02T04:00:00.000Z')]
   ]);
   const seen = (id: string) => (id === 'a' ? Date.parse('2026-12-02T07:00:00.000Z') : 0);

   it('counts sends in the window and which are new since the sheet was last opened', () => {
      const out = summarizeSentBack(
         [
            { userId: 'a', at: '2026-12-02T06:00:00.000Z' },
            { userId: 'a', at: '2026-12-02T08:00:00.000Z' },
            { userId: 'a', at: '2026-12-01T08:00:00.000Z' },
            { userId: 'b', at: '2026-12-02T05:00:00.000Z' },
            { userId: 'c', at: '2026-12-02T05:00:00.000Z' }
         ],
         start,
         seen
      );
      expect(out.get('a')).toEqual({ total: 2, unseen: 1, latestAt: '2026-12-02T08:00:00.000Z' });
      expect(out.get('b')).toEqual({ total: 1, unseen: 1, latestAt: '2026-12-02T05:00:00.000Z' });
      expect(out.has('c')).toBe(false);
   });

   it('nobody shows when nothing came after the call', () => {
      expect(summarizeSentBack([{ userId: 'a', at: '2026-11-30T00:00:00.000Z' }], start, seen).size).toBe(0);
   });
});
