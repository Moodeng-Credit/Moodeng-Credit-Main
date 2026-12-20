import { assertEquals } from 'jsr:@std/assert@1';

import { parseMetaWebhook, verifyMetaSignature } from './metaInbound.ts';
import { metaMessages } from './metaInboundRun.ts';
import { metaPostbacks } from './metaMenu.ts';
import { type MetaRead, PAGE_EVENT_FIELDS, parseMetaReads, type ReadSaveResult, runMetaReads } from './metaReads.ts';

// Everyone here is made up.
const PAGE = '1148756028310286';
const ANA = '36467993596124868';
const BEN = '24680135791357924';
const NOW = 1_797_800_000_000;
const page = (lane: 'messaging' | 'standby', events: unknown[]) => ({ object: 'page', entry: [{ id: PAGE, time: 1, [lane]: events }] });
const readEvent = (psid: string, watermark: number, timestamp = watermark + 200) => ({ sender: { id: psid }, recipient: { id: PAGE }, timestamp, read: { watermark } });

Deno.test('a read on standby (SendPulse owns the thread) is kept', () => {
   assertEquals(parseMetaReads(page('standby', [readEvent(ANA, NOW - 5000)]), NOW), [{ lane: 'standby', psid: ANA, watermark: NOW - 5000, at: NOW - 4800 }]);
});

Deno.test('a read on messaging (our app owns the thread) is kept', () => {
   assertEquals(parseMetaReads(page('messaging', [readEvent(ANA, NOW - 5000)]), NOW), [{ lane: 'messaging', psid: ANA, watermark: NOW - 5000, at: NOW - 4800 }]);
});

Deno.test('both lanes in one post: one mark per person, the newest', () => {
   const body = { object: 'page', entry: [{ id: PAGE, time: 1, messaging: [readEvent(ANA, NOW - 9000)], standby: [readEvent(ANA, NOW - 3000), readEvent(BEN, NOW - 7000)] }] };
   assertEquals(
      parseMetaReads(body, NOW).map((r) => [r.psid, r.lane, r.watermark]),
      [
         [ANA, 'standby', NOW - 3000],
         [BEN, 'standby', NOW - 7000]
      ]
   );
});

Deno.test('the mark never goes backwards inside one post: an older event after a newer one changes nothing', () => {
   const [read, ...rest] = parseMetaReads(page('standby', [readEvent(ANA, NOW - 1000), readEvent(ANA, NOW - 60_000)]), NOW);
   assertEquals(rest.length, 0);
   assertEquals(read.watermark, NOW - 1000);
});

Deno.test("the Page's own echo is not a read, with or without a read block on it", () => {
   const echo = { sender: { id: PAGE }, recipient: { id: ANA }, timestamp: NOW - 100, message: { is_echo: true, app_id: 2672948996473335, mid: 'm_echo_abc12345', text: 'Hi Ana' } };
   const echoWithRead = { sender: { id: ANA }, recipient: { id: PAGE }, timestamp: NOW - 100, message: { is_echo: true, mid: 'm_echo_abc12346' }, read: { watermark: NOW - 100 } };
   const readByThePage = readEvent(PAGE, NOW - 100);
   assertEquals(parseMetaReads(page('messaging', [echo, echoWithRead, readByThePage]), NOW), []);
   assertEquals(parseMetaReads(page('standby', [echo, echoWithRead, readByThePage]), NOW), []);
});

Deno.test('deliveries, reactions, messages, another Page and junk are not reads', () => {
   const others = [
      { sender: { id: ANA }, timestamp: NOW - 100, delivery: { watermark: NOW - 100, mids: ['m_abc12345678'] } },
      { sender: { id: ANA }, timestamp: NOW - 100, reaction: { reaction: 'love', action: 'react', mid: 'm_abc12345678' } },
      { sender: { id: ANA }, timestamp: NOW - 100, message: { mid: 'm_abc12345678', text: 'hello' } },
      { sender: { id: 'not-a-psid' }, timestamp: NOW - 100, read: { watermark: NOW - 100 } },
      { sender: { id: ANA }, timestamp: NOW - 100, read: { watermark: 'soon' } },
      { sender: { id: ANA }, timestamp: NOW - 100, read: {} },
      null,
      'read'
   ];
   assertEquals(parseMetaReads(page('standby', others), NOW), []);
   assertEquals(parseMetaReads({ object: 'page', entry: [{ id: '999999999999', standby: [readEvent(ANA, NOW - 100)] }] }, NOW), []);
   assertEquals(parseMetaReads({ object: 'instagram', entry: [{ id: PAGE, standby: [readEvent(ANA, NOW - 100)] }] }, NOW), []);
   assertEquals(parseMetaReads(null, NOW), []);
});

Deno.test('a mark from the future is cut to now; a mark in seconds is the same moment', () => {
   assertEquals(parseMetaReads(page('standby', [readEvent(ANA, NOW + 3_600_000)]), NOW)[0].watermark, NOW);
   assertEquals(parseMetaReads(page('standby', [readEvent(ANA, (NOW - 5000) / 1000, NOW)]), NOW)[0].watermark, NOW - 5000);
});

Deno.test('a read is never a message: the code, bot and menu parsers all skip it', () => {
   for (const lane of ['messaging', 'standby'] as const) {
      const body = page(lane, [readEvent(ANA, NOW - 5000)]);
      assertEquals(parseMetaWebhook(body, NOW), []);
      assertEquals(metaMessages(body, NOW), []);
      assertEquals(metaPostbacks(body, NOW), []);
   }
});

// A stand-in for public.messenger_read_seen: only contacts we know, and the mark only moves forward.
const fakeStore = (known: Record<string, number | null>) => {
   const calls: MetaRead[] = [];
   const save = (read: MetaRead): Promise<ReadSaveResult> => {
      calls.push(read);
      if (!(read.psid in known)) return Promise.resolve('unknown');
      const stored = known[read.psid];
      if (stored !== null && stored >= read.watermark) return Promise.resolve('unchanged');
      known[read.psid] = read.watermark;
      return Promise.resolve('saved');
   };
   return { known, calls, save };
};
const ok = () => Promise.resolve('ok' as const);

Deno.test('run: a signed post saves the mark for someone we know', async () => {
   const mark = Date.now() - 60_000;
   const store = fakeStore({ [ANA]: null });
   const outcome = await runMetaReads(page('standby', [readEvent(ANA, mark)]), { signature: ok, save: store.save });
   assertEquals({ reads: outcome.reads, signature: outcome.signature, saved: outcome.saved, unknown: outcome.unknown }, { reads: 1, signature: 'ok', saved: 1, unknown: 0 });
   assertEquals(store.known[ANA], mark);
});

Deno.test('run: a PSID we do not know is counted and nothing is stored for it', async () => {
   const store = fakeStore({ [ANA]: null });
   const outcome = await runMetaReads(page('standby', [readEvent(BEN, Date.now() - 60_000)]), { signature: ok, save: store.save });
   assertEquals({ saved: outcome.saved, unknown: outcome.unknown }, { saved: 0, unknown: 1 });
   assertEquals(Object.keys(store.known), [ANA]);
   assertEquals(store.known[ANA], null);
});

Deno.test('run: the mark never goes backwards across posts (a late, older event; the same event twice)', async () => {
   const newer = Date.now() - 60_000;
   const older = newer - 3_600_000;
   const store = fakeStore({ [ANA]: null });
   const deps = { signature: ok, save: store.save };
   assertEquals((await runMetaReads(page('standby', [readEvent(ANA, newer)]), deps)).saved, 1);
   const late = await runMetaReads(page('messaging', [readEvent(ANA, older)]), deps);
   assertEquals({ saved: late.saved, unchanged: late.unchanged }, { saved: 0, unchanged: 1 });
   const again = await runMetaReads(page('standby', [readEvent(ANA, newer)]), deps);
   assertEquals({ saved: again.saved, unchanged: again.unchanged }, { saved: 0, unchanged: 1 });
   assertEquals(store.known[ANA], newer);
});

Deno.test('run: no app secret, or a wrong signature: nothing is saved', async () => {
   for (const signature of ['none', 'bad'] as const) {
      const store = fakeStore({ [ANA]: null });
      const outcome = await runMetaReads(page('standby', [readEvent(ANA, Date.now() - 60_000)]), { signature: () => Promise.resolve(signature), save: store.save });
      assertEquals({ reads: outcome.reads, signature: outcome.signature, saved: outcome.saved }, { reads: 1, signature, saved: 0 });
      assertEquals(store.calls.length, 0);
      assertEquals(outcome.notes.length, 1);
   }
});

Deno.test("run: checked with Meta's real signature scheme (HMAC of the raw body with the app secret)", async () => {
   const secret = 'made-up-app-secret';
   const rawBody = JSON.stringify(page('standby', [readEvent(ANA, Date.now() - 60_000)]));
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
   const header = `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
   const signatureFor = (given: string | null) => async () => ((await verifyMetaSignature(rawBody, given, secret)) ? ('ok' as const) : ('bad' as const));

   const signed = fakeStore({ [ANA]: null });
   assertEquals((await runMetaReads(JSON.parse(rawBody), { signature: signatureFor(header), save: signed.save })).saved, 1);
   const forged = fakeStore({ [ANA]: null });
   assertEquals((await runMetaReads(JSON.parse(rawBody), { signature: signatureFor(header.replace(/.$/, (c) => (c === '0' ? '1' : '0'))), save: forged.save })).saved, 0);
   const unsigned = fakeStore({ [ANA]: null });
   assertEquals((await runMetaReads(JSON.parse(rawBody), { signature: signatureFor(null), save: unsigned.save })).saved, 0);
});

Deno.test('run: a post with no read in it asks for nothing (no signature check, no save)', async () => {
   let asked = 0;
   const store = fakeStore({ [ANA]: null });
   const body = page('standby', [{ sender: { id: ANA }, timestamp: 1, message: { mid: 'm_abc12345678', text: 'hello' } }]);
   const outcome = await runMetaReads(body, { signature: () => (asked++, ok()), save: store.save });
   assertEquals([outcome.reads, outcome.signature, asked, store.calls.length], [0, 'not_checked', 0, 0]);
});

Deno.test('run: one failing save is noted and the next read still goes on', async () => {
   const mark = Date.now() - 60_000;
   const store = fakeStore({ [BEN]: null });
   const outcome = await runMetaReads(page('standby', [readEvent(ANA, mark), readEvent(BEN, mark)]), {
      signature: ok,
      save: (read) => (read.psid === ANA ? Promise.reject(new Error('database is down')) : store.save(read))
   });
   assertEquals([outcome.saved, outcome.notes.length], [1, 1]);
});

Deno.test('subscribe list: the six our app already has, plus message_reads and message_echoes, nothing twice', () => {
   assertEquals(
      [...PAGE_EVENT_FIELDS],
      ['messages', 'messaging_handovers', 'standby', 'message_template_status_update', 'messaging_postbacks', 'messaging_referrals', 'message_reads', 'message_echoes']
   );
   assertEquals(new Set(PAGE_EVENT_FIELDS).size, PAGE_EVENT_FIELDS.length);
});
