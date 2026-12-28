import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   askText,
   checkInput,
   flagsAfter,
   foundIn,
   type Goal,
   goalAsks,
   goalList,
   HELD_ROUNDS,
   heldFacts,
   LABEL,
   keepChecked,
   type Line,
   linkAnswerText,
   linkParts,
   listed,
   matterOf,
   nextMove,
   needsPicks,
   openGoals,
   picksOf,
   readInput,
   type Same,
   settleGoals,
   teamPost,
   withPicks
} from './bettingGoal.ts';
import { agentFlag, ANSWERS_FLAG } from './gamingAnswer.ts';

// Every person, chat, site and amount here is made up.
const at = (h: number) => new Date(Date.UTC(2026, 11, 20, h)).toISOString();
const LINES: Line[] = [
   { n: 1, who: 'us', where: 'their page', at: at(1), text: 'What do you do for the site? Which site is it? Do you bet there yourself?' },
   {
      n: 2,
      who: 'them',
      where: 'Messenger',
      at: at(2),
      text: 'Luckyhippo.example. top up of members\nis my job there, about 3k monthly'
   },
   { n: 3, who: 'us', where: 'Messenger', at: at(3), text: 'Thank you!' }
];
const NONE: Same = new Map();
const AGENT = [{ q: 'freetime_money', transcript: 'yes, I am an agent of an online casino' }] as never;
const READ = {
   agent: { yes: true, line: 2, quote: 'top up of members is my job there' },
   points: [
      {
         key: 'job',
         said: 'answered',
         line: 2,
         quote: 'top up of members is my job there',
         value: 'loads accounts for players',
         meaning: ''
      },
      { key: 'site', said: 'answered', line: 2, quote: 'Luckyhippo.example', value: 'Luckyhippo.example' },
      { key: 'earns', said: 'answered', line: 2, quote: 'about 3k monthly', value: '3000' },
      { key: 'money', said: 'open' },
      { key: 'own', said: 'open' }
   ],
   parts: []
};
const found = () => foundIn(READ, goalList('agent', [], []), LINES).goals;
const goal = (key: string, over: Partial<Goal> = {}): Goal => ({
   key,
   label: key,
   state: 'answered',
   said: 'x',
   where: 'Messenger',
   at: at(2),
   ...over
});

Deno.test('what the list is about', () => {
   const none = { answers: [] as never, flags: [], asked: [], linkOpen: false };
   assertEquals(matterOf({ ...none, answers: AGENT }), 'agent');
   assertEquals(matterOf({ ...none, asked: ['Do you bet or play online casino?'] }), 'asked');
   assertEquals(matterOf({ ...none, asked: ['Do you have a better photo?'] }), null);
   assertEquals(matterOf({ ...none, linkOpen: true, asked: ['Who pays the rent?'] }), 'link');
   assertEquals(matterOf(none), null);
});

Deno.test('one message answers three of five; only the two others are asked', () => {
   const goals = settleGoals('agent', [], [], found(), NONE);
   assertEquals(
      goals.map((g) => [g.key, g.state]),
      [
         ['job', 'answered'],
         ['site', 'answered'],
         ['earns', 'answered'],
         ['money', 'open'],
         ['own', 'open']
      ]
   );
   const asks = goalAsks('agent', goals, [], NONE, 'PH');
   assertEquals(asks.length, 2);
   assertStringIncludes(asks[0].en, 'whose account');
   const text = askText('Ana Cruz', asks, 'en', true);
   assertStringIncludes(text, 'Hi Ana, thank you!');
   assertStringIncludes(text, '1. ');
   assertStringIncludes(text, '2. ');
});

Deno.test('words that are not theirs never count', () => {
   const goals = goalList('agent', [], []);
   const one = (over: Record<string, unknown>) => foundIn({ points: [{ ...READ.points[1], ...over }] }, goals, LINES).goals;
   assertEquals(one({}).length, 1);
   assertEquals(one({ quote: 'Otherhippo.example' }), []);
   assertEquals(one({ line: 1, quote: 'Which site is it?' }), []);
   assertEquals(one({ line: 9 }), []);
   assertEquals(one({ said: 'maybe' }), []);
   // the line break inside their message does not hide the words
   assertEquals(one({ quote: 'top up of members is my job there' }).length, 1);
   assertEquals(foundIn(null, goals, LINES).goals, []);
});

Deno.test('"do they bet" needs a clear yes or no; a yes opens "how much"', () => {
   const goals = goalList('asked', [], []);
   const say = (text: string, value: unknown) =>
      foundIn({ points: [{ key: 'own', said: 'answered', line: 1, quote: text, value }] }, goals, [
         { n: 1, who: 'them', where: 'Messenger', at: at(1), text }
      ]).goals;
   assertEquals(say('sometimes scatter', '').length, 0);
   const yes = say('yes scatter', 'yes');
   assertEquals(
      settleGoals('asked', [], [], yes, NONE).map((g) => [g.key, g.state]),
      [
         ['own', 'answered'],
         ['own_much', 'open']
      ]
   );
   assertEquals(openGoals(settleGoals('asked', [], [], say('no po', 'no'), NONE)), []);
});

Deno.test('the second look: no clear yes = not answered', () => {
   const f = [goal('site', { value: 'a' }), goal('own', { value: 'no' })];
   assertEquals(keepChecked(f, null), []);
   assertEquals(keepChecked(f, { items: [{ i: 1, ok: false, value_ok: true }] }), []);
   const kept = keepChecked(f, {
      items: [
         { i: 1, ok: true, value_ok: false },
         { i: 2, ok: true, value_ok: false }
      ]
   });
   assertEquals(
      kept.map((g) => [g.key, g.value]),
      [['site', undefined]]
   );
   const sent = JSON.parse(checkInput(found(), [], LINES));
   assertEquals(sent.items.length, 3);
   assertStringIncludes(sent.items[0].asked_before[0], 'Which site is it?');
});

Deno.test('a link is cut into its questions; a paper stays a paper', () => {
   const parts = linkParts(
      '1. Which site do you work for? 2. Do you bet there too? 3. Send a screenshot of your full GCash history. Type your answers in the box.'
   );
   assertEquals(
      parts.map((p) => p.key),
      ['t1', 't2', 't3']
   );
   assertEquals(parts[0].text, 'Which site do you work for?');
   assertEquals(parts[2].paper, true);
   assertEquals(linkParts('Who is Ana? She sent you 2.5 thousand.').length, 1);
   // the paper is never settled by words
   assertEquals(
      goalList('asked', parts, []).map((g) => g.key),
      ['own', 't1', 't2']
   );
});

Deno.test('a question of the link that repeats ours is not asked twice and is settled with it', () => {
   const parts = linkParts('1. Do you bet there too? 2. Who is Ben?');
   const covered = new Map([['t1', { points: ['own'], whole: true }]]);
   const open = settleGoals('asked', parts, [], [], covered);
   assertEquals(
      goalAsks('asked', open, parts, covered, 'PH').map((a) => a.en.slice(0, 11)),
      ['Do you play', 'Who is Ben?']
   );
   assertEquals(
      listed(open, covered).map((g) => g.key),
      ['own', 't2']
   );
   const done = settleGoals('asked', parts, [], [goal('own', { said: 'no po', value: 'no' })], covered);
   assertEquals(listed(done, covered).length, 3);
   assertEquals(done.find((g) => g.key === 't1')?.said, 'no po');
   assertEquals(
      openGoals(done).map((g) => g.key),
      ['t2']
   );
});

Deno.test('a question they answered half of is never sent again: only what is missing, and then a person reads it', () => {
   const parts = linkParts('1. How much do you earn there, and which account does it go to? 2. Do you bet there too, and who is Ben?');
   const half = new Map([
      ['t1', { points: ['earns', 'money'], whole: false }],
      ['t2', { points: ['own'], whole: false }]
   ]);
   const base = [goal('job'), goal('site'), goal('earns', { value: '900' })];
   const one = settleGoals('agent', parts, base, [], half);
   const asks = goalAsks('agent', one, parts, half, 'PH').map((a) => a.en);
   assertEquals(
      asks.some((a) => /how much do you earn/i.test(a)),
      false
   );
   // Nothing of the second one was said yet: it goes out because it holds more than our point, and ours not next to it.
   assertEquals([asks.length, asks.at(-1)], [2, parts[1].text]);
   const two = settleGoals('agent', parts, [...base, goal('money', { value: 'their own' }), goal('own', { value: 'no' })], [], half);
   assertEquals(goalAsks('agent', two, parts, half, 'PH'), []);
   assertEquals(
      openGoals(two).map((g) => g.key),
      ['t1', 't2']
   );
   const now = Date.UTC(2026, 11, 20, 4);
   const o = { goals: two, rounds: 1, now, lastWrote: now, teamTypedAt: null, daytime: () => true, waitingSince: null, putOffAt: null };
   assertEquals(nextMove({ ...o, nothingToAsk: true }), { do: 'person', why: 'partly' });
});

Deno.test('when to ask, wait, stop', () => {
   const now = Date.UTC(2026, 11, 20, 4);
   const H = 3_600_000;
   const day = {
      goals: goalList('asked', [], []),
      rounds: 0,
      now,
      lastWrote: now - H,
      teamTypedAt: null,
      daytime: () => true,
      waitingSince: null,
      putOffAt: null
   };
   assertEquals(nextMove(day), { do: 'ask' });
   assertEquals(nextMove({ ...day, goals: [goal('own', { value: 'no' })] }), { do: 'done' });
   assertEquals(nextMove({ ...day, rounds: 3 }), { do: 'person', why: 'rounds' });
   assertEquals(nextMove({ ...day, lastWrote: now - 24 * H }), { do: 'person', why: 'closed' });
   assertEquals(nextMove({ ...day, lastWrote: null }), { do: 'person', why: 'closed' });
   assertEquals(nextMove({ ...day, teamTypedAt: now - H / 2 }), { do: 'wait', until: now + H / 2 });
   assertEquals(nextMove({ ...day, putOffAt: now - H }), { do: 'wait', until: now + 2 * H });
   assertEquals(nextMove({ ...day, teamTypedAt: now - 5 * H, teamFirst: true }), { do: 'wait', until: now + 2 * H });
   assertEquals(nextMove({ ...day, lastWrote: now - 24 * H, teamFirst: true }), { do: 'person', why: 'closed' });
   assertEquals(nextMove({ ...day, waitingSince: now - 47 * H, lastWrote: now - 50 * H }), { do: 'wait', until: now + H });
   assertEquals(nextMove({ ...day, waitingSince: now - 48 * H }), { do: 'person', why: 'no_answer' });
   const night = nextMove({ ...day, daytime: (t) => t >= now + 5 * H });
   assertEquals(night, { do: 'wait', until: now + 5 * H });
});

Deno.test('the red flag: an agent who said it all is a person’s decision; "I do not bet" adds no flag', () => {
   const said = settleGoals(
      'agent',
      [],
      [],
      [...found(), goal('money', { value: 'the site’s account' }), goal('own', { value: 'no' })],
      NONE
   );
   const old = agentFlag({ jobs: [], site: null, earnsPhp: null, money: null, ownBets: null }, null);
   const [flag, other] = flagsAfter([old, 'something else'], 'agent', said, null);
   assert(!flag.includes('Not said yet'));
   assertStringIncludes(flag, 'OK only if their own pay covers the loan');
   assertEquals(other, 'something else');
   assertEquals(flagsAfter(['x'], 'asked', [goal('own', { value: 'no' })], null), ['x']);
   const yes = flagsAfter([], 'asked', [goal('own', { value: 'yes', said: 'yes scatter' })], null);
   assert(yes[0].startsWith(ANSWERS_FLAG));
   // told twice, written once
   assertEquals(flagsAfter(yes, 'asked', [goal('own', { value: 'yes', said: 'yes scatter' })], null), yes);
});

Deno.test('the post has their words, what is open, and never a yes or no', () => {
   const goals = settleGoals('agent', [], [], found(), NONE);
   const post = teamPost({
      who: 'Ana Cruz',
      matter: 'agent',
      goals,
      ended: { how: 'person', why: 'no_answer' },
      rounds: 1,
      papersOpen: false
   });
   assertStringIncludes(post, 'has not said everything about betting');
   assertStringIncludes(post, 'Luckyhippo.example');
   assertStringIncludes(post, '❓ Still not said: whose account the players’ money goes through, if they bet themselves');
   assertStringIncludes(linkAnswerText(goals), 'From Messenger. what they do there: top up of members is my job there');
});

// ₱1,000 or more of betting in the history: asked first, then a person decides (George 2026-12-27). All made up.
const HELD_LINES: Line[] = [
   { n: 1, who: 'us', where: 'Messenger', at: at(1), text: 'Were they for you, for other people, or both?' },
   { n: 2, who: 'them', where: 'Messenger', at: at(2), text: 'for my neighbors po, i put 5 on top of every 50' }
];
const heldRead = (value: string) =>
   foundIn(
      {
         points: [
            { key: 'whose', said: 'answered', line: 2, quote: 'for my neighbors po', value },
            { key: 'adds', said: 'answered', line: 2, quote: 'i put 5 on top of every 50', value: '₱5 for each ₱50' }
         ]
      },
      goalList('held', [], []),
      HELD_LINES
   ).goals;

Deno.test('held: two short questions, never the agent list', () => {
   const goals = goalList('held', [], []);
   assertEquals(
      goals.map((g) => g.key),
      ['whose', 'adds']
   );
   const asks = goalAsks('held', goals, [], NONE, 'PH');
   assertEquals(asks.length, 2);
   assertStringIncludes(asks[0].en, 'for you, for other people, or both?');
   assertStringIncludes(asks[1].en, 'how much do you add for each ₱50?');
   for (const a of asks) assert(!/agent|partner|proof|loan|gambl/i.test(`${a.en} ${a.local}`), a.en);
});

Deno.test('held: for other people, with what they add = settled; for themselves = the second question goes', () => {
   assertEquals(openGoals(settleGoals('held', [], [], heldRead('others'), NONE)), []);
   const own = settleGoals('held', [], [], [goal('whose', { state: 'answered', value: 'me', said: 'mine' })], NONE);
   assertEquals(
      own.map((g) => g.key),
      ['whose']
   );
   const both = settleGoals('held', [], [], [goal('whose', { state: 'answered', value: 'both', said: 'both' })], NONE);
   assertEquals(
      openGoals(both).map((g) => g.key),
      ['adds']
   );
   assertEquals(goalAsks('held', both, [], NONE, 'PH').length, 1);
   // Alone, the question says which payments it means.
   assertStringIncludes(goalAsks('held', both, [], NONE, 'PH')[0].en, 'payments that you made for other people');
   assertEquals(openGoals(settleGoals('held', [], [], [goal('whose', { state: 'refused', said: 'no comment' })], NONE)), []);
});

Deno.test('held: a word that is not me / others / both is not an answer, and a doubtful one goes', () => {
   assertEquals(
      heldRead('friends').map((g) => g.key),
      ['adds']
   );
   const kept = keepChecked(heldRead('others'), {
      items: [
         { i: 1, ok: true, value_ok: false },
         { i: 2, ok: true, value_ok: true }
      ]
   });
   assertEquals(
      kept.map((g) => g.key),
      ['adds']
   );
});

Deno.test('held: at most two messages', () => {
   const o = {
      goals: goalList('held', [], []),
      now: Date.UTC(2026, 11, 20, 4),
      lastWrote: Date.UTC(2026, 11, 20, 3),
      teamTypedAt: null,
      daytime: () => true,
      waitingSince: null,
      putOffAt: null
   };
   assertEquals(nextMove({ ...o, rounds: 1, maxRounds: HELD_ROUNDS }).do, 'ask');
   assertEquals(nextMove({ ...o, rounds: 2, maxRounds: HELD_ROUNDS }), { do: 'person', why: 'rounds' });
});

Deno.test('held: the flag says they bet only when they said so; the post has the money next to the pay', () => {
   const others = settleGoals('held', [], [], heldRead('others'), NONE);
   assertEquals(flagsAfter(['🎰 Gambling in their statement: X'], 'held', others, null), ['🎰 Gambling in their statement: X']);
   const both = settleGoals('held', [], [], heldRead('both'), NONE);
   assertStringIncludes(flagsAfter([], 'held', both, null)[0], 'they say they bet');
   const facts = heldFacts({ php: 4200, open: 0, pay: 21000, days: 90 });
   assertEquals(facts, '₱4,200 went to betting in the last 90 days. Take-home pay: ₱21,000 a month.');
   assertStringIncludes(heldFacts({ php: 4200, open: 2 })!, 'or more went to betting');
   assertStringIncludes(heldFacts({ php: 4200 })!, 'No full month of payslips');
   const post = teamPost({ who: 'Ana', matter: 'held', goals: others, ended: { how: 'done' }, rounds: 1, papersOpen: false, facts });
   assertStringIncludes(post, 'i put 5 on top of every 50');
   assertStringIncludes(post, facts!);
   assertStringIncludes(post, 'Their word is not proof');
});

Deno.test('held: "it was all me" = the post says reject, everybody else is weighed against their pay (George 2026-12-27)', () => {
   const post = (value: string) =>
      teamPost({
         who: 'Ana',
         matter: 'held',
         goals: [{ key: 'whose', label: LABEL.whose, state: 'answered', said: 'akin po', value }],
         ended: { how: 'done' },
         rounds: 1,
         papersOpen: false
      });
   assertStringIncludes(post('me'), 'own betting, so reject');
   assertStringIncludes(post('others'), 'OK only if their own pay covers the loan');
});

// ---- Nothing we ask says what we look for (George 2026-12-27) -------------------------------------------
const NAMES_IT = /\b(bet|bets|betting|gambl\w*|casino|sabong|sugal|taya|itinataya|judi|taruhan|players?|pemain)\b/i;
const PAID = [
   { php: 500, who: 'Play Zone', day: '2026-12-05', at: '20:14' },
   { php: 1300, who: 'Casino Plus', day: '2026-12-07', at: null }
];

Deno.test('a question about their history, a hold or work for a site names no betting, in any language', () => {
   for (const matter of ['history', 'held', 'agent'] as const)
      for (const picks of [null, [], PAID.slice(0, 1), PAID]) {
         const goals = withPicks(settleGoals(matter, [], [], [], NONE), picks);
         const asks = goalAsks(matter, goals, [], NONE, 'PH');
         assert(asks.length > 0, matter);
         const said = asks.flatMap((a) => [a.en, a.local]).concat(goalAsks(matter, goals, [], NONE, 'ID').map((a) => a.local));
         for (const text of said) assert(!NAMES_IT.test(text) && !/Play Zone|Casino Plus/.test(text), `${matter}: ${text}`);
      }
});

Deno.test('the payments: looked up once, kept on their point, named with the time only when it is sure', () => {
   const open = settleGoals('held', [], [], [], NONE);
   assert(needsPicks(open));
   assert(!needsPicks(withPicks(open, [])));
   assert(!needsPicks(settleGoals('agent', [], [], [], NONE)));
   assertEquals(picksOf(withPicks(open, PAID)), PAID);
   assertEquals(picksOf(open), null);
   const one = goalAsks('held', withPicks(open, PAID.slice(0, 1)), [], NONE, 'PH')[0];
   assertStringIncludes(one.en, 'a payment in your history: ₱500 on 5 Dec at 8:14 PM. What was it for');
   assertStringIncludes(one.local, '₱500 noong 5 Dec nang 8:14 PM');
   assertStringIncludes(goalAsks('held', withPicks(open, PAID), [], NONE, 'PH')[0].en, '₱500 on 5 Dec at 8:14 PM and ₱1,300 on 7 Dec. What were they for');
});

Deno.test('the AI and the team know where the payments went, the person was not told', () => {
   const goals = withPicks(settleGoals('held', [], [], [], NONE), PAID);
   const input = JSON.parse(readInput('held', goals, [], LINES, [], [], PAID));
   assertEquals(input.payments.length, 2);
   assertStringIncludes(input.payments[0], 'to Play Zone');
   const post = (rounds: number) =>
      teamPost({ who: 'Ana', matter: 'held', goals: withPicks([{ key: 'whose', label: LABEL.whose, state: 'answered', said: 'akin po', value: 'me' }], PAID), ended: { how: 'done' }, rounds, papersOpen: false });
   assertStringIncludes(post(1), 'without saying where they went');
   assertStringIncludes(post(1), 'Play Zone');
   assert(!post(0).includes('without saying where they went'));
});
