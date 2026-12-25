import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import {
   gapOnLink,
   paperLinkOf,
   papersFirst,
   papersLook,
   papersRuleOn,
   papersStopAutoGood,
   papersTeamLine,
   papersToAsk,
   proofAskOnLink
} from './papersRule.ts';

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

// ── papers first: right after the grade, before any hold (20261226000000) ────────────────────────────
const both = (look: unknown, ask: unknown = null, error: { message: string } | null = null) => {
   const calls: string[] = [];
   return {
      calls,
      svc: { rpc: (fn: string) => (calls.push(fn), Promise.resolve({ data: fn === 'papers_look' ? look : ask, error: fn === 'papers_look' ? null : error })) } as never
   };
};

Deno.test('papers first: looked at, asked once, one line that promises no yes', async () => {
   const f = both({ on: true, missing: ['The bill'], waiting: [], asked_before: false }, { on: true, missing: ['The bill'], asked: true, asked_before: false });
   const s = sender();
   assertEquals(await papersFirst(f.svc, 'ps', 'on', card, s.send), true);
   assertEquals(f.calls, ['papers_look', 'papers_for_prescreen']);
   assertEquals(s.sent, ['📄 Papers missing: The bill. They got one link to send them. No automatic ✅ until they are here.']);
});

Deno.test('papers first: nothing missing, only waiting for us, asked before, or not for them = the look and nothing else', async () => {
   for (const look of [
      { on: true, missing: [] },
      { on: true, missing: [], waiting: ['The bill'] },
      { on: true, missing: ['The bill'], asked_before: true },
      { on: true, missing: ['The bill'], skip: 'closed' },
      { on: true, no_account: true, missing: [] },
      { on: false },
      null
   ]) {
      const f = both(look, { on: true, missing: ['The bill'], asked: true });
      const s = sender();
      assertEquals([await papersFirst(f.svc, 'ps', 'on', card, s.send), f.calls, s.sent.length], [false, ['papers_look'], 0]);
   }
   const off = both({ on: true, missing: ['The bill'] });
   assertEquals([await papersFirst(off.svc, 'ps', 'off', card, sender().send), await papersLook(off.svc, 'ps', null), off.calls], [false, null, []]);
});

Deno.test('papers first: a failed ask says nothing and stops nothing (the look before the automatic ✅ still stands)', async () => {
   const f = both({ on: true, missing: ['The bill'], asked_before: false }, null, { message: 'down' });
   const s = sender();
   assertEquals([await papersFirst(f.svc, 'ps', 'on', card, s.send), s.sent.length], [false, 0]);
   assertEquals(papersToAsk(await papersLook({ rpc: () => Promise.reject(new Error('down')) } as never, 'ps', 'on')), []);
});

Deno.test('the link of this pre-screening: its papers, and whether it came back', async () => {
   const db = (status: string) => fakeSvc({ proof_requests: [{ pre_screening_id: 'ps', status, created_at: '2026-12-01', items: [{ id: 'papers_history', label: 'History' }, null, { label: '' }] }] }) as never;
   assertEquals(await paperLinkOf(db('open'), 'ps'), { ids: ['papers_history'], labels: ['History'], sent: false });
   assertEquals((await paperLinkOf(db('submitted'), 'ps'))?.sent, true);
   assertEquals([await paperLinkOf(db('open'), 'other'), await paperLinkOf(db('expired'), 'ps')], [null, null]);
   const link = { ids: ['papers_history'], labels: ['History'], sent: false };
   assertEquals(['history_dates', 'too_old', 'payslip_other_half', 'bank_source', 'not_their_name'].map((c) => gapOnLink(link, c)), [true, true, false, false, false]);
   assertEquals([proofAskOnLink(link), proofAskOnLink(null), proofAskOnLink({ ids: ['papers_bill'], labels: ['The bill'], sent: false })], [true, false, false]);
});
