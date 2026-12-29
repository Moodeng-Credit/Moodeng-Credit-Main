// deno test supabase/functions/_shared/queuePost.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import type { PathFacts } from './personPath.ts';
import { personPath } from './personPath.ts';
import { postQueue, type QueuePerson, queuePost, queueSlot } from './queuePost.ts';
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

Deno.test('the post: who needs us, who misses what and how much, and the rest by step', () => {
   const { all, paths } = crowd();
   const post = queuePost(all, paths, NOW);
   assert(post);
   assertEquals(
      post.text,
      `🚦 The queue, last 48 hours (Dec 28, 12:00 PM)
9 people · 2 need you · 6 still have something to do

👉 Need you (2)
1. Ben Cruz, 30 h: your yes or no
   🔴 1 thing missing: payslips for the whole month (only half a month came)
2. Ana Reyes, 13 h: money for the loan

⚖️ Graded, no yes or no yet: 1 (oldest 1 day)

⏰ Need you for longer than 48 hours (1): Old But Ours (3 days)

🔴 Past the interview, something is missing (2)
• Dan Uy, 6 h: 1 thing missing: a time for the video call
• Cara Lim, 20 h: 2 things missing: payslips for the whole month, one month of GCash or bank history (only 9 days came)

🎥 Stopped in the interview (2): Finn Sy (under an hour), Ella Go (2 h)

💬 Messenger not connected (1): Gia Tan (40 h)

📝 First questions not finished (1): Hal Ong (3 h)

📅 Nothing to do now, for example a booked call (1): Ivy Yu (10 h)

💤 1 more did not answer us for a day, so they are not counted here.`
   );
   assertEquals(
      post.keyboard.flat().map((b) => b.text),
      ['See what is missing', '1. Ben Cruz', '2. Ana Reyes']
   );
   assertEquals(queuePost([], new Map(), NOW), null);
   assertEquals(queuePost([all[9]], paths, NOW), null);
});

Deno.test('a very long queue still fits one Telegram message', () => {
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
   assert(post.text.includes('60 people') && /\+\d+ more/.test(post.text));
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
   assertEquals(await postQueue(svc, all, paths, NOW + 6 * 3_600_000, send), 'sent');
   assertEquals(sent, ['-1', '-2']);
   assertEquals(await postQueue(svc, all, paths, NOW + 12 * 3_600_000, () => Promise.reject(new Error('Telegram is down'))), 'failed');
});

Deno.test('the four times a day are those of the cron', () => {
   assertEquals(queueSlot(Date.parse('2026-12-28T05:00:20Z')), '2026-12-28T05:00:00.000Z');
   assertEquals(queueSlot(Date.parse('2026-12-28T04:59:59Z')), '2026-12-27T23:00:00.000Z');
   assertEquals(queueSlot(Date.parse('2026-12-28T22:59:00Z')), '2026-12-28T17:00:00.000Z');
});

Deno.test('their move, but a paper of theirs waits for our look: it is named', () => {
   const booking = person(1, 'Ian Santos', 'book_call', 4, {
      blocker: 'call_not_booked',
      gaps: gaps(['papers_payslips', 'us', 'payslips for the whole month'], ['papers_pay_lands', 'them', 'where their pay arrives'])
   });
   const booked = person(2, 'Tony Cruz', 'call', 2, {
      whose: 'nobody',
      gaps: gaps(['papers_payslips', 'us', 'payslips for the whole month'])
   });
   const ours = person(3, 'Ana Reyes', 'decision', 9, {
      whose: 'us',
      gaps: gaps(['papers_history', 'us', 'one month of GCash or bank history'])
   });
   const all = [booking, booked, ours];
   const text = queuePost(all, new Map(all.map((p) => [p.user_id, facts(p)])), NOW)?.text ?? '';
   const line = text.split('\n\n').find((part) => part.startsWith('👀')) ?? '';
   assertEquals(line, '👀 Nobody has looked yet (2): Ian Santos (payslips for the whole month), Tony Cruz (payslips for the whole month)');
   // Nothing of ours to look at: no line
   const alone = [person(4, 'Bea Lim', 'book_call', 4, { gaps: gaps(['papers_history', 'them', 'one month of GCash or bank history']) })];
   assert(!(queuePost(alone, new Map(alone.map((p) => [p.user_id, facts(p)])), NOW)?.text ?? '').includes('👀'));
});

Deno.test('graded, no yes or no yet: how many and the oldest, also who looks like a no; nobody = no line', () => {
   const waits = (n: number, hours: number, more: Partial<QueuePerson> = {}) =>
      person(n, `Sample ${n}`, 'decision', hours, { whose: 'us', blocker: 'team_decision', ...more });
   const text = (...all: QueuePerson[]) => queuePost(all, new Map(all.map((p) => [p.user_id, facts(p)])), NOW)?.text ?? '';
   const line = (t: string) => t.split('\n\n').find((part) => part.startsWith('⚖️'));
   const likeNo = { detail: { flags: ['Small betting in their statement: x', 'borrowing to repay other loans (x)'] } };
   const all = text(
      waits(1, 20),
      waits(2, 12 * 24 + 5),
      waits(3, 50, likeNo),
      person(4, 'Bea Lim', 'closed', 300, { blocker: 'rejected' })
   );
   assertEquals(line(all), '⚖️ Graded, no yes or no yet: 3 (oldest 12 days)');
   assert(all.includes('⏰ Need you for longer than 48 hours (1): Sample 2 (12 days)'));
   assertEquals(line(text(waits(1, 30))), '⚖️ Graded, no yes or no yet: 1 (oldest 1 day)');
   assertEquals(line(text(waits(3, 300, likeNo))), '⚖️ Graded, no yes or no yet: 1 (oldest 12 days)');
   assertEquals(line(text(person(5, 'Ana Reyes', 'asked', 5))), undefined);
});
