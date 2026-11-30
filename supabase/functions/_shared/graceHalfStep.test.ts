// Late within 48 hours = half step (spec 6w, migration 20261201180000): the edge copies.
import { assertEquals } from 'jsr:@std/assert@1';

import { graceHalfStep, isRepaidOnTime, isRepaidWithinGrace, LATE_GRACE_HOURS } from './creditAndPoints.ts';
import { GRACE_TEAM_LINE, loadGraceTeamLines } from './rewardTiming.ts';

// Due 2027-01-09: the due day ends 2027-01-09T16:00Z (midnight in Manila).
const DUE = '2027-01-09T00:00:00Z';

Deno.test('the grace window: on time is never grace; late by less than 48 hours is; 48 hours and later is not', () => {
   assertEquals(LATE_GRACE_HOURS, 48);
   assertEquals(isRepaidWithinGrace('2027-01-09T15:59:00Z', DUE, 'Asia/Manila'), false);
   assertEquals(isRepaidOnTime('2027-01-09T15:59:00Z', DUE, 'Asia/Manila'), true);
   assertEquals(isRepaidWithinGrace('2027-01-09T16:00:00Z', DUE, 'Asia/Manila'), true);
   assertEquals(isRepaidWithinGrace('2027-01-11T15:59:00Z', DUE, 'Asia/Manila'), true);
   assertEquals(isRepaidWithinGrace('2027-01-11T16:00:00Z', DUE, 'Asia/Manila'), false);
   assertEquals(isRepaidWithinGrace('2027-01-11T17:00:00Z', DUE, 'Asia/Manila'), false);
});

Deno.test('the half step in half dollars: two halves make +$1; nothing due keeps the saved half', () => {
   assertEquals(graceHalfStep(1, 0), { paid: 0, halvesAfter: 1 });
   assertEquals(graceHalfStep(1, 1), { paid: 1, halvesAfter: 0 });
   assertEquals(graceHalfStep(5, 0), { paid: 2, halvesAfter: 1 });
   assertEquals(graceHalfStep(10, 0), { paid: 5, halvesAfter: 0 });
   assertEquals(graceHalfStep(0, 1), { paid: 0, halvesAfter: 1 });
});

const fakeSupabase = (row: unknown, error: unknown = null, throws = false) => ({
   from: (table: string) => ({
      select: () => ({
         eq: (_col: string, _value: string) => ({
            maybeSingle: async () => {
               if (throws) throw new Error('down');
               return table === 'loan_grace_steps' ? { data: row, error } : { data: null, error: null };
            }
         })
      })
   })
});

Deno.test('the team card line: only for a loan recorded as repaid in grace; never throws', async () => {
   assertEquals(GRACE_TEAM_LINE, '⏰ paid within grace: half step');
   assertEquals(await loadGraceTeamLines(fakeSupabase({ loan_id: 'loan-1' }), 'loan-1'), [GRACE_TEAM_LINE]);
   assertEquals(await loadGraceTeamLines(fakeSupabase(null), 'loan-1'), []);
   assertEquals(await loadGraceTeamLines(fakeSupabase(null, { message: 'relation does not exist' }), 'loan-1'), []);
   assertEquals(await loadGraceTeamLines(fakeSupabase(null, null, true), 'loan-1'), []);
   assertEquals(await loadGraceTeamLines(fakeSupabase({ loan_id: 'x' }), null), []);
});
