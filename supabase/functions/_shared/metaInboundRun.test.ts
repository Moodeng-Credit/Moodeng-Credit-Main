import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { asSendPulseEvent, BACKSTOP_WAIT_MS, metaMessages, type OwnInboundDeps, type OwnInboundMode, ownInboundMode, planFor, runOwnInbound, sendPulseMayHandle, sendPulseMid, sendPulseSide } from './metaInboundRun.ts';
import { parseSendPulseEvents } from './sendpulseEvents.ts';

// Made-up ids: never a real person's.
const PAGE = '1148756028310286';
const PSID = '22222222222222222';
const MID = 'm_fakeMessageId0001';

const post = (message: Record<string, unknown>, lane: 'standby' | 'messaging' = 'standby', sender = PSID) => ({
   object: 'page',
   entry: [{ id: PAGE, [lane]: [{ sender: { id: sender }, recipient: { id: PAGE }, timestamp: 1765700000000, message }] }]
});

Deno.test('switch: only the known words turn it on', () => {
   for (const v of ['shadow', 'test', 'backstop', 'on', '"test"', ' ON ']) assert(ownInboundMode(v) !== 'off');
   for (const v of [null, '', 'true', 'link', 'full', 'yes']) assertEquals(ownInboundMode(v), 'off');
});

Deno.test('plan: shadow records, test handles test accounts only, backstop waits, on handles', () => {
   assertEquals(planFor('off', true), null);
   assertEquals(planFor('shadow', true), 'record');
   assertEquals(planFor('test', false), 'record');
   assertEquals(planFor('test', true), 'handle_now');
   assertEquals(planFor('backstop', false), 'handle_if_unclaimed_later');
   assertEquals(planFor('on', false), 'handle_now');
});

Deno.test('messages: people only, with a message id; echoes, the Page, other pages and reads are dropped', () => {
   assertEquals(metaMessages(post({ mid: MID, text: 'hello' })).length, 1);
   assertEquals(metaMessages(post({ mid: MID, text: 'hello', is_echo: true })).length, 0);
   assertEquals(metaMessages(post({ mid: MID, text: 'hello' }, 'standby', PAGE)).length, 0);
   assertEquals(metaMessages(post({ text: 'no id' })).length, 0);
   assertEquals(metaMessages({ object: 'page', entry: [{ id: '999999999999', standby: [{ sender: { id: PSID }, message: { mid: MID, text: 'x' } }] }] }).length, 0);
   assertEquals(metaMessages({ object: 'page', entry: [{ id: PAGE, standby: [{ sender: { id: PSID }, read: { watermark: 1 } }] }] }).length, 0);
   assertEquals(metaMessages({ object: 'instagram', entry: [] }).length, 0);
});

Deno.test("one shape: Meta's message parses exactly like SendPulse's forward of it", () => {
   const [m] = metaMessages(post({ mid: MID, text: 'When do I pay back?' }));
   const [ev] = parseSendPulseEvents(asSendPulseEvent(m, 'contact-abc', 'Test Person'));
   assertEquals(ev.channel, 'messenger');
   assertEquals(ev.fromPerson, true);
   assertEquals(ev.contactId, 'contact-abc');
   assertEquals(ev.contactName, 'Test Person');
   assertEquals(ev.pageId, PAGE);
   assertEquals(ev.text, 'When do I pay back?');
   assertEquals(ev.hasAttachment, false);
   assertEquals(ev.isPostback, false);
   // The stored payload carries the message id and the sender, as SendPulse's does.
   assertEquals(sendPulseMid(ev.payload), MID);
   assertEquals(ev.mid, MID);
});

Deno.test('message id survives a long message whose kept payload is cut short', () => {
   const [m] = metaMessages(post({ mid: MID, text: 'x'.repeat(6000) }));
   const [ev] = parseSendPulseEvents(asSendPulseEvent(m, 'contact-abc', null));
   assert(ev.payload && 'truncated' in ev.payload);
   assertEquals(sendPulseMid(ev.payload), null);
   assertEquals(ev.mid, MID);
});

Deno.test('SendPulse side: off handles, shadow never skips, test yields test accounts, backstop and on claim', () => {
   assertEquals(sendPulseSide('off', MID, true), 'handle');
   assertEquals(sendPulseSide('on', null, false), 'handle');
   assertEquals(sendPulseSide('shadow', MID, true), 'record_and_handle');
   assertEquals(sendPulseSide('test', MID, false), 'record_and_handle');
   assertEquals(sendPulseSide('test', MID, true), 'yield');
   assertEquals(sendPulseSide('backstop', MID, true), 'claim_then_handle');
   assertEquals(sendPulseSide('on', MID, false), 'claim_then_handle');
});

Deno.test('SendPulse side, against the table: what it may handle', async () => {
   const fake = (answer: boolean | null, fail = false) => {
      const calls: Record<string, unknown>[] = [];
      return { calls, svc: { rpc: (_n: string, args: Record<string, unknown>) => (calls.push(args), Promise.resolve(fail ? { data: null, error: { message: 'down' } } : { data: answer, error: null })) } };
   };
   const no = () => Promise.resolve(false);
   const yes = () => Promise.resolve(true);
   const off = fake(true);
   assertEquals(await sendPulseMayHandle(off.svc, 'off', MID, yes), true);
   assertEquals(off.calls.length, 0);
   // shadow: already taken or not, it handles
   assertEquals(await sendPulseMayHandle(fake(false).svc, 'shadow', MID, no), true);
   // test: a test account's message is left to our route and not claimed
   const t = fake(false);
   assertEquals(await sendPulseMayHandle(t.svc, 'test', MID, yes), false);
   assertEquals(t.calls[0].p_claim, false);
   assertEquals(await sendPulseMayHandle(fake(false).svc, 'test', MID, no), true);
   // backstop / on: only the one that takes it
   assertEquals(await sendPulseMayHandle(fake(true).svc, 'on', MID, no), true);
   assertEquals(await sendPulseMayHandle(fake(false).svc, 'backstop', MID, no), false);
   // the table failing never stops SendPulse's route
   assertEquals(await sendPulseMayHandle(fake(null, true).svc, 'on', MID, no), true);
   // no message id: SendPulse only
   assertEquals(await sendPulseMayHandle(fake(false).svc, 'on', null, no), true);
});

Deno.test('one shape: photos, files, the like sticker, quick replies and typed codes', () => {
   const photo = parseSendPulseEvents(asSendPulseEvent(metaMessages(post({ mid: MID, attachments: [{ type: 'image', payload: { url: 'https://scontent.example/p.jpg' } }] }))[0], PSID, null))[0];
   assertEquals(photo.imageUrls, ['https://scontent.example/p.jpg']);
   assertEquals(photo.hasAttachment, true);
   const file = parseSendPulseEvents(asSendPulseEvent(metaMessages(post({ mid: MID, attachments: [{ type: 'file', payload: { url: 'https://cdn.example/s.pdf' } }] }))[0], PSID, null))[0];
   assertEquals(file.fileUrls, ['https://cdn.example/s.pdf']);
   const like = parseSendPulseEvents(asSendPulseEvent(metaMessages(post({ mid: MID, attachments: [{ type: 'image', payload: { url: 'https://x.example/l.png', sticker_id: 369239263222822 } }] }))[0], PSID, null))[0];
   assertEquals(like.text, '👍');
   assertEquals(like.hasAttachment, false);
   const quick = parseSendPulseEvents(asSendPulseEvent(metaMessages(post({ mid: MID, text: '2', quick_reply: { payload: 'x' } }))[0], PSID, null))[0];
   assertEquals(quick.text, '2');
   assertEquals(quick.isButtonTap, true);
   assertEquals(quick.isPostback, false);
   const code = parseSendPulseEvents(asSendPulseEvent(metaMessages(post({ mid: MID, text: 'MDNG-ABC123' }))[0], PSID, null))[0];
   assertEquals(code.typedCodes, ['MDNG-ABC123']);
});

Deno.test('message id of a SendPulse event: message.mid, else channel_data.message_id, else none', () => {
   assertEquals(sendPulseMid({ info: { message: { channel_data: { message: { mid: MID } } } } }), MID);
   assertEquals(sendPulseMid({ info: { message: { channel_data: { message_id: MID } } } }), MID);
   assertEquals(sendPulseMid({ info: { message: {} } }), null);
   assertEquals(sendPulseMid(null), null);
   assertEquals(sendPulseMid({ truncated: '...' }), null);
});

// A fake of the claim table: one owner per message id.
const world = (mode: OwnInboundMode, opts: { isTest?: boolean; signature?: 'ok' | 'bad' | 'none'; readBackFrom?: string | null; sendpulseClaimsDuringWait?: boolean } = {}) => {
   const owner = new Map<string, string>();
   const handled: unknown[] = [];
   const calls = { readBack: 0, waits: [] as number[], seen: [] as boolean[] };
   const deps: OwnInboundDeps = {
      mode: () => Promise.resolve(mode),
      route: (psid) => Promise.resolve({ contactId: 'contact-abc', userId: 'user-1', isTest: opts.isTest ?? false, psid } as never),
      seen: (mid, _psid, claim) => {
         calls.seen.push(claim);
         if (!claim || owner.has(mid)) return Promise.resolve(false);
         owner.set(mid, 'meta');
         return Promise.resolve(true);
      },
      signature: () => Promise.resolve(opts.signature ?? 'none'),
      readMessage: () => {
         calls.readBack++;
         const from = opts.readBackFrom === undefined ? PSID : opts.readBackFrom;
         return Promise.resolve(from ? { fromId: from, fromName: 'Test Person', text: 'hello' } : null);
      },
      handle: (raw) => {
         handled.push(raw);
         return Promise.resolve();
      },
      wait: (ms) => {
         calls.waits.push(ms);
         if (opts.sendpulseClaimsDuringWait) owner.set(MID, 'sendpulse');
         return Promise.resolve();
      }
   };
   return { deps, owner, handled, calls };
};

Deno.test('off: nothing is looked up, recorded or handled', async () => {
   const w = world('off');
   const out = await runOwnInbound(post({ mid: MID, text: 'hello' }), w.deps);
   assertEquals([out.messages, out.recorded, out.handled, w.calls.seen.length, w.handled.length], [0, 0, 0, 0, 0]);
});

Deno.test('shadow: recorded, never claimed, never handled, no call to Meta', async () => {
   const w = world('shadow', { isTest: true });
   const out = await runOwnInbound(post({ mid: MID, text: 'hello' }), w.deps);
   assertEquals([out.recorded, out.handled, w.calls.readBack], [1, 0, 0]);
   assertEquals(w.calls.seen, [false]);
   assertEquals(w.owner.size, 0);
});

Deno.test('test: a test account is handled once; everyone else is only recorded', async () => {
   const mine = world('test', { isTest: true });
   const out = await runOwnInbound(post({ mid: MID, text: 'hello' }), mine.deps);
   assertEquals([out.handled, mine.handled.length, mine.owner.get(MID)], [1, 1, 'meta']);
   // Meta delivering the same post again changes nothing.
   const again = await runOwnInbound(post({ mid: MID, text: 'hello' }), mine.deps);
   assertEquals([again.handled, mine.handled.length], [0, 1]);
   const theirs = world('test', { isTest: false });
   const other = await runOwnInbound(post({ mid: MID, text: 'hello' }), theirs.deps);
   assertEquals([other.recorded, other.handled, theirs.handled.length], [1, 0, 0]);
});

Deno.test('a message SendPulse already took is not handled again', async () => {
   const w = world('on');
   w.owner.set(MID, 'sendpulse');
   const out = await runOwnInbound(post({ mid: MID, text: 'hello' }), w.deps);
   assertEquals([out.handled, w.handled.length], [0, 0]);
});

Deno.test('trust: without a signature the message must be confirmed by Meta as from that person', async () => {
   const forged = world('on', { readBackFrom: '33333333333333333' });
   assertEquals((await runOwnInbound(post({ mid: MID, text: 'hello' }), forged.deps)).handled, 0);
   assertEquals(forged.owner.size, 0);
   const unknown = world('on', { readBackFrom: null });
   assertEquals((await runOwnInbound(post({ mid: MID, text: 'hello' }), unknown.deps)).handled, 0);
   const real = world('on');
   assertEquals((await runOwnInbound(post({ mid: MID, text: 'hello' }), real.deps)).handled, 1);
   assertEquals(real.calls.readBack, 1);
   // Same id and sender, but the text is not what Meta holds: not theirs.
   const altered = world('on');
   assertEquals((await runOwnInbound(post({ mid: MID, text: 'MDNG-ABC123' }), altered.deps)).handled, 0);
});

Deno.test('trust: a signed post needs no read-back; a badly signed one is refused outright', async () => {
   const signed = world('on', { signature: 'ok', readBackFrom: null });
   assertEquals((await runOwnInbound(post({ mid: MID, text: 'hello' }), signed.deps)).handled, 1);
   assertEquals(signed.calls.readBack, 0);
   const bad = world('on', { signature: 'bad' });
   const out = await runOwnInbound(post({ mid: MID, text: 'hello' }), bad.deps);
   assertEquals([out.handled, bad.calls.readBack, bad.owner.size], [0, 0, 0]);
});

Deno.test('backstop: waits, then handles only what SendPulse did not deliver', async () => {
   const capped = world('backstop');
   const out = await runOwnInbound(post({ mid: MID, text: 'hello' }), capped.deps);
   assertEquals([out.handled, capped.calls.waits], [1, [BACKSTOP_WAIT_MS]]);
   const working = world('backstop', { sendpulseClaimsDuringWait: true });
   const none = await runOwnInbound(post({ mid: MID, text: 'hello' }), working.deps);
   assertEquals([none.handled, working.handled.length, working.owner.get(MID)], [0, 0, 'sendpulse']);
});

Deno.test('one failing message does not stop the next', async () => {
   const w = world('on', { signature: 'ok' });
   let first = true;
   w.deps.handle = () => {
      if (first) {
         first = false;
         return Promise.reject(new Error('boom'));
      }
      return Promise.resolve();
   };
   const body = { object: 'page', entry: [{ id: PAGE, standby: [{ sender: { id: PSID }, timestamp: 1, message: { mid: MID, text: 'a' } }, { sender: { id: PSID }, timestamp: 2, message: { mid: 'm_fakeMessageId0002', text: 'b' } }] }] };
   const out = await runOwnInbound(body, w.deps);
   assertEquals(out.handled, 1);
   assert(out.notes.some((n) => n.includes('failed (boom)')));
});
