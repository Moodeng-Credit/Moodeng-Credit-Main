import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { isInsideMessagingWindow } from './sendpulse.ts';
import {
   graphNextPath,
   historyPayload,
   lastPersonMessageAt,
   type LoggedMessage,
   ownContact,
   ownReadMode,
   type PageMessage,
   pageMessagesFromGraph,
   participantName,
   planMetaHistoryRows
} from './metaConversation.ts';

const PAGE = '1148756028310286';
const PSID = '22222222222222222';
const msg = (mid: string, at: string, fromPerson = true, text: string | null = 'hi'): PageMessage => ({ mid, at, fromPerson, text });
const row = (id: number, occurred_at: string, mid: string | null, kind = 'message'): LoggedMessage => ({ id, kind, occurred_at, mid });

Deno.test('the switch reads on only when it says on', () => {
   assertEquals(ownReadMode('on'), 'on');
   assertEquals(ownReadMode(' ON '), 'on');
   assertEquals(ownReadMode('off'), 'off');
   assertEquals(ownReadMode(undefined), 'off');
   assertEquals(ownReadMode('yes'), 'off');
});

Deno.test("Meta's messages become ours: who sent each, when, and the text", () => {
   const out = pageMessagesFromGraph(
      [
         { id: 'm_aaaaaaaa1', created_time: '2026-12-14T11:28:11+0000', from: { id: PSID }, message: 'hello' },
         { id: 'm_aaaaaaaa2', created_time: '2026-12-14T11:19:27+0000', from: { id: PAGE }, message: 'How can we help?' },
         { id: 'm_aaaaaaaa3', created_time: '2026-12-14T11:00:00+0000', from: { id: PSID }, message: '' },
         { created_time: '2026-12-14T11:00:00+0000', from: { id: PSID }, message: 'no id' },
         { id: 'm_aaaaaaaa4', created_time: 'not a time', from: { id: PSID } },
         { id: 'm_aaaaaaaa5', created_time: '2026-12-14T10:00:00+0000', message: 'no sender' }
      ],
      PAGE
   );
   assertEquals(out, [
      { mid: 'm_aaaaaaaa1', at: '2026-12-14T11:28:11.000Z', fromPerson: true, text: 'hello' },
      { mid: 'm_aaaaaaaa2', at: '2026-12-14T11:19:27.000Z', fromPerson: false, text: 'How can we help?' },
      { mid: 'm_aaaaaaaa3', at: '2026-12-14T11:00:00.000Z', fromPerson: true, text: null },
      { mid: 'm_aaaaaaaa5', at: '2026-12-14T10:00:00.000Z', fromPerson: false, text: 'no sender' }
   ]);
   assertEquals(pageMessagesFromGraph(null, PAGE), []);
});

Deno.test('the name is the participant who is not the Page', () => {
   assertEquals(participantName([{ id: PAGE, name: 'Moodeng Credit' }, { id: PSID, name: ' Test Person ' }], PAGE), 'Test Person');
   assertEquals(participantName([{ id: PAGE, name: 'Moodeng Credit' }], PAGE), null);
   assertEquals(participantName(undefined, PAGE), null);
});

Deno.test('the 24h window opens on their last message, never on ours', () => {
   const now = Date.parse('2026-12-14T12:00:00Z');
   const convo = {
      name: 'Test Person',
      complete: true,
      messages: [msg('m_p2', '2026-12-14T11:30:00.000Z', false), msg('m_u1', '2026-12-13T14:00:00.000Z'), msg('m_p1', '2026-12-13T12:00:00.000Z', false)]
   };
   assertEquals(lastPersonMessageAt(convo.messages), '2026-12-13T14:00:00.000Z');
   const contact = ownContact('contact-1', convo);
   assertEquals(contact.id, 'contact-1');
   assertEquals(contact.channel_data?.name, 'Test Person');
   assertEquals(isInsideMessagingWindow(contact, now), true);
   // 22 hours after their last message: open. 24 hours after: closed, even though the Page wrote since.
   assertEquals(isInsideMessagingWindow(contact, now + 2 * 60 * 60 * 1000), false);
   // Only the Page ever wrote: closed.
   assertEquals(isInsideMessagingWindow(ownContact('c', { name: null, complete: true, messages: [msg('m_p', '2026-12-14T11:59:00.000Z', false)] }), now), false);
});

Deno.test('a thread already fully logged adds nothing', () => {
   const messages = [msg('m_3', '2026-12-14T11:28:11.000Z'), msg('m_page', '2026-12-14T11:19:27.000Z', false), msg('m_2', '2026-12-14T11:19:24.000Z'), msg('m_1', '2026-12-14T11:15:06.000Z')];
   const logged = [row(1, '2026-12-14T11:15:08.000Z', 'm_1'), row(2, '2026-12-14T11:19:26.000Z', 'm_2'), row(3, '2026-12-14T11:28:14.000Z', 'm_3')];
   assertEquals(planMetaHistoryRows(messages, logged), { inserts: [], known: 3, matchedByTime: 0 });
});

Deno.test('a row without an id stands for the one message logged within two minutes of it', () => {
   const messages = [msg('m_new', '2026-11-01T10:30:00.000Z'), msg('m_b', '2026-11-01T10:01:00.000Z'), msg('m_a', '2026-11-01T10:00:30.000Z')];
   // One old backfill row (no id) at 10:00: it absorbs m_a only; m_b, a minute later, is still new.
   const logged = [row(1, '2026-11-01T10:00:00.000Z', null)];
   const plan = planMetaHistoryRows(messages, logged);
   assertEquals(plan.matchedByTime, 1);
   assertEquals(plan.inserts.map((m) => m.mid), ['m_b', 'm_new']);
});

Deno.test('a "subscribed" row never stands for a message, and the Page\'s own messages are never added', () => {
   const messages = [msg('m_page', '2026-11-01T10:00:10.000Z', false), msg('m_a', '2026-11-01T10:00:30.000Z')];
   const plan = planMetaHistoryRows(messages, [row(1, '2026-11-01T10:00:00.000Z', null, 'subscribe')]);
   assertEquals(plan.inserts.map((m) => m.mid), ['m_a']);
});

Deno.test('running it again after the rows are in adds nothing, and a message listed twice is added once', () => {
   const messages = [msg('m_a', '2026-11-01T10:00:30.000Z'), msg('m_a', '2026-11-01T10:00:30.000Z'), msg('m_b', '2026-11-01T12:00:00.000Z')];
   const first = planMetaHistoryRows(messages, []);
   assertEquals(first.inserts.map((m) => m.mid), ['m_a', 'm_b']);
   const logged = first.inserts.map((m, i) => row(i + 1, m.at, m.mid));
   assertEquals(planMetaHistoryRows(messages, logged).inserts, []);
});

Deno.test('a backfilled row keeps its id, sender and text where a forwarded message keeps them', () => {
   const p = historyPayload(msg('m_abcdefgh', '2026-11-01T10:00:30.000Z', true, 'hello'), PSID, PAGE);
   assertEquals(p.info.message.channel_data.message, { mid: 'm_abcdefgh', text: 'hello' });
   assertEquals(p.info.message.channel_data.message_id, 'm_abcdefgh');
   assertEquals(p.info.message.channel_data.sender_id, PSID);
   assertEquals(historyPayload(msg('m_abcdefgh', '2026-11-01T10:00:30.000Z', true, null), PSID, PAGE).info.message.channel_data.message, { mid: 'm_abcdefgh' });
});

Deno.test("Meta's next-page link is called without its token, wherever the token sits in it", () => {
   // As Meta sends it: the token first, then the rest.
   assertEquals(
      graphNextPath('https://graph.facebook.com/v26.0/t_123/messages?access_token=SECRET&fields=id%2Ccreated_time%2Cfrom&limit=100&after=QVFI'),
      't_123/messages?fields=id%2Ccreated_time%2Cfrom&limit=100&after=QVFI'
   );
   assertEquals(graphNextPath('https://graph.facebook.com/v21.0/t_123/messages?limit=100&after=QVFI&access_token=SECRET'), 't_123/messages?limit=100&after=QVFI');
   assertEquals(graphNextPath('https://graph.facebook.com/v21.0/t_123/messages?access_token=SECRET'), 't_123/messages');
   // Never a link to anywhere else, and nothing when there is no next page.
   assertEquals(graphNextPath('https://example.com/v21.0/t_123/messages?after=QVFI'), null);
   assertEquals(graphNextPath('http://graph.facebook.com/v21.0/t_123/messages?after=QVFI'), null);
   assertEquals(graphNextPath(undefined), null);
   assertEquals(graphNextPath(''), null);
});
