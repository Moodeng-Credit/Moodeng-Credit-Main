import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { remindLaterText, remindSkipReason, runIntakeRemindLater } from './intakeRemindLater.ts';

// Made-up ids only. 2026-12-30 14:00 Manila (daytime).
const NOW = Date.parse('2026-12-30T06:00:00Z');
const NIGHT = Date.parse('2026-12-30T15:30:00Z'); // 23:30 Manila
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const D = 86_400_000;

const person = (id: string, over: Record<string, unknown> = {}) => ({
   id,
   username: id,
   display_name: 'Test Person',
   messenger_psid: `psid-${id}`,
   preferred_locale: 'en',
   loan_access_status: 'rejected',
   account_status: 'active',
   is_test: false,
   ghosted_at: null,
   blocked_for_good_at: null,
   ...over
});
const row = (id: string, user: string | null, remindAt: string | null, over: Record<string, unknown> = {}) => ({
   id,
   user_id: user,
   name: 'Test Person',
   intake_remind_at: remindAt,
   intake_reminded_at: null,
   intake_remind_result: null,
   ...over
});

const harness = (sendAnswer: (to: string) => { ok: boolean; reason?: string }) => {
   const sent: Array<{ to: string; text?: string }> = [];
   const posts: Array<{ chat: string; text: string; about: string[] }> = [];
   return {
      sent,
      posts,
      deps: {
         send: ((to: string | null | undefined, c: { text?: string }) => {
            sent.push({ to: String(to), text: c.text });
            return Promise.resolve(sendAnswer(String(to)));
         }) as never,
         post: (chat: string, text: string, o: { aboutUserIds: string[] }) => {
            posts.push({ chat, text, about: o.aboutUserIds });
            return Promise.resolve(null);
         },
         adminChat: () => Promise.resolve('team-chat')
      }
   };
};

Deno.test('remind later: a due row inside the 24 hours is sent once, saved as sent, and the team is told', async () => {
   const svc = fakeSvc({
      telegram_bot_settings: [],
      pre_screenings: [row('ps-1', 'u1', iso(D)), row('ps-future', 'u2', iso(-5 * D)), row('ps-never', 'u3', null)],
      users: [person('u1'), person('u2'), person('u3')]
   });
   const h = harness(() => ({ ok: true }));
   const out = await runIntakeRemindLater(svc as never, NOW, {}, h.deps);
   assertEquals(out.sent, 1);
   assertEquals(h.sent.length, 1);
   assertEquals(h.sent[0].to, 'psid-u1');
   assert(h.sent[0].text?.includes('You asked us to remind you'));
   assertEquals(svc.rows.pre_screenings[0].intake_remind_result, 'sent');
   assert(svc.rows.pre_screenings[0].intake_reminded_at);
   // not due yet / never asked: untouched
   assertEquals(svc.rows.pre_screenings[1].intake_reminded_at, null);
   assertEquals(svc.rows.pre_screenings[2].intake_reminded_at, null);
   assertEquals(h.posts.length, 1);
   assert(h.posts[0].text.includes('@u1') && h.posts[0].text.includes('sent on Messenger'));
   assertEquals(h.posts[0].about, ['u1']);
   // a second run finds nothing: one reminder, ever
   const again = await runIntakeRemindLater(svc as never, NOW + 3_600_000, {}, h.deps);
   assertEquals(again.sent, 0);
   assertEquals(h.sent.length, 1);
});

Deno.test('remind later: outside the 24 hours nothing is sent, the row says so, the team line says so, and it is not tried again', async () => {
   const svc = fakeSvc({ telegram_bot_settings: [], pre_screenings: [row('ps-1', 'u1', iso(D))], users: [person('u1')] });
   const h = harness(() => ({ ok: false, reason: 'send_failed' }));
   const out = await runIntakeRemindLater(svc as never, NOW, {}, h.deps);
   assertEquals(out.sent, 0);
   assertEquals(out.not_sent, 1);
   assertEquals(svc.rows.pre_screenings[0].intake_remind_result, 'not_sent:outside_24h_or_refused');
   assert(h.posts[0].text.includes('nothing sent (outside 24h or refused)'));
   await runIntakeRemindLater(svc as never, NOW + 3_600_000, {}, h.deps);
   assertEquals(h.sent.length, 1);
});

Deno.test('remind later: no Messenger, blocked, approved since, test account and no account are never messaged', async () => {
   const svc = fakeSvc({
      telegram_bot_settings: [],
      pre_screenings: [
         row('ps-nomsg', 'u1', iso(D)),
         row('ps-ghost', 'u2', iso(D)),
         row('ps-approved', 'u3', iso(D)),
         row('ps-test', 'u4', iso(D)),
         row('ps-anon', null, iso(D))
      ],
      users: [
         person('u1', { messenger_psid: null }),
         person('u2', { ghosted_at: iso(2 * D) }),
         person('u3', { loan_access_status: 'approved' }),
         person('u4', { is_test: true })
      ]
   });
   const h = harness(() => ({ ok: true }));
   const out = await runIntakeRemindLater(svc as never, NOW, {}, h.deps);
   assertEquals(h.sent.length, 0);
   assertEquals(out.sent, 0);
   assertEquals(
      svc.rows.pre_screenings.map((r) => r.intake_remind_result),
      ['not_sent:no_messenger', 'skipped:blocked', 'skipped:approved_since', 'skipped:test_account', 'skipped:no_account']
   );
   // the team hears only about the one a person could still help (skipped ones are not listed)
   assertEquals(h.posts.length, 1);
   assert(h.posts[0].text.includes('@u1') && !h.posts[0].text.includes('@u2') && !h.posts[0].text.includes('@u3'));
});

Deno.test('remind later: switch off, night, and dry run send nothing and claim nothing', async () => {
   const fresh = (settings: Array<Record<string, unknown>> = []) =>
      fakeSvc({ telegram_bot_settings: settings, pre_screenings: [row('ps-1', 'u1', iso(D))], users: [person('u1')] });
   const h = harness(() => ({ ok: true }));
   const off = fresh([{ key: 'intake_remind_later', value: 'OFF ' }]);
   assertEquals((await runIntakeRemindLater(off as never, NOW, {}, h.deps)).skipped, 'off');
   const night = fresh();
   assertEquals((await runIntakeRemindLater(night as never, NIGHT, {}, h.deps)).skipped, 'night');
   const dry = fresh();
   const out = (await runIntakeRemindLater(dry as never, NOW, { dry: true }, h.deps)) as { would?: Array<{ pre_screening: string; messenger: boolean }> };
   assertEquals(out.would?.length, 1);
   assertEquals(out.would?.[0].messenger, true);
   assertEquals(h.sent.length, 0);
   for (const svc of [off, night, dry]) assertEquals(svc.rows.pre_screenings[0].intake_reminded_at, null);
});

Deno.test('remind later: the text asks them to reply (the team reopens), no amounts, no link, Filipino for a Filipino account', () => {
   const en = remindLaterText('en', 'Ana');
   assert(en.startsWith('Hi Ana!') && en.includes('reply here'));
   assert(!/\$|₱|https?:/.test(en));
   const fil = remindLaterText('fil', null);
   assert(fil.startsWith('Hi!') && fil !== remindLaterText('en', null));
   assertEquals(remindSkipReason(null), 'no_account');
});

Deno.test('remind later: not on a Manila day they already got a "no papers" message; sent on a later run', async () => {
   const svc = fakeSvc({
      telegram_bot_settings: [],
      pre_screenings: [row('ps-1', 'u1', iso(D))],
      users: [person('u1')],
      signup_no_papers_steps: [{ id: 'np-1', user_id: 'u1', step: 'day2', claimed_at: iso(2 * 3_600_000) }]
   });
   const h = harness(() => ({ ok: true }));
   const out = await runIntakeRemindLater(svc as never, NOW, {}, h.deps);
   assertEquals(out.sent ?? 0, 0);
   assertEquals(h.sent.length, 0);
   assertEquals(svc.rows.pre_screenings[0].intake_reminded_at, null);
   // The next Manila day: it goes.
   const next = await runIntakeRemindLater(svc as never, NOW + D, {}, h.deps);
   assertEquals(next.sent, 1);
});
