import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { feedReminderText, runFeedReminders } from './feedReminder.ts';

// Made-up people only.

Deno.test('feed reminder text: today is day streak + 1; Filipino for fil / tl accounts; no limit, tier or chance', () => {
   assertEquals(feedReminderText(4, 'en'), 'Moodeng is hungry 🥖 Come feed her: day 5 of your streak.');
   assertEquals(feedReminderText(2, 'fil'), 'Gutom na si Moodeng 🥖 Pakainin mo siya: araw 3 ng streak mo.');
   assertEquals(feedReminderText(2, null).startsWith('Moodeng is hungry'), true);
   assertEquals(/limit|tier|%|chance|\$/i.test(feedReminderText(9, 'en') + feedReminderText(9, 'fil')), false);
});

// A tiny stand-in for the client: records the calls, answers what the test says.
const fakeSvc = (
   opts: { rows?: unknown[]; claim?: (user: string) => boolean; error?: { message: string } | null; sweep?: unknown } = {}
) => {
   const calls: string[] = [];
   const rpc = (name: string, args?: Record<string, unknown>) => {
      calls.push(`rpc:${name}${args?.p_user ? `:${args.p_user}` : ''}`);
      if (opts.error) return Promise.resolve({ data: null, error: opts.error });
      if (name === 'feed_reminder_candidates') return Promise.resolve({ data: opts.rows ?? [], error: null });
      if (name === 'feed_reminder_claim')
         return Promise.resolve({ data: opts.claim ? opts.claim(String(args?.p_user)) : true, error: null });
      if (name === 'pandesal_retention_sweep') {
         if (opts.sweep === 'throw') throw new Error('network');
         return Promise.resolve({ data: opts.sweep ?? null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
   };
   return { calls, svc: { rpc } };
};
const people = [
   { user_id: 'user-a', streak: 3, messenger_psid: 'psid-a', locale: 'en' },
   { user_id: 'user-b', streak: 7, messenger_psid: 'psid-b', locale: 'fil' },
   { user_id: 'user-c', streak: 2, messenger_psid: null, locale: 'en' }
];

Deno.test('feed reminders: switched off or not deployed (the list call errors) sends nothing', async () => {
   const sent: string[] = [];
   const { svc } = fakeSvc({ error: { message: 'function public.feed_reminder_candidates does not exist' } });
   const out = await runFeedReminders(svc, {}, (psid) => (sent.push(psid), Promise.resolve({ ok: true })));
   assertEquals(out.ok, false);
   assertEquals(sent, []);
});

Deno.test('feed reminders: an empty list sends nothing and claims nothing', async () => {
   const { svc, calls } = fakeSvc({ rows: [] });
   assertEquals(await runFeedReminders(svc, {}, () => Promise.resolve({ ok: true })), { ok: true, sent: 0 });
   assertEquals(calls, ['rpc:pandesal_retention_sweep', 'rpc:feed_reminder_candidates']);
});

Deno.test('feed reminders: a dry run lists who would be reminded, claims nothing, sends nothing', async () => {
   const sent: string[] = [];
   const { svc, calls } = fakeSvc({ rows: people });
   const out = await runFeedReminders(svc, { dry: true }, (psid) => (sent.push(psid), Promise.resolve({ ok: true })));
   assertEquals(out, { ok: true, sent: 0, would: ['user-a', 'user-b', 'user-c'] });
   assertEquals(calls, ['rpc:feed_reminder_candidates']);
   assertEquals(sent, []);
});

Deno.test('feed reminders: each one is claimed first; only a claimed one is sent; no Messenger id = skipped', async () => {
   const sent: string[] = [];
   const { svc, calls } = fakeSvc({ rows: people, claim: (user) => user !== 'user-b' });
   const out = await runFeedReminders(svc, {}, (psid, content) => (sent.push(`${psid}|${content.text}`), Promise.resolve({ ok: true })));
   assertEquals(out, { ok: true, sent: 1 });
   assertEquals(calls, [
      'rpc:pandesal_retention_sweep',
      'rpc:feed_reminder_candidates',
      'rpc:feed_reminder_claim:user-a',
      'rpc:feed_reminder_claim:user-b'
   ]);
   assertEquals(sent, ['psid-a|Moodeng is hungry 🥖 Come feed her: day 4 of your streak.']);
});

Deno.test('feed reminders: a failed or throwing send is counted, never thrown, and the run goes on', async () => {
   const { svc } = fakeSvc({ rows: people.slice(0, 2) });
   let n = 0;
   const out = await runFeedReminders(svc, {}, () => (++n === 1 ? Promise.reject(new Error('network')) : Promise.resolve({ ok: true })));
   assertEquals(out, { ok: true, sent: 1, failed: 1 });
});

Deno.test(
   'retention sweep: runs on every real run (its answer is passed on), never on a dry run, and a failing sweep never stops the reminders',
   async () => {
      const swept = { ok: true, events: 3, logs: 1, trades: 0 };
      const a = fakeSvc({ rows: [], sweep: swept });
      assertEquals(await runFeedReminders(a.svc, {}, () => Promise.resolve({ ok: true })), { ok: true, sent: 0, swept });
      const b = fakeSvc({ rows: people.slice(0, 1), sweep: 'throw' });
      assertEquals(await runFeedReminders(b.svc, {}, () => Promise.resolve({ ok: true })), { ok: true, sent: 1 });
      const c = fakeSvc({ rows: people, sweep: swept });
      await runFeedReminders(c.svc, { dry: true }, () => Promise.resolve({ ok: true }));
      assertEquals(c.calls.includes('rpc:pandesal_retention_sweep'), false);
   }
);
