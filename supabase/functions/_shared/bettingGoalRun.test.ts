import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type GoalDeps, runBettingGoal } from './bettingGoalRun.ts';
import type { PageMessage } from './metaConversation.ts';
import { withBetting } from './newApplicants.ts';

// A made-up person, chat and site. The database is a few lists in memory.
const NOW = Date.UTC(2026, 11, 20, 4); // noon in Manila
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
type Row = Record<string, unknown>;
const world = (over: { screen?: Row; link?: Row | null; goal?: Row | null; user?: Row; since?: string } = {}) => {
   const tables: Record<string, Row[]> = {
      pre_screenings: [
         {
            id: 'p1',
            name: 'Ana Cruz',
            user_id: 'u1',
            team_decision: null,
            grade: { answers: [{ q: 'freetime_money', transcript: 'yes, I am an agent of an online casino' }] },
            asks: { _loop: { stopped: 'you asked them on their page' } },
            auto_check: { flags: ['🎰 Betting / game money in their answers: earns from online games', 'other'] },
            graded_at: ago(300),
            ...over.screen
         }
      ],
      proof_requests:
         over.link === null
            ? []
            : [
                 {
                    id: 'l1',
                    user_id: 'u1',
                    items: [{ id: 'applicant_ask', kind: 'question', label: '1. Which site do you work for? 2. Do you bet there too?' }],
                    answers: null,
                    status: 'open',
                    created_at: ago(100),
                    sent_at: ago(100),
                    submitted_at: null,
                    expires_at: new Date(NOW + 5 * 86_400_000).toISOString(),
                    submit_count: 0,
                    ...over.link
                 }
              ],
      users: [
         {
            id: 'u1',
            username: 'ana',
            display_name: 'Ana Cruz',
            preferred_locale: 'en',
            market: 'PH',
            loan_access_status: 'none',
            messenger_psid: 'c1',
            ...over.user
         }
      ],
      betting_goals: over.goal ? [{ pre_screening_id: 'p1', user_id: 'u1', ...over.goal }] : [],
      telegram_bot_settings: over.since ? [{ key: 'goal_questions_since', value: over.since }] : []
   };
   const from = (name: string) => {
      const tests: Array<(r: Row) => boolean> = [];
      let change: Row | null = null;
      let upsert: { row: Row; ignore: boolean } | null = null;
      const run = (): Row[] => {
         const t = tables[name];
         if (upsert) {
            const old = t.find((r) => r.pre_screening_id === upsert!.row.pre_screening_id);
            if (old && upsert.ignore) return [];
            if (old) Object.assign(old, upsert.row);
            else t.push({ ...upsert.row });
            return [upsert.row];
         }
         const hit = t.filter((r) => tests.every((f) => f(r)));
         if (change) hit.forEach((r) => Object.assign(r, change));
         return hit.map((r) => structuredClone(r));
      };
      const q: Record<string, unknown> = {
         select: () => q,
         order: () => q,
         limit: () => q,
         eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
         is: (k: string, v: unknown) => (tests.push((r) => (r[k] ?? null) === v), q),
         gt: (k: string, v: string) => (tests.push((r) => String(r[k]) > v), q),
         update: (c: Row) => ((change = c), q),
         upsert: (row: Row, o?: { ignoreDuplicates?: boolean }) => ((upsert = { row, ignore: !!o?.ignoreDuplicates }), q),
         maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
         then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(ok, no)
      };
      return q;
   };
   const failed: Row[] = [];
   const due = { pre_screening_id: 'p1', user_id: 'u1', contact_id: 'c1', last_wrote: ago(30), news_at: ago(30) };
   const svc = {
      from,
      rpc: (fn: string, a: Row) => (fn === 'betting_goal_failed' ? failed.push(a) : 0, Promise.resolve({ data: [due], error: null }))
   };
   return { svc, tables, failed, goal: () => tables.betting_goals[0], due };
};
const say = (min: number, fromPerson: boolean, text: string, source?: string): PageMessage =>
   ({ mid: `m${min}`, at: ago(min), fromPerson, text, ...(source ? { source } : {}) }) as PageMessage;
const CHAT = [
   say(90, false, 'Which site do you work for?'),
   say(30, true, 'Luckyhippo.example, top up of members is my job there, about 3k monthly')
];
const pick = (key: string, quote: string, value: string, line: number) => ({ key, said: 'answered', line, quote, value });
/** The AI: finds what it is told to; the second look says yes to all. */
const ai =
   (points: (talk: string) => unknown[], parts: unknown[] = []) =>
   (feature: string, _s: string, user: string) => {
      const got = JSON.parse(user);
      return Promise.resolve(
         feature === 'betting_goal_check'
            ? { items: got.items.map((x: { i: number }) => ({ i: x.i, ok: true, value_ok: true })) }
            : { agent: { yes: false }, points: points(got.talk), parts }
      );
   };
const lineOf = (talk: string, words: string) =>
   Number(/^\[(\d+)\]/.exec(talk.split('\n').find((l) => l.includes(words) && l.includes('THEM')) ?? '')?.[1] ?? 0);
const deps = (chat: PageMessage[], ask: GoalDeps['ai'], sentOk = true, typed: number | null = null) => {
   const sent: string[] = [];
   const posts: string[] = [];
   const d: GoalDeps = {
      read: () => Promise.resolve(chat),
      typed: () => Promise.resolve(typed),
      ai: ask,
      send: (_c, t) => (sent.push(t), Promise.resolve({ ok: sentOk })),
      post: (_s, t) => (posts.push(t), Promise.resolve()),
      picks: () => Promise.resolve({ picked: null, unsure: false }),
      askProof: () => Promise.resolve(false),
      facts: () => Promise.resolve({ php: 4200, open: 0, pay: 21000, days: 90 }),
      whose: () => Promise.resolve([])
   };
   return { d, sent, posts };
};
const three = (talk: string) => {
   const n = lineOf(talk, 'Luckyhippo');
   return [
      pick('site', 'Luckyhippo.example', 'Luckyhippo.example', n),
      pick('job', 'top up of members is my job there', 'loads accounts', n),
      pick('earns', 'about 3k monthly', '3000', n)
   ];
};
const PARTS = [
   { key: 't1', said: 'open', same_as: ['site'], covered: true },
   { key: 't2', said: 'open', same_as: ['own'], covered: true }
];

Deno.test('three of five answered in the chat: only the two others are asked, the link waits', async () => {
   const w = world();
   const { d, sent, posts } = deps(CHAT, ai(three, PARTS));
   const r = await runBettingGoal(w.svc, { now: NOW }, d);
   assertEquals(r, { ok: true, looked: 1, moves: ['ask'] });
   assertEquals(sent.length, 1);
   assertEquals(sent[0].match(/^\d\. /gm)?.length, 2);
   assertStringIncludes(sent[0], 'whose account');
   assertEquals(posts, []);
   assertEquals([w.goal().state, w.goal().rounds, w.goal().questions], ['asked', 1, 2]);
   assertEquals(w.tables.proof_requests[0].status, 'open');
});

Deno.test('the second read, after the night: what they said on the first one is not asked again', async () => {
   const w = world({
      link: {
         items: [
            {
               id: 'applicant_ask',
               kind: 'question',
               label: '1. How much do you earn there, and which account does it go to? 2. Do you bet there too?'
            }
         ]
      }
   });
   // Like the real one: it can only name the points it was shown.
   const reads: string[][] = [];
   const real = (feature: string, sys: string, user: string) => {
      const got = JSON.parse(user);
      if (feature === 'betting_goal_check') return ai(three)(feature, sys, user);
      const shown: string[] = [...got.points, ...got.known_points].map((x: { key: string }) => x.key);
      reads.push(shown);
      const open = got.points.map((x: { key: string }) => x.key);
      return ai(
         (t) => three(t).filter((x) => open.includes(x.key)),
         [
            { key: 't1', said: 'open', same_as: ['earns', 'money'].filter((k) => shown.includes(k)), covered: false },
            { key: 't2', said: 'open', same_as: ['own'], covered: true }
         ]
      )(feature, sys, user);
   };
   // They wrote at 6:30 AM in Manila; read at 7, asked at noon.
   const night = NOW - 5 * 3_600_000;
   const chat = [say(390, false, 'Which site do you work for?'), say(330, true, CHAT[1].text!)];
   w.due.last_wrote = w.due.news_at = ago(330);
   w.tables.pre_screenings[0].graded_at = ago(600);
   w.tables.proof_requests[0].created_at = ago(400);
   const before = deps(chat, real);
   await runBettingGoal(w.svc, { now: night }, before.d);
   assertEquals([before.sent.length, w.goal().state, w.goal().rounds], [0, 'open', 0]);
   const after = deps(chat, real);
   await runBettingGoal(w.svc, { now: NOW }, after.d);
   assertEquals(reads.length, 2);
   assert(reads[1].includes('earns'));
   assertEquals(after.sent.length, 1);
   assertEquals(/how much do you earn/i.test(after.sent[0]), false);
   assertStringIncludes(after.sent[0], 'whose account');
   assertEquals(after.sent[0].match(/^\d\. /gm)?.length, 2);
});

Deno.test('all answered: the link is closed with their words, the flag says what they said, one post, nobody is approved', async () => {
   const chat = [...CHAT, say(20, true, 'the money goes to the site, i dont bet')];
   const all = (talk: string) => {
      const n = lineOf(talk, 'goes to the site');
      return [...three(talk), pick('money', 'the money goes to the site', 'the site’s account', n), pick('own', 'i dont bet', 'no', n)];
   };
   const w = world({
      goal: {
         matter: 'agent',
         goals: [],
         state: 'asked',
         rounds: 1,
         link_id: 'l1',
         asked_at: ago(60),
         read_to: ago(60),
         tries: 0,
         told_at: null,
         updated_at: 'a'
      }
   });
   const { d, sent, posts } = deps(chat, ai(all, PARTS));
   await runBettingGoal(w.svc, { now: NOW }, d);
   assertEquals([sent.length, posts.length], [0, 1]);
   assertStringIncludes(posts[0], 'answered all our betting questions. Your yes or no now');
   const link = w.tables.proof_requests[0];
   assertEquals([link.status, link.submit_count, link.submitted_at], ['submitted', 1, ago(20)]);
   assertStringIncludes((link.answers as Record<string, { text: string }>).applicant_ask.text, 'i dont bet');
   const screen = w.tables.pre_screenings[0];
   assertEquals(screen.team_decision, null);
   const flags = (screen.auto_check as { flags: string[] }).flags;
   assertEquals([flags.length, flags[1]], [2, 'other']);
   assertStringIncludes(flags[0], 'Luckyhippo.example');
   assertEquals(w.goal().state, 'done');
   assert(w.goal().told_at);
});

Deno.test('an agent who said it all and has casino money in their history: next the receipts, by day only', async () => {
   const chat = [...CHAT, say(20, true, 'the money goes to the site, i dont bet')];
   const all = (talk: string) => {
      const n = lineOf(talk, 'goes to the site');
      return [...three(talk), pick('money', 'the money goes to the site', 'the site’s account', n), pick('own', 'i dont bet', 'no', n)];
   };
   const picked = { paid: [{ php: 500, who: 'Play Zone', day: '2026-12-02', at: '14:14' }], back: [] };
   const run = async (over: Partial<GoalDeps>, now = NOW, dry = false) => {
      const w = world();
      const { d, posts } = deps(chat, ai(all, PARTS));
      const asked: unknown[] = [];
      const r = await runBettingGoal(
         w.svc,
         { now, dry, ...(dry ? { ids: ['p1'] } : {}) },
         {
            ...d,
            picks: () => Promise.resolve({ picked, unsure: false }),
            askProof: (_s, user, p) => {
               // The old link is closed and the list is done before the new one goes out.
               asked.push([user, p, w.tables.proof_requests[0].status, w.goal().state]);
               return Promise.resolve(true);
            },
            ...over
         }
      );
      return { w, posts, asked, r };
   };
   const day = await run({});
   assertEquals(day.asked, [['u1', picked, 'submitted', 'done']]);
   assertEquals(day.posts.length, 1);
   assertStringIncludes(day.posts[0], 'answered all our betting questions. Now they have to show it');
   assertStringIncludes(day.posts[0], 'receipts for 1 casino payment we picked');
   assertEquals(day.w.tables.pre_screenings[0].team_decision, null);

   // 1 AM in Manila: nothing goes out, nothing is posted, and it comes back at 8.
   const night = await run({}, Date.UTC(2026, 11, 20, 17));
   assertEquals([night.asked.length, night.posts.length, night.w.goal().state], [0, 0, 'open']);
   assertEquals(night.w.goal().retry_at, '2026-12-21T00:00:00.000Z');
   assertEquals(night.w.tables.proof_requests[0].status, 'open');

   // Nothing to pick, the look-up fails, or the link does not go out: a person decides, as before.
   for (const over of [
      { picks: () => Promise.resolve({ picked: null, unsure: false }) },
      { picks: () => Promise.reject(new Error('down')) },
      { askProof: () => Promise.resolve(false) },
      { askProof: () => Promise.reject(new Error('down')) }
   ]) {
      const r = await run(over);
      assertEquals([r.posts.length, r.w.goal().state], [1, 'done']);
      assertStringIncludes(r.posts[0], 'Your yes or no now');
      assert(!r.posts[0].includes('could not read one for sure'));
   }
   // Casino money that nobody could read for sure: they are not asked, and the team knows why.
   const blurred = await run({ picks: () => Promise.resolve({ picked: null, unsure: true }) });
   assertEquals([blurred.asked.length, blurred.posts.length, blurred.w.goal().state], [0, 1, 'done']);
   assertStringIncludes(blurred.posts[0], 'Your yes or no now');
   assertStringIncludes(blurred.posts[0], 'could not read one for sure, so we did not ask for receipts');

   // Whose betting it looks like goes under the same post.
   const whose = await run({ whose: () => Promise.resolve(['🎲 Whose betting: we can’t tell.']) });
   assertEquals(whose.posts.length, 1);
   assert(whose.posts[0].endsWith('\n🎲 Whose betting: we can’t tell.'));

   const dry = await run({}, NOW, true);
   assertEquals([dry.asked.length, dry.posts.length], [0, 0]);
   assertStringIncludes((dry.r as unknown as { people: Array<{ post: string }> }).people[0].post, 'Now they have to show it');
});

Deno.test('a paper they were asked for keeps the link open', async () => {
   const w = world({
      link: {
         items: [{ id: 'applicant_ask', kind: 'question', label: '1. Do you bet online? 2. Send a screenshot of your full GCash history.' }]
      },
      screen: { grade: { answers: [] }, auto_check: { flags: [] } }
   });
   const { d, posts } = deps(
      [say(30, true, 'no i dont bet')],
      ai((t) => [pick('own', 'no i dont bet', 'no', lineOf(t, 'dont bet'))], [{ key: 't1', said: 'open', same_as: ['own'], covered: true }])
   );
   await runBettingGoal(w.svc, { now: NOW }, d);
   assertEquals([w.goal().state, w.tables.proof_requests[0].status], ['done', 'open']);
   assertStringIncludes(posts[0], 'Still waiting for the papers');
});

Deno.test('decided, changed by another run, or the chat unreadable: nothing is sent', async () => {
   for (const over of [{ screen: { team_decision: 'good' } }, { user: { loan_access_status: 'rejected' } }]) {
      const w = world(over);
      const { d, sent, posts } = deps(CHAT, ai(three, PARTS));
      await runBettingGoal(w.svc, { now: NOW }, d);
      assertEquals([sent.length, posts.length, w.tables.betting_goals.length], [0, 0, 0]);
   }
   // Two runs at once: the second finds the row changed.
   const w = world();
   const slow = deps(CHAT, async (f, s, u) => {
      if (f === 'betting_goal') w.tables.betting_goals = [{ pre_screening_id: 'p1', user_id: 'u1', state: 'asked', updated_at: 'other' }];
      return await ai(three, PARTS)(f, s, u);
   });
   await runBettingGoal(w.svc, { now: NOW }, slow.d);
   assertEquals(slow.sent, []);
   const bad = world();
   const { d, sent } = deps(CHAT, ai(three));
   await runBettingGoal(bad.svc, { now: NOW }, { ...d, read: () => Promise.resolve(null) });
   assertEquals([sent.length, bad.failed.length], [0, 1]);
});

Deno.test('night, or a person of the team in the chat: it waits', async () => {
   const night = world();
   const a = deps(CHAT, ai(three, PARTS));
   const late = NOW + 15 * 3_600_000; // 03:00 in Manila
   await runBettingGoal(night.svc, { now: late }, a.d);
   assertEquals([a.sent.length, night.goal().state, night.goal().retry_at], [0, 'open', new Date(late + 5 * 3_600_000).toISOString()]);
   const team = world();
   const b = deps([...CHAT, say(10, false, 'Hello, checking now', 'mobile')], ai(three, PARTS));
   await runBettingGoal(team.svc, { now: NOW }, b.d);
   assertEquals([b.sent.length, team.goal().retry_at], [0, new Date(NOW + 50 * 60_000).toISOString()]);
});

Deno.test('not delivered, or no answer in two days: a person decides, one post', async () => {
   const w = world();
   const a = deps(CHAT, ai(three, PARTS), false);
   await runBettingGoal(w.svc, { now: NOW }, a.d);
   assertEquals([w.goal().state, w.goal().rounds, a.posts.length], ['person', 0, 1]);
   const v = world({
      goal: {
         matter: 'agent',
         goals: [],
         state: 'asked',
         rounds: 1,
         link_id: 'l1',
         asked_at: ago(48 * 60 + 1),
         read_to: ago(1),
         tries: 0,
         told_at: null,
         updated_at: 'a'
      }
   });
   v.due.last_wrote = v.due.news_at = ago(50 * 60);
   const b = deps(
      [say(50 * 60, true, 'hello')],
      ai(() => [])
   );
   await runBettingGoal(v.svc, { now: NOW }, b.d);
   assertEquals([v.goal().state, b.sent.length, b.posts.length], ['person', 0, 1]);
   assertStringIncludes(b.posts[0], 'no answer in 2 days');
});

Deno.test('an agent the follow-up has not asked yet: it goes first; a newer link for papers does not hide the question', async () => {
   const agent = world({
      screen: {
         asks: null,
         auto_check: {
            flags: [
               '🎰 Betting / game money in their answers: agent for a betting site, they say so. No history read. Not said yet: which site.'
            ]
         }
      }
   });
   const a = deps(CHAT, ai(three, PARTS));
   await runBettingGoal(agent.svc, { now: NOW }, a.d);
   assertEquals([a.sent.length, agent.goal().tries, agent.goal().retry_at], [0, 1, new Date(NOW + 3_600_000).toISOString()]);
   const w = world();
   w.tables.proof_requests.push({
      ...w.tables.proof_requests[0],
      id: 'l2',
      created_at: ago(50),
      items: [{ id: 'papers_history', kind: 'proof', label: 'GCash history' }]
   });
   const b = deps(CHAT, ai(three, PARTS));
   await runBettingGoal(w.svc, { now: NOW }, b.d);
   assertEquals([b.sent.length, w.goal().link_id], [1, 'l1']);
});

Deno.test('a dry run changes nothing and says what it would do', async () => {
   const w = world();
   const { d, sent, posts } = deps(CHAT, ai(three, PARTS));
   const r = (await runBettingGoal(w.svc, { now: NOW, dry: true, ids: ['p1'] }, d)) as { people: Array<{ move: string; text: string }> };
   assertEquals(r.people[0].move, 'ask');
   assertStringIncludes(r.people[0].text, 'whose account');
   assertEquals([sent.length, posts.length, w.tables.betting_goals.length], [0, 0, 0]);
});

Deno.test('New applicants: not "your yes or no" while a betting question is open', () => {
   const person = { userId: 'u1', group: 'ask', standing: { tone: 'warn', text: 'They answered: your yes or no' } } as never;
   const row = {
      user_id: 'u1',
      matter: 'asked',
      state: 'asked' as const,
      goals: [{ label: 'if they bet themselves', state: 'open' }],
      asked_at: ago(60),
      ended_at: null
   };
   assertStringIncludes(withBetting([person], [row], [], NOW)[0].standing.text, 'still open: if they bet themselves');
   assertStringIncludes(withBetting([person], [{ ...row, state: 'person', ended_at: ago(5) }], [], NOW)[0].standing.text, 'Your yes or no');
   assertEquals(
      withBetting([person], [{ ...row, state: 'done', goals: [{ label: 'x', state: 'answered' }] }], [], NOW)[0].standing.text,
      'They answered: your yes or no'
   );
});

// Held for ₱1,000 or more of betting (George 2026-12-27): asked first, also after a yes from before the hold.
const HELD_ROW = { matter: 'held', goals: [], state: 'open', rounds: 0, read_to: null, tries: 0, held_at: ago(20), updated_at: ago(20) };
const NO_SAY = { grade: { answers: [] }, auto_check: { flags: ['🎰 Gambling in their statement: X'] } };

Deno.test('held: a person who passed them before the hold, or approved them for loans, does not stop the two questions', async () => {
   for (const over of [
      { screen: { ...NO_SAY, team_decision: 'good', team_decided_at: ago(200) } },
      { screen: { ...NO_SAY, team_decision: 'good', team_decided_at: ago(200) }, user: { loan_access_status: 'approved' } }
   ]) {
      const w = world({ ...over, link: null, goal: HELD_ROW });
      const { d, sent, posts } = deps(
         [say(30, true, 'ok po')],
         ai(() => [])
      );
      await runBettingGoal(w.svc, { now: NOW }, d);
      assertEquals([sent.length, posts.length], [1, 0]);
      assertStringIncludes(sent[0], 'for you, for other people, or both?');
      assertStringIncludes(sent[0], 'A quick question');
      assertEquals([w.goal().state, w.goal().rounds, w.goal().matter], ['asked', 1, 'held']);
   }
});

Deno.test('held: decided after the hold, or turned down = nothing is asked', async () => {
   for (const over of [
      { screen: { ...NO_SAY, team_decision: 'good', team_decided_at: ago(5) } },
      { screen: NO_SAY, user: { loan_access_status: 'rejected' } }
   ]) {
      const w = world({ ...over, link: null, goal: HELD_ROW });
      const { d, sent, posts } = deps(
         [say(30, true, 'ok po')],
         ai(() => [])
      );
      await runBettingGoal(w.svc, { now: NOW }, d);
      assertEquals([sent.length, posts.length], [0, 0]);
   }
});

Deno.test('held: it was for others, no work for a site = one post with the money and the pay, no receipts asked', async () => {
   const w = world({ screen: NO_SAY, link: null, goal: { ...HELD_ROW, state: 'asked', rounds: 1, asked_at: ago(60), read_to: ago(60) } });
   const words = 'i load for my neighbors, i put 5 on top of every 50';
   const read = (_f: string, _s: string, user: string) => {
      const got = JSON.parse(user);
      if (_f === 'betting_goal_check')
         return Promise.resolve({ items: got.items.map((x: { i: number }) => ({ i: x.i, ok: true, value_ok: true })) });
      const n = lineOf(got.talk, 'neighbors');
      return Promise.resolve({
         agent: { yes: false },
         points: [pick('whose', 'i load for my neighbors', 'others', n), pick('adds', 'i put 5 on top of every 50', '₱5 for each ₱50', n)]
      });
   };
   const { d, sent, posts } = deps([say(60, false, 'Were they for you, for other people, or both?'), say(30, true, words)], read);
   let picked = 0;
   d.picks = () => (picked++, Promise.resolve({ picked: null, unsure: false }));
   await runBettingGoal(w.svc, { now: NOW }, d);
   assertEquals([sent.length, posts.length, picked], [0, 1, 0]);
   assertStringIncludes(posts[0], '₱4,200 went to betting');
   assertStringIncludes(posts[0], 'i put 5 on top of every 50');
   assertEquals([w.goal().state, w.goal().matter], ['done', 'held']);
   assertEquals(w.tables.pre_screenings[0].team_decision, null);
});

Deno.test('held: they say they work for a site = the agent questions next, then their page and receipts (George 2026-12-27)', async () => {
   const w = world({ screen: NO_SAY, link: null, goal: { ...HELD_ROW, state: 'asked', rounds: 1, asked_at: ago(60), read_to: ago(60) } });
   const read = (_f: string, _s: string, user: string) => {
      const got = JSON.parse(user);
      if (_f === 'betting_goal_check')
         return Promise.resolve({ items: got.items.map((x: { i: number }) => ({ i: x.i, ok: true, value_ok: true })) });
      const n = lineOf(got.talk, 'agent there');
      return Promise.resolve({ agent: { yes: true, line: n, quote: 'i am an agent there' }, points: [pick('whose', 'for my players', 'others', n)] });
   };
   const { d, sent, posts } = deps([say(60, false, 'Were they for you, for other people, or both?'), say(30, true, 'for my players, i am an agent there')], read);
   await runBettingGoal(w.svc, { now: NOW }, d);
   assertEquals([sent.length, posts.length], [1, 0]);
   assertStringIncludes(sent[0], 'name of the app or site');
   assertEquals([w.goal().state, w.goal().matter, w.goal().rounds], ['asked', 'agent', 2]);
});

Deno.test('held, dry look at anybody: says what it would ask, saves and sends nothing', async () => {
   const w = world({
      screen: { ...NO_SAY, team_decision: 'not_fit', team_decided_at: ago(5) },
      link: null,
      user: { loan_access_status: 'rejected' }
   });
   const { d, sent, posts } = deps(
      [say(30, true, 'ok po')],
      ai(() => [])
   );
   const r = (await runBettingGoal(w.svc, { now: NOW, dry: true, held: true, ids: ['u1'] }, d)) as {
      people: Array<{ move?: string; text?: string }>;
   };
   assertEquals(r.people[0].move, 'ask');
   assertStringIncludes(r.people[0].text!, 'both?');
   assertEquals([sent.length, posts.length, w.tables.betting_goals.length], [0, 0, 0]);
});

// ---- The other open questions on the same list (moreQuestions.ts) --------------------------------------
const NEAR = {
   grade: {
      answers: [{ q: 'gaming', transcript: 'No' }],
      flags: [
         "doesn't need a small loan: ask why they are here",
         'not clear yet, ask: Are you a tailor or a cashier now?',
         'only part of the month shown'
      ]
   },
   asks: null,
   auto_check: null
};
const ON = { since: ago(3000), link: null, screen: NEAR };
const HELLO = [say(60, true, 'Hi, I finished the questions')];
const none = () => [];

Deno.test('near our yes or no with open questions: asked in one message, saved on the one list', async () => {
   const w = world(ON);
   const { d, sent, posts } = deps(HELLO, ai(none));
   assertEquals((await runBettingGoal(w.svc, { now: NOW }, d)).moves, ['ask']);
   assertEquals(sent.length, 1);
   assertStringIncludes(sent[0], '1. Our first loans are small. What do you need this loan for right now?');
   assertStringIncludes(sent[0], '2. Are you a tailor or a cashier now?');
   assertEquals([w.goal().matter, w.goal().state, w.goal().rounds, !!w.goal().more_at], ['more', 'asked', 1, true]);
   assertEquals(posts, []);
});

Deno.test('somebody of the team wrote last, on a phone or a computer: their message goes first', async () => {
   const [phone, computer] = [say(200, false, 'Is the link working for you?', 'mobile'), say(200, false, 'Is the link working for you?')];
   for (const [asked, typed] of [
      [phone, null],
      [computer, Date.parse(ago(200))]
   ] as const) {
      const w = world({ ...ON });
      w.due.last_wrote = ago(300);
      const { d, sent, posts } = deps([say(300, true, 'Hi, I finished the questions'), asked], ai(none), true, typed);
      assertEquals((await runBettingGoal(w.svc, { now: NOW }, d)).moves, ['wait']);
      assertEquals([sent, posts, w.goal().retry_at], [[], [], new Date(NOW + 2 * 3_600_000).toISOString()]);
      // They wrote back: now it is ours to ask.
      const back = deps([say(300, true, 'Hi, I finished the questions'), asked, say(100, true, 'Yes it works')], ai(none), true, typed);
      w.due.last_wrote = w.due.news_at = ago(100);
      assertEquals((await runBettingGoal(w.svc, { now: NOW }, back.d)).moves, ['ask']);
      assertEquals(back.sent.length, 1);
   }
});

Deno.test('switched off, or graded before the switch: nothing is asked', async () => {
   for (const since of [undefined, ago(10)]) {
      const w = world({ ...ON, since });
      const { d, sent } = deps(HELLO, ai(none));
      assertEquals((await runBettingGoal(w.svc, { now: NOW }, d)).moves, ['nothing']);
      assertEquals(sent, []);
      assertEquals(w.goal().matter, 'none');
   }
});

Deno.test('they answer everything: one post to the team, their yes or no is still a person’s', async () => {
   const w = world({
      ...ON,
      goal: {
         matter: 'more',
         goals: [],
         state: 'asked',
         rounds: 1,
         asked_at: ago(50),
         read_to: ago(55),
         tries: 0,
         more_at: ago(50),
         updated_at: 'x'
      }
   });
   const chat = [
      ...HELLO,
      say(50, false, 'What do you need this loan for right now? Are you a tailor or a cashier now?'),
      say(30, true, 'for the school fee of my son. tailor before, cashier now')
   ];
   const { d, sent, posts } = deps(
      chat,
      ai((talk) => {
         const n = lineOf(talk, 'school fee');
         return [
            pick('why_here', 'for the school fee of my son', 'school fee', n),
            pick('unclear', 'tailor before, cashier now', 'cashier now', n)
         ];
      })
   );
   assertEquals((await runBettingGoal(w.svc, { now: NOW }, d)).moves, ['done']);
   assertEquals(sent, []);
   assertEquals(posts.length, 1);
   assertStringIncludes(posts[0], 'Ana Cruz answered all our questions. Your yes or no now');
   assertStringIncludes(posts[0], 'what they need this loan for: “for the school fee of my son”');
   assertEquals(w.tables.pre_screenings[0].team_decision, null);
});

Deno.test('told us already in the chat: nothing is asked and nobody is told', async () => {
   const w = world(ON);
   const { d, sent, posts } = deps(
      [say(60, true, 'I need it for my rent. I am a cashier')],
      ai((talk) => {
         const n = lineOf(talk, 'my rent');
         return [pick('why_here', 'I need it for my rent', 'rent', n), pick('unclear', 'I am a cashier', 'cashier', n)];
      })
   );
   assertEquals((await runBettingGoal(w.svc, { now: NOW }, d)).moves, ['done']);
   assertEquals([sent, posts], [[], []]);
   assertEquals(w.goal().state, 'done');
});

Deno.test('their papers link is new and open: the papers go first; after 12 hours we ask too', async () => {
   const papers = (min: number) => ({
      id: 'l2',
      items: [{ id: 'papers_history', kind: 'proof', label: 'Your GCash history' }],
      created_at: ago(min),
      sent_at: ago(min)
   });
   const w = world({ ...ON, link: papers(100) });
   const a = deps(HELLO, ai(none));
   assertEquals((await runBettingGoal(w.svc, { now: NOW }, a.d)).moves, ['nothing']);
   assertEquals([a.sent.length, w.tables.betting_goals.length], [0, 0]);
   const late = world({ ...ON, link: papers(13 * 60), screen: { ...NEAR, graded_at: ago(14 * 60) } });
   const b = deps(HELLO, ai(none));
   assertEquals((await runBettingGoal(late.svc, { now: NOW }, b.d)).moves, ['ask']);
});

Deno.test('betting questions were done before: the others are added to that list, in the same limit', async () => {
   const own = {
      key: 'own',
      label: 'if they bet themselves',
      state: 'answered',
      said: 'No',
      value: 'no',
      where: 'Messenger',
      at: ago(200)
   };
   const w = world({
      ...ON,
      screen: {
         ...NEAR,
         asks: { _followups: [{ questions: ['Do you play any betting games with money?'], answers: ['No'], at: ago(250) }] }
      },
      goal: {
         matter: 'asked',
         goals: [own],
         state: 'done',
         rounds: 1,
         asked_at: ago(240),
         read_to: ago(20),
         tries: 0,
         told_at: ago(190),
         updated_at: 'x'
      }
   });
   const { d, sent } = deps(HELLO, ai(none));
   assertEquals((await runBettingGoal(w.svc, { now: NOW }, d)).moves, ['ask']);
   assert(!/bett/i.test(sent[0]));
   assertEquals(
      [w.goal().rounds, (w.goal().goals as Row[]).map((g) => `${g.key} ${g.state}`)],
      [2, ['own answered', 'why_here open', 'unclear open']]
   );
});

Deno.test('looks like a no, or held for betting: none of these questions', async () => {
   const no = world({
      ...ON,
      screen: {
         ...NEAR,
         auto_check: {
            flags: ['🎰 Gambling in their statement: Play Zone ×20', 'borrowing to repay other loans (three apps)'],
            stage: 'grade',
            result: 'held'
         }
      }
   });
   const a = deps(HELLO, ai(none));
   await runBettingGoal(no.svc, { now: NOW }, a.d);
   assertEquals(a.sent, []);
   const held = world({
      ...ON,
      goal: { matter: 'held', goals: [], state: 'open', rounds: 0, held_at: ago(30), tries: 0, updated_at: 'x' }
   });
   const b = deps(HELLO, ai(none));
   await runBettingGoal(held.svc, { now: NOW }, b.d);
   assert(!b.sent.join().includes('small'));
});

Deno.test('asked a week ago, no answer: the list ends as it is, nothing is sent again', async () => {
   const open = [{ key: 'why_here', label: 'what they need this loan for', state: 'open' }];
   const w = world({
      ...ON,
      since: ago(20 * 1440),
      screen: { ...NEAR, graded_at: ago(8 * 1440) },
      goal: {
         matter: 'more',
         goals: open,
         state: 'asked',
         rounds: 1,
         asked_at: ago(7 * 1440),
         read_to: ago(7 * 1440),
         tries: 0,
         more_at: ago(7 * 1440),
         updated_at: 'x'
      }
   });
   const { d, sent, posts } = deps(HELLO, ai(none));
   assertEquals((await runBettingGoal(w.svc, { now: NOW }, d)).moves, ['nothing']);
   assertEquals([sent, posts, w.goal().state, w.goal().goals], [[], [], 'person', open]);
});

// ---- Which payments, by amount, day and time, and never what we take them for (George 2026-12-27) ------
const PAID = [
   { php: 500, who: 'Play Zone', day: '2026-12-05', at: '20:14' },
   { php: 300, who: 'Casino Plus', day: '2026-12-07', at: null }
];
const NAMES_IT = /\b(bet|bets|betting|gambl\w*|casino|sabong|play zone)\b/i;

Deno.test('held: the message names the payments and not where they went; looked up once', async () => {
   const w = world({ screen: NO_SAY, link: null, goal: HELD_ROW });
   let looked = 0;
   const { d, sent } = deps([say(30, true, 'ok po')], ai(() => []));
   d.picks = () => (looked++, Promise.resolve({ picked: { paid: PAID, back: [] }, unsure: false }));
   await runBettingGoal(w.svc, { now: NOW }, d);
   assertEquals([sent.length, looked], [1, 1]);
   assertStringIncludes(sent[0], '₱500 on 5 Dec at 8:14 PM and ₱300 on 7 Dec');
   assert(!NAMES_IT.test(sent[0]), sent[0]);
   assertEquals(w.goal().goals.find((g: { key: string }) => g.key === 'whose').picks, PAID);
});

Deno.test('held: their history can not be read again: the question goes without the payments', async () => {
   const w = world({ screen: NO_SAY, link: null, goal: HELD_ROW });
   const { d, sent } = deps([say(30, true, 'ok po')], ai(() => []));
   d.picks = () => Promise.reject(new Error('down'));
   await runBettingGoal(w.svc, { now: NOW }, d);
   assertEquals(sent.length, 1);
   assertStringIncludes(sent[0], 'Some payments in your history went out to apps and sites.');
   assert(!NAMES_IT.test(sent[0]), sent[0]);
});

Deno.test('held: a dry look names the payments too, and saves nothing', async () => {
   const w = world({ screen: NO_SAY, link: null });
   const { d, sent } = deps([say(30, true, 'ok po')], ai(() => []));
   d.picks = () => Promise.resolve({ picked: { paid: PAID.slice(0, 1), back: [] }, unsure: false });
   const r = (await runBettingGoal(w.svc, { now: NOW, dry: true, held: true, ids: ['u1'] }, d)) as { people: Array<{ text?: string }> };
   assertStringIncludes(r.people[0].text!, '₱500 on 5 Dec at 8:14 PM');
   assertEquals([sent.length, w.tables.betting_goals.length], [0, 0]);
});
