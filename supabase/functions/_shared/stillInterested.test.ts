import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';

Deno.env.set('TELEGRAM_BOT_TOKEN', Deno.env.get('TELEGRAM_BOT_TOKEN') ?? 'test');
const { askText, asksAt, BUTTONS, lastChatMoment, noText, tapAnswer, teamText, timeToAsk, typedAnswer, yesText } =
   await import('./stillInterested.ts');
const { answerStillInterested, askOne, runStillInterested } = await import('./stillInterestedRun.ts');
const { askStillInterested, handleStillInterested } = await import('./stillInterestedCall.ts');
const { updateText } = await import('./personUpdate.ts');
type Deps = import('./stillInterestedRun.ts').Deps;

const HOUR = 3600_000;
const manila = (t: string) => Date.parse(`${t}:00+08:00`);
const iso = (ms: number) => new Date(ms).toISOString();

Deno.test('the buttons fit Facebook (20 characters) and each title is read back', () => {
   for (const lang of ['en', 'fil'] as const)
      for (const a of ['yes', 'no'] as const) {
         assert(BUTTONS[lang][a].length <= 20, BUTTONS[lang][a]);
         assertEquals(tapAnswer(BUTTONS[lang][a]), a);
      }
   for (const t of ['yes', '1 ✅ Yes, arrived', '✅ Yes', '', null]) assertEquals(tapAnswer(t), null);
});

Deno.test('typed by hand: only a whole short answer', () => {
   for (const t of [
      'Yes',
      'yes po',
      'Opo',
      'oo po',
      "I'm still interested",
      'Yes still interested po',
      'interested pa po ako',
      'interesado pa po',
      'Yes maam'
   ])
      assertEquals(typedAnswer(t), 'yes', t);
   for (const t of [
      'No',
      'hindi na po',
      'Not anymore',
      'not interested',
      'No longer interested',
      'hindi na po ako interesado',
      'im not interested anymore'
   ])
      assertEquals(typedAnswer(t), 'no', t);
   for (const t of [
      'yes I sent my payslip already',
      'when is my loan',
      'ok',
      '1',
      'yes but not today',
      'no payslip po',
      'hindi ko po ma open'
   ])
      assertEquals(typedAnswer(t), null, t);
});

Deno.test('when: the last two daytime hours before the chat closes, never at night', () => {
   // wrote 14:00 → our cut-off is 13:00 the next day
   const wrote = manila('2026-12-20T14:00');
   assertEquals(lastChatMoment(wrote), manila('2026-12-21T13:00'));
   assertEquals(
      [
         manila('2026-12-20T20:00'),
         manila('2026-12-21T10:59'),
         manila('2026-12-21T11:00'),
         manila('2026-12-21T12:59'),
         manila('2026-12-21T13:00')
      ].map((n) => timeToAsk(wrote, n)),
      [false, false, true, true, false]
   );
   // wrote 09:00 → closes at 08:00: asked the evening before
   assertEquals(
      [manila('2026-12-20T18:50'), manila('2026-12-20T19:10'), manila('2026-12-20T21:00'), manila('2026-12-21T07:30')].map((n) =>
         timeToAsk(manila('2026-12-20T09:00'), n)
      ),
      [false, true, false, false]
   );
});

Deno.test('steps: while it is being decided, not after our yes, a no or with a call booked', () => {
   for (const s of ['start_interview', 'reading', 'answer', 'cannot_get', 'call_done', 'book_call']) assert(asksAt(s), s);
   for (const s of [
      'call_booked',
      'request',
      'finish_request',
      'send_papers',
      'team_check',
      'on_board',
      'request_ended',
      'answer_again',
      'closed',
      '',
      null
   ])
      assert(!asksAt(s), String(s));
});

const answerCard = {
   on: true,
   step: 'answer',
   link: '/papers',
   items: [{ label: 'One month of GCash or bank history', kind: 'paper' }],
   have: [{ label: 'Your latest payslip', state: 'done' }]
};

Deno.test('the words: where they stand, the link, then the question last', () => {
   const w = updateText(answerCard, ['signup', 'messenger', 'interview'], 'Ana', 'en')!;
   const text = askText({
      lang: 'en',
      first: 'Ana',
      status: w.text,
      next: { title: w.button!.title, url: 'https://moodeng.app/papers', hint: false },
      short: false
   });
   assert(text.startsWith('Hi Ana! An update on your Moodeng application.\n\n✅ Done: sign-up, Messenger, interview, Your latest payslip'));
   assert(text.includes('• One month of GCash or bank history\n\nOpen it: https://moodeng.app/papers\n\nAre you still interested?'));
   assert(!text.includes('just reply here'));
   const short = askText({ lang: 'fil', first: null, status: w.text, next: null, short: true });
   assert(short.startsWith('Hi! Tungkol sa Moodeng application mo') && !short.includes('✅'));
   for (const t of [text, short, yesText('en', null), noText('en'), noText('fil'), teamText('Ana', 'start_interview')])
      assert(!/\bnull\b|undefined/.test(t) && t.length < 1900);
});

const NOW = manila('2026-12-21T12:00');
const WROTE = manila('2026-12-20T14:00');
type Row = Record<string, unknown>;
const world = (
   o: {
      on?: boolean;
      row?: Row;
      card?: Row;
      path?: Row;
      user?: Row;
      team?: boolean;
      sendOk?: boolean;
      /** Why a send with sendOk: false failed. */
      why?: string;
      asked?: Row[];
      out?: string | null;
   } = {}
) => {
   const said = new Set<string>();
   const sent: Array<{ to: string; text: string; quickReplies?: string[]; card?: { button?: { url: string } } }> = [];
   const team: string[] = [];
   const row = {
      user_id: 'u1',
      contact_id: 'c1',
      last_wrote: iso(WROTE),
      last_out: null,
      asked: 0,
      last_step: null,
      told_at: null,
      skip: null,
      ...o.row
   };
   const base = fakeSvc({
      telegram_bot_settings: [
         ...(o.on === false ? [] : [{ key: 'still_interested', value: 'on' }]),
         { key: 'kyc_alert_chat_id', value: 'team' }
      ],
      users: [{ id: 'u1', username: 'ana', display_name: 'Ana Cruz', loan_access_status: 'none', blocked_for_good_at: null, ...o.user }],
      still_interested: (o.asked ?? []) as Row[],
      messenger_contacts: [{ contact_id: 'c1', last_out_at: o.out === undefined ? null : o.out }],
      messenger_said: [],
      signup_no_papers_steps: [],
      unfinished_signup_nudges: []
   });
   const svc = {
      ...base,
      rpc: (fn: string, args: Record<string, unknown>) => {
         if (fn === 'messenger_say_once') {
            const key = `${args.p_contact} ${args.p_key}`;
            const yes = !said.has(key);
            said.add(key);
            return Promise.resolve({ data: yes, error: null });
         }
         if (fn === 'still_interested_rows') return Promise.resolve({ data: [row], error: null });
         if (fn === 'person_update_look')
            return Promise.resolve({
               data: {
                  card: { ...answerCard, ...o.card },
                  path: { papers: [], papers_pass: true, ...o.path },
                  reach: { messenger: true },
                  person: { name: 'Ana Cruz', locale: 'en', psid: 'c1' }
               },
               error: null
            });
         return Promise.resolve({ data: null, error: null });
      },
      from: (t: string) => {
         if (t === 'messenger_said') {
            const eqs: string[] = [];
            const b = {
               delete: () => b,
               eq: (_: string, v: string) => (eqs.push(v), b),
               then: (ok: (v: unknown) => void) => (said.delete(eqs.join(' ')), ok({ error: null }))
            };
            return b;
         }
         const q = base.from(t) as Record<string, unknown>;
         if (t === 'still_interested') {
            q.insert = (v: Row) => {
               const saved = { id: `ask${base.rows.still_interested.length + 1}`, answer: null, asked_at: iso(NOW), ...v };
               base.rows.still_interested.push(saved);
               return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: saved.id }, error: null }) }) };
            };
            q.delete = () => ({
               eq: (_: string, id: string) => (
                  (base.rows.still_interested = base.rows.still_interested.filter((r) => r.id !== id)),
                  Promise.resolve({ error: null })
               )
            });
         }
         return q;
      }
   };
   const out = {
      send: (to: string, c: Record<string, unknown>) => (
         sent.push({ to, ...c } as never),
         Promise.resolve(o.sendOk === false ? { ok: false, reason: o.why ?? 'send_failed' } : { ok: true })
      ),
      teamStepIn: () => Promise.resolve(Boolean(o.team)),
      telegram: (_: string, t: string) => (team.push(t), Promise.resolve({})),
      discord: () => Promise.resolve(null)
   } as unknown as Deps;
   return { svc, out, sent, team, said, saved: () => base.rows.still_interested as Row[] };
};
/** person-update's door, without the network. */
const door = (w: ReturnType<typeof world>) => async (b: Record<string, unknown>) =>
   typeof b.ask === 'string'
      ? { ok: true, asked: (await askOne(w.svc, b.ask, NOW, w.out)).asked }
      : await answerStillInterested(w.svc, String(b.answered), b.answer as 'yes' | 'no', b.first_no === true, NOW, w.out);
const run = (w: ReturnType<typeof world>, now = NOW, o = {}) =>
   runStillInterested(w.svc, o, now, w.out) as Promise<{
      asked?: number;
      skipped?: string;
      results?: Array<{ why?: string; text?: string }>;
   }>;

Deno.test('run: asks once, with two buttons and no card after it, and writes down when the chat would have closed', async () => {
   const w = world();
   assertEquals((await run(w)).asked, 1);
   assertEquals(w.sent.length, 1);
   assertEquals(w.sent[0].quickReplies, ['✅ Yes, interested', '❌ Not anymore']);
   assertEquals(w.sent[0].card, undefined);
   assertEquals([w.saved().length, w.saved()[0].step, w.saved()[0].chat_closes_at], [1, 'answer', iso(WROTE + 24 * HOUR)]);
   assertEquals((await run(w)).asked, 0);
   assertEquals(w.sent.length, 1);
});

Deno.test(
   'run: nobody when it is off, too early, the team is talking, settled, right after another message of ours, or a step we do not ask at',
   async () => {
      const none = async (w: ReturnType<typeof world>, now = NOW) => {
         await run(w, now);
         assertEquals([w.sent.length, w.saved().length, w.said.size], [0, 0, 0]);
      };
      await none(world({ on: false }));
      await none(world(), manila('2026-12-20T20:00'));
      await none(world({ team: true }));
      await none(world({ user: { loan_access_status: 'approved' } }));
      await none(world({ row: { last_out: iso(NOW - 20 * 60_000) } }));
      await none(world({ card: { step: 'call_booked' } }));
      await none(world({ card: { on: false } }));
   }
);

Deno.test('run: refused by Facebook = not counted, and not tried again on the next run', async () => {
   for (const why of ['send_failed', 'unsubscribed']) {
      const w = world({ sendOk: false, why });
      assertEquals((await run(w)).results?.[0].why, why);
      assertEquals([w.sent.length, w.saved().length, w.said.size], [1, 0, 1]);
      assertEquals((await run(w, NOW + 10 * 60_000)).results?.[0].why, 'asked_lately');
      assertEquals([w.sent.length, w.saved().length], [1, 0]);
   }
});

Deno.test('one person, refused: the timer does not try them again after the sign-up reminder did', async () => {
   const w = world({ sendOk: false });
   assertEquals((await askOne(w.svc, 'u1', NOW, w.out)).why, 'send_failed');
   await run(w, NOW + 6 * 60_000);
   assertEquals([w.sent.length, w.saved().length], [1, 0]);
});

Deno.test('run: could not be sent for a reason of ours = not counted, asked again on the next run', async () => {
   const w = world({ sendOk: false, why: 'auth_failed' });
   assertEquals((await run(w)).asked, 0);
   assertEquals([w.sent.length, w.saved().length, w.said.size], [1, 0, 0]);
   await run(w, NOW + 10 * 60_000);
   assertEquals(w.sent.length, 2);
});

Deno.test('run: told already about this step = only the question', async () => {
   for (const row of [{ last_step: 'answer', asked: 1 }, { told_at: iso(NOW - 3 * HOUR) }]) {
      const w = world({ row });
      await run(w);
      assert(w.sent[0].text.startsWith('Hi Ana! About your Moodeng application: are you still interested?'), w.sent[0].text);
   }
});

Deno.test('a paper is still owed while their card says it is our turn: the question only, never "nothing to do now"', async () => {
   const owes = { card: { step: 'reading' }, path: { papers_pass: false, papers: [{ tone: 'theirs', name: 'Your latest payslip' }] } };
   const w = world(owes);
   assertEquals((await run(w)).asked, 1);
   assert(w.sent[0].text.startsWith('Hi Ana! About your Moodeng application') && !/nothing to do/i.test(w.sent[0].text), w.sent[0].text);
   const a = world({ ...owes, asked: asked({ step: 'reading' }) });
   await handleStillInterested(a.svc, 'c1', '✅ Yes, interested', 'tap', NOW, door(a));
   assertEquals(a.sent[0].text, 'Thank you! Noted, you are still interested. 💛');
});

Deno.test('dry: shows the words and why not, sends and saves nothing', async () => {
   const w = world({ on: false, row: { skip: 'chat_closed' } });
   const r = await run(w, NOW, { dry: true, ids: ['u1'] });
   assertEquals(r.results?.[0].why, 'chat_closed');
   assert(r.results?.[0].text?.includes('Are you still interested?'));
   assertEquals([w.sent.length, w.saved().length, w.said.size], [0, 0, 0]);
});

Deno.test('one person, for the sign-up reminder: a reason not to = false, so the reminder goes out as it was', async () => {
   const good = world();
   assertEquals(await askStillInterested(good.svc, 'u1', NOW, door(good)), true);
   assertEquals(good.sent.length, 1);
   for (const w of [world({ on: false }), world({ row: { skip: 'chat_closed' } }), world({ sendOk: false })])
      assertEquals(await askStillInterested(w.svc, 'u1', NOW, door(w)), false);
});

const asked = (o: Row = {}) => [
   { id: 'a1', user_id: 'u1', contact_id: 'c1', step: 'answer', asked_at: iso(NOW - HOUR), answer: null, ...o }
];

Deno.test('yes: saved, thanked, and the next thing with its button; the team is not told', async () => {
   const w = world({ asked: asked() });
   assertEquals(await handleStillInterested(w.svc, 'c1', '✅ Yes, interested', 'tap', NOW, door(w)), true);
   assertEquals([w.saved()[0].answer, w.saved()[0].answered_at], ['yes', iso(NOW)]);
   assert(w.sent[0].text.startsWith('Thank you! Noted, you are still interested.'));
   assert(w.sent[0].card?.button?.url.endsWith('/papers'));
   assertEquals(w.team.length, 0);
   // a second tap: no second message
   assertEquals(await handleStillInterested(w.svc, 'c1', '✅ Yes, interested', 'tap', NOW, door(w)), true);
   assertEquals(w.sent.length, 1);
});

Deno.test('no: saved, the team is told once, nothing about the account changes', async () => {
   const w = world({ asked: asked() });
   assertEquals(await handleStillInterested(w.svc, 'c1', '❌ Hindi na', 'tap', NOW, door(w)), true);
   await handleStillInterested(w.svc, 'c1', '❌ Hindi na', 'tap', NOW, door(w));
   assertEquals([w.saved()[0].answer, w.sent.length, w.team.length], ['no', 1, 1]);
   assert(w.team[0].includes('Ana Cruz (@ana)') && w.team[0].includes('Nothing was changed'));
});

Deno.test('an answer while the team is talking: saved, no words from us', async () => {
   const w = world({ asked: asked(), team: true });
   assertEquals(await handleStillInterested(w.svc, 'c1', '✅ Yes, interested', 'tap', NOW, door(w)), true);
   assertEquals([w.saved()[0].answer, w.sent.length], ['yes', 0]);
});

Deno.test('typed yes: only while our question is the last thing in the chat', async () => {
   const typed = async (o: Parameters<typeof world>[0], text = 'yes po') => {
      const w = world({ asked: asked(), out: iso(NOW - HOUR), ...o });
      return [await handleStillInterested(w.svc, 'c1', text, 'typed', NOW, door(w)), w.saved()[0]?.answer ?? null];
   };
   assertEquals(await typed({}), [true, 'yes']);
   assertEquals(await typed({}, 'when is my loan?'), [false, null]);
   assertEquals(await typed({ out: iso(NOW - 10 * 60_000) }), [false, null]);
   assertEquals(await typed({ out: null }), [false, null]);
   assertEquals(await typed({ asked: asked({ asked_at: iso(NOW - 30 * HOUR) }) }), [false, null]);
   assertEquals(await typed({ asked: [] }), [false, null]);
});

Deno.test(
   'person-update does not answer: the answer is saved, tried twice, and a question that went out is not sent again as a reminder',
   async () => {
      const w = world({ asked: asked() });
      let calls = 0;
      const dead = () => (calls++, Promise.resolve(null));
      assertEquals(await handleStillInterested(w.svc, 'c1', '❌ Not anymore', 'tap', NOW, dead), true);
      assertEquals([w.saved()[0].answer, calls], ['no', 2]);
      const sent = world();
      const lost = async (b: Record<string, unknown>) => (await door(sent)(b), null);
      assertEquals(await askStillInterested(sent.svc, 'u1', NOW, lost), true);
      assertEquals(await askStillInterested(world().svc, 'u1', NOW, dead), false);
   }
);

Deno.test('the same no reported twice: the team hears it once', async () => {
   const w = world({ asked: asked() });
   for (let i = 0; i < 2; i++) await answerStillInterested(w.svc, 'a1', 'no', true, NOW, w.out);
   assertEquals([w.team.length, w.sent.length], [1, 1]);
});
