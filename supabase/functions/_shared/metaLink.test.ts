import { assertEquals } from 'jsr:@std/assert@1';

import type { OwnAppMode } from './metaInbound.ts';
import { connectedText } from './messengerStatusFollowUp.ts';
import { handleMetaInbound, type MetaLinkDeps } from './metaLink.ts';

// A dry run of the whole own-app path: a post shaped like the ones Meta sends us on standby today goes in,
// and the only things touched are Meta's read-back and our own confirm endpoint. SendPulse is not called
// (any fetch at all fails the test).

const PAGE = '1148756028310286';
const PSID = '36409497456289244';
const post = (events: unknown[], lane = 'standby') => JSON.stringify({ object: 'page', entry: [{ id: PAGE, time: 1, [lane]: events }] });
const typed = (text: string, mid = 'm_abc123def456', sender = PSID) => ({ sender: { id: sender }, recipient: { id: PAGE }, timestamp: 1765700000000, message: { mid, text } });

const sign = async (body: string, secret: string) => {
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
   return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
};

type Calls = { settings: number; readBack: string[]; confirm: Array<[string, string, string | null]>; reply: Array<[string, string]> };

const world = (opts: { mode: OwnAppMode; secret?: string; graph?: Record<string, { fromId: string; fromName: string; text: string }>; pending?: string[]; ours?: boolean }) => {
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
      linkCodeIsOurs: () => Promise.resolve(opts.ours ?? true),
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
   const body = post([typed('Verify my Moodeng account: mdng-7e22be')]);
   const { deps, calls } = world({
      mode: 'link',
      graph: { m_abc123def456: { fromId: PSID, fromName: 'Test Borrower', text: 'Verify my Moodeng account: mdng-7e22be' } },
      pending: ['MDNG-7E22BE']
   });
   const outcome = await noNetwork(() => handleMetaInbound(body, null, deps));
   assertEquals(outcome.linked, 1);
   assertEquals(outcome.signature, 'not_checked');
   assertEquals(calls.readBack, ['m_abc123def456']);
   // Confirmed with Facebook's own id and the name Meta returned, not anything from the post.
   assertEquals(calls.confirm, [['MDNG-7E22BE', PSID, 'Test Borrower']]);
   // 'link': quiet, SendPulse's flow answers them while it is the default app.
   assertEquals(calls.reply, []);
   console.log(`      dry run → ${JSON.stringify(outcome)}`);
});

Deno.test("'full' also replies from our own app, once", async () => {
   const body = post([typed('MDNG-7E22BE')]);
   const { deps, calls } = world({ mode: 'full', graph: { m_abc123def456: { fromId: PSID, fromName: 'T', text: 'MDNG-7E22BE' } }, pending: ['MDNG-7E22BE'] });
   await noNetwork(() => handleMetaInbound(body, null, deps));
   assertEquals(calls.reply, [[PSID, connectedText()]]);
   // Meta redelivers the same post: the code is used up, so nothing more is said.
   const again = await noNetwork(() => handleMetaInbound(body, null, deps));
   assertEquals(again.linked, 0);
   assertEquals(calls.reply.length, 1);
});

Deno.test('switch off (the default): nothing is read back, confirmed or sent', async () => {
   const { deps, calls } = world({ mode: 'off', pending: ['MDNG-7E22BE'] });
   const outcome = await noNetwork(() => handleMetaInbound(post([typed('MDNG-7E22BE')]), null, deps));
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
   const forged = post([typed('MDNG-7E22BE', 'm_made_up_message_id', '99999999999999999')]);
   const unknown = world({ mode: 'full', pending: ['MDNG-7E22BE'] });
   assertEquals((await noNetwork(() => handleMetaInbound(forged, null, unknown.deps))).linked, 0);
   assertEquals(unknown.calls.confirm, []);
   // A real message id borrowed from someone else's chat: Meta names the real sender, so no match.
   const borrowed = world({ mode: 'full', pending: ['MDNG-7E22BE'], graph: { m_made_up_message_id: { fromId: PSID, fromName: 'T', text: 'MDNG-7E22BE' } } });
   assertEquals((await noNetwork(() => handleMetaInbound(forged, null, borrowed.deps))).linked, 0);
   assertEquals(borrowed.calls.confirm, []);
});

Deno.test('app secret set: a bad or missing signature drops the whole post', async () => {
   const body = post([typed('MDNG-7E22BE')]);
   const graph = { m_abc123def456: { fromId: PSID, fromName: 'T', text: 'MDNG-7E22BE' } };
   const bad = world({ mode: 'link', secret: 's3cret', graph, pending: ['MDNG-7E22BE'] });
   const outcome = await noNetwork(() => handleMetaInbound(body, 'sha256=00', bad.deps));
   assertEquals([outcome.signature, outcome.linked, bad.calls.readBack.length], ['bad', 0, 0]);
   const good = world({ mode: 'link', secret: 's3cret', graph, pending: ['MDNG-7E22BE'] });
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

// ---- the link with no SendPulse flow id (switch messenger_no_sendpulse) ----
Deno.test('the new link (ref = the code alone) confirms through our app, on an open chat and on Get Started', async () => {
   const referral = post([{ sender: { id: PSID }, timestamp: 1, referral: { ref: 'MDNG-0A1B2C', source: 'SHORTLINK', type: 'OPEN_THREAD' } }], 'messaging');
   const open = world({ mode: 'full', secret: 's3cret', pending: ['MDNG-0A1B2C'] });
   const first = await noNetwork(async () => handleMetaInbound(referral, await sign(referral, 's3cret'), open.deps));
   assertEquals([first.linked, open.calls.confirm, open.calls.reply], [1, [['MDNG-0A1B2C', PSID, null]], [[PSID, connectedText()]]]);
   // Someone new to the Page: Facebook shows Get Started, and the ref rides on that tap.
   const started = post([{ sender: { id: PSID }, timestamp: 1, postback: { title: 'Get Started', payload: 'x', referral: { ref: 'MDNG-0A1B2C', source: 'SHORTLINK', type: 'OPEN_THREAD' } } }], 'messaging');
   const fresh = world({ mode: 'full', secret: 's3cret', pending: ['MDNG-0A1B2C'] });
   const second = await noNetwork(async () => handleMetaInbound(started, await sign(started, 's3cret'), fresh.deps));
   assertEquals([second.linked, fresh.calls.confirm], [1, [['MDNG-0A1B2C', PSID, null]]]);
});

Deno.test('a link made before the switch (with the flow id) still confirms after it: same code, same call', async () => {
   const old = post([{ sender: { id: PSID }, timestamp: 1, referral: { ref: '3598d58c-7ade-4b7c-9f12-7ed39350fe41__mdng_code=MDNG-0A1B2C' } }], 'messaging');
   const w = world({ mode: 'full', secret: 's3cret', pending: ['MDNG-0A1B2C'] });
   const outcome = await noNetwork(async () => handleMetaInbound(old, await sign(old, 's3cret'), w.deps));
   assertEquals([outcome.linked, w.calls.confirm], [1, [['MDNG-0A1B2C', PSID, null]]]);
});

Deno.test('the new link is never trusted unsigned or with a wrong signature, and a used code is not a second link', async () => {
   const referral = post([{ sender: { id: PSID }, timestamp: 1, referral: { ref: 'MDNG-0A1B2C' } }], 'messaging');
   const bad = world({ mode: 'full', secret: 's3cret', pending: ['MDNG-0A1B2C'] });
   const forged = await noNetwork(async () => handleMetaInbound(referral, await sign(referral, 'another-secret'), bad.deps));
   assertEquals([forged.signature, forged.linked, bad.calls.confirm.length, bad.calls.reply.length], ['bad', 0, 0, 0]);
   const used = world({ mode: 'full', secret: 's3cret', pending: [] });
   const again = await noNetwork(async () => handleMetaInbound(referral, await sign(referral, 's3cret'), used.deps));
   assertEquals([again.linked, used.calls.confirm.length, used.calls.reply.length], [0, 1, 0]);
});

Deno.test('SendPulse still answers links: the code is read and logged, never confirmed or answered here; a typed code is as before', async () => {
   const referral = { ref: '3598d58c-7ade-4b7c-9f12-7ed39350fe41__mdng_code=MDNG-0A1B2C' };
   const opened = post([{ sender: { id: PSID }, timestamp: 1, referral }], 'messaging');
   const started = post([{ sender: { id: PSID }, timestamp: 1, postback: { title: 'Get Started', payload: 'x', referral } }]);
   for (const body of [opened, started]) {
      const w = world({ mode: 'full', secret: 's3cret', pending: ['MDNG-0A1B2C'], ours: false });
      const outcome = await noNetwork(async () => handleMetaInbound(body, await sign(body, 's3cret'), w.deps));
      assertEquals([outcome.linked, w.calls.confirm, w.calls.reply], [0, [], []]);
      assertEquals([outcome.notes.length, outcome.notes[0].includes('left to SendPulse'), outcome.notes[0].includes('0A1B2C')], [1, true, false]);
   }
   const text = post([typed('MDNG-7E22BE')]);
   const w = world({ mode: 'full', secret: 's3cret', pending: ['MDNG-7E22BE'], ours: false, graph: { m_abc123def456: { fromId: PSID, fromName: 'T', text: 'MDNG-7E22BE' } } });
   assertEquals((await noNetwork(async () => handleMetaInbound(text, await sign(text, 's3cret'), w.deps))).linked, 1);
});
