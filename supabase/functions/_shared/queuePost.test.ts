// deno test supabase/functions/_shared/queuePost.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import type { PathFacts } from './personPath.ts';
import { personPath } from './personPath.ts';
import { changeLines, isFullSlot, keptQuietLine, oursChange, postQueue, type QueuePerson, queuePost, queueSlot, readLastList, withKeptQuiet } from './queuePost.ts';
import { type Gaps, missingOf, openItems, pathWithItems } from './stuckItems.ts';

const NOW = Date.parse('2026-12-28T05:00:00Z'); // 12 PM in Bangkok
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const person = (n: number, name: string, stage: string, hours: number, more: Partial<QueuePerson> = {}): QueuePerson => ({
   user_id: id(n),
   name,
   stage,
   since: ago(hours),
   whose: 'them',
   ...more
});
const facts = (p: QueuePerson, more: Partial<PathFacts> = {}): PathFacts => ({
   user_id: p.user_id,
   stage: p.stage,
   blocker: p.blocker,
   whose: p.whose,
   contact: 'messenger',
   interview_sent: true,
   papers_known: true,
   ...more
});
const gaps = (...items: Array<[id: string, who: string, words: string]>): Gaps => {
   const of = (who: string) => items.filter((i) => i[1] === who).map((i) => i[2]);
   return {
      items: items.map(([key, who, words]) => ({ id: key, who, words })),
      them: of('them'),
      us: of('us'),
      later: of('later'),
      reading: of('reading')
   };
};
const paper = (key: string, tone: string, name: string) => ({ id: key, tone, name });

Deno.test('what is missing: each paper once, with why, and what they stand on first', () => {
   const p = person(1, 'Ana Reyes', 'asked', 5, { blocker: 'waiting_papers' });
   const path = personPath(
      facts(p, {
         papers: [
            paper('papers_history', 'ours', 'GCash history'),
            paper('papers_payslips', 'theirs', 'Payslips'),
            paper('papers_electric', 'theirs', 'Electric bill')
         ]
      }),
      NOW
   );
   const items = openItems(
      {
         ...gaps(
            ['papers_history', 'them', 'one month of GCash or bank history (their file is locked)'],
            ['papers_electric', 'later', 'electric bill'],
            ['papers_payslips', 'them', 'payslips for the whole month (they sent a different paper)']
         )
      },
      path
   );
   assertEquals(
      items.map((i) => [i.key, i.dot, i.who, i.name, i.why]),
      [
         ['papers_payslips', 'payslip', 'them', 'Payslips for the whole month', 'they sent a different paper'],
         ['papers_history', 'history', 'them', 'One month of GCash or bank history', 'their file is locked'],
         ['papers_electric', 'bills', 'later', 'Electric bill', '']
      ]
   );
   assertEquals(missingOf(items).length, 2);
   // The dots agree with it: the locked file is theirs, the bill nobody asked for is not missing.
   const dots = Object.fromEntries(pathWithItems(path, items).dots.map((d) => [d.key, d.state]));
   assertEquals([dots.history, dots.payslip, dots.bills], ['missing', 'missing', 'later']);
});

Deno.test('steps that are no paper: the interview, the call, our own yes, money', () => {
   const of = (p: QueuePerson, more: Partial<PathFacts> = {}, g: Gaps | null = null) =>
      openItems(g, personPath(facts(p, more), NOW)).map((i) => `${i.who}: ${i.name} (${i.why})`);
   assertEquals(of(person(1, 'A', 'interview_open', 1), { interview_sent: false, answered: 8, total: 9 }), [
      'them: The interview (8 of 9 answered)'
   ]);
   assertEquals(of(person(1, 'A', 'signup', 1), { interview_sent: false, contact: null }), [
      'them: The first questions (first questions not finished)'
   ]);
   assertEquals(
      of(
         person(1, 'A', 'book_call', 1, { blocker: 'call_not_booked' }),
         { yes: true },
         gaps(['papers_electric', 'later', 'electric bill'])
      ),
      ['them: A time for the video call (not booked)', 'later: Electric bill ()']
   );
   assertEquals(of(person(1, 'A', 'decision', 1, { whose: 'us' }), {}, gaps()), ['us: Your yes or no (waiting for your yes or no)']);
   assertEquals(of(person(1, 'A', 'board', 1, { whose: 'us' }), { yes: true, id_ok: true, request: true }, null), [
      'us: Money for the loan (on the board, no lender yet)'
   ]);
   // "a time for the video call" comes from the database too: once
   assertEquals(of(person(1, 'A', 'book_call', 1), { yes: true }, { ...gaps(), them: ['a time for the video call'] }).length, 1);
   assertEquals(openItems(null, null), []);
   assertEquals(
      openItems(
         {
            items: [
               { id: 'papers_history', who: 'nobody', words: 'x' },
               { id: null, who: 'them', words: 'x' }
            ]
         },
         null
      ),
      []
   );
});

const crowd = () => {
   const all = [
      person(1, 'Ana @Reyes', 'board', 13, { whose: 'us', blocker: 'not_funded' }),
      person(2, 'Ben Cruz', 'decision', 30, {
         whose: 'us',
         blocker: 'team_decision',
         gaps: gaps(['papers_payslips', 'them', 'payslips for the whole month (only half a month came)'])
      }),
      person(3, 'Cara Lim', 'asked', 20, {
         blocker: 'waiting_papers',
         gaps: gaps(
            ['papers_payslips', 'them', 'payslips for the whole month'],
            ['papers_history', 'them', 'one month of GCash or bank history (only 9 days came)']
         )
      }),
      person(4, 'Dan Uy', 'book_call', 6, { blocker: 'call_not_booked', gaps: gaps() }),
      person(5, 'Ella Go', 'interview_open', 2),
      person(6, 'Finn Sy', 'interview_start', 0.5),
      person(7, 'Gia Tan', 'contact', 40),
      person(8, 'Hal Ong', 'signup', 3),
      person(9, 'Ivy Yu', 'call', 10, { whose: 'nobody', blocker: 'call_booked' }),
      person(10, 'Too Long Ago', 'interview_open', 60),
      person(11, 'Old But Ours', 'decision', 80, { whose: 'us' }),
      person(12, 'Quiet One', 'contact', 40, { check_in_at: ago(30) })
   ];
   return {
      all,
      paths: new Map(
         all.map((p) => [
            p.user_id,
            facts(p, {
               interview_sent: !['signup', 'contact', 'interview_open', 'interview_start'].includes(p.stage),
               yes: ['board', 'book_call', 'call'].includes(p.stage),
               id_ok: p.stage === 'board',
               request: p.stage === 'board'
            })
         ])
      )
   };
};

const linked = (post: { text: string; entities: Array<{ type: string; offset: number; length: number; url?: string }> }) =>
   post.entities.filter((e) => e.type === 'text_link').map((e) => [post.text.slice(e.offset, e.offset + e.length), e.url?.split('/').pop()]);

Deno.test('the post: our move with the longest wait first, their move, and the rest as counts', () => {
   const { all, paths } = crowd();
   const post = queuePost(all, paths, NOW);
   assert(post);
   assertEquals(
      post.text,
      `🚦 The queue · Mon 28 Dec, 12:00 PM
3 need you · 2 wait on them · 5 not started

👉 Your move, oldest first
1. Old But Ours · 3 days · yes or no
2. Ben Cruz · 30 h · yes or no
3. Ana Reyes · 13 h · fund the loan

⏳ Their move (the app reminds them)
• Dan Uy · 6 h · 1 missing
• Cara Lim · 20 h · 2 missing

💤 Nothing to do: 2 in the interview · 1 no Messenger · 1 first questions · 1 quiet for a day · 1 call booked`
   );
   // The emoji before a name do not shift its link
   assertEquals(linked(post), [
      ['Old But Ours', id(11)],
      ['Ben Cruz', id(2)],
      ['Ana Reyes', id(1)],
      ['Dan Uy', id(4)],
      ['Cara Lim', id(3)]
   ]);
   assertEquals(
      post.entities.filter((e) => e.type === 'bold').map((e) => post.text.slice(e.offset, e.offset + e.length)),
      ['🚦 The queue', '👉 Your move, oldest first', '⏳ Their move']
   );
   assertEquals(
      post.keyboard.map((row) => row.map((b) => b.text)),
      [['See what is missing'], ['1. Old But Ours', '2. Ben Cruz', '3. Ana Reyes']]
   );
   assertEquals([post.ours, post.missing], [3, 2]);
   assertEquals(queuePost([], new Map(), NOW), null);
   assertEquals(queuePost([all[9]], paths, NOW), null);
});

Deno.test('a very long queue: 8 and 6 names, then "+N more", and it fits one message', () => {
   const many = Array.from({ length: 60 }, (_, i) =>
      person(100 + i, `Somebody With A Rather Long Name ${i}`, i % 3 ? 'asked' : 'decision', 1 + (i % 40), {
         whose: i % 3 ? 'them' : 'us',
         gaps: gaps(
            ['papers_payslips', 'them', 'payslips for the whole month (they sent a different paper)'],
            ['papers_history', 'them', 'one month of GCash or bank history (their file is locked)'],
            ['papers_electric', 'them', 'electric bill']
         )
      })
   );
   const post = queuePost(many, new Map(many.map((p) => [p.user_id, facts(p)])), NOW);
   assert(post && post.text.length <= 3600, String(post?.text.length));
   assert(post.text.includes('20 need you · 40 wait on them'));
   assert(post.text.includes('\n+12 more') && post.text.includes('\n+34 more'));
   assertEquals(linked(post).length, 14);
   assertEquals(post.keyboard.map((row) => row.length), [1, 3]);
});

Deno.test('sent once per slot, only when it is on, and a fault never stops the cards', async () => {
   const { all, paths } = crowd();
   const settings: Record<string, string> = { prescreen_chat_id: '-1' };
   const sent: string[] = [];
   const svc = {
      from: () => ({
         select: () => ({
            in: () => Promise.resolve({ data: Object.entries(settings).map(([key, value]) => ({ key, value })), error: null })
         }),
         upsert: (row: { key: string; value: string }) => Promise.resolve(((settings[row.key] = row.value), { error: null }))
      })
   };
   // deno-lint-ignore no-explicit-any
   const send = ((chat: string) => Promise.resolve(sent.push(chat))) as any;
   assertEquals(await postQueue(svc, all, paths, NOW, send), 'switched off');
   settings.queue_post = 'on';
   assertEquals(await postQueue(svc, all, paths, NOW, send), 'sent');
   assertEquals(await postQueue(svc, all, paths, NOW + 60_000, send), 'already sent');
   settings.queue_post_chat_id = '-2';
   // 6 PM, the same people: no post, and it is not asked again in this slot.
   assertEquals(await postQueue(svc, all, paths, NOW + 6 * 3_600_000, send), 'nothing changed');
   assertEquals(await postQueue(svc, all, paths, NOW + 6 * 3_600_000, send), 'already sent');
   // 6 AM: everybody, whatever changed.
   assertEquals(await postQueue(svc, all, paths, NOW + 18 * 3_600_000, send), 'sent');
   assertEquals(sent, ['-1', '-2']);
   assertEquals(await postQueue(svc, all, paths, NOW + 42 * 3_600_000, () => Promise.reject(new Error('Telegram is down'))), 'failed');
});

Deno.test('the four times a day are those of the cron', () => {
   assertEquals(queueSlot(Date.parse('2026-12-28T05:00:20Z')), '2026-12-28T05:00:00.000Z');
   assertEquals(queueSlot(Date.parse('2026-12-28T04:59:59Z')), '2026-12-27T23:00:00.000Z');
   assertEquals(queueSlot(Date.parse('2026-12-28T22:59:00Z')), '2026-12-28T17:00:00.000Z');
});

const textOf = (...all: QueuePerson[]) => queuePost(all, new Map(all.map((p) => [p.user_id, facts(p)])), NOW)?.text ?? '';

Deno.test('a paper nobody looked at puts them in our move, once, and never also in theirs', () => {
   const booking = person(1, 'Ian Santos', 'book_call', 4, {
      blocker: 'call_not_booked',
      gaps: gaps(['papers_payslips', 'us', 'payslips for the whole month'], ['papers_pay_lands', 'them', 'where their pay arrives'])
   });
   const booked = person(2, 'Tony Cruz', 'call', 2, {
      whose: 'nobody',
      gaps: gaps(['papers_history', 'us', 'one month of GCash or bank history'], ['papers_electric', 'us', 'electric bill'])
   });
   const ours = person(3, 'Ana Reyes', 'decision', 60, { whose: 'us', gaps: gaps(['papers_history', 'us', 'one month of GCash or bank history']) });
   const text = textOf(booking, booked, ours);
   assert(text.includes('1. Ana Reyes · 2 days · yes or no\n2. Ian Santos · 4 h · look at the payslips\n3. Tony Cruz · 2 h · look at the GCash or bank history and the electric bill'), text);
   for (const name of ['Ian Santos', 'Tony Cruz', 'Ana Reyes']) assertEquals(text.split(name).length, 2, name);
   assert(!text.includes('Their move') && !text.includes('booked'), text);
});

Deno.test('what the team has to do, in plain words', () => {
   const says = (stage: string, blocker: string, more: Partial<PathFacts> = {}, g?: Gaps) => {
      const p = person(1, 'Bea Lim', stage, 5, { whose: 'us', blocker, gaps: g ?? gaps() });
      return /1\. Bea Lim · 5 h · (.*)/.exec(queuePost([p], new Map([[p.user_id, facts(p, more)]]), NOW)?.text ?? '')?.[1];
   };
   assertEquals(says('decision', 'team_decision'), 'yes or no');
   assertEquals(says('decision', 'team_decision', { call_outcome: 'attended' }), 'yes or no after the call');
   assertEquals(says('call', 'call_done_no_decision'), 'yes or no after the call');
   assertEquals(says('call', 'call_no_outcome'), 'say how the call went');
   assertEquals(says('decision', 'answer_not_read'), 'read their answer');
   assertEquals(says('team_check', 'team_check_not_approved', { yes: true }), 'check their held request');
   assertEquals(says('papers', 'paper_team_check', { yes: true }, gaps(['papers_electric', 'us', 'electric bill'])), 'look at the electric bill');
   assertEquals(says('papers', 'paper_team_check', { yes: true }, gaps(['some_bill', 'us', 'the bill this loan is for'])), 'look at the bill this loan is for');
   assertEquals(says('papers', 'paper_team_check', { yes: true }, gaps(['some_place', 'us', 'where their pay arrives'])), 'look at where their pay arrives');
   assertEquals(says('grading', 'ai_grade_failed'), 'look at their interview');
   assertEquals(says('asked', 'something new', { yes: true }), 'open their page');
});

Deno.test('no day known: last, without a time', () => {
   const text = textOf(person(1, 'No Day', 'decision', 1, { whose: 'us', since: null }), person(2, 'Ana Reyes', 'decision', 1, { whose: 'us' }));
   assert(text.includes('1. Ana Reyes · 1 h · yes or no\n2. No Day · yes or no'), text);
});

Deno.test('kept quiet: the sum, the two biggest named, the rest together; nothing kept = no line', () => {
   assertEquals(
      keptQuietLine([
         { label: 'ID check steps', n: 2 },
         { label: 'reminders sent', n: 9 },
         { label: 'ID check steps', n: 3 }
      ]),
      '🔕 Kept quiet since the last list: 14 posts (9 reminders sent, 5 ID check steps)'
   );
   assertEquals(keptQuietLine([{ label: 'a', n: 3 }, { label: 'b', n: 2 }, { label: 'c', n: 1 }, { label: 'd', n: 1 }]), '🔕 Kept quiet since the last list: 7 posts (3 a, 2 b, +2 other)');
   assertEquals(keptQuietLine([]), '');
   assertEquals(keptQuietLine([{ label: 'a', n: 0 }]), '');
   const post = queuePost([person(1, 'Ana Reyes', 'decision', 5, { whose: 'us' }), person(2, 'Hal Ong', 'signup', 3)], new Map(), NOW);
   assert(post);
   assert(withKeptQuiet(post, '🔕 x').text.endsWith('1 first questions\n🔕 x'));
   assertEquals(withKeptQuiet(post, ''), post);
});

Deno.test('the counts are read for the six hours before this list, and a missing table only leaves the line out', async () => {
   const asked: unknown[][] = [];
   const sent: string[] = [];
   const svc = (counts: { data: unknown; error: unknown }) => ({
      from: (table: string) => {
         if (table === 'team_post_counts') {
            // deno-lint-ignore no-explicit-any
            const q: any = { then: (ok: (r: unknown) => void) => ok(counts) };
            for (const f of ['select', 'eq', 'not', 'gte', 'lt']) q[f] = (...a: unknown[]) => (asked.push([f, ...a]), q);
            return q;
         }
         return {
            select: () => ({ in: () => Promise.resolve({ data: [{ key: 'queue_post', value: 'on' }, { key: 'queue_post_chat_id', value: '-1' }], error: null }) }),
            upsert: () => Promise.resolve({ error: null })
         };
      }
   });
   // deno-lint-ignore no-explicit-any
   const send = ((_chat: string, text: string) => Promise.resolve(sent.push(text))) as any;
   const { all, paths } = crowd();
   assertEquals(await postQueue(svc({ data: [{ label: 'reminders sent', n: 4 }], error: null }), all, paths, NOW + 20_000, send), 'sent');
   assertEquals(asked, [
      ['select', 'label, n'],
      ['eq', 'level', 'held'],
      ['not', 'chat_id', 'like', 'discord:%'],
      ['gte', 'hour', '2026-12-27T23:00:00.000Z'],
      ['lt', 'hour', '2026-12-28T05:00:00.000Z']
   ]);
   assert(sent[0].endsWith('\n🔕 Kept quiet since the last list: 4 posts (4 reminders sent)'));
   assertEquals(await postQueue(svc({ data: null, error: { message: 'no such table' } }), all, paths, NOW, send), 'sent');
   assert(!sent[1].includes('🔕'));
});

Deno.test('two or more serious warnings: still in our move, by waiting time, and a post goes out for them alone', () => {
   const flags = ['Small betting in their statement: x', 'borrowing to repay other loans (x)'];
   const warned = person(1, 'Rey Salas', 'decision', 12 * 24, { whose: 'us', blocker: 'team_decision', detail: { flags } });
   const one = person(2, 'Ben Cruz', 'decision', 30, { whose: 'us', blocker: 'team_decision', detail: { flags: flags.slice(0, 1) } });
   const older = person(3, 'Ana Reyes', 'decision', 15 * 24, { whose: 'us', blocker: 'team_decision' });
   assertEquals(
      textOf(one, warned, older),
      `🚦 The queue · Mon 28 Dec, 12:00 PM
3 need you

👉 Your move, oldest first
1. Ana Reyes · 15 days · yes or no
2. Rey Salas · 12 days · yes or no · 2 warnings
3. Ben Cruz · 30 h · yes or no`
   );
   // As on live: no dots in the map for them, only on the person
   const alone = queuePost([{ ...warned, path: facts(warned, { call_outcome: 'attended' }) }], new Map(), NOW);
   assert(alone?.text.endsWith('1. Rey Salas · 12 days · yes or no after the call · 2 warnings'), alone?.text);
   // Rejected since: not ours any more
   assertEquals(textOf({ ...warned, stage: 'closed', blocker: 'rejected', whose: 'nobody' }), '');
});

Deno.test('between two mornings: only when "your move" changed, and what changed comes first', async () => {
   const settings: Record<string, string> = { queue_post: 'on', prescreen_chat_id: '-1' };
   const sent: string[] = [];
   const counted: string[] = [];
   const svc = {
      from: (table: string) => {
         if (table === 'team_post_counts') {
            // deno-lint-ignore no-explicit-any
            const q: any = { then: (ok: (r: unknown) => void) => ok({ data: [], error: null }) };
            for (const f of ['select', 'eq', 'not', 'lt']) q[f] = () => q;
            q.gte = (_: string, from: string) => (counted.push(from), q);
            return q;
         }
         const rows = table === 'users' ? [{ id: id(2), display_name: 'Ben Cruz', username: null }] : Object.entries(settings).map(([key, value]) => ({ key, value }));
         return {
            select: () => ({ in: () => Promise.resolve({ data: rows, error: null }) }),
            upsert: (row: { key: string; value: string }) => Promise.resolve(((settings[row.key] = row.value), { error: null }))
         };
      }
   };
   // deno-lint-ignore no-explicit-any
   const send = ((_chat: string, text: string) => Promise.resolve(sent.push(text))) as any;
   const ana = person(1, 'Ana Reyes', 'decision', 30, { whose: 'us' });
   const ben = person(2, 'Ben Cruz', 'decision', 5, { whose: 'us' });
   const cara = person(3, 'Cara Lim', 'asked', 5);
   const H = 3_600_000;
   const post = (at: number, ...all: QueuePerson[]) => postQueue(svc, all, new Map(), at, send);
   assertEquals(await post(NOW, ana, ben, cara), 'sent');
   assertEquals(JSON.parse(settings.queue_post_ours), { at: '2026-12-28T05:00:00.000Z', ids: [id(1), id(2)] });
   // Somebody new in "their move" only: nothing for the team.
   assertEquals(await post(NOW + 6 * H, ana, ben, cara, person(4, 'Dan Uy', 'asked', 1)), 'nothing changed');
   // 12 AM: Ben is off the list, Ella is new. His name comes from his account.
   assertEquals(await post(NOW + 12 * H, ana, cara, person(5, 'Ella Go', 'decision', 1, { whose: 'us' })), 'sent');
   assert(sent[1].startsWith('🚦 The queue · Tue 29 Dec, 12:00 AM\n2 need you · 1 waits on them\n🆕 New: Ella Go\n✅ Done: Ben Cruz\n\n👉 Your move'), sent[1]);
   // What was kept quiet is counted from the last list that went out, not from the slot that said nothing.
   assertEquals(counted, ['2026-12-27T23:00:00.000Z', '2026-12-28T05:00:00.000Z']);
   // 6 AM: the whole list, no "new" above it.
   assertEquals(await post(NOW + 18 * H, ana), 'sent');
   assert(!sent[2].includes('Done:') && sent[2].includes('1. Ana Reyes'), sent[2]);
});

Deno.test('what changed, in words', () => {
   assertEquals(oursChange(['a', 'b'], ['b', 'a']), null);
   assertEquals(oursChange(['a', 'b'], ['b', 'c']), { fresh: ['c'], done: ['a'] });
   const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
   assertEquals(changeLines({ fresh: many, done: [] }, (x) => x.toUpperCase()), '\n🆕 New: A, B, C, D, E, F, +2 more');
   assertEquals(changeLines({ fresh: [], done: ['a', 'b'] }, () => null), '\n✅ Done: 2');
   assertEquals([readLastList(''), readLastList('{"at":"x","ids":[]}'), readLastList('null')], [null, null, null]);
   assertEquals(['2026-12-27T23:00:00Z', '2026-12-28T05:00:00Z'].map(isFullSlot), [true, false]);
});

Deno.test('who waits on themselves for over two days is counted, never named', () => {
   const old = (n: number, name: string, more: Partial<QueuePerson> = {}) => person(n, name, 'asked', 70, more);
   const text = textOf(person(1, 'Ana Reyes', 'asked', 5), old(2, 'Ben Cruz'), old(3, 'Cara Lim'), old(4, 'In Interview', { stage: 'interview_open' }));
   assert(text.includes('• Ana Reyes · 5 h · 1 missing\n2 more wait on them for over 2 days: Admin → Stuck people'), text);
   assert(!text.includes('Ben Cruz'));
   const ours = person(9, 'Bea Lim', 'decision', 5, { whose: 'us' });
   assert(textOf(ours, old(2, 'Ben Cruz')).includes('⏳ Their move (the app reminds them)\n1 waits on them for over 2 days: Admin → Stuck people'));
   assert(!textOf(ours).includes('Their move'));
});
