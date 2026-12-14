import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { ladderGateOf, newStep, shiftRefused, stagingStep } from './adminCreditLevel.ts';
import * as STAGING_LIVE from './creditAndPointsStaging.ts';

// The admin "Up / Down" button: gate closed = staging's button exactly; gate open = the new ladder, kept in
// admin_shift_limit's 10–135, and a refusal is a kind ok:false, never a 500 (fix round 2026-11-30).
Deno.test('gate read: deployed → open, not yet → closed, error / no row → unknown', () => {
   assertEquals(ladderGateOf({ functions_deployed_at: '2026-12-01T00:00:00Z' }, null), 'open');
   assertEquals(ladderGateOf({ functions_deployed_at: null }, null), 'closed');
   assertEquals(ladderGateOf(null, null), 'unknown');
   assertEquals(ladderGateOf({ functions_deployed_at: null }, { message: 'x' }), 'unknown');
   // the ladder migration not applied yet: staging's button
   assertEquals(ladderGateOf(null, { code: 'PGRST205', message: "Could not find the table 'public.ladder_deploy_state'" }), 'closed');
   assertEquals(ladderGateOf(null, { code: '42P01', message: 'relation does not exist' }), 'closed');
});

Deno.test('gate closed: the steps are staging\'s (old $140 top, Track A old ladder), never the new 10–135 rule', () => {
   for (const cs of [null, 9, 10, 15, 20, 40, 120, 130, 135, 140, 150])
      for (const d of ['up', 'down'] as const)
         for (const joined of ['2026-09-01T00:00:00Z', '2026-11-20T00:00:00Z']) {
            const s = stagingStep(cs, d, joined);
            assertEquals(s, { shown: STAGING_LIVE.getEffectiveCreditLimit(cs, true), next: STAGING_LIVE.shiftCreditLevel(cs, d, joined) });
         }
   // a Track A borrower at the old $140 top: Down is staging's $120, Up says "already at the top"
   assertEquals(stagingStep(140, 'down', '2026-09-01T00:00:00Z'), { shown: 135, next: 120 });
   const up = stagingStep(140, 'up', '2026-09-01T00:00:00Z');
   assertEquals(up.next, up.shown);
});

Deno.test('gate open: the step always lands inside admin_shift_limit\'s whole 10–135', () => {
   for (const cs of [null, 0, 5, 9, 10, 15, 134, 135, 140, 500])
      for (const d of ['up', 'down'] as const) {
         const { next } = newStep(cs, d, '2026-11-20T00:00:00Z');
         if (!(next >= 10 && next <= 135 && Number.isInteger(next))) throw new Error(`${cs} ${d} → ${next}`);
      }
});

Deno.test('a refusal is an ok:false answer with a reason and the limit as read', () => {
   const r = shiftRefused('a whole limit from 10 to 135 is required', 140);
   assertEquals([r.ok, r.reason, r.cs], [false, 'shift_refused', 140]);
   if (!/Nothing changed/.test(r.summary)) throw new Error(r.summary);
});

Deno.test('admin-call-approvals: credit_level never throws on the shift; gate closed uses the staging step', async () => {
   const src = await Deno.readTextFile(new URL('../admin-call-approvals/index.ts', import.meta.url));
   const branch = src.slice(src.indexOf("body.action === 'credit_level'"), src.indexOf("body.action === 'rerun_growth'"));
   if (/throw new Error\(shiftError/.test(branch)) throw new Error('admin_shift_limit error still throws (500)');
   if (!/=== 'closed'\) \{[\s\S]*?stagingStep\(/.test(branch)) throw new Error('gate closed path missing');
   if (!/shiftRefused\(shiftError\.message/.test(branch)) throw new Error('refusal not answered kindly');
});
