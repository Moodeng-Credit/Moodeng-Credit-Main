import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { countMissedCalls, countReschedules, loadCallStrikes, strikeVerdict } from './callStrikes.ts';

Deno.test('one missed call logged twice a moment apart is one strike', () => {
   assertEquals(countMissedCalls(['2026-11-17T13:46:04Z', '2026-11-17T13:46:05Z']), 1);
});

Deno.test('two separate missed calls are two strikes; nulls are ignored', () => {
   assertEquals(countMissedCalls(['2026-11-17T13:46:04Z', null, '2026-11-19T12:31:04Z']), 2);
});

Deno.test('reschedules: bookings after the first, plus their own Cal.com moves', () => {
   assertEquals(countReschedules(0, 0), 0);
   assertEquals(countReschedules(1, 0), 0);
   assertEquals(countReschedules(3, 1), 3);
});

const base = { missed: 0, bookings: 1, reschedules: 0, exempt: false };

Deno.test('2nd missed call rejects', () => {
   assertEquals(strikeVerdict({ ...base, missed: 1 }), null);
   assertEquals(strikeVerdict({ ...base, missed: 2 }), 'missed_calls');
});

Deno.test('3rd reschedule rejects, counting the booking about to be made', () => {
   assertEquals(strikeVerdict({ ...base, reschedules: 2 }), null);
   assertEquals(strikeVerdict({ ...base, reschedules: 2 }, { extraReschedule: true }), 'too_many_reschedules');
   assertEquals(strikeVerdict({ ...base, reschedules: 3 }), 'too_many_reschedules');
});

Deno.test('attended, approved or already rejected people are never auto-rejected', () => {
   assertEquals(strikeVerdict({ ...base, missed: 5, reschedules: 9, exempt: true }), null);
});

// A stand-in client: every table answers its rows, whatever the filters.
const fakeSvc = (tables: Record<string, unknown>) => ({
   from: (name: string) => {
      const res = { data: tables[name] ?? null, error: null };
      const q: Record<string, unknown> = { then: (ok: (r: typeof res) => unknown) => Promise.resolve(res).then(ok) };
      q.select = q.eq = () => q;
      q.maybeSingle = () => Promise.resolve(res);
      return q;
   }
});
const reopenCase = (team_cleared_at: string | null) => ({
   users: { loan_access_status: 'none', video_call_outcome: null },
   loan_access_requests: [],
   video_call_no_shows: [],
   call_events: [
      { kind: 'booked', recorded_at: '2026-12-03T03:31:46Z' },
      { kind: 'moved', recorded_at: '2026-12-03T03:37:11Z' },
      { kind: 'unconfirmed', recorded_at: '2026-12-03T05:31:07Z' },
      { kind: 'booked', recorded_at: '2026-12-03T08:35:27Z' },
      { kind: 'moved', recorded_at: '2026-12-03T08:36:40Z' }
   ],
   linked_account_alerts: team_cleared_at ? { team_cleared_at } : null
});

Deno.test('never reopened: the strikes count', async () => {
   const s = await loadCallStrikes(fakeSvc(reopenCase(null)), 'u');
   assertEquals([s.missed, s.bookings, s.reschedules], [1, 2, 3]);
   assertEquals(strikeVerdict(s), 'too_many_reschedules');
});

Deno.test('reopened by the team: earlier strikes no longer count, later ones do', async () => {
   const after = await loadCallStrikes(fakeSvc(reopenCase('2026-12-03T14:00:00Z')), 'u');
   assertEquals([after.missed, after.bookings, after.reschedules], [0, 0, 0]);
   assertEquals(strikeVerdict(after), null);
   const between = await loadCallStrikes(fakeSvc(reopenCase('2026-12-03T06:00:00Z')), 'u');
   assertEquals([between.missed, between.bookings, between.reschedules], [0, 1, 1]);
});
