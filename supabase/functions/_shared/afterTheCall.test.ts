import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { approveUser, decideLoanAccess, loanDecisionButtons, parseLoanDecisionCallback } from './loanAccess.ts';
import { recordCallOutcome } from './videoCallOutcome.ts';

// "Showed up" says that they came. The yes for a loan is a press of its own (George, 2026-12-29). Made-up people.
const U = '00000000-0000-4000-8000-000000000102';
const R = '3f2a9c10-1b2c-4d5e-8f90-a1b2c3d4e5f6';
const OLD = '2026-01-01T00:00:00.000Z';

type Row = Record<string, unknown>;
const world = (user: Row = {}, request: Row | null = {}, more: Record<string, Row[]> = {}) =>
   fakeSvc(
      {
         users: [{ id: U, username: 'tala', display_name: 'Tala', loan_access_status: 'pending', video_call_outcome: null, video_call_starts_at: OLD, market: 'PH', ...user }],
         loan_access_requests: request ? [{ id: R, user_id: U, kind: 'call', status: 'pending', expires_at: OLD, created_at: OLD, ...request }] : [],
         loan_decisions: [],
         video_call_no_shows: [],
         admin_message_refs: [],
         loans: [],
         ...more
      },
      { needs_pre_kyc_gate: true, get_loan_flow: 'open' }
   );
type World = ReturnType<typeof world>;
const user = (w: World) => w.rows.users[0];
const request = (w: World) => w.rows.loan_access_requests[0];
const kept = (w: World) => w.rows.loan_decisions.map((d) => [d.what, d.by_name]);
// What a person is told goes out over the network; the summary and the rows are what these tests look at.
const quiet = async (work: () => Promise<void>) => {
   const real = globalThis.fetch;
   const sent: string[] = [];
   globalThis.fetch = ((_url: unknown, init?: { body?: unknown }) => {
      sent.push(String(init?.body ?? ''));
      return Promise.resolve(new Response('{"ok":true,"result":{}}'));
   }) as typeof fetch;
   try {
      await work();
   } finally {
      globalThis.fetch = real;
   }
   return sent;
};

Deno.test('showed up: only that they came. Nobody is approved, the request stays open for 30 more days', async () => {
   const w = world();
   await quiet(async () => {
      const r = await recordCallOutcome(w, U, 'attended', '@ana');
      assertEquals(r.ok, true);
      assert(r.summary.includes('Still to decide'));
      assertEquals(r.stamp?.buttons, loanDecisionButtons(U));
      assert(r.stamp?.header.includes('No yes for a loan yet'));
   });
   assertEquals([user(w).video_call_outcome, user(w).loan_access_status, user(w).loan_access_approved_at], ['attended', 'pending', undefined]);
   assertEquals(request(w).status, 'pending');
   assert(Date.parse(String(request(w).expires_at)) > Date.now() + 29 * 86400000);
   assertEquals(kept(w), [['came', '@ana']]);
});

Deno.test('showed up, and their request never reached us: they wait for our yes or no', async () => {
   const w = world({ loan_access_status: 'none' }, null);
   await quiet(async () => void (await recordCallOutcome(w, U, 'attended', '@ana')));
   assertEquals(user(w).loan_access_status, 'pending');
});

Deno.test('the yes comes after it: who said it is kept, and when they came stays as it was', async () => {
   for (const press of [(w: World) => approveUser(w, U, '@ben'), (w: World) => decideLoanAccess(w, R, 'approved', '@ben')]) {
      const w = world({ video_call_outcome: 'attended', video_call_outcome_at: OLD });
      // The embedded user of the request, as the real client returns it.
      request(w).users = user(w);
      await quiet(async () => {
         const r = await press(w);
         assertEquals(r.ok, true);
         assert(r.summary.startsWith('✅ Approved for a loan:'), r.summary);
      });
      assertEquals([user(w).loan_access_status, user(w).video_call_outcome, user(w).video_call_outcome_at], ['approved', 'attended', OLD]);
      assertEquals([request(w).status, request(w).decided_by], ['approved', '@ben']);
      assertEquals(kept(w), [['loan_yes', '@ben']]);
   }
});

Deno.test('approved without a request of theirs: the same', async () => {
   const w = world({ video_call_outcome: 'attended', video_call_outcome_at: OLD }, null);
   await quiet(async () => void (await approveUser(w, U, '@ben')));
   assertEquals([user(w).loan_access_status, user(w).video_call_outcome_at], ['approved', OLD]);
   assertEquals(kept(w), [['loan_yes', '@ben']]);
});

Deno.test('pressed twice: nothing new, and it asks for the yes or no again', async () => {
   const w = world({ video_call_outcome: 'attended', video_call_outcome_at: OLD });
   await quiet(async () => {
      const r = await recordCallOutcome(w, U, 'attended', '@ben');
      assert(r.summary.includes('already marked as came'));
      assertEquals(r.stamp?.buttons, loanDecisionButtons(U));
   });
   assertEquals(user(w).video_call_outcome_at, OLD);
   assertEquals(kept(w), []);
});

Deno.test('a late No-show tap after they came changes nothing', async () => {
   const w = world({ video_call_outcome: 'attended', video_call_outcome_at: OLD });
   request(w).users = user(w);
   await quiet(async () => {
      const r = await decideLoanAccess(w, R, 'no_show', '@ben');
      assertEquals(r.ok, false);
   });
   assertEquals([user(w).video_call_outcome, user(w).loan_access_status, request(w).status], ['attended', 'pending', 'pending']);
});

Deno.test('they came after all: the no-show is taken back, and it is still our turn to say yes or no', async () => {
   const strike = { id: 's1', user_id: U, kind: 'no_show', active: true, recorded_at: OLD };
   const w = world(
      { video_call_outcome: 'no_show', loan_access_status: 'none' },
      { status: 'no_show', decided_at: new Date().toISOString(), decided_by: 'auto' },
      { video_call_no_shows: [strike] }
   );
   await quiet(async () => void (await recordCallOutcome(w, U, 'attended', '@ana')));
   assertEquals([user(w).video_call_outcome, user(w).loan_access_status], ['attended', 'pending']);
   assertEquals([request(w).status, request(w).decided_by], ['pending', null]);
   assertEquals(w.rows.video_call_no_shows[0].active, false);
});

Deno.test('turned down only for missed calls, and they came: open again. Turned down for something else: stays', async () => {
   for (const [reason, status] of [['missed_calls', 'pending'], ['gambling', 'rejected']]) {
      const w = world({ video_call_outcome: 'no_show', loan_access_status: 'rejected', loan_access_reject_reason: reason }, null);
      await quiet(async () => {
         const r = await recordCallOutcome(w, U, 'attended', '@ana');
         assertEquals(Boolean(r.stamp?.buttons), status === 'pending');
      });
      assertEquals([user(w).video_call_outcome, user(w).loan_access_status], ['attended', status]);
   }
});

Deno.test('approved already: showed up only saves that they came', async () => {
   const w = world({ loan_access_status: 'approved', loan_access_approved_at: OLD }, null);
   await quiet(async () => {
      const r = await recordCallOutcome(w, U, 'attended', '@ana');
      assertEquals(r.stamp?.buttons, undefined);
      assert(!r.summary.includes('Still to decide'));
   });
   assertEquals([user(w).loan_access_status, user(w).loan_access_approved_at], ['approved', OLD]);
});

Deno.test('Indonesia: no yes before the ID check, and the button stays', async () => {
   const w = world({ market: 'ID', is_didit: null });
   await quiet(async () => {
      const came = await recordCallOutcome(w, U, 'attended', '@ana');
      assert(came.stamp?.detail);
      const yes = await approveUser(w, U, '@ben');
      assertEquals([yes.ok, yes.retry], [false, true]);
   });
   assertEquals(user(w).loan_access_status, 'pending');
});

Deno.test('a no-show still closes the request and asks them to book again', async () => {
   const w = world();
   request(w).users = user(w);
   await quiet(async () => {
      const r = await recordCallOutcome(w, U, 'no_show', '@ana');
      assertEquals(r.stamp?.buttons?.[0][0].text, '✅ They came after all');
   });
   assertEquals([user(w).video_call_outcome, user(w).loan_access_status, request(w).status], ['no_show', 'none', 'no_show']);
   assertEquals(kept(w), []);
});

Deno.test('not kept who said it: the decision still goes through', async () => {
   const w = world();
   const from = w.from;
   w.from = (table: string) => {
      if (table === 'loan_decisions') throw new Error('no such table');
      return from(table);
   };
   await quiet(async () => assertEquals((await approveUser(w, U, '@ben')).ok, true));
   assertEquals(user(w).loan_access_status, 'approved');
});

Deno.test('the buttons fit Telegram and come back as what they say', () => {
   const [yes, no] = loanDecisionButtons(U)[0];
   assertEquals(parseLoanDecisionCallback(yes.callback_data), { yes: true, userId: U });
   assertEquals(parseLoanDecisionCallback(no.callback_data), { yes: false, userId: U });
   assert(yes.callback_data.length <= 64);
   assertEquals(parseLoanDecisionCallback(`la:a:${R}`), null);
});
