import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { paceLevel2SummaryText, paceLevel2Text, runPaceLevel2Alerts } from './paceTeamAlert.ts';

// Made-up people only.

Deno.test('pace level 2 team line: display name, else @username, else a plain word', () => {
   assertEquals(
      paceLevel2Text({ display_name: 'Test Borrower', username: 'tb1' }),
      '🐢 Test Borrower is repaying fast and asking again: now on small steps (pace level 2). No action needed.'
   );
   assertEquals(paceLevel2Text({ display_name: ' ', username: 'tb1' }).startsWith('🐢 @tb1 is repaying fast'), true);
   assertEquals(paceLevel2Text(null).startsWith('🐢 A borrower is repaying fast'), true);
});

// A tiny stand-in for the client: records the calls, answers what the test says.
const fakeSvc = (opts: { rows?: unknown[]; claimed?: unknown[]; due?: boolean; error?: { message: string } | null } = {}) => {
   const calls: string[] = [];
   const builder = {
      select: () => builder,
      not: () => builder,
      is: () => builder,
      in: () => Promise.resolve({ data: [], error: null }),
      order: () => builder,
      limit: () => Promise.resolve({ data: opts.rows ?? [], error: opts.error ?? null }),
      update: () => {
         calls.push('update');
         return builder;
      },
      eq: () => ({ is: () => Promise.resolve({ error: null }) })
   };
   const rpc = (name: string, args?: Record<string, unknown>) => {
      calls.push(`rpc:${name}${name === 'pace_alert_summary_done' ? `:${(args?.p_users as unknown[]).length}` : ''}`);
      if (opts.error) return Promise.resolve({ data: null, error: opts.error });
      if (name === 'pace_alert_summary_due') return Promise.resolve({ data: opts.due ?? false, error: null });
      if (name === 'pace_claim_level2_alerts') return Promise.resolve({ data: opts.claimed ?? [], error: null });
      return Promise.resolve({ data: 0, error: null });
   };
   return { calls, svc: { from: () => builder, rpc } };
};

Deno.test('dry run: lists who would be told; claims, sends and stamps nothing', async () => {
   const { calls, svc } = fakeSvc({ rows: [{ user_id: 'u1' }] });
   const result = await runPaceLevel2Alerts(svc, { dry: true });
   assertEquals(result, { ok: true, told: 0, would: ['u1'] });
   assertEquals(calls, []);
});

Deno.test('not deployed (function missing): nothing happens, no throw', async () => {
   const { calls, svc } = fakeSvc({ error: { message: 'function public.pace_alert_summary_due() does not exist' } });
   const result = await runPaceLevel2Alerts(svc);
   assertEquals(result.ok, false);
   assertEquals(calls, ['rpc:pace_alert_summary_due']);
});

Deno.test('nobody claimed: the rows come from the claim function, no chat lookup, nothing sent', async () => {
   const { calls, svc } = fakeSvc({ claimed: [] });
   assertEquals(await runPaceLevel2Alerts(svc), { ok: true, told: 0 });
   assertEquals(calls, ['rpc:pace_alert_summary_due', 'rpc:pace_claim_level2_alerts']);
});

Deno.test('first run after switch-on with nobody waiting: the summary is marked done so later ones post one by one', async () => {
   const { calls, svc } = fakeSvc({ claimed: [], due: true });
   assertEquals(await runPaceLevel2Alerts(svc), { ok: true, told: 0 });
   assertEquals(calls, ['rpc:pace_alert_summary_due', 'rpc:pace_claim_level2_alerts', 'rpc:pace_alert_summary_done:0']);
});

Deno.test('the summary line counts people and never names them', () => {
   assertEquals(paceLevel2SummaryText(1).startsWith('🐢 1 borrower is on small steps'), true);
   assertEquals(paceLevel2SummaryText(12).startsWith('🐢 12 borrowers are on small steps'), true);
});
