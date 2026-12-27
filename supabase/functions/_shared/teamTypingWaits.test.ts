// A person on the team types in a borrower's chat: the follow-up questions wait 2 hours and then carry on by themselves
// (George, 2026-12-27). Before, one typed message ended them for good. Made-up people; the AI, Messenger and Telegram
// are played by a stand-in.
import { assertEquals, assertMatch } from 'jsr:@std/assert@1';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { evaluateFollowup, handlePreScreeningAnswer, handlePreScreeningPhotos, preScreeningSweep } from './preScreeningAsk.ts';
import { closeRound, teamQuietSince } from './preScreenLoop.ts';

const PS = '00000000-0000-4000-8000-0000000000b1';
const MIN = 60_000;
// 12:00 in Bangkok on a day of our own: daytime for the borrower and the team.
const NOON = Date.parse('2026-12-24T05:00:00Z');
const at = (now: number, minutesAgo: number) => new Date(now - minutesAgo * MIN).toISOString();

type World = ReturnType<typeof world>;
const world = (now: number, ps: Record<string, unknown> = {}, user: Record<string, unknown> = {}) => {
   const base = fakeSvc(
      {
         pre_screenings: [
            {
               id: PS,
               name: 'Test Person',
               status: 'graded',
               user_id: 'u1',
               questions: [],
               answers: [],
               asks: null,
               grade: { summary: 'Works in a shop.', flags: [], answers: [] },
               score: 60,
               income_files: [],
               team_decision: null,
               team_card: { chat: 1, msg: 7 },
               graded_at: at(now, 400),
               created_at: at(now, 420),
               followup_draft: null,
               followup_questions: [{ team: 't', en: 'When is your payday?', local: null }],
               followup_sent_at: at(now, 300),
               followup_card: { chat: 1, msg: 7 },
               followup_answers: [],
               followup_nudged_at: null,
               team_reminded_at: at(now, 10),
               auto_check: null,
               ...ps
            }
         ],
         users: [{ id: 'u1', messenger_psid: 'psid', market: 'PH', loan_access_status: 'none', blocked_for_good_at: null, ...user }],
         telegram_bot_settings: [
            { key: 'prescreen_auto_good_at', value: '80' },
            { key: 'prescreen_auto_reject', value: 'on' }
         ],
         messenger_contact_events: [],
         widget_conversations: []
      },
      { gemini_api_key: 'test-key' }
   );
   const rpc = (fn: string, args?: unknown) => {
      if (fn !== 'append_followup_answers') return base.rpc(fn, args);
      const row = base.rows.pre_screenings[0];
      row.followup_answers = [...(row.followup_answers as unknown[]), ...(args as { p_items: unknown[] }).p_items];
      return Promise.resolve({ data: row.followup_answers, error: null });
   };
   return {
      ...base,
      rpc,
      storage: { from: () => ({ upload: () => Promise.resolve({ error: null }), download: () => Promise.resolve({ data: null }) }) },
      // The real queries also use lt / or / gt; the stand-in lets them through.
      from: (t: string) => {
         const b = base.from(t) as Record<string, unknown>;
         for (const k of ['lt', 'or', 'gt', 'filter']) b[k] = () => b;
         return b;
      }
   };
};
const row = (w: World) => w.rows.pre_screenings[0] as Record<string, unknown>;
const loop = (w: World) => ((row(w).asks as { _loop?: Record<string, unknown> } | null)?._loop ?? {}) as Record<string, unknown>;

type Read = Record<string, unknown>;
const READ: Read = {
   read: 'Paid on the 15th.',
   answered_all: false,
   quality: 'weak',
   missing: ['a payslip'],
   score: 62,
   cleared: false,
   desperate: 'none',
   ai_made: false
};

/** typed: when a person last typed in the Page inbox (null = never, 'down' = the chat can't be read). */
const play = async <T>(typed: number | null | 'down' | ((aiCalls: number) => number | null), fn: () => Promise<T>, read: Read = READ) => {
   const real = globalThis.fetch;
   const keys = ['SENDPULSE_API_KEY', 'TELEGRAM_BOT_TOKEN'];
   const before = keys.map((k) => Deno.env.get(k));
   for (const k of keys) Deno.env.set(k, 'test-token');
   const asked: Array<{ system: string; input: Record<string, unknown> }> = [];
   const toThem: string[] = [];
   const toTeam: string[] = [];
   let aiCalls = 0;
   globalThis.fetch = ((u: unknown, init?: { body?: unknown }) => {
      const url = String(u instanceof Request ? u.url : u);
      const body = typeof init?.body === 'string' ? init.body : '';
      const json = (v: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status }));
      if (body.includes('systemInstruction')) {
         aiCalls++;
         const b = JSON.parse(body);
         const system = b.systemInstruction.parts[0].text as string;
         const input = JSON.parse(b.contents[0].parts[0].text);
         const isRead = 'their_replies' in input;
         if (isRead) asked.push({ system, input });
         return json({
            candidates: [
               {
                  content: {
                     parts: [
                        {
                           text: JSON.stringify(
                              isRead
                                 ? read
                                 : { questions: [{ team: 't', en: 'Please send your last payslip.', local: null }], red_flags: [] }
                           )
                        }
                     ]
                  }
               }
            ]
         });
      }
      if (url.includes('/messenger/chats/messages')) {
         const last = typeof typed === 'function' ? typed(aiCalls) : typed;
         if (last === 'down') return json({}, 500);
         return json({ data: last === null ? [] : [{ direction: 2, created_at: new Date(last).toISOString(), data: { is_echo: true } }] });
      }
      if (url.includes('api.telegram.org')) {
         toTeam.push(body);
         return json({ ok: true, result: { message_id: 1 } });
      }
      if (url.includes('sendpulse.com') && url.includes('/send')) toThem.push(body);
      return json({ ok: true, success: true, data: {} });
   }) as typeof fetch;
   try {
      return { res: await fn(), asked, toThem, toTeam };
   } finally {
      globalThis.fetch = real;
      keys.forEach((k, i) => (before[i] === undefined ? Deno.env.delete(k) : Deno.env.set(k, before[i]!)));
   }
};
const said = (now: number, minutesAgo: number, text = 'every 15th') => ({ followup_answers: [{ text, at: at(now, minutesAgo) }] });

Deno.test('only what the team wrote after our question, in the last 2 hours, counts as talking now', () => {
   assertEquals(teamQuietSince(at(NOON, 300), NOON), at(NOON, 120));
   assertEquals(teamQuietSince(at(NOON, 30), NOON), at(NOON, 30));
});

Deno.test('a person typed 1 hour ago: nothing is sent, read or decided, and nothing is stopped', async () => {
   const w = world(NOON, said(NOON, 50));
   const { res, asked, toThem, toTeam } = await play(NOON - 60 * MIN, () => evaluateFollowup(w as never, PS, { closing: true, now: NOON }));
   assertEquals([res.done, asked.length, toThem.length, toTeam.length], ['team_wait', 0, 0, 0]);
   assertEquals([loop(w).stopped ?? null, row(w).team_decision], [null, null]);
});

Deno.test('the chat cannot be read right now: wait too, never stop for good', async () => {
   const w = world(NOON, said(NOON, 50));
   const { res, toThem } = await play('down', () => evaluateFollowup(w as never, PS, { closing: true, now: NOON }));
   assertEquals([res.done, toThem.length, loop(w).stopped ?? null], ['team_wait', 0, null]);
});

Deno.test('the same person, 2 hours after the team went quiet: the AI reads what they wrote and asks on', async () => {
   const w = world(NOON, said(NOON, 125));
   const { res, asked, toThem } = await play(NOON - 121 * MIN, () => evaluateFollowup(w as never, PS, { closing: true, now: NOON }));
   assertEquals(res.done, 'asked');
   assertEquals(asked[0].input.their_replies, ['every 15th']);
   assertMatch(asked[0].system, /A person on our team also wrote with them/);
   assertEquals(
      toThem.some((t) => t.includes('payslip')),
      true
   );
   // The half answered round costs them nothing: the team was in the chat.
   assertEquals([loop(w).score, loop(w).failed, loop(w).stopped ?? null], [60, 0, null]);
});

Deno.test('nobody typed: as before, a half answered round costs points and the AI is told nothing about the team', async () => {
   const w = world(NOON, said(NOON, 125));
   const { res, asked } = await play(null, () => evaluateFollowup(w as never, PS, { closing: true, now: NOON }));
   assertEquals([res.done, loop(w).score, loop(w).failed], ['asked', 50, 1]);
   assertEquals([asked[0].system.includes('A person on our team also wrote'), 'we_wrote' in asked[0].input], [false, false]);
});

Deno.test('typed before our question: that was about something else, the questions go on', async () => {
   const w = world(NOON, { ...said(NOON, 10), followup_sent_at: at(NOON, 60) });
   const { res } = await play(NOON - 70 * MIN, () => evaluateFollowup(w as never, PS, { now: NOON }));
   assertEquals(res.done, 'waiting');
});

Deno.test('a "no" that would come by itself goes to the person who wrote with them', async () => {
   const low = { asks: { _loop: { score: 40, failed: 2, desperate: 'none' } }, ...said(NOON, 125) };
   const bad = { ...READ, quality: 'bad', score: 30 };
   const team = world(NOON, low);
   const one = await play(NOON - 130 * MIN, () => evaluateFollowup(team as never, PS, { closing: true, now: NOON }), bad);
   assertEquals([one.res.done, row(team).team_decision], ['team', null]);
   assertEquals(
      one.toTeam.some((t) => t.includes('no automatic no')),
      true
   );
   const alone = world(NOON, low);
   const two = await play(null, () => evaluateFollowup(alone as never, PS, { closing: true, now: NOON }), bad);
   assertEquals(two.res.done, 'rejected');
});

Deno.test('approved to borrow or closed in the meantime: the questions end, nothing is sent', async () => {
   for (const user of [{ loan_access_status: 'approved' }, { loan_access_status: 'rejected' }, { blocked_for_good_at: at(NOON, 5) }]) {
      const w = world(NOON, said(NOON, 125), user);
      const { res, asked, toThem } = await play(null, () => evaluateFollowup(w as never, PS, { closing: true, now: NOON }));
      assertEquals([res.done, asked.length, toThem.length, loop(w).stopped], ['settled', 0, 0, 'already approved to borrow, or closed']);
   }
});

// These read the real clock.
Deno.test('a person starts typing while the AI is still writing: nothing goes out, the next run looks again', async () => {
   const now = Date.now();
   const w = world(now, said(now, 125));
   const asked = row(w).followup_sent_at;
   const { res, toThem } = await play(
      (aiCalls) => (aiCalls >= 2 ? now + MIN : null),
      () => evaluateFollowup(w as never, PS, { closing: true, now })
   );
   assertEquals(
      [res.done, toThem.length, row(w).followup_sent_at === asked, (row(w).followup_answers as unknown[]).length],
      ['team_wait', 0, true, 1]
   );
});

Deno.test('their reply while the team is talking: kept for the AI, and still handed to the team', async () => {
   const now = Date.now();
   const w = world(now);
   const { res, toThem, toTeam } = await play(now - 20 * MIN, () =>
      handlePreScreeningAnswer(w as never, 'u1', 'psid', 'I work at the mall')
   );
   assertEquals([res, toThem.length, toTeam.length], [false, 0, 0]);
   assertEquals(
      (row(w).followup_answers as Array<{ text: string }>).map((a) => a.text),
      ['I work at the mall']
   );
   // Approved already: it is a normal message, not an answer.
   const done = world(now, {}, { loan_access_status: 'approved' });
   assertEquals((await play(null, () => handlePreScreeningAnswer(done as never, 'u1', 'psid', 'hello'))).res, false);
   assertEquals(row(done).followup_answers, []);
});

Deno.test('their photo while the team is talking: kept, no "got your photo" in the middle of it', async () => {
   const now = Date.now();
   const w = world(now);
   const photo = () => Promise.resolve({ bytes: new Uint8Array(8), mime: 'image/jpeg' });
   const { res, toThem } = await play(now - 20 * MIN, () =>
      handlePreScreeningPhotos(w as never, 'u1', 'psid', ['https://example.test/a.jpg'], photo)
   );
   assertEquals([res, toThem.length, (row(w).followup_answers as unknown[]).length], [false, 0, 1]);
});

Deno.test('the half hour run: waiting people take no place, and no reminder while the team is talking', async () => {
   const people = (typed: number | null) => {
      // 7 hours without a word: the reminder is due.
      const w = world(NOON, { followup_sent_at: at(NOON, 420), graded_at: at(NOON, 500) });
      return play(typed, () => preScreeningSweep(w as never, { now: NOON })).then((p) => ({ ...p, w }));
   };
   const talking = await people(NOON - 30 * MIN);
   assertEquals([(talking.res as { nudged: string[] }).nudged, row(talking.w).followup_nudged_at, talking.toThem.length], [[], null, 0]);
   assertEquals((talking.res as { loop: string[] }).loop, ['Test Person: team_wait']);
   const quiet = await people(NOON - 150 * MIN);
   assertEquals((quiet.res as { nudged: string[] }).nudged, ['Test Person']);
});

Deno.test('a round with the team in it: good answers still count, bad ones cost nothing', () => {
   const read = {
      read: null,
      answered_all: true,
      quality: 'good',
      missing: [],
      score: 85,
      desperate: 'none',
      desperate_why: null,
      ai_made: false,
      ai_made_why: null
   } as const;
   const start = { score: 60, failed: 1 };
   const short = (r: Parameters<typeof closeRound>[1], team: boolean) =>
      (({ score, failed }) => [score, failed])(closeRound(start, r, team));
   assertEquals(short({ ...read, missing: [] }, true), [85, 1]);
   assertEquals(short(null, true), [60, 1]);
   assertEquals(short(null, false), [50, 2]);
});
