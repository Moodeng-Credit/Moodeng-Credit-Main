// deno test --no-lock -A --no-check --node-modules-dir=none supabase/functions/_shared/noPapersToday.test.ts
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { manilaDayStart, noPapersToday } from './noPapersToday.ts';

Deno.test('the Manila day starts at 16:00 UTC the day before', () => {
   assertEquals(manilaDayStart(Date.parse('2026-12-15T15:59:00Z')), '2026-12-14T16:00:00.000Z');
   assertEquals(manilaDayStart(Date.parse('2026-12-15T16:00:00Z')), '2026-12-15T16:00:00.000Z');
});

Deno.test('who got a no-papers message today (Manila); yesterday does not count; a failed lookup skips nobody', async () => {
   const now = Date.parse('2026-12-15T06:00:00Z'); // 14:00 Manila
   const svc = fakeSvc({
      signup_no_papers_steps: [
         { user_id: 'u1', claimed_at: '2026-12-15T01:00:00Z' },
         { user_id: 'u2', claimed_at: '2026-12-14T15:00:00Z' }
      ]
   });
   assertEquals([...(await noPapersToday(svc, ['u1', 'u2', 'u3'], now))], ['u1']);
   const broken = {
      from: () => {
         throw new Error('boom');
      }
   };
   assertEquals((await noPapersToday(broken, ['u1'], now)).size, 0);
});
