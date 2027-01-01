// deno test supabase/functions/_shared/replyWaitCard.test.ts   Made-up people only. The database part: supabase/tests/what_telegram_did_not_tell.sh
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { buildMessengerPing } from './messengerSupport.ts';
import { cardLine, pingReplyWait, replyCardText, type ReplyPing, sinceWords } from './replyWaitCard.ts';

const NOW = Date.parse('2027-01-01T08:30:00Z'); // 15:30 in Bangkok
// deno-lint-ignore no-explicit-any
type Any = any;
const ping = buildMessengerPing({
   facebookName: 'Ana T', borrower: { id: 'u1', username: 'anatest', display_name: 'Ana Test' } as Any, body: 'hello po', startsConversation: false, incomeDoc: '📄 Proof of income · sent 57 min ago · needs your review'
});
const input = (text: string, over: Partial<ReplyPing> = {}): ReplyPing => ({ contactId: 'c1', userId: 'u1', name: 'Ana Test', text, hasFile: false, at: NOW, ping, under: ping.under, ...over });

Deno.test('a line of the card: short, one line, and says when there is a file', () => {
   assertEquals(cardLine('hello\n\npo', false), 'hello po');
   assertEquals(cardLine(null, true), '📎 photo or file');
   assertEquals(cardLine('see https://scontent.fbcdn.net/abc?x=1', true), 'see 📎 photo or file');
   assertEquals(cardLine(null, false), '(no text)');
   const long = cardLine('😀'.repeat(200), false);
   assertEquals([[...long].length, long.endsWith('😀…')], [120, true]);
});

Deno.test('since: the time today, with the day when it is older', () => {
   assertEquals(sinceWords('2027-01-01T07:02:00Z', NOW), '14:02');
   assertEquals(sinceWords('2026-12-31T07:02:00Z', NOW), 'Thu 14:02');
   assertEquals(sinceWords('2026-12-20T07:02:00Z', NOW), '20 Dec 14:02');
});

Deno.test('the card: its first line stays, the last three messages, the paper once', () => {
   assertEquals(ping.text, '💬 Ana Test @anatest on Messenger:\n> hello po\n📄 Proof of income · sent 57 min ago · needs your review\nReply in the Page inbox.');
   assertEquals(
      replyCardText({ first: ping.text.split('\n')[0], under: ping.under, n: 5, since: '2027-01-01T07:02:00Z', last: ['c', 'd', 'e'] }, NOW),
      '💬 Ana Test @anatest on Messenger:\n5 messages since 14:02\n…\n> c\n> d\n> e\n📄 Proof of income · sent 57 min ago · needs your review\nReply in the Page inbox.'
   );
});

/** Telegram and the database, with answers in the order they are asked for. */
const world = (on: string | null, answers: Record<string, Any[]>, o: { edit?: boolean; send?: () => Promise<Any> } = {}) => {
   const log: string[] = [];
   const kept: Any[] = [];
   const svc: Any = {
      rpc: (fn: string, args: Any) => {
         log.push(fn + (args.p_posted ? ' posted' : '') + (args.p_gone ? ' gone' : ''));
         const a = answers[fn]?.shift();
         return Promise.resolve(a instanceof Error ? { data: null, error: { message: a.message } } : { data: a ?? { do: 'none' }, error: null });
      },
      from: (t: string) => {
         const q: Any = {
            select: () => q, eq: () => q,
            in: () => Promise.resolve({ data: [{ key: 'messenger_alert_chat_id', value: '-1' }, ...(on === null ? [] : [{ key: 'reply_wait_card', value: on }])], error: null }),
            insert: (r: Any) => (kept.push(r), Promise.resolve({ error: null })),
            update: (r: Any) => (kept.push(r), q),
            then: (ok: Any) => Promise.resolve({ error: null }).then(ok)
         };
         log.push(`table ${t}`);
         return q;
      }
   };
   const sent: Any[] = [];
   const edits: string[] = [];
   const deps: Any = {
      send: async (chat: string, text: string, opt: Any) => {
         if (o.send) await o.send();
         sent.push([chat, text, opt]);
         return { message_id: 7, chat: { id: -1 } };
      },
      edit: (_c: Any, text: string) => (edits.push(text), Promise.resolve(o.edit ?? true)),
      wait: () => Promise.resolve(), now: () => NOW
   };
   return { svc, deps, log, sent, edits, kept };
};
const says = (act: string, version: number, n: number, last: string[], more: Any = {}) => ({ do: act, version, n, since: '2027-01-01T07:02:00Z', last, chat: '-1', message: '7', text: ping.text, ...more });

Deno.test('off, missing or anything but on: the post of today, and the database is not asked', async () => {
   for (const on of [null, 'off', 'true', '']) {
      const w = world(on, {});
      await pingReplyWait(w.svc, input('hello po'), w.deps);
      assertEquals(w.sent, [['-1', ping.text, { inlineKeyboard: ping.keyboard }]]);
      assertEquals([w.log, w.kept], [['table telegram_bot_settings'], []]);
   }
});

Deno.test('the first message makes the card, and it is remembered as one that asks', async () => {
   const w = world('on', { reply_card_add: [says('post', 1, 1, ['hello po'])] });
   await pingReplyWait(w.svc, input('hello po'), w.deps);
   assertEquals([w.sent.length, w.sent[0][1], w.edits.length], [1, ping.text, 0]);
   assertEquals([w.kept[0].kind, w.kept[0].ref_id, w.kept[0].asks, w.kept[0].user_id, w.kept[0].original_payload.name], ['reply_wait', 'c1', true, 'u1', 'Ana Test']);
   assertEquals(w.kept[0].original_payload.links.length, 3);
});

Deno.test('the next one edits it; what came while we were sending or editing is written too', async () => {
   const a = world('on', { reply_card_add: [says('edit', 2, 2, ['hello po', 'sir?'])] });
   await pingReplyWait(a.svc, input('sir?'), a.deps);
   assertEquals([a.sent.length, a.edits.length], [0, 1]);
   assert(a.edits[0].startsWith('💬 Ana Test @anatest on Messenger:\n2 messages since 14:02\n> hello po\n> sir?\n📄'));
   const b = world('on', { reply_card_add: [says('post', 1, 1, ['hello po'])], reply_card_done: [says('edit', 2, 2, ['hello po', 'sir?'])] });
   await pingReplyWait(b.svc, input('hello po'), b.deps);
   assertEquals([b.sent.length, b.edits.length], [1, 1]);
});

Deno.test('another message is sending the card: nothing of ours, unless it died on the way', async () => {
   const a = world('on', { reply_card_add: [says('wait', 2, 2, [])], reply_card_next: [{ do: 'wait' }, { do: 'none' }] });
   await pingReplyWait(a.svc, input('sir?'), a.deps);
   assertEquals([a.sent.length, a.edits.length], [0, 0]);
   const b = world('on', { reply_card_add: [says('wait', 2, 2, [])], reply_card_next: [{ do: 'wait' }, says('post', 2, 2, ['hello po', 'sir?'])] });
   await pingReplyWait(b.svc, input('sir?'), b.deps);
   assert(b.sent[0][1].includes('> hello po\n> sir?'));
   // It died after the card stood: written on it.
   const c = world('on', { reply_card_add: [says('wait', 2, 2, [])], reply_card_next: [says('edit', 2, 2, ['hello po', 'sir?'])] });
   await pingReplyWait(c.svc, input('sir?'), c.deps);
   assertEquals([c.sent.length, c.edits.length], [0, 1]);
});

Deno.test('after a pause: a new card with sound that goes on counting', async () => {
   const w = world('on', { reply_card_add: [says('post', 5, 5, ['c', 'd', 'e'])] });
   await pingReplyWait(w.svc, input('e'), w.deps);
   assertEquals([w.sent.length, w.edits.length, w.sent[0][2].disableNotification], [1, 0, undefined]);
   assert(w.sent[0][1].startsWith('💬 Ana Test @anatest on Messenger:\n5 messages since 14:02\n…\n> c\n> d\n> e\n'));
});

Deno.test('never lost: the card is gone = a new one; the database fails = a post as before', async () => {
   const a = world('on', { reply_card_add: [says('edit', 3, 3, ['a', 'b', 'c'])], reply_card_next: [says('post', 3, 3, ['a', 'b', 'c'])] }, { edit: false });
   await pingReplyWait(a.svc, input('c'), a.deps);
   assertEquals([a.sent.length, a.log.includes('reply_card_next gone')], [1, true]);
   const b = world('on', { reply_card_add: [new Error('no such function')] });
   await pingReplyWait(b.svc, input('hello po'), b.deps);
   assertEquals(b.sent.map((s) => s[1]), [ping.text]);
   // It went out, and only what follows failed: not a second time.
   const c = world('on', { reply_card_add: [says('post', 1, 1, ['hello po'])], reply_card_done: [new Error('timeout')] });
   await pingReplyWait(c.svc, input('hello po'), c.deps);
   assertEquals(c.sent.length, 1);
});
