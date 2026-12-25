import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { buildMessengerStuckAlert, emailedLately } from './messengerStuckAlert.ts';

Deno.test('no second email soon after our "finish signing up" one; not sure = the help goes out as before', async () => {
   // Invented id, code and times.
   const id = '00000000-0000-4000-8000-000000000001';
   const at = Date.parse('2030-01-05T03:00:00Z');
   const asked: Array<[string, string]> = [];
   const db = (reply: { data: unknown; error: unknown }) => {
      const q: Record<string, unknown> = { maybeSingle: () => Promise.resolve(reply) };
      for (const m of ['from', 'select']) q[m] = () => q;
      for (const m of ['eq', 'gt'])
         q[m] = (column: string, value: string) => {
            asked.push([column, value]);
            return q;
         };
      return q;
   };
   assertEquals(await emailedLately(db({ data: { user_id: id }, error: null }), id, at), true);
   assertEquals(asked, [
      ['user_id', id],
      ['result', 'email'],
      ['last_at', new Date(at - 3 * 3600000).toISOString()]
   ]);
   assertEquals(await emailedLately(db({ data: null, error: null }), id, at), false);
   assertEquals(await emailedLately(db({ data: null, error: { message: 'no such table' } }), id, at), false);
   const card = buildMessengerStuckAlert(
      {
         id,
         username: 'borrower-a',
         display_name: 'Ana Reyes',
         email: 'ana.reyes@example.com',
         user_role: 'borrower',
         messenger_verified_at: null,
         messenger_stuck_alerted_at: null
      },
      { code: 'MDNG-000000', user_id: id, created_at: '2030-01-05T02:45:00Z' },
      at,
      'emailed_lately'
   );
   assertEquals(card.includes('No email about this: we emailed them to finish signing up less than 3 hours ago.'), true);
   assertEquals(card.includes('Mark Facebook verified'), true);
});
