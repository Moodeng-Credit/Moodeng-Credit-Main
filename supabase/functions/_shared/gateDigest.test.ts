import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { collectGateDigest, formatGateDigest } from './gateDigest.ts';

const NOW = Date.parse('2026-10-10T01:00:00Z');

Deno.test('a quiet day sends nothing', () => {
   assertEquals(formatGateDigest([], [], NOW), null);
});

Deno.test('lists calls waiting on a tap with ready-to-send commands, and unbooked connections', () => {
   const text = formatGateDigest(
      [{ ref: 'abcdef12', name: 'Rae @rae', callAt: '2026-10-09T06:00:00Z', callTimezone: 'Asia/Manila' }],
      [{ name: 'Jo @jo', connectedAt: '2026-10-08T03:00:00Z' }],
      NOW
   ) as string;
   assert(text.includes('⏳ Call done, waiting on your ✅ / ❌ (1):'));
   assert(text.includes('/showed abcdef12 · /noshow abcdef12'));
   assert(text.includes('📭 Connected Messenger, no call booked (1):'));
   assert(text.includes('1. Jo @jo · connected yesterday'));
});

Deno.test('somebody who came is asked about a loan, not whether they came', () => {
   const text = formatGateDigest([{ ref: '@rae', name: 'Rae @rae', callAt: '2026-10-09T06:00:00Z', callTimezone: 'Asia/Manila', came: true }], [], NOW) as string;
   assert(text.includes('came: a loan? — /approve @rae · /reject @rae'));
   assert(!text.includes('/showed'));
});

Deno.test('who waits: with a request, without one, and not somebody turned down after the call', async () => {
   const call = { video_call_starts_at: '2026-10-09T06:00:00Z', video_call_timezone: null, email: null, display_name: null, is_test: false };
   const seen = { ...call, messenger_verified_at: '2026-10-08T06:00:00Z', video_call_outcome: 'attended' };
   const svc = fakeSvc(
      {
         loan_access_requests: [
            { id: 'aaaaaaaa-1', kind: 'call', status: 'pending', 'users.is_test': false, display_name: null, created_at: '2026-10-08T06:00:00Z', users: { ...seen, id: 'a', username: 'a' } },
            { id: 'bbbbbbbb-1', kind: 'call', status: 'pending', 'users.is_test': false, display_name: null, created_at: '2026-10-08T06:00:00Z', users: { ...call, id: 'b', username: 'b', video_call_outcome: null } }
         ],
         users: [
            { ...seen, id: 'a', username: 'a', loan_access_status: 'pending' },
            { ...seen, id: 'c', username: 'c', loan_access_status: 'pending' },
            { ...seen, id: 'd', username: 'd', loan_access_status: 'rejected' }
         ]
      },
      { needs_pre_kyc_gate: true }
   );
   const { waiting, unbooked } = await collectGateDigest(svc, NOW);
   assertEquals(waiting.map((w) => [w.ref, Boolean(w.came)]), [['aaaaaaaa', true], ['bbbbbbbb', false], ['@c', true]]);
   assertEquals(unbooked, []);
});

Deno.test('long lists are capped', () => {
   const many = Array.from({ length: 20 }, (_, i) => ({ name: `u${i}`, connectedAt: '2026-10-09T00:00:00Z' }));
   const text = formatGateDigest([], many, NOW) as string;
   assert(text.includes('…and 5 more'));
});

Deno.test('an unbooked row can carry a note', () => {
   const text = formatGateDigest([], [{ name: 'Sam @sam', connectedAt: new Date(NOW - 4 * 86400000).toISOString(), note: '⚠️ stuck on "waiting"' }], NOW) as string;
   assert(text.includes('1. Sam @sam · connected 4d ago · ⚠️ stuck on "waiting"'));
});
