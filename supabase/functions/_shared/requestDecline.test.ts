import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { borrowerText, type DeclineRow, observeLine, runRequestDecline, type Senders, teamCheckNote, teamText } from './requestDecline.ts';

const row = (over: Partial<DeclineRow> = {}): DeclineRow => ({
   id: 'd1',
   user_id: 'u1',
   loan_id: 'l1',
   tracking_id: 'MC-1',
   amount: 20,
   reasons: ['gambling'],
   facts: { bet_names: ['Play Zone'] },
   mode: 'on',
   created_at: '2026-12-21T00:00:00Z',
   told_at: null,
   ...over
});

Deno.test('gambling: kind closed words, never says why', () => {
   const t = borrowerText(row());
   const all = `${t.title} ${t.body}`.toLowerCase();
   for (const bad of ['gambl', 'bet', 'casino', 'reject', 'declin', 'fail', 'play zone']) assert(!all.includes(bad), bad);
   assertStringIncludes(t.body, 'Thank you');
   assertStringIncludes(t.body, '$20');
});

Deno.test('gambling + cash: gambling words win (nothing said about why)', () => {
   const t = borrowerText(row({ reasons: ['cash_not_landed', 'gambling'] }));
   assert(!t.body.toLowerCase().includes('pay arrive'));
});

Deno.test('cash not landed: says what would change it, no harsh words', () => {
   const t = borrowerText(row({ reasons: ['cash_not_landed'], facts: { payday: '2026-12-15' } }));
   assertStringIncludes(t.body, 'GCash or bank');
   for (const bad of ['reject', 'declin', 'fail', 'in cash']) assert(!t.body.toLowerCase().includes(bad), bad);
});

Deno.test('team text names the reasons and that the account is unchanged', () => {
   const t = teamText(row({ reasons: ['gambling', 'cash_not_landed'], facts: { bet_names: ['Casino Plus'], gambling_papers: 1, payday: '2026-12-15' } }), 'Ana', ['push']);
   assertStringIncludes(t, 'Casino Plus');
   assertStringIncludes(t, '1 paper flagged');
   assertStringIncludes(t, 'payday 2026-12-15');
   assertStringIncludes(t, 'account is unchanged');
   assertStringIncludes(t, 'Told them on: push');
   assertStringIncludes(teamText(row(), 'Ana', []), 'Nobody reached');
   assertStringIncludes(observeLine(row()), 'observe');
});

// A tiny stand-in for the Supabase client: just the calls runRequestDecline makes.
type Call = { table: string; op: string; filters: Array<[string, unknown]>; values?: unknown };
const fakeDb = (state: { decline: DeclineRow | null; earlierToday?: boolean; claimTaken?: boolean }) => {
   const calls: Call[] = [];
   const from = (table: string) => {
      const c: Call = { table, op: 'select', filters: [] };
      calls.push(c);
      const q: Record<string, unknown> = {};
      const chain = (k: string) => (...a: unknown[]) => {
         c.filters.push([k, a]);
         return q;
      };
      for (const k of ['eq', 'neq', 'is', 'gte', 'contains', 'order', 'limit']) q[k] = chain(k);
      q.select = () => q;
      q.update = (v: unknown) => ((c.op = 'update'), (c.values = v), q);
      q.delete = () => ((c.op = 'delete'), q);
      q.maybeSingle = () => {
         if (table === 'request_declines') return Promise.resolve({ data: state.decline, error: null });
         if (table === 'users') return Promise.resolve({ data: { id: 'u1', display_name: 'Ana', email: 'a@x.test', messenger_psid: 'p1' }, error: null });
         if (table === 'telegram_bot_settings') return Promise.resolve({ data: { value: '-100' }, error: null });
         return Promise.resolve({ data: null, error: null });
      };
      q.then = (res: (v: unknown) => unknown) => {
         if (table === 'request_declines' && c.op === 'update' && c.filters.some(([k]) => k === 'is'))
            return Promise.resolve({ data: state.claimTaken ? [] : [{ id: 'd1' }], error: null }).then(res);
         if (table === 'request_declines' && c.op === 'select')
            return Promise.resolve({ data: state.earlierToday ? [{ id: 'd0' }] : [], error: null }).then(res);
         return Promise.resolve({ data: null, error: null }).then(res);
      };
      return q;
   };
   return { client: { from } as unknown as Parameters<typeof runRequestDecline>[0], calls };
};
const fakeSenders = () => {
   const log: string[] = [];
   const out = {
      push: () => (log.push('push'), Promise.resolve({ sent: 1, failed: 0 })),
      messenger: () => (log.push('messenger'), Promise.resolve({ ok: true })),
      email: () => (log.push('email'), Promise.resolve()),
      telegram: (to: unknown) => (log.push(`telegram:${to}`), Promise.resolve()),
      discord: () => (log.push('discord'), Promise.resolve())
   } as unknown as Senders;
   return { out, log };
};

Deno.test('on: tells the borrower everywhere, removes only a not_sent request, tells the team', async () => {
   const { client, calls } = fakeDb({ decline: row() });
   const { out, log } = fakeSenders();
   const r = await runRequestDecline(client, 'l1', {}, out);
   assertEquals(r.done, true);
   assertEquals(r.sent, ['push', 'Messenger', 'email']);
   const del = calls.find((c) => c.table === 'loans' && c.op === 'delete');
   assert(del, 'request removed');
   assert(JSON.stringify(del.filters).includes('not_sent'), 'only a parked not_sent request');
   assert(JSON.stringify(del.filters).includes('Requested'));
   assert(log.includes('telegram:-100'), 'team told');
});

Deno.test('told once: a second call does nothing', async () => {
   const { client, calls } = fakeDb({ decline: row({ told_at: '2026-12-21T00:01:00Z' }) });
   const { out, log } = fakeSenders();
   const r = await runRequestDecline(client, 'l1', {}, out);
   assertEquals(r.done, false);
   assertEquals(log.length, 0);
   assert(!calls.some((c) => c.op === 'delete'));
});

Deno.test('race: the claim was taken by another call, nothing sent', async () => {
   const { client } = fakeDb({ decline: row(), claimTaken: true });
   const { out, log } = fakeSenders();
   assertEquals((await runRequestDecline(client, 'l1', {}, out)).done, false);
   assertEquals(log.length, 0);
});

Deno.test('asked again the same day: borrower not messaged again, request still removed, team told', async () => {
   const { client, calls } = fakeDb({ decline: row(), earlierToday: true });
   const { out, log } = fakeSenders();
   const r = await runRequestDecline(client, 'l1', {}, out);
   assertEquals(r.sent, []);
   assert(!log.includes('push') && !log.includes('messenger'));
   assert(calls.some((c) => c.op === 'delete'));
   assertStringIncludes(r.team ?? '', 'told about an earlier one');
});

Deno.test('observe rows and dry runs change nothing', async () => {
   const a = fakeDb({ decline: row({ mode: 'observe' }) });
   const s = fakeSenders();
   assertEquals((await runRequestDecline(a.client, 'l1', {}, s.out)).done, false);
   const b = fakeDb({ decline: row() });
   const dry = await runRequestDecline(b.client, 'l1', { dry: true }, s.out);
   assertEquals(dry.done, false);
   assert(dry.borrower && dry.team);
   assertEquals(s.log.length, 0);
   assert(!b.calls.some((c) => c.op !== 'select'));
});

Deno.test('a little betting: the team card says how much and what to do, and it is not called turned down', () => {
   const t = teamCheckNote({ reasons: ['small_betting'], facts: { bet_php: 100, bet_names: ['Play Zone'] } });
   for (const w of ['WAITING FOR YOU', 'Betting in their history (₱100 · Play Zone)', 'you decide', 'Approve']) assert(t.includes(w), w);
   assert(teamCheckNote({ reasons: ['small_betting'], facts: { bet_open: 10 } }).includes('amount not read'));
   assert(teamCheckNote(null).includes('A person has to look first'));
});

Deno.test('a lot of betting that waits (asked first, 2026-12-27) never says it is under ₱1,000', () => {
   const t = teamCheckNote({ reasons: ['gambling'], facts: { bet_php: 5000, bet_names: ['Play Zone'] } });
   assert(t.includes('₱5,000') && t.includes('before we asked who it was for') && !t.includes('Not over'), t);
});
