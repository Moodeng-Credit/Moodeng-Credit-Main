import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { approvalGateClosed, STAGING_FIRST_LOAN_USD, withFirstLoanAmount } from './loanAccess.ts';

// The approved message while the ladder gate is CLOSED reads exactly as on staging ("your first $15 loan");
// the number-less wording is only for an open gate (final review 2026-11-30, SHOULD-FIX b).
const svc = (row: unknown, error: unknown = null) =>
   ({ from: () => ({ select: () => ({ limit: () => ({ maybeSingle: async () => ({ data: row, error }) }) }) }) }) as never;

Deno.test('the gate read: closed when not deployed or no such table; open / unreadable → not closed', async () => {
   assertEquals(await approvalGateClosed(svc({ functions_deployed_at: null })), true);
   assertEquals(
      await approvalGateClosed(svc(null, { code: 'PGRST205', message: "Could not find the table 'public.ladder_deploy_state'" })),
      true
   );
   assertEquals(await approvalGateClosed(svc({ functions_deployed_at: '2026-12-01T00:00:00Z' })), false);
   assertEquals(await approvalGateClosed(svc(null, { code: 'XX000', message: 'boom' })), false);
});

Deno.test("closed: both approved texts become staging's, byte for byte", async () => {
   const src = await Deno.readTextFile(new URL('./loanAccess.ts', import.meta.url));
   const stg = await new Deno.Command('git', {
      args: ['show', 'origin/staging:supabase/functions/_shared/loanAccess.ts'],
      stdout: 'piped',
      stderr: 'null'
   })
      .output()
      .then((o) => new TextDecoder().decode(o.stdout))
      .catch(() => '');
   const bodies = [...src.matchAll(/body: '(Great meeting you! Tap to request your first loan[^']*)'/g)].map((m) => m[1]);
   assertEquals(bodies.length, 2);
   for (const b of bodies) {
      const closed = withFirstLoanAmount(b, STAGING_FIRST_LOAN_USD);
      if (!closed.includes('your first $15 loan')) throw new Error(closed);
      if (stg && !stg.includes(closed)) throw new Error(`not staging's text: ${closed}`);
   }
   // and the send path uses it while closed
   if (!/gateClosed \? STAGING_FIRST_LOAN_USD/.test(src)) throw new Error('send path does not use the staging amount while closed');
});
