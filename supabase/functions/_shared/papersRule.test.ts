import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { papersRuleOn, papersStopAutoGood, papersTeamLine } from './papersRule.ts';

const card = { chat: -100, msg: 7 };
const fake = (data: unknown, error: { message: string } | null = null) => {
   const calls: string[] = [];
   return { calls, svc: { rpc: (fn: string) => (calls.push(fn), Promise.resolve({ data, error })) } };
};
const sender = () => {
   const sent: string[] = [];
   return { sent, send: ((_c: unknown, text: string) => (sent.push(text), Promise.resolve({}))) as never };
};

Deno.test('switch: only "on" is on', () => {
   assertEquals(
      [papersRuleOn('on'), papersRuleOn(' ON '), papersRuleOn('off'), papersRuleOn('maybe'), papersRuleOn(null), papersRuleOn(undefined)],
      [true, true, false, false, false, false]
   );
});

Deno.test('off: no call, no line, the auto ✅ goes on as today', async () => {
   for (const value of [null, 'off', 'yes']) {
      const f = fake({ on: true, missing: ['The bill'], asked: true });
      const s = sender();
      assertEquals(await papersStopAutoGood(f.svc as never, 'ps', value, card, s.send), false);
      assertEquals([f.calls.length, s.sent.length], [0, 0]);
   }
});

Deno.test('on, papers missing: stopped, one line naming them', async () => {
   const f = fake({ on: true, missing: ['One month of GCash or bank history', 'The bill'], asked: true, asked_before: false });
   const s = sender();
   assertEquals(await papersStopAutoGood(f.svc as never, 'ps', 'on', card, s.send), true);
   assertEquals(f.calls, ['papers_for_prescreen']);
   assertEquals(s.sent, [
      '📄 Papers missing: One month of GCash or bank history · The bill. Not auto-approved. They got one link to send them. Your call: ✅ or ❌ on the card.'
   ]);
});

Deno.test('on, asked before for this pre-screening: still stopped, no second line', async () => {
   const s = sender();
   assertEquals(
      await papersStopAutoGood(
         fake({ on: true, missing: ['The bill'], asked: false, asked_before: true }).svc as never,
         'ps',
         'on',
         card,
         s.send
      ),
      true
   );
   assertEquals(s.sent.length, 0);
});

Deno.test('on, nothing missing / no account: not stopped, nothing said', async () => {
   for (const data of [{ on: true, missing: [] }, { on: true, no_account: true, missing: [] }, { on: false }]) {
      const s = sender();
      assertEquals(await papersStopAutoGood(fake(data).svc as never, 'ps', 'on', card, s.send), false);
      assertEquals(s.sent.length, 0);
   }
});

Deno.test('on, the check fails: stopped (a person decides), and said', async () => {
   const s = sender();
   assertEquals(await papersStopAutoGood(fake(null, { message: 'function missing' }).svc as never, 'ps', 'on', card, s.send), true);
   assert(s.sent[0].startsWith('📄 Papers check did not run'));
});

Deno.test('an open link of the team: named, no second link promised', () => {
   assert(papersTeamLine({ on: true, missing: ['The bill'], asked: false })!.includes('already have an open proof link'));
});

Deno.test('on, papers sent and waiting for the team (review item 1): stopped, said, never asked again', async () => {
   const f = fake({ on: true, missing: [], waiting: ['One month of GCash or bank history'], asked: false, asked_before: false });
   const s = sender();
   assertEquals(await papersStopAutoGood(f.svc as never, 'ps', 'on', card, s.send), true);
   assertEquals(s.sent, [
      '📄 Papers sent, waiting for the team: One month of GCash or bank history. Not auto-approved. Your call: ✅ or ❌ on the card.'
   ]);
   // an old server with no "waiting" key: as before
   assertEquals(await papersStopAutoGood(fake({ on: true, missing: [] }).svc as never, 'ps', 'on', card, sender().send), false);
   // odd values are ignored, never an error
   assertEquals(papersTeamLine({ on: true, missing: [], waiting: 'x' as never }), null);
});
