import { assertEquals } from 'jsr:@std/assert@1';

import { directMessageBodies, fallbackAllowed } from './messengerDirect.ts';

const PSID = '36409497456289244';

Deno.test('text: a RESPONSE to the PSID, capped, with quick replies', () => {
   const [b, ...rest] = directMessageBodies(PSID, { text: 'x'.repeat(2500), quickReplies: ['1', '2', 'a very long quick reply title'] }) as any[];
   assertEquals(rest.length, 0);
   assertEquals([b.recipient.id, b.messaging_type, b.tag, b.message.text.length], [PSID, 'RESPONSE', undefined, 2000]);
   assertEquals(b.message.quick_replies.map((q: any) => q.title), ['1', '2', 'a very long quick re']);
});

Deno.test('text then card, in that order; a human reply carries the HUMAN_AGENT tag', () => {
   const bodies = directMessageBodies(PSID, {
      text: 'hi',
      humanAgent: true,
      card: { title: 'Open Moodeng', button: { title: 'Open', url: 'https://moodeng.app' }, moreButtons: [{ title: 'Help', url: 'https://moodeng.app/help' }] }
   }) as any[];
   assertEquals(bodies.length, 2);
   assertEquals(bodies.map((b) => [b.messaging_type, b.tag]), [['MESSAGE_TAG', 'HUMAN_AGENT'], ['MESSAGE_TAG', 'HUMAN_AGENT']]);
   const el = bodies[1].message.attachment.payload.elements[0];
   assertEquals([bodies[1].message.attachment.payload.template_type, el.title, el.buttons.length, el.buttons[0].type], ['generic', 'Open Moodeng', 2, 'web_url']);
   assertEquals(directMessageBodies(PSID, {}), []);
});

Deno.test('fallback after a SendPulse failure: only on full, never ghosted, PSID known, inside our own window', () => {
   const now = Date.parse('2026-12-14T12:00:00Z');
   const recent = '2026-12-14T02:00:00Z';
   const who = { ghosted: false, lastSeenAt: recent, psid: PSID };
   assertEquals(fallbackAllowed('full', who, false, now), true);
   assertEquals(fallbackAllowed('"full"', who, false, now), true);
   assertEquals(fallbackAllowed('link', who, false, now), false);
   assertEquals(fallbackAllowed('off', who, false, now), false);
   assertEquals(fallbackAllowed(null, who, false, now), false);
   assertEquals(fallbackAllowed('full', { ...who, ghosted: true }, false, now), false);
   assertEquals(fallbackAllowed('full', { ...who, psid: null }, false, now), false);
   assertEquals(fallbackAllowed('full', { ...who, psid: 'a-sendpulse-id' }, false, now), false);
   assertEquals(fallbackAllowed('full', { ...who, lastSeenAt: null }, false, now), false);
   // 26h ago: closed for the bot, still open for a reply a person typed (7 days).
   const yesterday = '2026-12-13T10:00:00Z';
   assertEquals(fallbackAllowed('full', { ...who, lastSeenAt: yesterday }, false, now), false);
   assertEquals(fallbackAllowed('full', { ...who, lastSeenAt: yesterday }, true, now), true);
   assertEquals(fallbackAllowed('full', { ...who, lastSeenAt: '2026-12-01T10:00:00Z' }, true, now), false);
});

// ---- direct first (switch messenger_own_send) ----
import { afterDirectSend, directFirstAllowed, ownSendMode } from './messengerDirect.ts';

const PSID_T = '22222222222222222';
const acct = (isTest: boolean, ghosted = false) => ({ isTest, ghosted });

Deno.test('the send switch is off unless it says test or on', () => {
   assertEquals(ownSendMode('test'), 'test');
   assertEquals(ownSendMode('"ON"'), 'on');
   assertEquals(ownSendMode('full'), 'off');
   assertEquals(ownSendMode(null), 'off');
});

Deno.test('off: nobody is sent to directly', () => {
   assertEquals(directFirstAllowed('off', { accounts: [acct(true)], psid: PSID_T }), false);
});

Deno.test('test: only a contact whose accounts are all test accounts', () => {
   assertEquals(directFirstAllowed('test', { accounts: [acct(true), acct(true)], psid: PSID_T }), true);
   assertEquals(directFirstAllowed('test', { accounts: [acct(true), acct(false)], psid: PSID_T }), false);
   assertEquals(directFirstAllowed('test', { accounts: [acct(false)], psid: PSID_T }), false);
   // Nobody on the contact (a stranger writing to the Page): not a test account.
   assertEquals(directFirstAllowed('test', { accounts: [], psid: PSID_T }), false);
});

Deno.test('on: everyone we hold a PSID for, never a ghosted person', () => {
   assertEquals(directFirstAllowed('on', { accounts: [acct(false)], psid: PSID_T }), true);
   assertEquals(directFirstAllowed('on', { accounts: [], psid: PSID_T }), true);
   assertEquals(directFirstAllowed('on', { accounts: [acct(false)], psid: null }), false);
   assertEquals(directFirstAllowed('on', { accounts: [acct(false)], psid: 'abc123' }), false);
   assertEquals(directFirstAllowed('on', { accounts: [acct(false), acct(false, true)], psid: PSID_T }), false);
   assertEquals(directFirstAllowed('test', { accounts: [acct(true, true)], psid: PSID_T }), false);
});

Deno.test('a message is only handed to SendPulse when Meta refused it before anything went out', () => {
   assertEquals(afterDirectSend({ ok: true }), 'done');
   // Refused outright, nothing sent: SendPulse sends it.
   assertEquals(afterDirectSend({ ok: false, reason: 'send_failed', sentParts: 0, refused: true }), 'sendpulse');
   // A timeout or server error: it may have gone out, so it is not sent again.
   assertEquals(afterDirectSend({ ok: false, reason: 'send_failed', sentParts: 0, refused: false }), 'done');
   // The text went out and the card was refused: not sent again (they would get the text twice).
   assertEquals(afterDirectSend({ ok: false, reason: 'send_failed', sentParts: 1, refused: true }), 'done');
   assertEquals(afterDirectSend({ ok: false, reason: 'no_contact' }), 'done');
});
