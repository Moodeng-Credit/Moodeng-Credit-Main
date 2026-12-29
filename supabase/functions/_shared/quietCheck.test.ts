import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

Deno.env.set('TELEGRAM_BOT_TOKEN', Deno.env.get('TELEGRAM_BOT_TOKEN') ?? 'test');
const { nineOn, openLines, pauseDay, quietDue, quietText, quietWhatsApp, teamPost } = await import('./quietCheck.ts');
const { MAX_PEOPLE, runQuietCheck } = await import('./quietCheckRun.ts');
const { updateText } = await import('./personUpdate.ts');
type Row = import('./quietCheck.ts').QuietRow;
type Deps = import('./quietCheckRun.ts').Deps;

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// Sunday 27 December 2026, 15:00 in Manila
const NOW = Date.parse('2026-12-27T07:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const row = (o: Partial<Row> = {}): Row => ({
   user_id: 'u1',
   name: 'Maria Test',
   username: 'maria',
   contact_id: 'c1',
   stage: 'interview_open',
   act_at: ago(4 * HOUR),
   wrote_at: ago(4 * HOUR),
   out_at: ago(4 * HOUR),
   told_at: null,
   asks: 0,
   asked_first: null,
   own_asks: 0,
   fails: 0,
   lost: false,
   warned_at: null,
   pause_on: null,
   paused_id: null,
   paused_at: null,
   chat_read: true,
   skip: null,
   ...o
});
const due = (o: Partial<Row> = {}, reach = true) => {
   const d = quietDue(row(o), NOW, reach);
   return d.kind ?? d.why;
};
/** Quiet for `days`, first asked `first` days ago and last told `told` hours ago. */
const quiet = (days: number, first: number, told: number, o: Partial<Row> = {}): Partial<Row> => ({
   act_at: ago(days * DAY),
   wrote_at: ago(days * DAY),
   out_at: ago(told * HOUR),
   told_at: ago(told * HOUR),
   asked_first: ago(first * DAY),
   asks: 1,
   ...o
});

Deno.test('a reminder after 3 quiet hours, not on top of a message of ours, and one a day at the most', () => {
   assertEquals(due(), 'ask');
   assertEquals(due({ act_at: ago(2 * HOUR) }), 'not_quiet_yet');
   assertEquals(due({ out_at: ago(HOUR) }), 'not_quiet_yet');
   assertEquals(due({ out_at: null }), 'ask');
   // A sign-up reminder this morning, then they came back for a moment and stopped again.
   assertEquals(due({ told_at: ago(6 * HOUR) }), 'told_lately');
   assertEquals(due(quiet(1.2, 1, 24)), 'ask');
   assertEquals(due(quiet(2.5, 2, 24, { asks: 2 })), 'asked');
   assertEquals(due({ own_asks: 4 }), 'asked_enough');
});

Deno.test('the warning: 5 days quiet, and 4 days after our first reminder', () => {
   assertEquals(due(quiet(5.1, 4.8, 60, { asks: 2 })), 'warn');
   assertEquals(due(quiet(4.9, 4.8, 40, { asks: 2 })), 'asked');
   // They waited 9 days for us and were asked yesterday: no warning yet, and not asked again.
   assertEquals(due(quiet(9, 1, 24)), 'asked');
   assertEquals(due(quiet(9, 1.5, 24, { asks: 2 })), 'asked');
   // Quiet for days and never reminded: what stopped them comes first.
   assertEquals(due({ act_at: ago(8 * DAY), wrote_at: ago(8 * DAY), out_at: null }), 'help');
   assertEquals(due(quiet(6, 5, 30, { asks: 2 })), 'told_lately');
   // Maybe they asked us something: nobody is warned before their chat was read.
   assertEquals(due(quiet(6, 5, 60, { chat_read: false })), 'chat_not_read');
});

Deno.test('3 quiet days: what stopped you, once, also after two reminders', () => {
   assertEquals(due(quiet(2.9, 2.7, 40, { asks: 2 })), 'asked');
   assertEquals(due(quiet(3.1, 2.9, 40, { asks: 2 })), 'help');
   assertEquals(due(quiet(3.1, 1, 25)), 'help');
   // Sent: nothing more until the warning, and the warning still comes.
   assertEquals(due(quiet(4.2, 4, 22, { asks: 3 })), 'asked');
   assertEquals(due(quiet(5.2, 5, 46, { asks: 3 })), 'warn');
   assertEquals(due(quiet(3.1, 2.9, 10, { asks: 2 })), 'told_lately');
   assertEquals(due(quiet(3.1, 2.9, 40, { asks: 2, own_asks: 4 })), 'asked_enough');
   // Our reader only looks at the last days: a question does not wait for it, like the reminder. A warning does.
   assertEquals(due({ act_at: ago(10 * DAY), wrote_at: ago(10 * DAY), out_at: null, chat_read: false }), 'help');
   for (const lang of ['en', 'fil'] as const) {
      const t = quietText('help', words(lang), 'Maria', null);
      assert(!/•|pause|reject|loan|utang/i.test(t.text), t.text);
      assert(t.text.startsWith('Hi Maria!') && t.button?.path === words(lang).button?.path);
   }
});

Deno.test('the pause: on the day we named, never sooner than two days after the warning', () => {
   const warned = (hours: number, day: string, o: Partial<Row> = {}) =>
      due(quiet(7.2, 6, hours, { warned_at: ago(hours * HOUR), pause_on: day, asks: 3, ...o }));
   assertEquals(warned(50, '2026-12-27'), 'pause');
   assertEquals(warned(50, '2026-12-28'), 'warned');
   assertEquals(warned(40, '2026-12-27'), 'warned');
   assertEquals(warned(50, '2026-12-27', { told_at: ago(3 * HOUR) }), 'told_lately');
   assertEquals(warned(50, '2026-12-27', { chat_read: false }), 'chat_not_read');
   assertEquals(warned(50, '2026-12-27', { paused_id: 'p1' }), 'paused');
   // Warned, and no way to them now: still paused, the warning reached them.
   assertEquals(quietDue(row(quiet(7.2, 6, 50, { warned_at: ago(50 * HOUR), pause_on: '2026-12-27' })), NOW, false).kind, 'pause');
});

Deno.test('the day in the warning is a morning at least 48 hours away', () => {
   for (let h = 0; h < 48; h++) {
      const now = NOW + h * HOUR;
      const day = pauseDay(new Date(now - 5 * DAY).toISOString(), now);
      const left = nineOn(day) - now;
      assert(left >= 2 * DAY && left <= 3 * DAY, `${h}: ${left / HOUR}`);
   }
   // Quiet for long: two days from now, not a day that has passed.
   assertEquals(pauseDay(ago(12 * DAY), NOW), '2026-12-30');
});

Deno.test('no way to them = lost, once; two tries that reached nobody too', () => {
   assertEquals(due({}, false), 'lost');
   assertEquals(due({ lost: true }, false), 'lost');
   assertEquals(quietDue(row({ lost: true }), NOW, false), { kind: null, why: 'lost' });
   assertEquals(due({ fails: 1 }), 'ask');
   assertEquals(quietDue(row({ fails: 2 }), NOW, true).kind, 'lost');
   assertEquals(due({ skip: 'waits_for_us' }), 'waits_for_us');
});

const card = {
   on: true,
   step: 'answer',
   whose: 'them',
   link: '/papers',
   items: [{ label: 'Your latest payslip', kind: 'paper' }],
   have: [],
   progress: null
};
const words = (locale: string) => updateText(card, ['signup'], 'Maria', locale)!;

Deno.test('the words: the reminder is the update itself; the warning names the thing and the day; the pause is not a no', () => {
   assertEquals(quietText('ask', words('en'), 'Maria', null).text, words('en').text);
   assertEquals(openLines(words('en')).length, 2);
   const warn = quietText('warn', words('en'), 'Maria', '2027-01-01');
   assert(warn.text.includes('Your latest payslip') && warn.text.includes('we will pause your application on Friday, January 1'));
   assert(warn.text.includes('not a no'));
   assertEquals(warn.button, { title: 'Continue', path: '/papers' });
   const fil = quietText('warn', words('fil'), null, '2027-01-01');
   assert(fil.text.includes('Ang pinakabagong payslip mo') && fil.text.includes('Enero 1') && !fil.text.includes('We '));
   const pause = quietText('pause', words('en'), 'Maria', null);
   assert(pause.text.includes('This is not a no'));
   for (const lang of ['en', 'fil'])
      for (const kind of ['ask', 'warn', 'pause'] as const) {
         const t = quietText(kind, words(lang), 'Maria', '2027-01-01');
         assert(!/approv|reject(ed)?\b(?!ion)|score|flag|bet/i.test(t.text.replace(/not rejected|hindi ito rejected/gi, '')), t.text);
         // Answers in an unfinished interview start again after 20 hours: never promised.
         assert(!/saved|naka-save/i.test(t.text));
         const wa = quietWhatsApp(kind, t, 'https://x.test/a');
         assert(!wa.includes('\n') && wa.endsWith('https://x.test/a') && !wa.includes('?.'), wa);
      }
});

Deno.test('the post for the team', () => {
   assertEquals(teamPost([], NOW), null);
   const post = teamPost(
      [
         { kind: 'lost', who: 'Ana (@ana)', wroteAt: ago(2 * DAY) },
         { kind: 'lost', who: 'Ben (@ben)', wroteAt: ago(8 * DAY) },
         { kind: 'warn', who: 'Cat (@cat)', ways: ['email'], pauseOn: '2027-01-01' },
         { kind: 'back', who: 'Dan (@dan)' }
      ],
      NOW
   )!;
   assert(post.indexOf('Dan') < post.indexOf('Cat') && post.indexOf('Cat') < post.indexOf('Ana'));
   assert(post.includes('Cat (@cat): on Friday, January 1 (email)'));
   assert(/Ana \(@ana\): until Fri.* 1 Jan/.test(post), post);
   assert(post.includes('Ben (@ben): the 7 days for a reply on Messenger are over'));
});

// ── the run ──

type World = {
   on?: boolean;
   rows?: Row[];
   step?: string;
   cardOf?: Record<string, unknown>;
   settled?: boolean;
   team?: boolean;
   typedAt?: string;
   claim?: boolean;
   reach?: { push?: boolean; email?: boolean };
   wa?: string | null;
   status?: number;
   messenger?: boolean;
   ready?: boolean;
};
const world = (w: World = {}) => {
   const log: string[] = [];
   const claims: Array<Record<string, unknown>> = [];
   const mails: string[][] = [];
   const answer = (data: unknown) => {
      const q: Record<string, unknown> = {
         then: (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null, count: 0 }).then(ok)
      };
      for (const k of ['select', 'eq', 'in', 'is', 'gte', 'gt', 'neq', 'order', 'limit', 'lt']) q[k] = () => q;
      q.maybeSingle = () => Promise.resolve({ data: Array.isArray(data) ? (data[0] ?? null) : data, error: null });
      return q;
   };
   const svc = {
      rpc: (name: string, args: Record<string, unknown>) => {
         if (name === 'quiet_rows') return Promise.resolve({ data: w.rows ?? [row()], error: null });
         if (name === 'messenger_say_once') return Promise.resolve({ data: true, error: null });
         if (name === 'person_update_look')
            return Promise.resolve({
               data: {
                  card: w.cardOf ?? { ...card, step: w.step ?? 'answer' },
                  path: null,
                  reach: { push: w.reach?.push ?? false, email: w.reach?.email ?? false },
                  person: { name: 'Maria Test', locale: 'en', psid: 'c1', email: 'maria@example.com' }
               },
               error: null
            });
         if (name === 'quiet_call_ready')
            return Promise.resolve({ data: w.ready ? [{ user_id: 'u1', missing: ['the bill'] }] : [], error: null });
         if (name === 'quiet_call_claim') {
            log.push('claim:call');
            return Promise.resolve({ data: (w.claim ?? true) ? 'q1' : null, error: null });
         }
         if (name === 'quiet_call_sent') log.push(`call sent:${(args.p_ways as string[]).join('+')}`);
         if (name === 'quiet_claim') {
            log.push(`claim:${args.p_kind}`);
            claims.push(args);
            return Promise.resolve({ data: (w.claim ?? true) ? 'q1' : null, error: null });
         }
         if (name === 'quiet_sent') log.push(`sent:${(args.p_ways as string[]).join('+')}`);
         return Promise.resolve({ data: null, error: null });
      },
      from: (table: string) => {
         if (table === 'telegram_bot_settings') return answer([{ key: 'stuck_post_chat_id', value: (w.on ?? true) ? 'on' : 'off' }]);
         if (table === 'users')
            return answer([
               {
                  id: 'u1',
                  loan_access_status: w.settled ? 'approved' : 'none',
                  blocked_for_good_at: null,
                  display_name: 'Maria Test',
                  whatsapp_contact_id: w.wa ?? null
               }
            ]);
         if (table === 'quiet_steps')
            return {
               update: () => {
                  log.push('pause ended');
                  return answer([{ id: 'p1' }]);
               }
            };
         return { ...answer([]), delete: () => answer([]) };
      }
   };
   const out = {
      messenger: (_c: string, m: { text: string }) => (
         log.push(`messenger:${m.text.slice(0, 20)}`),
         Promise.resolve({ ok: w.messenger ?? true })
      ),
      contact: () => Promise.resolve({ status: w.status ?? 1 }),
      push: () => (log.push('push'), Promise.resolve({ sent: 1 })),
      whatsapp: () => (log.push('whatsapp'), Promise.resolve({ ok: true })),
      email: (...a: string[]) => (log.push('email'), mails.push(a), Promise.resolve()),
      telegram: (_c: string, text: string) => (log.push(`team:${text}`), Promise.resolve()),
      adminChat: () => Promise.resolve('1'),
      teamStepIn: (_s: unknown, _c: string, since: string) =>
         Promise.resolve(w.team ?? (w.typedAt ? Date.parse(w.typedAt) > Date.parse(since) : false)),
      unsubscribe: () => Promise.resolve('https://x.test/stop?u=1&t=2')
   } as unknown as Deps;
   return { svc, out, log, claims, mails };
};
const CLOSED = { act_at: ago(1.5 * DAY), wrote_at: ago(1.5 * DAY), out_at: null };

Deno.test('off, and at night: nothing', async () => {
   const a = world({ on: false });
   assertEquals(await runQuietCheck(a.svc, {}, NOW, a.out), { ok: true, skipped: 'off' });
   const b = world();
   assertEquals(await runQuietCheck(b.svc, {}, Date.parse('2026-12-27T14:00:00Z'), b.out), { ok: true, skipped: 'night' });
   assertEquals([...a.log, ...b.log], []);
});

Deno.test('an open chat: Messenger only, claimed before it goes out, no post for a reminder', async () => {
   const a = world({ reach: { push: true, email: true } });
   const r = await runQuietCheck(a.svc, {}, NOW, a.out);
   assertEquals(r.asked, 1);
   assertEquals(a.log, ['claim:ask', 'messenger:Hi Maria! An update ', 'sent:Messenger']);
   assertEquals(a.claims[0].p_act, row().act_at);
});

Deno.test('what stopped you: an ask for the database, counted apart, no post for the team', async () => {
   const a = world({ rows: [row(quiet(3.2, 3, 40, { asks: 2 }))], reach: { email: true } });
   const r = await runQuietCheck(a.svc, {}, NOW, a.out);
   assertEquals([r.asked, r.asked_what_stopped], [0, 1]);
   assertEquals(a.log, ['claim:ask', 'email', 'sent:email']);
   assertEquals(a.mails[0][1], 'What stopped you?');
});

Deno.test('a closed chat: a notification with an email; WhatsApp instead of the email', async () => {
   const a = world({ rows: [row(CLOSED)], reach: { push: true, email: true } });
   await runQuietCheck(a.svc, {}, NOW, a.out);
   assertEquals(a.log, ['claim:ask', 'push', 'email', 'sent:push+email']);
   assert(a.mails[0][3].includes('https://x.test/stop?u=1&amp;t=2') && a.mails[0][2].includes('/papers'));
   const b = world({ rows: [row(CLOSED)], reach: { push: true, email: true }, wa: 'wa1' });
   await runQuietCheck(b.svc, {}, NOW, b.out);
   assertEquals(b.log, ['claim:ask', 'push', 'whatsapp', 'sent:push+WhatsApp']);
   // Messenger says no after all: the other ways.
   const c = world({ messenger: false, reach: { email: true } });
   await runQuietCheck(c.svc, {}, NOW, c.out);
   assertEquals(c.log.slice(-2), ['email', 'sent:email']);
});

Deno.test('nobody can be reached: no message, the team is told; someone who told SendPulse to stop gets no email', async () => {
   const a = world({ rows: [row(CLOSED)] });
   const r = await runQuietCheck(a.svc, {}, NOW, a.out);
   assertEquals(r.lost, 1);
   assertEquals(a.log.length, 2);
   assertEquals(a.log[0], 'claim:lost');
   assert(a.log[1].startsWith('team:📵') && a.log[1].includes('Maria Test (@maria)'));
   const b = world({ rows: [row(CLOSED)], reach: { email: true }, status: 2 });
   await runQuietCheck(b.svc, {}, NOW, b.out);
   assertEquals(b.log[0], 'claim:lost');
});

Deno.test('a message the team wrote by hand holds the reminder for 20 hours', async () => {
   const run = async (hours: number) => {
      const a = world({ typedAt: new Date(NOW - hours * 3600_000).toISOString() });
      await runQuietCheck(a.svc, {}, NOW, a.out);
      return a.log.length;
   };
   assertEquals([await run(1), await run(3), await run(19.9)], [0, 0, 0]);
   assert((await run(20.1)) > 0);
});

Deno.test('our turn, settled, the team is in the chat, or somebody was faster: nothing goes out', async () => {
   for (const w of [{ step: 'reading' }, { cardOf: { on: false } }, { settled: true }, { team: true }] as World[]) {
      const a = world(w);
      await runQuietCheck(a.svc, {}, NOW, a.out);
      assertEquals(a.log, [], JSON.stringify(w));
   }
   const b = world({ claim: false });
   await runQuietCheck(b.svc, {}, NOW, b.out);
   assertEquals(b.log, ['claim:ask']);
});

Deno.test('the warning and the pause are posted; the claim keeps the day', async () => {
   const a = world({ rows: [row(quiet(5.5, 5, 70, { asks: 2 }))], reach: { email: true } });
   await runQuietCheck(a.svc, {}, NOW, a.out);
   assertEquals(a.claims[0].p_kind, 'warn');
   assertEquals(a.claims[0].p_pause_on, '2026-12-30');
   assert(a.log.at(-1)!.includes('on Wednesday, December 30 (email)'));
   assert(a.mails[0][2].includes('on Wednesday, December 30'));
   const b = world({ rows: [row(quiet(7.5, 7, 60, { warned_at: ago(60 * HOUR), pause_on: '2026-12-27' }))] });
   const r = await runQuietCheck(b.svc, {}, NOW, b.out);
   assertEquals(r.paused, 1);
   assert(b.log.at(-1)!.includes('⏸') && b.log.at(-1)!.includes('did not reach them'));
});

Deno.test('back after a pause: it ends and the team hears it; still quiet: it stays', async () => {
   const a = world({ rows: [row({ paused_id: 'p1', paused_at: ago(2 * DAY), act_at: ago(HOUR) })] });
   const r = await runQuietCheck(a.svc, {}, NOW, a.out);
   assertEquals(r.back, 1);
   assertEquals(a.log[0], 'pause ended');
   assert(a.log[1].startsWith('team:👋'));
   const b = world({ rows: [row({ paused_id: 'p1', paused_at: ago(2 * DAY), act_at: ago(9 * DAY) })] });
   await runQuietCheck(b.svc, {}, NOW, b.out);
   assertEquals(b.log, []);
   // We decided on them in the meantime: over, and nothing to post.
   const c = world({ rows: [row({ paused_id: 'p1', paused_at: ago(2 * DAY), act_at: ago(9 * DAY), skip: 'settled' })] });
   await runQuietCheck(c.svc, {}, NOW, c.out);
   assertEquals(c.log, ['pause ended']);
});

Deno.test('a dry look sends and saves nothing; a run writes to so many at the most', async () => {
   const a = world({ rows: [row(), row({ ...CLOSED, user_id: 'u2' })], reach: { email: true } });
   const r = await runQuietCheck(a.svc, { dry: true }, NOW, a.out);
   assertEquals(a.log, []);
   assertEquals(
      (r.results as Array<{ ways?: string[] }>).map((x) => x.ways),
      [['Messenger'], ['email']]
   );
   const many = world({ rows: Array.from({ length: 14 }, (_, i) => row({ user_id: `u${i}`, contact_id: `c${i}` })) });
   const m = await runQuietCheck(many.svc, {}, NOW, many.out);
   assertEquals([m.asked, m.later], [MAX_PEOPLE, 14 - MAX_PEOPLE]);
});

const HALF_DAY = {
   stage: 'decision',
   act_at: ago(16 * HOUR),
   wrote_at: ago(16 * HOUR),
   out_at: ago(12.5 * HOUR),
   told_at: ago(12.5 * HOUR),
   asks: 1
};

Deno.test('the call: 12 hours quiet and nothing from us either, only with most papers in', () => {
   const most = { ...HALF_DAY, call_missing: ['the bill'] };
   assertEquals(due(most), 'call');
   assertEquals(due({ ...HALF_DAY }), 'told_lately');
   assertEquals(due({ ...most, call_missing: [] }), 'told_lately');
   assertEquals(due({ ...most, told_at: ago(11 * HOUR) }), 'told_lately');
   assertEquals(due({ ...most, act_at: ago(11 * HOUR), told_at: null }), 'ask');
   // Maybe they wrote us the answer, one of us is in the chat, or they are paused.
   assertEquals(due({ ...most, chat_read: false }), 'chat_not_read');
   assertEquals(due({ ...most, skip: 'team_in_chat' }), 'team_in_chat');
   assertEquals(due({ ...most, paused_id: 'p1' }), 'paused');
   // Quiet for days: the call comes before the warning, never after it.
   assertEquals(due({ ...quiet(6, 5, 60, { asks: 2 }), call_missing: ['the bill'] }), 'call');
   assertEquals(
      due({ ...quiet(6, 5, 60, { asks: 3, warned_at: ago(10 * HOUR), pause_on: '2026-12-29' }), call_missing: ['the bill'] }),
      'warned'
   );
   assertEquals(due(most, false), 'told_lately');
});

Deno.test('the words of the call: the booking page, no promise of a loan, no list of papers', () => {
   for (const locale of ['en', 'fil']) {
      const w = updateText({ on: true, step: 'answer', whose: 'you', items: [{ label: 'The bill' }] }, [], 'Maria', locale)!;
      const t = quietText('call', w, 'Maria', null);
      assertEquals(t.button?.path, '/onboarding/connect');
      assert(!/approved|loan|bill/i.test(t.text + t.short + t.title), t.text);
      assert(t.text.startsWith('Hi Maria!') && t.text.includes('15'));
   }
});

Deno.test('the call goes out once, claimed with its yes, and the team hears what is missing', async () => {
   const a = world({ rows: [row(HALF_DAY)], ready: true });
   const r = await runQuietCheck(a.svc, {}, NOW, a.out);
   assertEquals([r.offered_call, r.asked], [1, 0]);
   assertEquals(a.log.slice(0, 3), ['claim:call', 'messenger:Hi Maria! You are al', 'call sent:Messenger']);
   assert(a.log[3].includes('📞') && a.log[3].includes('still missing the bill (Messenger)') && a.log[3].includes('/admin/user/u1'));
   const b = world({ rows: [row(HALF_DAY)], ready: true, claim: false });
   await runQuietCheck(b.svc, {}, NOW, b.out);
   assertEquals(b.log, ['claim:call']);
   // Our turn: no offer.
   const c = world({ rows: [row(HALF_DAY)], ready: true, step: 'reading' });
   await runQuietCheck(c.svc, {}, NOW, c.out);
   assertEquals(c.log, []);
   const d = world({ rows: [row(HALF_DAY)], ready: true });
   await runQuietCheck(d.svc, { dry: true }, NOW, d.out);
   assertEquals(d.log, []);
});

Deno.test('graded and no yes or no from us: the reminder that names what is theirs still goes out, nothing after it', async () => {
   // The reminder, as for anyone: their card names a paper that is theirs to send.
   assertEquals(due({ ...CLOSED, stage: 'decision' }), 'ask');
   const later: Array<[Partial<Row>, string]> = [
      [quiet(3.2, 3, 40, { asks: 2 }), 'help'],
      [quiet(5.5, 5, 70, { asks: 2 }), 'warn'],
      [quiet(7.5, 7, 60, { warned_at: ago(60 * HOUR), pause_on: '2026-12-27' }), 'pause']
   ];
   for (const [o, kind] of later) {
      assertEquals(due({ ...o, stage: 'decision' }), 'our_turn', kind);
      const ours = world({ rows: [row({ ...o, stage: 'decision' })], reach: { email: true } });
      await runQuietCheck(ours.svc, {}, NOW, ours.out);
      assertEquals(ours.log, [], kind);
      // The same person after we asked them something: their move, as before.
      assertEquals(due({ ...o, stage: 'asked' }), kind);
   }
   // Nobody can reach them: not "lost", the wait is ours too.
   assertEquals(due({ ...CLOSED, stage: 'decision' }, false), 'our_turn');
});
