import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { buildSignupEmail, emailNudgeDue, type EmailNudgeUser, nameKeysOf, nameSearch, runSignupEmailNudges } from './signupEmailNudge.ts';

const H = 3600000;
const now = Date.parse('2026-12-25T02:00:00Z'); // 10:00 Manila
const night = Date.parse('2026-12-25T15:00:00Z'); // 23:00 Manila
const user = (o: Partial<EmailNudgeUser> & { joinedHoursAgo?: number; lastHoursAgo?: number | null } = {}): EmailNudgeUser => ({
   id: 'u1',
   email: 'ana.reyes@example.com',
   created_at: new Date(now - (o.joinedHoursAgo ?? 5) * H).toISOString(),
   messenger_verified_at: null,
   whatsapp_verified_at: null,
   messenger_stuck_alerted_at: null,
   email_unsubscribed_at: null,
   emails_sent: 0,
   last_email_at: o.lastHoursAgo == null ? null : new Date(now - o.lastHoursAgo * H).toISOString(),
   ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'joinedHoursAgo' && k !== 'lastHoursAgo'))
});

Deno.test('emailNudgeDue: first email 3 hours after the account was made', () => {
   assertEquals(emailNudgeDue(user({ joinedHoursAgo: 2 }), now), null);
   assertEquals(emailNudgeDue(user({ joinedHoursAgo: 3 }), now), 1);
   assertEquals(emailNudgeDue(user({ joinedHoursAgo: 40 }), now), 1);
});

Deno.test('emailNudgeDue: second email a day after the first, never a third, never after a week', () => {
   assertEquals(emailNudgeDue(user({ joinedHoursAgo: 30, emails_sent: 1, lastHoursAgo: 23 }), now), null);
   assertEquals(emailNudgeDue(user({ joinedHoursAgo: 30, emails_sent: 1, lastHoursAgo: 24 }), now), 2);
   assertEquals(emailNudgeDue(user({ joinedHoursAgo: 60, emails_sent: 2, lastHoursAgo: 30 }), now), null);
   assertEquals(emailNudgeDue(user({ joinedHoursAgo: 7 * 24 + 1 }), now), null);
});

Deno.test('emailNudgeDue: not once they connected, unsubscribed, or have no real address', () => {
   assertEquals(emailNudgeDue(user({ messenger_verified_at: new Date(now - H).toISOString() }), now), null);
   assertEquals(emailNudgeDue(user({ whatsapp_verified_at: new Date(now - H).toISOString() }), now), null);
   assertEquals(emailNudgeDue(user({ email_unsubscribed_at: new Date(now - H).toISOString() }), now), null);
   assertEquals(emailNudgeDue(user({ email: 'phone_639171234567@moodeng.app' }), now), null);
   assertEquals(emailNudgeDue(user({ email: 'facebook_123@moodeng.app' }), now), null);
   assertEquals(emailNudgeDue(user({ email: null }), now), null);
});

Deno.test('emailNudgeDue: never to someone the "stuck at Messenger" message reached, never to Indonesia', () => {
   assertEquals(emailNudgeDue(user({ messenger_stuck_alerted_at: new Date(now - 2 * H).toISOString() }), now), null);
   assertEquals(emailNudgeDue(user({ messenger_stuck_alerted_at: new Date(now - 60 * H).toISOString() }), now), null);
   assertEquals(emailNudgeDue(user({ market: 'ID' }), now), null);
});

Deno.test('the email: short, their first name, the link, a way to stop, no promise of a loan', () => {
   const links = { continueUrl: 'https://moodeng.app/continue?via=email', unsubscribe: 'https://example.com/unsub?u=1&t=2' };
   const one = buildSignupEmail(1, 'Ana Reyes', links);
   assert(one.text.startsWith('Hi Ana,'));
   assert(one.text.includes(links.continueUrl));
   assert(one.text.includes(links.unsubscribe));
   assert(one.html.includes('unsub?u=1&amp;t=2'));
   for (const mail of [one, buildSignupEmail(2, 'Ana Reyes', links)]) {
      assertEquals(mail.subject, 'Your next step on Moodeng');
      // Connecting is not the last step, and the time is said.
      assert(mail.text.includes('about 30 minutes'));
      assert(!/one step|last step/i.test(mail.text));
   }
   assert(one.text.split(/\s+/).length < 90);
   const two = buildSignupEmail(2, null, links);
   assert(two.text.startsWith('Hi there,'));
   assert(two.text.includes('last reminder'));
   for (const mail of [one, two]) assert(!/approved|guarantee|loan|limit|\$\d/i.test(`${mail.subject} ${mail.text}`));
});

// A stand-in for the database: remembers every write so the dry run can prove it made none.
const fakeDb = (
   people: Array<Record<string, unknown>>,
   switchValue: string | null,
   o: {
      twins?: Array<Record<string, unknown>>;
      interviews?: Array<{ user_id: string }>;
      /** Connected accounts the name search finds, or 'fails'. */
      connected?: Array<Record<string, unknown>> | 'fails';
      counts?: Array<{ user_id: string; sent: number; last_at: string }>;
      /** The first email's row is already there (another run was faster). */
      claimedAlready?: boolean;
      /** Who made a Messenger code in the last day, one answer per time it is asked, or 'fails'. */
      codes?: Array<Array<{ user_id: string }>> | 'fails';
   } = {}
) => {
   let asked = 0;
   const since: string[] = [];
   const writes: Array<{ table: string; values: Record<string, unknown> }> = [];
   const chain = (table: string) => {
      const q: Record<string, unknown> = {};
      let names = false;
      let inserting = false;
      const self = () => q;
      for (const m of ['select', 'eq', 'or', 'is', 'in']) q[m] = self;
      q.gte = (_column: string, value: string) => {
         if (table === 'contact_verification_codes') since.push(value);
         return q;
      };
      // Only the name check leaves one account out.
      q.neq = () => {
         names = true;
         return q;
      };
      q.update = (values: Record<string, unknown>) => {
         writes.push({ table, values });
         return q;
      };
      q.insert = (values: Record<string, unknown>) => {
         inserting = true;
         writes.push({ table, values });
         return q;
      };
      q.maybeSingle = () =>
         Promise.resolve({
            data:
               table === 'telegram_bot_settings'
                  ? switchValue === null
                     ? null
                     : { value: switchValue }
                  : inserting && o.claimedAlready
                    ? null
                    : { id: 'u1' }
         });
      q.then = (resolve: (v: unknown) => unknown) => {
         if (names)
            return resolve(o.connected === 'fails' ? { data: null, error: { message: 'boom' } } : { data: o.connected ?? [], error: null });
         if (table === 'contact_verification_codes')
            return resolve(
               o.codes === 'fails'
                  ? { data: null, error: { message: 'boom' } }
                  : { data: o.codes?.[Math.min(asked++, o.codes.length - 1)] ?? [], error: null }
            );
         const data =
            table === 'users' ? people : table === 'pre_screenings' ? o.interviews : table === 'signup_email_nudges' ? o.counts : [];
         return resolve({ data: data ?? [], error: null });
      };
      return q;
   };
   return { svc: { from: chain, rpc: () => Promise.resolve({ data: o.twins ?? [] }) }, writes, since };
};
const ana = (o: Record<string, unknown> = {}) => ({
   ...user({ joinedHoursAgo: 5 }),
   username: 'borrower-a',
   display_name: 'Ana Reyes',
   facebook_name: null,
   ...o
});
const would = async (db: ReturnType<typeof fakeDb>) =>
   ((await runSignupEmailNudges(db.svc, now, { dry: true })) as { would: Array<Record<string, unknown>> }).would;

Deno.test('dry run: lists who would get which email, writes nothing, works with the switch off', async () => {
   const db = fakeDb([ana()], null);
   const out = (await runSignupEmailNudges(db.svc, now, { dry: true })) as {
      dry: boolean;
      on: boolean;
      would: Array<Record<string, unknown>>;
   };
   assertEquals(out.dry, true);
   assertEquals(out.on, false);
   assertEquals(out.would, [{ user_id: 'u1', username: 'borrower-a', nudge: 1, hours_since_signup: 5 }]);
   assertEquals(db.writes.length, 0);
});

Deno.test('dry run: someone whose other account is already connected gets nothing', async () => {
   const twins = [{ id: 'u2', username: 'borrower-b', messenger_verified_at: '2026-12-01T00:00:00Z', is_guest: false }];
   assertEquals(await would(fakeDb([ana()], 'on', { twins })), []);
});

Deno.test('dry run: the same name on a connected account = no email; a check that fails = no email', async () => {
   const other = (o: Record<string, unknown>) => [{ id: 'u2', display_name: null, facebook_name: null, ...o }];
   assertEquals(await would(fakeDb([ana()], 'on', { connected: other({ display_name: '  ANA   reyes ' }) })), []);
   assertEquals(await would(fakeDb([ana()], 'on', { connected: other({ facebook_name: 'Ana Reyes' }) })), []);
   assertEquals(await would(fakeDb([ana()], 'on', { connected: 'fails' })), []);
   assertEquals(await would(fakeDb([ana()], 'on', { connected: other({ display_name: 'Ana Madeup Reyes' }) })), []);
   // A longer name the wide search also finds is somebody else; one word says too little.
   assertEquals((await would(fakeDb([ana()], 'on', { connected: other({ display_name: 'Ana Reyes Madeup' }) }))).length, 1);
   assertEquals((await would(fakeDb([ana({ display_name: 'Ana' })], 'on', { connected: other({ display_name: 'Ana' }) }))).length, 1);
});

Deno.test('names: first and last word, and a search that is safe to put in a filter', () => {
   assertEquals(nameKeysOf({ display_name: ' Ana  Madeup REYES Jr. ', facebook_name: 'ana reyes' }), ['ana reyes']);
   assertEquals(nameKeysOf({ display_name: 'Ana', facebook_name: null }), []);
   assertEquals(nameSearch('ana reyes'), '%ana%reyes%');
   assertEquals(nameSearch('ana, (peña) 50%_*'), '%ana%pe%a%50%');
   assertEquals(nameSearch('안나 레예스'), null);
});

Deno.test('dry run: someone who started an interview gets nothing (other reminders look after them)', async () => {
   assertEquals(await would(fakeDb([ana()], 'on', { interviews: [{ user_id: 'u1' }] })), []);
});

Deno.test('someone who made a Messenger code in the last day gets nothing: the stuck message looks after them', async () => {
   const mine = [{ user_id: 'u1' }];
   const db = fakeDb([ana()], 'on', { codes: [mine] });
   assertEquals(await would(db), []);
   assertEquals(db.since, [new Date(now - 24 * H).toISOString()]);
   assertEquals((await would(fakeDb([ana()], 'on', { codes: [[]] }))).length, 1);
   // Could not check: nobody gets one this hour.
   await assertRejects(() => runSignupEmailNudges(fakeDb([ana()], 'on', { codes: 'fails' }).svc, now, { dry: true }));
   // Made while the list was being worked through: caught right before sending, nothing claimed.
   const late = fakeDb([ana()], 'on', { codes: [[], mine] });
   assertEquals(await runSignupEmailNudges(late.svc, now), { ok: true, sent: 0, people: [] });
   assertEquals(late.writes.length, 0);
});

Deno.test('dry run: the count comes from its own table; the interview reminders do not matter', async () => {
   const last = (h: number) => new Date(now - h * H).toISOString();
   const old = ana({ created_at: last(60), prescreen_start_nudges: 2 });
   assertEquals((await would(fakeDb([old], 'on')))[0]?.nudge, 1);
   assertEquals((await would(fakeDb([old], 'on', { counts: [{ user_id: 'u1', sent: 1, last_at: last(25) }] })))[0]?.nudge, 2);
   assertEquals(await would(fakeDb([old], 'on', { counts: [{ user_id: 'u1', sent: 1, last_at: last(5) }] })), []);
   assertEquals(await would(fakeDb([old], 'on', { counts: [{ user_id: 'u1', sent: 2, last_at: last(30) }] })), []);
});

Deno.test('real run: a second run that is a moment later sends nothing', async () => {
   const db = fakeDb([ana()], 'on', { claimedAlready: true });
   assertEquals(await runSignupEmailNudges(db.svc, now), { ok: true, sent: 0, people: [] });
   // Only the claim was tried, on its own table: the interview reminders are never touched.
   assertEquals(
      db.writes.map((w) => [w.table, Object.keys(w.values)]),
      [['signup_email_nudges', ['user_id', 'sent', 'last_at']]]
   );
});

Deno.test('real run: nothing while the switch is off or missing, nothing at night', async () => {
   const people = [ana()];
   for (const value of [null, 'off', 'true', '']) {
      const db = fakeDb(people, value);
      assertEquals(await runSignupEmailNudges(db.svc, now), { ok: true, skipped: 'off', sent: 0 });
      assertEquals(db.writes.length, 0);
   }
   const db = fakeDb(people, 'on');
   assertEquals(await runSignupEmailNudges(db.svc, night), { ok: true, skipped: 'night', sent: 0 });
   assertEquals(db.writes.length, 0);
});
