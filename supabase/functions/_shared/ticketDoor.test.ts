import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { buildTicketPing, FLOOD_MAX, isTicketDoor, MESSAGE_MAX, saveTicketMessage } from './ticketDoor.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = '22222222-2222-4222-8222-222222222222';

type Row = Record<string, unknown>;
/** A stand-in for the database: the conversation above, and a record of what was written. */
const fakeDb = (conv: Row | null, opts: { recent?: number; settings?: Record<string, string> } = {}) => {
   const wrote: { messages: Row[]; updates: Row[]; asked: string[] } = { messages: [], updates: [], asked: [] };
   const svc = {
      from(table: string) {
         const q: Row = { table, filters: {} as Row };
         const chain: Record<string, unknown> = {
            select: (_cols: string, o?: { head?: boolean }) => ((q.head = o?.head), chain),
            eq: (k: string, v: unknown) => (((q.filters as Row)[k] = v), chain),
            gt: () => chain,
            in: () => chain,
            insert: (row: Row) => ((q.insert = row), chain),
            update: (row: Row) => ((q.update = row), chain),
            maybeSingle: () => {
               if (table === 'widget_conversations') {
                  const f = q.filters as Row;
                  return Promise.resolve({ data: conv && f.id === conv.id && f.token === TOKEN ? conv : null, error: null });
               }
               const key = String((q.filters as Row).key);
               wrote.asked.push(key);
               return Promise.resolve({ data: opts.settings?.[key] ? { value: opts.settings[key] } : null, error: null });
            },
            single: () => {
               wrote.messages.push(q.insert as Row);
               return Promise.resolve({ data: { id: 'm1', created_at: '2027-01-01T00:00:00Z' }, error: null });
            },
            then: (done: (v: unknown) => unknown) => {
               if (q.update) wrote.updates.push(q.update as Row);
               return Promise.resolve(done(q.head ? { count: opts.recent ?? 0, error: null } : { data: [], error: null }));
            }
         };
         return chain;
      }
   };
   return { svc, wrote };
};

Deno.test('the door is <function>/api/message, nothing else', () => {
   assert(isTicketDoor('https://x.supabase.co/functions/v1/email-inbound/api/message'));
   assert(!isTicketDoor('https://x.supabase.co/functions/v1/email-inbound?secret=1'));
});

Deno.test('a Messenger message is saved, the ticket opens again, and nothing is posted here', async () => {
   const { svc, wrote } = fakeDb({ id: ID, channel: 'messenger', visitor_name: 'Ana', visitor_email: null, page_url: null });
   const out = await saveTicketMessage(svc, { conversation_id: ID, token: TOKEN, body: '  hello  ' }, () => Date.parse('2027-01-01T00:00:00Z'));
   assertEquals(out.status, 200);
   assertEquals(wrote.messages, [{ conversation_id: ID, sender: 'visitor', body: 'hello' }]);
   assertEquals(wrote.updates, [{ last_message_at: '2027-01-01T00:00:00.000Z', status: 'open' }]);
   assertEquals(wrote.asked, []);
});

Deno.test('a wrong token, an id that is no id, an empty message and a flood are turned away', async () => {
   const conv = { id: ID, channel: 'chat', visitor_name: null, visitor_email: null, page_url: null };
   const bad = await saveTicketMessage(fakeDb(conv).svc, { conversation_id: ID, token: ID, body: 'x' });
   assertEquals(bad.status, 403);
   assertEquals((await saveTicketMessage(fakeDb(conv).svc, { conversation_id: "1' or '1'='1", token: TOKEN, body: 'x' })).status, 403);
   assertEquals((await saveTicketMessage(fakeDb(conv).svc, { conversation_id: ID, token: TOKEN, body: '   ' })).status, 400);
   assertEquals((await saveTicketMessage(fakeDb(conv).svc, null)).status, 400);
   const flood = fakeDb(conv, { recent: FLOOD_MAX });
   assertEquals((await saveTicketMessage(flood.svc, { conversation_id: ID, token: TOKEN, body: 'x' })).status, 429);
   assertEquals(flood.wrote.messages, []);
});

Deno.test('a long message is cut, not refused', async () => {
   const { svc, wrote } = fakeDb({ id: ID, channel: 'tiktok', visitor_name: null, visitor_email: null, page_url: null });
   await saveTicketMessage(svc, { conversation_id: ID, token: TOKEN, body: 'a'.repeat(MESSAGE_MAX + 50) });
   assertEquals(String(wrote.messages[0].body).length, MESSAGE_MAX);
});

Deno.test('an email goes to the team with who wrote and where to answer', () => {
   const ping = buildTicketPing(
      { id: ID, channel: 'email', visitor_name: 'Ana Cruz', visitor_email: 'ana@example.com', page_url: null },
      '📧 My payment\n\nI paid yesterday.'
   );
   assert(ping);
   assertEquals(ping.text.split('\n')[0], '📧 Email to support@ from Ana Cruz <ana@example.com>');
   assert(ping.text.includes('> My payment'));
   assert(ping.text.includes('I paid yesterday.'));
   assert(ping.text.endsWith('Answer from the support@ mailbox.'));
   assertEquals(ping.keyboard[0][0].text, '📬 Open the mailbox');
});

Deno.test('a website chat says who, where, and that the box cannot be answered', () => {
   const known = buildTicketPing({ id: ID, channel: 'chat', visitor_name: null, visitor_email: 'ana@example.com', page_url: 'https://moodeng.app/repay' }, 'help');
   assert(known);
   assertEquals(known.text.split('\n')[0], '💬 Website chat from ana@example.com');
   assert(known.text.includes('Page: https://moodeng.app/repay'));
   assert(known.text.includes('by email or on Messenger'));
   const nobody = buildTicketPing({ id: ID, channel: null, visitor_name: null, visitor_email: null, page_url: null }, 'help');
   assert(nobody?.text.includes('they left no email'));
});

Deno.test('Messenger and TikTok are announced by their own code', () => {
   for (const channel of ['messenger', 'tiktok']) {
      assertEquals(buildTicketPing({ id: ID, channel, visitor_name: 'Ana', visitor_email: null, page_url: null }, 'hi'), null);
   }
});
