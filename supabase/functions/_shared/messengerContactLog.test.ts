import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { planHistoryRows, rememberMessengerContact } from './messengerContactLog.ts';

Deno.test('only messages from the person are logged', () => {
   const plan = planHistoryRows(
      [
         { id: 'm1', direction: 1, created_at: '2026-10-01T07:57:00Z' },
         { id: 'm2', direction: 2, created_at: '2026-10-01T07:57:05Z' }
      ],
      []
   );
   assertEquals(plan.inserts, [{ sendpulse_message_id: 'm1', occurred_at: '2026-10-01T07:57:00.000Z' }]);
   assertEquals(plan.claims, []);
});

Deno.test('messages already synced are skipped', () => {
   const plan = planHistoryRows(
      [{ id: 'm1', direction: 1, created_at: '2026-10-01T07:57:00Z' }],
      [{ id: 7, occurred_at: '2026-10-01T07:57:00Z', sendpulse_message_id: 'm1' }]
   );
   assertEquals(plan, { inserts: [], claims: [] });
});

Deno.test('a message the webhook already logged is claimed, not duplicated', () => {
   const plan = planHistoryRows(
      [
         { id: 'm1', direction: 1, created_at: '2026-10-01T07:57:30Z' },
         { id: 'm2', direction: 1, created_at: '2026-10-01T07:57:40Z' }
      ],
      [{ id: 7, occurred_at: '2026-10-01T07:57:31Z', sendpulse_message_id: null }]
   );
   // One webhook row absorbs one message; the second message is new.
   assertEquals(plan.claims, [{ id: 7, sendpulse_message_id: 'm1' }]);
   assertEquals(plan.inserts, [{ sendpulse_message_id: 'm2', occurred_at: '2026-10-01T07:57:40.000Z' }]);
});

Deno.test('messages far from any webhook row are new', () => {
   const plan = planHistoryRows(
      [{ id: 'm1', direction: 1, created_at: '2026-10-05T10:00:00Z' }],
      [{ id: 7, occurred_at: '2026-10-01T07:57:31Z', sendpulse_message_id: null }]
   );
   assertEquals(plan.claims, []);
   assertEquals(plan.inserts.length, 1);
});

// Just enough of the Supabase client for messenger_contacts: select…maybeSingle, upsert…select, update…eq.
const fakeContacts = (rows: Map<string, Record<string, unknown>>) => ({
   from: () => ({
      select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: () => Promise.resolve({ data: rows.get(id) ?? null }) }) }),
      upsert: (row: Record<string, unknown>) => ({
         select: () => {
            const id = row.contact_id as string;
            if (rows.has(id)) return Promise.resolve({ data: [], error: null });
            rows.set(id, row);
            return Promise.resolve({ data: [{ contact_id: id }], error: null });
         }
      }),
      update: (patch: Record<string, unknown>) => ({
         eq: (_c: string, id: string) => {
            rows.set(id, { ...rows.get(id), ...patch });
            return Promise.resolve({ error: null });
         }
      })
   })
});

Deno.test('rememberMessengerContact: a stranger is new once, keeps their name, counts messages', async () => {
   const rows = new Map<string, Record<string, unknown>>();
   const svc = fakeContacts(rows);
   let lookups = 0;
   const lookup = () => {
      lookups += 1;
      return Promise.resolve('Tala Bukid');
   };
   const first = await rememberMessengerContact(svc, 'c1', 'message', Date.parse('2026-10-22T14:00:00Z'), null, lookup);
   assertEquals(first, { isNew: true, facebookName: 'Tala Bukid' });
   const second = await rememberMessengerContact(svc, 'c1', 'message', Date.parse('2026-10-22T15:00:00Z'), null, lookup);
   assertEquals(second, { isNew: false, facebookName: 'Tala Bukid' });
   assertEquals(lookups, 1); // the name is only looked up while we don't have it
   assertEquals(rows.get('c1')?.message_count, 2);
   assertEquals(rows.get('c1')?.user_id, null);
});

Deno.test('rememberMessengerContact: links the borrower once they are known', async () => {
   const rows = new Map<string, Record<string, unknown>>([
      ['c2', { contact_id: 'c2', facebook_name: 'Ana', last_seen_at: '2026-10-22T14:00:00Z', message_count: 1, user_id: null }]
   ]);
   await rememberMessengerContact(fakeContacts(rows), 'c2', 'message', Date.parse('2026-10-22T15:00:00Z'), 'user-1', () => Promise.resolve(null));
   assertEquals(rows.get('c2')?.user_id, 'user-1');
   assertEquals(rows.get('c2')?.facebook_name, 'Ana');
});

// A tiny stand-in for the users / messenger_contact_events calls logMessengerContact makes.
const fakeUsersDb = (users: Array<{ id: string; messenger_psid: string | null; facebook_name: string | null; video_call_starts_at: string | null }>) => {
   const events: Array<Record<string, unknown>> = [];
   const svc = {
      from: (table: string) => {
         if (table === 'messenger_contact_events') return { insert: (row: Record<string, unknown>) => (events.push(row), Promise.resolve({ error: null })) };
         const pick = (id: string) => users.filter((u) => u.messenger_psid === id);
         return {
            select: () => ({ eq: (_c: string, id: string) => ({ order: () => ({ limit: () => Promise.resolve({ data: pick(id) }) }) }) }),
            update: (patch: { messenger_psid: string }) => ({
               eq: (_c: string, id: string) => ({
                  select: () => {
                     const hit = pick(id);
                     for (const u of hit) u.messenger_psid = patch.messenger_psid;
                     return Promise.resolve({ data: hit, error: null });
                  }
               })
            })
         };
      }
   };
   return { svc, events };
};
const fromSender = (senderId: string) => ({ info: { message: { channel_data: { sender_id: senderId } } } });

Deno.test('logMessengerContact: someone confirmed through our own app is recognised when SendPulse first reports them', async () => {
   const { logMessengerContact } = await import('./messengerContactLog.ts');
   const users = [{ id: 'user-own-app', messenger_psid: '36409497456289244', facebook_name: 'Test Borrower', video_call_starts_at: null }];
   const { svc, events } = fakeUsersDb(users);
   const known = await logMessengerContact(svc, 'sp-contact-new', 'message', Date.now(), fromSender('36409497456289244'));
   assertEquals(known, { userId: 'user-own-app', facebookName: 'Test Borrower' });
   // Their SendPulse contact id is on file from now on, and the message is logged as theirs.
   assertEquals(users[0].messenger_psid, 'sp-contact-new');
   assertEquals(events[0].user_id, 'user-own-app');
});

Deno.test('logMessengerContact: a stranger stays a stranger, and a SendPulse id on file is never replaced', async () => {
   const { logMessengerContact } = await import('./messengerContactLog.ts');
   const users = [{ id: 'user-sp', messenger_psid: 'sp-contact-old', facebook_name: null, video_call_starts_at: null }];
   const { svc } = fakeUsersDb(users);
   assertEquals(await logMessengerContact(svc, 'sp-contact-other', 'message', Date.now(), fromSender('22222222222222222')), null);
   assertEquals(await logMessengerContact(svc, 'sp-contact-other', 'message', Date.now(), null), null);
   assertEquals(users[0].messenger_psid, 'sp-contact-old');
});

Deno.test('logMessengerContact: two accounts on one chat, the approved one gets the photos, unless the other has a call coming up', async () => {
   const { logMessengerContact } = await import('./messengerContactLog.ts');
   const now = Date.now();
   // The database gives the newest first: here an empty second account.
   const empty = { id: 'user-empty', messenger_psid: 'sp-shared', facebook_name: null, video_call_starts_at: null as string | null, loan_access_status: 'none' };
   const real = { id: 'user-with-loans', messenger_psid: 'sp-shared', facebook_name: null, video_call_starts_at: null, loan_access_status: 'approved' };
   const { svc, events } = fakeUsersDb([empty, real]);
   assertEquals((await logMessengerContact(svc, 'sp-shared', 'message', now))?.userId, 'user-with-loans');
   assertEquals(events[0].user_id, 'user-with-loans');
   empty.video_call_starts_at = new Date(now + 3600_000).toISOString();
   assertEquals((await logMessengerContact(svc, 'sp-shared', 'message', now))?.userId, 'user-empty');
   // Nobody approved: still the newest.
   assertEquals((await logMessengerContact(fakeUsersDb([{ ...empty, video_call_starts_at: null }, { ...real, loan_access_status: 'rejected' }]).svc, 'sp-shared', 'message', now))?.userId, 'user-empty');
});

// ---- claiming a chat's rows, and what it does to "last seen" (our own stop flag depends on it) ----
// A stand-in that keeps what was written to messenger_contacts.
const fakeClaimDb = () => {
   const upserts: Array<Record<string, unknown>> = [];
   const done = { is: () => Promise.resolve({ error: null }) };
   const svc = {
      from: (table: string) =>
         table === 'messenger_contacts'
            ? { upsert: (row: Record<string, unknown>) => (upserts.push(row), Promise.resolve({ error: null })) }
            : { update: () => ({ eq: () => done }) }
   };
   return { svc, upserts };
};

Deno.test('claiming rows on a confirmation moves "last seen" to now: they just wrote', async () => {
   const { claimContactRows } = await import('./messengerContactLog.ts');
   const { svc, upserts } = fakeClaimDb();
   await claimContactRows(svc, 'user-1', 'c9');
   assertEquals([upserts.length, upserts[0].contact_id, upserts[0].user_id, typeof upserts[0].last_seen_at], [1, 'c9', 'user-1', 'string']);
});

Deno.test('a history sync claims rows without touching "last seen", so a stop flag survives it', async () => {
   const { claimContactRows } = await import('./messengerContactLog.ts');
   const { isStopped } = await import('./messengerOwnOnly.ts');
   const { svc, upserts } = fakeClaimDb();
   await claimContactRows(svc, 'user-1', 'c9', { wroteNow: false });
   assertEquals(['last_seen_at' in upserts[0], upserts[0].user_id], [false, 'user-1']);
   // The row as it stays: stopped an hour ago, last wrote yesterday. Still stopped after the sync.
   const row = { ghosted: false, stoppedAt: '2026-12-20T11:00:00Z', lastSeenAt: '2026-12-19T09:00:00Z' };
   assertEquals(isStopped({ ...row, lastSeenAt: (upserts[0].last_seen_at as string | undefined) ?? row.lastSeenAt }), true);
});
