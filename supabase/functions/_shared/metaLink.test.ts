import { assertEquals } from 'jsr:@std/assert@1';

import type { OwnAppMode } from './metaInbound.ts';
import { handleMetaInbound, type MetaLinkDeps, OWN_APP_CONNECTED_TEXT } from './metaLink.ts';

// A dry run of the whole own-app path: a post shaped like the ones Meta sends us on standby today goes in,
// and the only things touched are Meta's read-back and our own confirm endpoint. SendPulse is not called
// (any fetch at all fails the test).

const PAGE = '1148756028310286';
const PSID = '36467993596124868';
const post = (events: unknown[], lane = 'standby') => JSON.stringify({ object: 'page', entry: [{ id: PAGE, time: 1, [lane]: events }] });
const typed = (text: string, mid = 'm_abc123def456', sender = PSID) => ({
   sender: { id: sender },
   recipient: { id: PAGE },
   timestamp: 1765700000000,
   message: { mid, text }
});

const sign = async (body: string, secret: string) => {
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
   return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
};

type Calls = { settings: number; readBack: string[]; confirm: Array<[string, string, string | null]>; reply: Array<[string, string]> };

const world = (opts: {
   mode: OwnAppMode;
   secret?: string;
   graph?: Record<string, { fromId: string; fromName: string; text: string }>;
   pending?: string[];
}) => {
   const calls: Calls = { settings: 0, readBack: [], confirm: [], reply: [] };
   const pending = new Set(opts.pending ?? []);
   const deps: MetaLinkDeps = {
      mode: () => {
         calls.settings++;
         return Promise.resolve(opts.mode);
      },
      appSecret: () => Promise.resolve(opts.secret ?? ''),
      readMessage: (mid) => {
         calls.readBack.push(mid);
         return Promise.resolve(opts.graph?.[mid] ?? null);
      },
      // Stands in for sendpulse-messenger-verify: a pending code is used up once.
      confirm: (code, psid, name) => {
         calls.confirm.push([code, psid, name]);
         if (pending.delete(code)) return Promise.resolve({ ok: true });
         return Promise.resolve({ ok: false, error: 'no_match' });
      },
      reply: (psid, text) => {
         calls.reply.push([psid, text]);
         return Promise.resolve();
      }
   };
   return { deps, calls };
};

const noNetwork = async <T>(run: () => Promise<T>): Promise<T> => {
   const real = globalThis.fetch;
   globalThis.fetch = ((input: unknown) => {
      throw new Error(`unexpected network call: ${String(input)}`);
   }) as typeof fetch;
   try {
      return await run();
   } finally {
      globalThis.fetch = real;
   }
};

Deno.test('dry run: a typed code on standby links through our app, SendPulse not involved', async () => {
   const body = post([typed('Verify my Moodeng account: mdng-3d66ad')]);
   const { deps, calls } = world({
      mode: 'link',
      graph: { m_abc123def456: { fromId: PSID, fromName: 'Test Borrower', text: 'Verify my Moodeng account: mdng-3d66ad' } },
      pending: ['MDNG-3D66AD']
   });
   const outcome = await noNetwork(() => handleMetaInbound(body, null, deps));
   assertEquals(outcome.linked, 1);
   assertEquals(outcome.signature, 'not_checked');
   assertEquals(calls.readBack, ['m_abc123def456']);
   // Confirmed with Facebook's own id and the name Meta returned, not anything from the post.
   assertEquals(calls.confirm, [['MDNG-3D66AD', PSID, 'Test Borrower']]);
   // 'link': quiet, SendPulse's flow answers them while it is the default app.
   assertEquals(calls.reply, []);
   console.log(`      dry run → ${JSON.stringify(outcome)}`);
});

Deno.test("'full' also replies from our own app, once", async () => {
   const body = post([typed('MDNG-3D66AD')]);
   const { deps, calls } = world({
      mode: 'full',
      graph: { m_abc123def456: { fromId: PSID, fromName: 'T', text: 'MDNG-3D66AD' } },
      pending: ['MDNG-3D66AD']
   });
   await noNetwork(() => handleMetaInbound(body, null, deps));
   assertEquals(calls.reply, [[PSID, OWN_APP_CONNECTED_TEXT]]);
   // Meta redelivers the same post: the code is used up, so nothing more is said.
   const again = await noNetwork(() => handleMetaInbound(body, null, deps));
   assertEquals(again.linked, 0);
   assertEquals(calls.reply.length, 1);
});

Deno.test('switch off (the default): nothing is read back, confirmed or sent', async () => {
   const { deps, calls } = world({ mode: 'off', pending: ['MDNG-3D66AD'] });
   const outcome = await noNetwork(() => handleMetaInbound(post([typed('MDNG-3D66AD')]), null, deps));
   assertEquals(outcome, { mode: 'off', signature: 'not_checked', events: 0, linked: 0, notes: [] });
   assertEquals([calls.readBack, calls.confirm, calls.reply], [[], [], []]);
});

Deno.test('ordinary chat never even looks the switch up', async () => {
   const { deps, calls } = world({ mode: 'full' });
   await noNetwork(() => handleMetaInbound(post([typed('hello po, when is my due date?')]), null, deps));
   await noNetwork(() => handleMetaInbound('not json', null, deps));
   assertEquals(calls.settings, 0);
});

Deno.test('a forged post is not acted on: Meta does not confirm the message', async () => {
   // Someone posts to our public webhook URL claiming a made-up Facebook id typed their code.
   const forged = post([typed('MDNG-3D66AD', 'm_made_up_message_id', '99999999999999999')]);
   const unknown = world({ mode: 'full', pending: ['MDNG-3D66AD'] });
   assertEquals((await noNetwork(() => handleMetaInbound(forged, null, unknown.deps))).linked, 0);
   assertEquals(unknown.calls.confirm, []);
   // A real message id borrowed from someone else's chat: Meta names the real sender, so no match.
   const borrowed = world({
      mode: 'full',
      pending: ['MDNG-3D66AD'],
      graph: { m_made_up_message_id: { fromId: PSID, fromName: 'T', text: 'MDNG-3D66AD' } }
   });
   assertEquals((await noNetwork(() => handleMetaInbound(forged, null, borrowed.deps))).linked, 0);
   assertEquals(borrowed.calls.confirm, []);
});

Deno.test('app secret set: a bad or missing signature drops the whole post', async () => {
   const body = post([typed('MDNG-3D66AD')]);
   const graph = { m_abc123def456: { fromId: PSID, fromName: 'T', text: 'MDNG-3D66AD' } };
   const bad = world({ mode: 'link', secret: 's3cret', graph, pending: ['MDNG-3D66AD'] });
   const outcome = await noNetwork(() => handleMetaInbound(body, 'sha256=00', bad.deps));
   assertEquals([outcome.signature, outcome.linked, bad.calls.readBack.length], ['bad', 0, 0]);
   const good = world({ mode: 'link', secret: 's3cret', graph, pending: ['MDNG-3D66AD'] });
   const ok = await noNetwork(async () => handleMetaInbound(body, await sign(body, 's3cret'), good.deps));
   assertEquals([ok.signature, ok.linked], ['ok', 1]);
});

Deno.test('a code that came by link needs the signature (there is no message to read back)', async () => {
   const ref = '3598d58c-7ade-4b7c-9f12-7ed39350fe41__mdng_code=MDNG-0A1B2C';
   const body = post([{ sender: { id: PSID }, timestamp: 1, referral: { ref, source: 'SHORTLINK', type: 'OPEN_THREAD' } }], 'messaging');
   const unsigned = world({ mode: 'link', pending: ['MDNG-0A1B2C'] });
   assertEquals((await noNetwork(() => handleMetaInbound(body, null, unsigned.deps))).linked, 0);
   assertEquals(unsigned.calls.confirm, []);
   const signed = world({ mode: 'link', secret: 's3cret', pending: ['MDNG-0A1B2C'] });
   const outcome = await noNetwork(async () => handleMetaInbound(body, await sign(body, 's3cret'), signed.deps));
   assertEquals(outcome.linked, 1);
   assertEquals(signed.calls.confirm, [['MDNG-0A1B2C', PSID, null]]);
});
