import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { postStuckPeople, sinceWords, stuckPost, type StuckRow, waitingPost } from './stuckPeople.ts';

const NOW = Date.parse('2026-12-25T02:10:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
// Made-up people.
const row = (id: string, more: Partial<StuckRow> = {}): StuckRow => ({
   user_id: `id-${id}`,
   username: `borrower-${id}`,
   name: `Ana ${id}`,
   stage: 'decision',
   since: ago(3),
   whose: 'us',
   team_line: 'Graded 3 days ago, waiting for your yes or no.',
   ...more
});
const urls = (keyboard: unknown) => JSON.stringify(keyboard).match(/https:[^"]+/g) ?? [];

Deno.test('nobody stuck = no post', () => assertEquals(stuckPost([], NOW), null));

Deno.test('our move comes first, the newest on top, with the day and how long', () => {
   const post = stuckPost(
      [row('Cruz', { since: '2026-12-20T03:33:00Z' }), row('Reyes', { since: ago(2) }), row('Lim', { whose: 'them', stage: 'signup' })],
      NOW
   )!;
   assert(post.text.startsWith('🧭 Who got stuck in the last 7 days, Dec 25\n3 people · your move 2 · their move 1'));
   assert(post.text.includes('2. Ana Cruz, since Dec 20 (5 days)\n   Graded 3 days ago, waiting for your yes or no.'));
   assert(post.text.indexOf('Ana Reyes') < post.text.indexOf('Ana Cruz'));
   assert(post.text.indexOf('Your move') < post.text.indexOf('Waiting for them'));
});

Deno.test('a sentence that carries its own day does not get a second one', () => {
   const post = stuckPost(
      [
         row('Cruz', {
            since: '2026-12-20T03:33:00Z',
            team_line: 'Request for $12345 held since Dec 20 (5 days): something new, a person must look.'
         })
      ],
      NOW
   )!;
   assertEquals(post.text.match(/5 days/g)?.length, 1);
});

Deno.test('waiting for them is a count per step with the three newest, and a new step still shows', () => {
   const rows = [1, 2, 3, 4].map((n) => row(`S${n}`, { whose: 'them', stage: 'signup', since: ago(n) }));
   const post = stuckPost([...rows, row('New', { whose: 'them', stage: 'some_step' })], NOW)!;
   assert(post.text.includes('• First questions not finished: 4\n   Newest: Ana S1 (24 hours), Ana S2 (2 days), Ana S3 (3 days)'));
   assert(!post.text.includes('Ana S4'));
   assert(post.text.includes('• some step: 1'));
   assert(post.text.includes('nobody waits for you'));
});

Deno.test('our system and booked calls are counted apart', () => {
   const post = stuckPost(
      [
         row('A', { whose: 'system', stage: 'grading', team_line: 'Our AI has not graded it.' }),
         row('B', { whose: 'nobody', stage: 'call' })
      ],
      NOW
   )!;
   assert(post.text.includes('our system 1 · call booked 1'));
   assert(post.text.includes('⚙️ Our system has to finish (1)\n• Ana A, since'));
});

Deno.test('a long list stays one short post that says how many more', () => {
   const rows = Array.from({ length: 60 }, (_, n) => row(`${n} ${'Long '.repeat(20)}`, { since: ago(n / 10), team_line: 'word '.repeat(200) }));
   const post = stuckPost([...rows, ...rows.map((r) => ({ ...r, whose: 'them', stage: 'form' }))], NOW)!;
   assert(post.text.length <= 3600, String(post.text.length));
   assert(/\+5\d more in the full list/.test(post.text));
});

Deno.test('the people who did not fit are named by what they wait for', () => {
   const first = Array.from({ length: 9 }, (_, n) => row(`${n}`, { since: ago(n / 10) }));
   const post = stuckPost(
      [...first, row('Held', { stage: 'team_check', since: ago(6) }), row('Odd', { stage: 'some_step', since: ago(5) })],
      NOW
   )!;
   assert(post.text.includes('+3 more in the full list: 1 yes or no, 1 some step, 1 held request'));
});

Deno.test('an answer nobody has looked at, a paper they cannot get and a payout get their own words', () => {
   const first = Array.from({ length: 8 }, (_, n) => row(`${n}`, { since: ago(n / 10) }));
   const post = stuckPost(
      [
         ...first,
         row('Answer', { since: ago(1), blocker: 'answer_not_read' }),
         row('Cannot', { since: ago(1), stage: 'papers', blocker: 'paper_cannot_get' }),
         row('Payout', { since: ago(1), stage: 'team_check', blocker: 'team_check_id_payout_in_progress' })
      ],
      NOW
   )!;
   assert(post.text.includes('1 answer nobody has looked at'));
   assert(post.text.includes('1 cannot get a paper'));
   assert(!post.text.includes('papers to check'));
   assert(post.text.includes('1 payout to check'));
   assert(!post.text.includes('held request'));
});

Deno.test('someone who cannot get the paper is in the post with the sentence, even waiting on a link', () => {
   const line = 'Loan form for $12345 not sent: they say they cannot get electric bill (told us Dec 9). You decide what they can send instead.';
   const post = stuckPost([row('Cannot', { stage: 'asked', blocker: 'paper_cannot_get', team_line: line }), row('B', { whose: 'them', stage: 'papers' })], NOW)!;
   assert(post.text.includes(`   ${line}`));
   assert(post.text.includes('your move 1 · their move 1'));
});

Deno.test('a slot they did not confirm and a request that ran out are counted inside their step', () => {
   const them = (id: string, stage: string, blocker: string) => row(id, { whose: 'them', stage, blocker });
   const post = stuckPost(
      [
         them('A', 'book_call', 'call_slot_released'),
         them('B', 'book_call', 'call_slot_released'),
         them('C', 'book_call', 'call_not_booked'),
         them('D', 'form', 'request_expired'),
         them('E', 'papers', 'paper_missing')
      ],
      NOW
   )!;
   assert(post.text.includes('• Have to book a call: 3 (2 did not confirm the last one)'));
   assert(post.text.includes('• Approved, no open request: 1 (1 their request ran out)'));
   assert(post.text.includes('• Papers missing: 1\n'));
   assert(!post.text.includes('none booked'));
});

Deno.test('no "@name" and no email reaches the post, and it opens the list and the people', () => {
   const post = stuckPost(
      [row('A', { name: null, username: '@borrower-a', team_line: 'linked to @borrower-b, a@example.com' }), row('B')],
      NOW
   )!;
   assert(!post.text.includes('@'));
   assertEquals(urls(post.keyboard), [
      'https://moodeng.app/admin/stuck',
      'https://moodeng.app/admin/user/id-A',
      'https://moodeng.app/admin/user/id-B'
   ]);
   assert(!JSON.stringify(post.keyboard).includes('@'));
   assertEquals(urls(stuckPost([row('A')], NOW)!.keyboard).length, 2);
});

Deno.test('odd rows never break it', () => {
   assertEquals(sinceWords({ since: null }, NOW), null);
   assertEquals(sinceWords({ since: 'not a day' }, NOW), null);
   const post = stuckPost(
      [row('A', { name: ' ', username: null, since: null, team_line: null }), row('B', { whose: 'them', stage: 'form', since: null })],
      NOW
   )!;
   assert(post.text.includes('1. No name\n   Open the person to see why.'));
   assert(post.text.includes('Newest: Ana B'));
});

// ── the door ──
type Setting = { key: string; value: string };
const fake = (settings: Setting[], rows: unknown, fail: { rpc?: string; settings?: string } = {}) => {
   const saved: Setting[] = [];
   const rpcs: Array<[string, unknown]> = [];
   const svc = {
      from: () => ({
         select: () => ({
            in: (_: string, keys: string[]) =>
               Promise.resolve(
                  fail.settings
                     ? { data: null, error: { message: fail.settings } }
                     : { data: settings.filter((s) => keys.includes(s.key)), error: null }
               )
         }),
         upsert: (s: Setting) => {
            saved.push(s);
            return Promise.resolve({ error: null });
         }
      }),
      rpc: (name: string, args: unknown) => {
         rpcs.push([name, args]);
         return Promise.resolve(fail.rpc ? { data: null, error: { message: fail.rpc } } : { data: rows, error: null });
      }
   };
   const sent: Array<{ chat: unknown; text: string }> = [];
   const send = (chat: unknown, text: string) => {
      sent.push({ chat, text });
      return Promise.resolve({});
   };
   // deno-lint-ignore no-explicit-any
   return { svc: svc as any, send: send as any, sent, saved, rpcs };
};
const CHAT = { key: 'prescreen_chat_id', value: '-1' };

Deno.test('dry returns the text and sends and saves nothing, also when switched off', async () => {
   const f = fake([CHAT, { key: 'stuck_post', value: 'off' }], [row('A')]);
   const out = (await postStuckPeople(f.svc, { dry: true, daily: true, now: NOW, send: f.send })) as { dry?: boolean; text?: string };
   assertEquals(out.dry, true);
   assert(out.text?.includes('Ana A'));
   assertEquals([f.sent.length, f.saved.length], [0, 0]);
   assertEquals(f.rpcs, [['admin_stuck_people', { p_days: 45 }]]);
});

Deno.test('the daily run posts once a Bangkok day, to its own chat when set', async () => {
   const f = fake([CHAT, { key: 'stuck_post_chat_id', value: '-2' }], [row('A')]);
   await postStuckPeople(f.svc, { daily: true, now: NOW, send: f.send });
   assertEquals(
      f.sent.map((s) => s.chat),
      ['-2']
   );
   assertEquals(f.saved, [{ key: 'stuck_post_last_day', value: '2026-12-25' }]);
   const again = fake([CHAT, ...f.saved], [row('A')]);
   await postStuckPeople(again.svc, { daily: true, now: NOW, send: again.send });
   assertEquals(again.sent.length, 0);
   // by hand it goes out again, and does not use up the daily one
   await postStuckPeople(again.svc, { now: NOW, send: again.send });
   assertEquals([again.sent.length, again.saved.length], [1, 0]);
});

Deno.test('off, unread settings or an unread list = nothing sent', async () => {
   for (const f of [
      fake([CHAT, { key: 'stuck_post', value: 'off' }], [row('A')]),
      fake([CHAT], [row('A')], { settings: 'down' }),
      fake([CHAT], null, { rpc: 'down' }),
      fake([], [row('A')]),
      fake([CHAT], [])
   ]) {
      await postStuckPeople(f.svc, { daily: true, now: NOW, send: f.send });
      assertEquals([f.sent.length, f.saved.length], [0, 0]);
   }
});

Deno.test('people our reminders cannot reach: their names in one line, counted once', () => {
   const them = (n: number, more: Partial<StuckRow> = {}) => row(`S${n}`, { whose: 'them', stage: 'asked', since: ago(n), ...more });
   const plain = stuckPost([them(1), them(2)], NOW)!;
   assert(!plain.text.includes('by hand'));
   const one = stuckPost([them(1), them(2, { write_by_hand: true })], NOW)!;
   assertEquals(one.text, `${plain.text}\n✍️ Write by hand, our reminders cannot reach: Ana S2`);
   assertEquals([one.people, one.theirs], [2, 2]);
   const many = stuckPost(
      [1, 2, 3, 4, 5, 6].map((n) => them(n, { write_by_hand: true })),
      NOW
   )!;
   assert(many.text.endsWith('cannot reach: Ana S1, Ana S2, Ana S3, Ana S4 +2'));
});

Deno.test('only the last 7 days; no known day is kept; all older = no post', () => {
   const post = stuckPost([row('New', { since: ago(6.9) }), row('Old', { since: ago(7.1) }), row('Odd', { since: null })], NOW)!;
   assert(!post.text.includes('Ana Old'));
   assert(post.text.includes('Ana New') && post.text.includes('Ana Odd'));
   assertEquals(post.people, 2);
   assertEquals(stuckPost([row('Old', { since: ago(8) })], NOW), null);
});

const BET = '🎰 Small betting in their statement: Some Casino ×2 (2 lines, ₱1,200)';
const BORROWS = 'borrowing to repay other loans (a loan app on the payslip)';
const flags = (...list: string[]) => ({ detail: { flags: list } });

Deno.test('two different warnings = off the list, named apart; one warning or one fact said twice stays', () => {
   const post = stuckPost(
      [
         row('No', flags(BET, BORROWS)),
         row('One', flags(BET)),
         row('Twice', flags(BET, 'possible mule / gambling account (money doesn’t fit them) (Over ₱1,000 spent on casino lines)')),
         row('Unread', flags('🎰 Gambling check couldn’t read every screenshot: look at the history yourself', BORROWS)),
         row('Later', { ...flags(BET, BORROWS), stage: 'papers' })
      ],
      NOW
   )!;
   assertEquals([post.people, post.yours], [4, 4]);
   assert(post.text.endsWith('🚫 Look like a no (1), not on the list. They still need your no in Pre-screenings\n• Ana No: betting in their history, borrowing to repay loans'));
   assert(!JSON.stringify(post.keyboard).includes('id-No'));
});

Deno.test('what is missing and what the chat says stand under the sentence, each on its own line', () => {
   const post = stuckPost(
      [row('A', { missing: 'Missing from them: payslips.', chat: 'They asked us something, nobody answered yet.' })],
      NOW
   )!;
   assert(
      post.text.includes(
         '   Graded 3 days ago, waiting for your yes or no.\n   Missing from them: payslips.\n   They asked us something, nobody answered yet.'
      )
   );
});

Deno.test('second post: everyone past the interview who has to do something, by name, with what is missing', async () => {
   const them = (id: string, stage: string, more: Partial<StuckRow> = {}) =>
      row(id, { whose: 'them', stage, missing: `Missing from them: ${id}.`, ...more });
   const rows = [
      row('Us'),
      them('A', 'asked'),
      them('B', 'book_call'),
      them('C', 'interview_open'),
      them('Old', 'papers', { since: ago(9) })
   ];
   const text = waitingPost(rows, NOW)!;
   assert(text.startsWith('🧩 Waiting for them, past the interview (2): what is missing'));
   assert(text.includes('Missing from them: A.') && text.includes('Missing from them: B.'));
   assert(!/Ana (C|Old|Us)/.test(text));
   assertEquals(waitingPost([row('Us'), them('C', 'interview_open')], NOW), null);
   assert(
      waitingPost(
         Array.from({ length: 60 }, (_, i) => them(`N${i}`, 'asked', { chat: 'x'.repeat(400) })),
         NOW
      )!.length <= 4000
   );

   const f = fake([CHAT], rows);
   await postStuckPeople(f.svc, { daily: true, now: NOW, send: f.send });
   assertEquals([f.sent.length, f.saved.length], [2, 1]);
});

Deno.test('before the interview is sent and no answer for a day: only counted, not on the list', () => {
   const quiet = row('Quiet', { whose: 'them', stage: 'interview_open', since: ago(3), check_in_at: ago(2) });
   const post = stuckPost(
      [row('Cruz', { since: ago(1) }), quiet, row('Open', { whose: 'them', stage: 'interview_open', since: ago(3) })],
      NOW
   )!;
   assert(post.text.includes('2 people · your move 1 · their move 1'));
   assert(post.text.includes('💤 No answer for over a day (1)'));
   assert(!post.text.includes('Ana Quiet'));
});
