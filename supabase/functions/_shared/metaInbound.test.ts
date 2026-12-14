import { assertEquals } from 'jsr:@std/assert@1';

import {
   confirmedTypedCodes,
   isMetaPsid,
   ownAppMode,
   parseMetaWebhook,
   pickStoredMessengerId,
   shouldAdoptSendPulseId,
   verifyMetaSignature
} from './metaInbound.ts';

const PAGE = '1148756028310286';
const PSID = '36467993596124868';
const SP_ID = '6ad3f1c2-0b7e-4f7a-9c55-2f1d8a4e9b10';
const page = (lane: 'messaging' | 'standby', events: unknown[]) => ({ object: 'page', entry: [{ id: PAGE, time: 1, [lane]: events }] });

Deno.test('isMetaPsid: all digits only; a SendPulse contact id never is', () => {
   assertEquals(isMetaPsid(PSID), true);
   assertEquals(isMetaPsid(SP_ID), false);
   assertEquals(isMetaPsid('6ad10bbcbd345e7b0f09c494'), false);
   assertEquals(isMetaPsid('1234'), false);
   assertEquals(isMetaPsid(null), false);
   assertEquals(isMetaPsid(36467993596124868), false);
});

Deno.test('ownAppMode: off unless exactly link or full (plain or JSON-quoted)', () => {
   assertEquals(ownAppMode(null), 'off');
   assertEquals(ownAppMode('true'), 'off');
   assertEquals(ownAppMode('on'), 'off');
   assertEquals(ownAppMode('link'), 'link');
   assertEquals(ownAppMode('"full"'), 'full');
   assertEquals(ownAppMode(' LINK '), 'link');
});

Deno.test('id on file: the SendPulse contact id when SendPulse knows them, else the PSID', () => {
   assertEquals(pickStoredMessengerId(SP_ID, PSID), SP_ID);
   assertEquals(pickStoredMessengerId(null, PSID), PSID);
   assertEquals(pickStoredMessengerId('  ', PSID), PSID);
   // A "contact id" that is itself a PSID is not a SendPulse id.
   assertEquals(pickStoredMessengerId('22222222222222222', PSID), PSID);
});

Deno.test('adopting the SendPulse id: only over nothing or a PSID, never over another SendPulse id', () => {
   assertEquals(shouldAdoptSendPulseId(PSID, SP_ID), true);
   assertEquals(shouldAdoptSendPulseId(null, SP_ID), true);
   assertEquals(shouldAdoptSendPulseId('another-sendpulse-id', SP_ID), false);
   assertEquals(shouldAdoptSendPulseId(PSID, '22222222222222222'), false);
   assertEquals(shouldAdoptSendPulseId(PSID, null), false);
});

Deno.test('typed code on standby (what reaches our app today)', () => {
   const [ev, ...rest] = parseMetaWebhook(
      page('standby', [
         {
            sender: { id: PSID },
            recipient: { id: PAGE },
            timestamp: 1765700000000,
            message: { mid: 'm_abc123def456', text: 'my code is mdng 3d66ad' }
         }
      ])
   );
   assertEquals(rest.length, 0);
   assertEquals(
      { lane: ev.lane, kind: ev.kind, psid: ev.psid, mid: ev.mid, codes: ev.codes },
      { lane: 'standby', kind: 'message', psid: PSID, mid: 'm_abc123def456', codes: ['MDNG-3D66AD'] }
   );
});

Deno.test('link codes: Get Started postback and a referral on an existing chat', () => {
   const ref = '3598d58c-7ade-4b7c-9f12-7ed39350fe41__mdng_code=MDNG-0A1B2C';
   const events = parseMetaWebhook(
      page('messaging', [
         {
            sender: { id: PSID },
            timestamp: 1,
            postback: { title: 'Get Started', payload: 'x', referral: { ref, source: 'SHORTLINK', type: 'OPEN_THREAD' } }
         },
         { sender: { id: PSID }, timestamp: 2, referral: { ref, source: 'SHORTLINK', type: 'OPEN_THREAD' } }
      ])
   );
   assertEquals(
      events.map((e) => [e.kind, e.mid, e.codes[0]]),
      [
         ['postback', null, 'MDNG-0A1B2C'],
         ['referral', null, 'MDNG-0A1B2C']
      ]
   );
});

Deno.test('dropped: echoes, the Page itself, other pages, reads, attachments without text', () => {
   assertEquals(
      parseMetaWebhook(
         page('standby', [
            { sender: { id: PAGE }, message: { mid: 'm1', text: 'MDNG-3D66AD', is_echo: true, app_id: 1 } },
            { sender: { id: PAGE }, message: { mid: 'm2', text: 'MDNG-3D66AD' } },
            { sender: { id: PSID }, read: { watermark: 1 } },
            { sender: { id: PSID }, message: { mid: 'm3', attachments: [{ type: 'image', payload: { url: 'https://x' } }] } },
            { sender: { id: 'not-a-psid' }, message: { mid: 'm4', text: 'MDNG-3D66AD' } }
         ])
      ),
      []
   );
   assertEquals(
      parseMetaWebhook({
         object: 'page',
         entry: [{ id: '999', standby: [{ sender: { id: PSID }, message: { mid: 'm', text: 'MDNG-3D66AD' } }] }]
      }),
      []
   );
   assertEquals(parseMetaWebhook({ object: 'instagram', entry: [] }), []);
   assertEquals(parseMetaWebhook(null), []);
});

Deno.test('a wildcard or near-miss never becomes a code', () => {
   const texts = ['MDNG-%', 'MDNG-______', 'mdng', 'MDNG-3D66ADX', 'MDNG-ZZZZZZ'];
   for (const text of texts) {
      const events = parseMetaWebhook(page('standby', [{ sender: { id: PSID }, message: { mid: 'm_abc123def456', text } }]));
      assertEquals(
         events.flatMap((e) => e.codes),
         [],
         text
      );
   }
});

Deno.test('read-back: only codes Meta confirms that person sent', () => {
   const [ev] = parseMetaWebhook(page('standby', [{ sender: { id: PSID }, message: { mid: 'm_abc123def456', text: 'MDNG-3D66AD' } }]));
   assertEquals(confirmedTypedCodes(ev, { fromId: PSID, fromName: 'A Person', text: 'MDNG-3D66AD' }), ['MDNG-3D66AD']);
   // Forged post: Meta says someone else sent that message, or it says something else, or doesn't know it.
   assertEquals(confirmedTypedCodes(ev, { fromId: '22222222222222222', fromName: null, text: 'MDNG-3D66AD' }), []);
   assertEquals(confirmedTypedCodes(ev, { fromId: PSID, fromName: null, text: 'hello' }), []);
   assertEquals(confirmedTypedCodes(ev, null), []);
   // The code Meta holds wins over the one in the post.
   assertEquals(confirmedTypedCodes(ev, { fromId: PSID, fromName: null, text: 'MDNG-AAAAAA' }), ['MDNG-AAAAAA']);
});

Deno.test('signature: HMAC-SHA256 of the raw body with the app secret', async () => {
   const body = '{"object":"page","entry":[]}';
   // echo -n '{"object":"page","entry":[]}' | openssl dgst -sha256 -hmac test-secret
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret'), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign'
   ]);
   const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
   assertEquals(await verifyMetaSignature(body, `sha256=${mac}`, 'test-secret'), true);
   assertEquals(await verifyMetaSignature(body, `SHA256=${mac.toUpperCase()}`, 'test-secret'), true);
   assertEquals(await verifyMetaSignature(body + ' ', `sha256=${mac}`, 'test-secret'), false);
   assertEquals(await verifyMetaSignature(body, `sha256=${mac}`, 'other-secret'), false);
   assertEquals(await verifyMetaSignature(body, null, 'test-secret'), false);
   assertEquals(await verifyMetaSignature(body, `sha256=${mac}`, ''), false);
   assertEquals(await verifyMetaSignature(body, `sha1=${mac}`, 'test-secret'), false);
});
