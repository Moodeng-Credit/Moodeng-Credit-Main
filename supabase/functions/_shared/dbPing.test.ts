import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   ALERT_EVERY_MS,
   type DbPingDeps,
   type DbPingMemory,
   decodeState,
   encodeState,
   liveDbPingDeps,
   newDbPingMemory,
   type PingResult,
   runDbPing,
   sendTeamTelegramNoDb
} from './dbPing.ts';

const T0 = Date.UTC(2026, 11, 1, 3, 0, 0);
const MIN = 60_000;

// A real HMAC so tokens are checked the way they are live.
const sign = async (payload: string) => {
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret'), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign'
   ]);
   const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
   return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
};

type Fake = DbPingDeps & {
   sent: string[];
   claims: { recovered: number[]; noAnswer: number[] };
   clock: { now: number };
   result: PingResult;
};

const fake = (
   result: PingResult,
   opts: { claimRecovered?: () => Promise<boolean>; claimNoAnswer?: () => Promise<boolean>; sendOk?: boolean } = {}
): Fake => {
   const f = {
      sent: [] as string[],
      claims: { recovered: [] as number[], noAnswer: [] as number[] },
      clock: { now: T0 },
      result,
      now: () => f.clock.now,
      ping: () => Promise.resolve(f.result),
      send: (text: string) => {
         f.sent.push(text);
         return Promise.resolve(opts.sendOk ?? true);
      },
      claimRecovered: (alertAt: number) => {
         f.claims.recovered.push(alertAt);
         return opts.claimRecovered ? opts.claimRecovered() : Promise.resolve(true);
      },
      claimNoAnswer: (now: number) => {
         f.claims.noAnswer.push(now);
         return opts.claimNoAnswer ? opts.claimNoAnswer() : Promise.resolve(true);
      },
      sign
   };
   return f as Fake;
};

const GOOD: PingResult = { ms: 42, error: null };
const TIMEOUT: PingResult = { ms: 5003, error: 'timeout' };
const ERROR: PingResult = { ms: 310, error: 'error' };
const SLOW: PingResult = { ms: 5400, error: null };

Deno.test('healthy, no state: no post, returns ok + ms and nothing else', async () => {
   const f = fake(GOOD);
   const res = await runDbPing({}, f, newDbPingMemory());
   assertEquals(res, { ok: true, ms: 42, state: null });
   assertEquals(f.sent.length, 0);
});

Deno.test('timeout path: posts the plain-words alert and hands back a signed state', async () => {
   const f = fake(TIMEOUT);
   const res = await runDbPing({}, f, newDbPingMemory());
   assertEquals(res.ok, false);
   assertEquals(res.alerted, true);
   assertEquals(f.sent.length, 1);
   assertStringIncludes(f.sent[0], '⚠️ Database is not answering (timed out after 5.0 s) — the app may be failing. Check Supabase.');
   const state = await decodeState(res.state, T0, sign);
   assertEquals(state, { badSince: T0, lastAlertAt: T0 });
});

Deno.test('error path (supabase-js {error}) and slow path both alert', async () => {
   const e = fake(ERROR);
   await runDbPing({}, e, newDbPingMemory());
   assertStringIncludes(e.sent[0], 'failed after 0.3 s');
   const s = fake(SLOW);
   const res = await runDbPing({}, s, newDbPingMemory());
   assertEquals(res.ok, false);
   assertStringIncludes(s.sent[0], 'took 5.4 s');
});

Deno.test('prev_timeout while bad: same alert plus a line about the missed check', async () => {
   const f = fake(TIMEOUT);
   await runDbPing({ prev_timeout: true }, f, newDbPingMemory());
   assertStringIncludes(f.sent[0], 'The check before this one got no answer at all.');
});

Deno.test('rate limit: at most one alert per 30 min while bad, via the token on fresh workers', async () => {
   const f = fake(TIMEOUT);
   let res = await runDbPing({}, f, newDbPingMemory());
   // Every 3 minutes, each on a fresh worker (no memory) — only the token carries state.
   for (let m = 3; m < 30; m += 3) {
      f.clock.now = T0 + m * MIN;
      res = await runDbPing({ state: res.state }, f, newDbPingMemory());
      assertEquals(res.alerted, false);
   }
   assertEquals(f.sent.length, 1);
   f.clock.now = T0 + 30 * MIN;
   res = await runDbPing({ state: res.state }, f, newDbPingMemory());
   assertEquals(res.alerted, true);
   assertEquals(f.sent.length, 2);
   assertEquals(await decodeState(res.state, f.clock.now, sign), { badSince: T0, lastAlertAt: T0 + 30 * MIN });
});

Deno.test('rate limit also holds from memory alone on a warm worker (caller drops the token)', async () => {
   const f = fake(TIMEOUT);
   const mem: DbPingMemory = newDbPingMemory();
   await runDbPing({}, f, mem);
   f.clock.now = T0 + 3 * MIN;
   const res = await runDbPing({}, f, mem);
   assertEquals(res.alerted, false);
   assertEquals(f.sent.length, 1);
});

Deno.test('a failed Telegram send is retried on the next call (not counted as alerted)', async () => {
   const f = fake(TIMEOUT, { sendOk: false });
   const res = await runDbPing({}, f, newDbPingMemory());
   assertEquals(res.alerted, false);
   assertEquals(await decodeState(res.state, T0, sign), { badSince: T0, lastAlertAt: 0 });
   f.clock.now = T0 + 3 * MIN;
   await runDbPing({ state: res.state }, f, newDbPingMemory());
   assertEquals(f.sent.length, 2);
});

Deno.test('recovered: one ✅ message after an alerted bad stretch, then nothing', async () => {
   const f = fake(TIMEOUT);
   const bad = await runDbPing({}, f, newDbPingMemory());
   f.result = GOOD;
   f.clock.now = T0 + 12 * MIN;
   const res = await runDbPing({ state: bad.state }, f, newDbPingMemory());
   assertEquals(res, { ok: true, ms: 42, recovered: true, state: null });
   assertEquals(f.sent[1], '✅ Database answering again (42 ms). It was slow or down for about 12 min.');
   assertEquals(f.claims.recovered, [T0]);
   // Next call carries no state (the Mac drops it on ok) → silent.
   f.clock.now += 3 * MIN;
   await runDbPing({}, f, newDbPingMemory());
   assertEquals(f.sent.length, 2);
});

Deno.test('recovered is claimed once per alert: a replayed token posts nothing the second time', async () => {
   const claimed = new Set<number>();
   const f = fake(TIMEOUT);
   f.claimRecovered = (alertAt: number) => {
      const fresh = !claimed.has(alertAt);
      claimed.add(alertAt);
      return Promise.resolve(fresh);
   };
   const bad = await runDbPing({}, f, newDbPingMemory());
   f.result = GOOD;
   f.clock.now = T0 + 6 * MIN;
   await runDbPing({ state: bad.state }, f, newDbPingMemory());
   const again = await runDbPing({ state: bad.state }, f, newDbPingMemory());
   assertEquals(again.recovered, false);
   assertEquals(f.sent.length, 2);
});

Deno.test('recovered from worker memory when the caller lost the token', async () => {
   const f = fake(TIMEOUT);
   const mem = newDbPingMemory();
   await runDbPing({}, f, mem);
   f.result = GOOD;
   f.clock.now = T0 + 3 * MIN;
   const res = await runDbPing({}, f, mem);
   assertEquals(res.recovered, true);
});

Deno.test('cold start with unknown state and a healthy DB never posts', async () => {
   const f = fake(GOOD);
   for (let i = 0; i < 5; i++) await runDbPing({ state: undefined }, f, newDbPingMemory());
   assertEquals(f.sent.length, 0);
});

Deno.test('a bad stretch that never alerted ends silently', async () => {
   const f = fake(GOOD);
   const state = await encodeState({ badSince: T0 - 3 * MIN, lastAlertAt: 0 }, sign);
   const res = await runDbPing({ state }, f, newDbPingMemory());
   assertEquals(res.recovered, undefined);
   assertEquals(f.sent.length, 0);
});

Deno.test('no arbitrary text: forged / tampered / foreign tokens are ignored, extra fields never reach Telegram', async () => {
   const f = fake(GOOD);
   const real = await encodeState({ badSince: T0 - 10 * MIN, lastAlertAt: T0 - 9 * MIN }, sign);
   const [a, b, sig] = real.split('.');
   const forged = [
      `${a}.${Number(b) + 1}.${sig}`, // tampered time
      `${a}.${b}.${'0'.repeat(64)}`, // wrong signature
      `${a}.${b}.${await (async () => {
         const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('other'), { name: 'HMAC', hash: 'SHA-256' }, false, [
            'sign'
         ]);
         const s = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`db_ping:${a}.${b}`)));
         return Array.from(s, (x) => x.toString(16).padStart(2, '0')).join('');
      })()}`, // signed with another key
      'hello world',
      { badSince: 1, lastAlertAt: 2 },
      `${a}.${b}.${sig}\n<b>pwned</b>`
   ];
   for (const state of forged) {
      // deno-lint-ignore no-explicit-any
      const res = await runDbPing({ state, text: 'POST THIS', message: 'spam' } as any, f, newDbPingMemory());
      assertEquals(res, { ok: true, ms: 42, state: null });
   }
   assertEquals(f.sent.length, 0);
   // A bad DB with a forged "already alerted" token still alerts (rate limit cannot be skipped by forging).
   f.result = TIMEOUT;
   const res = await runDbPing({ state: `${a}.${Number(T0)}.${sig}` }, f, newDbPingMemory());
   assertEquals(res.alerted, true);
   for (const text of f.sent) {
      assert(!text.includes('POST THIS') && !text.includes('pwned') && !text.includes('spam'));
   }
});

Deno.test('tokens older than 7 days or from the future are ignored', async () => {
   const old = await encodeState({ badSince: T0 - 8 * 86_400_000, lastAlertAt: T0 - 8 * 86_400_000 }, sign);
   assertEquals(await decodeState(old, T0, sign), null);
   const future = await encodeState({ badSince: T0 + 10 * MIN, lastAlertAt: 0 }, sign);
   assertEquals(await decodeState(future, T0, sign), null);
});

Deno.test('prev_timeout with a healthy DB: one "did not answer" post, claimed once per 30 min', async () => {
   let lastClaim = -Infinity;
   const f = fake(GOOD);
   f.claimNoAnswer = (now: number) => {
      const ok = now - lastClaim >= ALERT_EVERY_MS;
      if (ok) lastClaim = now;
      return Promise.resolve(ok);
   };
   const res = await runDbPing({ prev_timeout: true }, f, newDbPingMemory());
   assertEquals(res.alerted, true);
   assertStringIncludes(f.sent[0], "The app's server did not answer a health check for 20 s. It answers again now (database 42 ms).");
   f.clock.now = T0 + 3 * MIN;
   const again = await runDbPing({ prev_timeout: true }, f, newDbPingMemory());
   assertEquals(again.alerted, false);
   assertEquals(f.sent.length, 1);
   // Only a real `true` counts.
   f.clock.now = T0 + 40 * MIN;
   await runDbPing({ prev_timeout: 'true' }, f, newDbPingMemory());
   assertEquals(f.sent.length, 1);
});

Deno.test('prev_timeout claim failing (DB error) posts nothing', async () => {
   const f = fake(GOOD, { claimNoAnswer: () => Promise.reject(new Error('db down')) });
   const res = await runDbPing({ prev_timeout: true }, f, newDbPingMemory());
   assertEquals(res.alerted, false);
   assertEquals(f.sent.length, 0);
});

Deno.test('live ping: a hung database read times out at 5 s', async () => {
   // A query builder whose request only ends when aborted, like supabase-js with .abortSignal().
   const hung = {
      from: () => hung,
      select: () => hung,
      limit: () => hung,
      abortSignal: (signal: AbortSignal) =>
         new Promise((resolve) => signal.addEventListener('abort', () => resolve({ data: null, error: { message: 'AbortError' } })))
   };
   const deps = liveDbPingDeps(hung, 'secret');
   const started = Date.now();
   const res = await deps.ping();
   const took = Date.now() - started;
   assertEquals(res.error, 'timeout');
   assert(took >= 4900 && took < 6500, `took ${took}`);
});

Deno.test('live ping: supabase-js {error} result is "error"; a quick answer is ok', async () => {
   const mk = (result: unknown) => {
      const b = { from: () => b, select: () => b, limit: () => b, abortSignal: () => Promise.resolve(result) };
      return b;
   };
   assertEquals((await liveDbPingDeps(mk({ data: null, error: { message: 'connection refused' } }), 's').ping()).error, 'error');
   assertEquals((await liveDbPingDeps(mk({ data: [{ key: 'x' }], error: null }), 's').ping()).error, null);
});

Deno.test('live send: posts to TEAM_TELEGRAM_CHAT_ID via the Bot API without the database', async () => {
   const saved = ['TEAM_TELEGRAM_CHAT_ID', 'TELEGRAM_API_URL', 'TELEGRAM_API_TOKEN'].map((k) => [k, Deno.env.get(k)] as const);
   try {
      Deno.env.set('TEAM_TELEGRAM_CHAT_ID', '-100');
      Deno.env.delete('TELEGRAM_API_URL');
      Deno.env.set('TELEGRAM_API_TOKEN', 'tok');
      const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
      const fetcher = ((url: string, init: RequestInit) => {
         calls.push({ url, body: JSON.parse(String(init.body)) });
         return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }) as unknown as typeof fetch;
      assertEquals(await sendTeamTelegramNoDb('hi', fetcher), true);
      assertEquals(calls[0].url, 'https://api.telegram.org/bottok/sendMessage');
      assertEquals(calls[0].body, { chat_id: '-100', text: 'hi', disable_web_page_preview: true });
      const failing = (() => Promise.resolve(new Response('{"ok":false}', { status: 400 }))) as unknown as typeof fetch;
      assertEquals(await sendTeamTelegramNoDb('hi', failing), false);
      Deno.env.delete('TEAM_TELEGRAM_CHAT_ID');
      assertEquals(await sendTeamTelegramNoDb('hi', fetcher), false);
   } finally {
      for (const [k, v] of saved) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
   }
});
