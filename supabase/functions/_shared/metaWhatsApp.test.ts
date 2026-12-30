import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   isWaStop,
   parseWaWebhook,
   phoneFromContactId,
   WA_EXPIRED_TEXT,
   WA_NO_MATCH_TEXT,
   WA_SET_TEXT,
   waChatsFromRows,
   waCovers,
   waDigits,
   waDirectMode,
   waError,
   waPersonFromRows,
   waReplyForVerify,
   waSimpleTemplate,
   waStatusRank,
   waTemplateBody,
   waTemplateLine,
   waTemplatesFromGraph,
   waTestPhones,
   waTextBody,
   waThreadFromRows
} from './metaWhatsApp.ts';

// Made-up numbers and names throughout.
const PHONE = '639170000001';

Deno.test('the switch: anything unknown is off', () => {
   assertEquals(waDirectMode('on'), 'on');
   assertEquals(waDirectMode('"test"'), 'test');
   assertEquals(waDirectMode(' Shadow '), 'shadow');
   assertEquals(waDirectMode('yes'), 'off');
   assertEquals(waDirectMode(null), 'off');
});

Deno.test('numbers and our own contact ids', () => {
   assertEquals(waDigits('+63 917 000 0001'), PHONE);
   assertEquals(waDigits('123'), null);
   assertEquals(phoneFromContactId(`wa:${PHONE}`), PHONE);
   assertEquals(phoneFromContactId('6ad10bbcbd345e7b0f09c494'), null);
   assertEquals(phoneFromContactId('wa:12'), null);
   assertEquals(waTestPhones(`+${PHONE}, 66 950000002\n12`), [PHONE, '66950000002']);
});

Deno.test('a person: the number comes from our own id first, then from the accounts', () => {
   const ours = waPersonFromRows({ contactId: `wa:${PHONE}` }, []);
   assertEquals([ours.phone, ours.contactId, ours.ours, ours.accounts], [PHONE, `wa:${PHONE}`, true, 0]);

   const known = waPersonFromRows({ contactId: 'abc123' }, [
      { is_test: false, whatsapp_number: '639170000009', whatsapp_contact_id: 'abc123', whatsapp_verified_at: '2026-01-01' },
      { is_test: true, whatsapp_number: PHONE, whatsapp_contact_id: 'abc123', whatsapp_verified_at: '2026-06-01' }
   ]);
   assertEquals([known.phone, known.contactId, known.ours, known.allTest], [PHONE, 'abc123', false, false]);

   const byPhone = waPersonFromRows({ phone: PHONE }, [{ is_test: true, whatsapp_number: PHONE, whatsapp_contact_id: 'abc123' }]);
   assertEquals([byPhone.contactId, byPhone.allTest], ['abc123', true]);

   const stranger = waPersonFromRows({ phone: PHONE }, []);
   assertEquals([stranger.contactId, stranger.accounts, stranger.allTest], [`wa:${PHONE}`, 0, false]);
});

Deno.test('who the switch covers', () => {
   const real = waPersonFromRows({ contactId: 'abc' }, [{ is_test: false, whatsapp_number: PHONE }]);
   const test = waPersonFromRows({ contactId: 'abc' }, [{ is_test: true, whatsapp_number: PHONE }]);
   const ours = waPersonFromRows({ contactId: `wa:${PHONE}` }, []);
   assertEquals(waCovers('off', real), false);
   assertEquals(waCovers('shadow', test), false);
   assertEquals(waCovers('test', real), false);
   assertEquals(waCovers('test', test), true);
   assertEquals(waCovers('test', real, [PHONE]), true);
   assertEquals(waCovers('on', real), true);
   // SendPulse never knew somebody with one of our own ids: Meta is the only way to reach them.
   assertEquals(waCovers('off', ours), true);
});

Deno.test('what goes to Meta: a button index becomes a string, the rest is as the callers built it', () => {
   const body = waTemplateBody(PHONE, {
      name: 'moodeng_due_today',
      language: { code: 'en' },
      components: [
         { type: 'body', parameters: [{ type: 'text', text: 'Ana' }] },
         { type: 'button', sub_type: 'url', index: 0, parameters: [{ type: 'text', text: 'x1' }] }
      ]
   });
   assertEquals(body.to, PHONE);
   assertEquals(body.template.components?.[1].index, '0');
   assertEquals('index' in (body.template.components?.[0] ?? {}), false);
   assertEquals(waTemplateBody(PHONE, { name: 'a', language: { code: 'en' } }).template, { name: 'a', language: { code: 'en' } });
   assertEquals(waTextBody(PHONE, 'x'.repeat(5000)).text.body.length, 4096);
   assertEquals(waSimpleTemplate({ name: 'a', language: 'en', params: [] }), { name: 'a', language: { code: 'en' } });
   assertEquals(
      waTemplateLine(waSimpleTemplate({ name: 'a', language: 'en', params: ['Ana', '20 USDC'] })),
      '📋 Template: a · Ana | 20 USDC'
   );
});

Deno.test("Meta's refusal: the 24-hour rule gets its own name", () => {
   assertEquals(waError(400, { error: { code: 131047, message: 'Re-engagement message' } }).reason, 'outside_window');
   assertEquals(waError(400, { error: { code: 100, message: 'Invalid parameter' } }), {
      reason: 'send_failed',
      detail: '100/-: Invalid parameter'
   });
   assertEquals(waError(500, null).detail, 'HTTP 500');
});

Deno.test('a webhook post: messages, echoes from the business phone, delivery reports', () => {
   const now = Date.parse('2026-12-30T10:00:00Z');
   const parsed = parseWaWebhook(
      {
         object: 'whatsapp_business_account',
         entry: [
            {
               changes: [
                  {
                     field: 'messages',
                     value: {
                        contacts: [{ wa_id: PHONE, profile: { name: 'Ana Test' } }],
                        messages: [
                           {
                              from: PHONE,
                              id: 'wamid.A',
                              timestamp: '1798624800',
                              type: 'text',
                              text: { body: 'Verify my Moodeng account: MDNG-12AB34' }
                           },
                           { from: PHONE, id: 'wamid.B', type: 'image', image: {} },
                           { from: 'nope', id: 'wamid.C', type: 'text' }
                        ],
                        statuses: [
                           { id: 'wamid.X', status: 'failed', errors: [{ code: 131047, title: 'Re-engagement message' }] },
                           { status: 'read' }
                        ]
                     }
                  },
                  {
                     field: 'smb_message_echoes',
                     value: {
                        message_echoes: [
                           { from: '66950000000', to: PHONE, id: 'wamid.E', timestamp: '1798624900', type: 'text', text: { body: 'Hello' } }
                        ]
                     }
                  }
               ]
            }
         ]
      },
      now
   );
   assertEquals(
      parsed.inbound.map((m) => [m.id, m.phone, m.kind, m.text, m.name]),
      [
         ['wamid.A', PHONE, 'text', 'Verify my Moodeng account: MDNG-12AB34', 'Ana Test'],
         ['wamid.B', PHONE, 'image', '🖼️ Photo', 'Ana Test']
      ]
   );
   assertEquals(parsed.inbound[0].at.toISOString(), '2026-12-30T10:00:00.000Z');
   assertEquals(parsed.inbound[1].at.getTime(), now);
   assertEquals(
      parsed.echoes.map((e) => [e.id, e.phone, e.text]),
      [['wamid.E', PHONE, 'Hello']]
   );
   assertEquals(parsed.statuses, [{ id: 'wamid.X', status: 'failed', detail: '131047: Re-engagement message' }]);
   assertEquals(parseWaWebhook(null), { inbound: [], echoes: [], statuses: [] });
   assertEquals(parseWaWebhook({ entry: [{ changes: [{ value: {} }] }] }), { inbound: [], echoes: [], statuses: [] });
});

Deno.test('a delivery report only moves forward', () => {
   assertEquals(waStatusRank('read') > waStatusRank('delivered'), true);
   assertEquals(waStatusRank('delivered') > waStatusRank('sent'), true);
   assertEquals(waStatusRank('failed') > waStatusRank('read'), true);
   assertEquals(waStatusRank(null), 0);
});

Deno.test('STOP is exactly STOP', () => {
   assertEquals(isWaStop('STOP'), true);
   assertEquals(isWaStop(' stop. '), true);
   assertEquals(isWaStop('please stop'), false);
   assertEquals(isWaStop('stop sending'), false);
});

Deno.test('what we write back after a code', () => {
   assertEquals(waReplyForVerify({ ok: true, wa_first: 0, already: 0 }), WA_SET_TEXT);
   assertEquals(waReplyForVerify({ ok: true }), WA_SET_TEXT);
   // Sent twice, or the function already wrote its own next steps or its refusal: nothing from us.
   assertEquals(waReplyForVerify({ ok: true, already: true }), null);
   assertEquals(waReplyForVerify({ ok: true, wa_first: 1, already: 0 }), null);
   assertEquals(waReplyForVerify({ ok: true, wa_first: 1, already: 1, refused: 'number_taken' }), null);
   assertEquals(waReplyForVerify({ ok: false, error: 'expired' }), WA_EXPIRED_TEXT);
   assertEquals(waReplyForVerify({ ok: false, error: 'no_match' }), WA_NO_MATCH_TEXT);
   assertEquals(waReplyForVerify({ ok: false, error: 'update_failed' }), null);
   assertEquals(waReplyForVerify(null), null);
});

Deno.test('our saved rows read like the old chat reader: 1 = they wrote, oldest first', () => {
   const thread = waThreadFromRows([
      { id: 2, wa_message_id: 'wamid.2', direction: 'out', kind: 'template', body: '📋 Template: a', created_at: '2026-12-30T10:05:00Z' },
      { id: 1, wa_message_id: 'wamid.1', direction: 'in', kind: 'text', body: 'Yes', created_at: '2026-12-30T10:00:00Z' },
      { id: 3, wa_message_id: null, direction: 'in', kind: 'text', body: '', created_at: '2026-12-30T10:06:00Z' }
   ]);
   assertEquals(
      thread.map((m) => [m.id, m.direction, m.text]),
      [
         ['wamid.1', 1, 'Yes'],
         ['wamid.2', 2, '📋 Template: a']
      ]
   );
   assertEquals(
      waChatsFromRows([
         {
            phone: PHONE,
            contact_id: `wa:${PHONE}`,
            name: null,
            last_text: 'Yes',
            last_direction: 'in',
            last_at: '2026-12-30T10:00:00Z',
            unread: 2
         },
         { phone: 'x' }
      ]),
      [
         {
            contactId: `wa:${PHONE}`,
            name: null,
            phone: PHONE,
            lastActivityAt: '2026-12-30T10:00:00Z',
            unread: 2,
            lastText: 'Yes',
            lastDirection: 1,
            lastAt: '2026-12-30T10:00:00Z'
         }
      ]
   );
});

Deno.test("Meta's template list", () => {
   assertEquals(
      waTemplatesFromGraph({
         data: [
            {
               name: 'moodeng_due_today',
               language: 'en',
               category: 'UTILITY',
               status: 'APPROVED',
               rejected_reason: 'NONE',
               components: [{ type: 'BODY', text: 'Hi {{1}}, {{2}} is due {{3}}. {{1}}' }]
            },
            { name: '', status: 'APPROVED' }
         ]
      }),
      [
         {
            name: 'moodeng_due_today',
            language: 'en',
            category: 'UTILITY',
            status: 'APPROVED',
            content: 'Hi {{1}}, {{2}} is due {{3}}. {{1}}',
            params: 3,
            rejectedReason: null
         }
      ]
   );
});
