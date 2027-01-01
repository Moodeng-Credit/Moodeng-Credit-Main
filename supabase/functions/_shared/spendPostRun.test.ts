import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { DiscordPayload, DiscordRef } from './discord.ts';
import { keepSpendPost } from './spendPostRun.ts';

// Invented data, and nothing leaves this file: Discord and the database are fakes.
const KEY = 'DISCORD_FACEBOOK_ADS_WEBHOOK_URL';
const HOOK = 'https://discord.example/api/webhooks/111/fake';
const report = {
   to: '2030-03-08',
   adsStarted: null,
   thbPerUsd: null,
   meta: { spend: 0 },
   people: { all: { account: 0, approved: 0, funded: 0, repaid: 0 } },
   ads: []
};
type Row = { webhook_key: string; message_id: string };
type Setup = {
   env?: Record<string, string>;
   rows?: Row[];
   data?: unknown;
   rpcError?: boolean;
   rowsError?: boolean;
   edits?: boolean;
   posts?: boolean;
};

const run = async (setup: Setup = {}) => {
   const calls = {
      rpc: [] as string[],
      filters: [] as unknown[][],
      posts: [] as Array<{ payload: DiscordPayload; prefer?: string[]; ref?: DiscordRef }>,
      edits: [] as unknown[][]
   };
   const query = {
      select: () => query,
      eq: (...args: unknown[]) => (calls.filters.push(args), query),
      order: (...args: unknown[]) => (calls.filters.push(args), query),
      limit: () => Promise.resolve(setup.rowsError ? { data: null, error: { message: 'x' } } : { data: setup.rows ?? [], error: null })
   };
   const svc = {
      rpc: (name: string) => {
         calls.rpc.push(name);
         const data = 'data' in setup ? setup.data : { today: report, all: report };
         return Promise.resolve(setup.rpcError ? { data: null, error: { message: 'x' } } : { data, error: null });
      },
      from: () => query
   };
   const env = setup.env ?? { [KEY]: HOOK };
   const result = await keepSpendPost(svc, {
      now: () => Date.parse('2030-03-08T01:00:00Z'),
      env: (key) => env[key],
      post: (payload, opts) => (calls.posts.push({ payload, ...opts }), Promise.resolve(setup.posts ?? true)),
      edit: (...args) => (calls.edits.push(args), Promise.resolve(setup.edits ?? true))
   });
   return { result, calls, svc };
};
const kept = [{ webhook_key: KEY, message_id: '42' }];

Deno.test('without its own channel: nothing read, nothing sent, also when the team channel is set', async () => {
   const team = { DISCORD_TEAM_WEBHOOK_URL: 'https://discord.example/api/webhooks/222/fake' };
   for (const env of [
      team,
      { ...team, [KEY]: '  ' },
      { ...team, [KEY]: 'not an address' },
      { ...team, [KEY]: HOOK, DISCORD_LOGIN_WEBHOOK_URL: HOOK }
   ]) {
      const { result, calls } = await run({ env });
      assertEquals([result, calls.rpc.length, calls.posts.length, calls.edits.length], ['off', 0, 0, 0]);
   }
});

Deno.test('the first read of a day posts, without a sound, and the post is remembered', async () => {
   const { result, calls, svc } = await run();
   assertEquals(result, 'posted');
   assertEquals(calls.rpc, ['spend_post_data']);
   assertEquals(calls.filters, [
      ['kind', 'spend_day'],
      ['ref_id', '2030-03-08'],
      ['channel', 'discord'],
      ['created_at', { ascending: false }]
   ]);
   assertEquals(calls.posts.length, 1);
   assertEquals(calls.posts[0].prefer, [KEY]);
   assertEquals(calls.posts[0].payload.flags, 4096);
   assertEquals(calls.posts[0].ref?.kind, 'spend_day');
   assertEquals(calls.posts[0].ref?.refId, '2030-03-08');
   assertEquals(calls.posts[0].ref?.svc === svc, true);
});

Deno.test('a later read edits the same post', async () => {
   const { result, calls } = await run({ rows: kept });
   assertEquals(result, 'edited');
   assertEquals(calls.posts.length, 0);
   assertEquals(calls.edits[0].slice(0, 2), [KEY, '42']);
});

Deno.test('the post was deleted by hand: a new one', async () => {
   const { result, calls } = await run({ rows: kept, edits: false });
   assertEquals([result, calls.edits.length, calls.posts.length], ['posted', 1, 1]);
});

Deno.test('no numbers, or no answer about the post of today: failed, nothing sent', async () => {
   for (const setup of [{ rpcError: true }, { data: null }, { data: {} }, { rowsError: true }]) {
      const { result, calls } = await run(setup);
      assertEquals([result, calls.posts.length, calls.edits.length], ['failed', 0, 0]);
   }
});

Deno.test('a post Discord refuses, or a broken report: failed, never an error', async () => {
   assertEquals((await run({ posts: false })).result, 'failed');
   assertEquals((await run({ data: { today: { to: '2030-03-08' }, all: {} } })).result, 'failed');
});
