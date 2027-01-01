import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { bangkokDay, bangkokWeek, buildRepaidLine, buildTeamLoansDue, saidTail, type TeamDueLoan } from './teamLoansDue.ts';

const loan = (dueDate: string, extra: Partial<TeamDueLoan> = {}): TeamDueLoan => ({
   dueDate,
   owedUsd: 21.5,
   name: 'Ana Cruz',
   userId: 'u1',
   facebookName: 'ana.cruz',
   messengerContactId: 'c1',
   onHold: false,
   ...extra
});

Deno.test('week runs Monday to Sunday in Bangkok', () => {
   // Sunday 23:30 Bangkok is still the week that started Monday 26 Oct.
   assertEquals(bangkokWeek(new Date('2026-11-01T16:30:00Z')).key, '2026-10-26');
   // Monday 00:30 Bangkok (Sunday 17:30 UTC) is the next week.
   assertEquals(bangkokWeek(new Date('2026-11-01T17:30:00Z')).key, '2026-11-02');
   assertEquals(bangkokWeek(new Date('2026-10-28T09:00:00Z')).start.toISOString(), '2026-10-25T17:00:00.000Z');
});

Deno.test('day is the Bangkok calendar day', () => {
   assertEquals(bangkokDay(new Date('2026-11-26T16:59:00Z')).key, '2026-11-26');
   assertEquals(bangkokDay(new Date('2026-11-26T17:00:00Z')).key, '2026-11-27');
   assertEquals(bangkokDay(new Date('2026-11-27T02:00:00Z')).start.toISOString(), '2026-11-26T17:00:00.000Z');
});

// Wed 28 Oct, 16:00 Bangkok. Due dates are stored at 00:00 UTC (07:00 Bangkok).
const now = new Date('2026-10-28T09:00:00Z');
const marked = (post: { text: string; entities: Array<{ type: string; offset: number; length: number; url?: string }> }, type: string) =>
   post.entities.filter((e) => e.type === type).map((e) => post.text.slice(e.offset, e.offset + e.length));

Deno.test('late first and the longest late on top, then today, then the week', () => {
   const post = buildTeamLoansDue(
      [
         loan('2026-10-28T00:00:00Z', { name: 'Carla Dizon', userId: 'u3', messengerContactId: null, facebookName: null, owedUsd: 20 }),
         loan('2026-10-30T00:00:00Z', { name: 'Dan Uy', userId: null, facebookName: null, owedUsd: 22 }),
         loan('2026-11-03T00:00:00Z', { name: '🇮🇩 Dee', userId: 'u5', facebookName: 'Dee', owedUsd: 57.5, part: 'part 1 of 2', loanLeftUsd: 115 }),
         loan('2026-11-04T00:00:00Z', { name: 'Later' }),
         loan('2026-10-25T00:00:00Z', { name: 'Ben Reyes', userId: 'u2', facebookName: 'Benjo R', owedUsd: 16.5, onHold: true }),
         loan('2026-10-16T00:00:00Z', { owedUsd: 17.6 })
      ],
      now
   );
   assertEquals(
      post.text,
      `💰 Loans due · Wed 28 Oct · 5 loans · $134

🔴 LATE · 2 · $34
12d · Ana Cruz · $17.60
3d · Ben Reyes (FB: Benjo R) · $16.50 · on hold

🟡 TODAY · 1 · $20
Carla Dizon · $20.00 · no FB

🟢 THIS WEEK · 2 · $80
Fri · Dan Uy · $22.00
Tue · 🇮🇩 Dee · $57.50 · part 1 of 2 ($115.00 on the whole loan)`
   );
   // The emoji before a name do not shift its link; no user id = plain text
   assertEquals(marked(post, 'text_link'), ['Ana Cruz', 'Ben Reyes', 'Carla Dizon', '🇮🇩 Dee']);
   assertEquals(post.entities.find((e) => e.type === 'text_link')?.url, 'https://moodeng.app/admin/user/u1');
   assertEquals(marked(post, 'bold'), ['💰 Loans due · Wed 28 Oct', '🔴 LATE · 2 · $34', '🟡 TODAY · 1 · $20', '🟢 THIS WEEK · 2 · $80']);
   assertEquals(post.keyboard.map((row) => row.map((b) => b.text)), [['📞 Call today', '📥 Page inbox', '📋 Loans in admin']]);
});

Deno.test('the Facebook name only when it is another name', () => {
   const line = (facebookName: string | null) => buildTeamLoansDue([loan('2026-10-29T00:00:00Z', { facebookName })], now).text.split('\n').pop();
   assertEquals(line('ANA  Cruz.'), 'Thu · Ana Cruz · $21.50');
   assertEquals(line('Anna Cruz'), 'Thu · Ana Cruz (FB: Anna Cruz) · $21.50');
   assertEquals(line(null), 'Thu · Ana Cruz · $21.50');
});

Deno.test('no inbox button when nobody listed is on Messenger, and empty sections are left out', () => {
   // The second loan is on Messenger but due too late to be listed.
   const post = buildTeamLoansDue([loan('2026-10-29T00:00:00Z', { messengerContactId: null }), loan('2026-11-20T00:00:00Z')], now);
   assertEquals(post.keyboard[0].map((b) => b.text), ['📞 Call today', '📋 Loans in admin']);
   assertEquals(post.text.includes('LATE') || post.text.includes('TODAY'), false);
});

Deno.test('nothing due: one line', () => {
   const post = buildTeamLoansDue([loan('2026-11-20T00:00:00Z')], now);
   assertEquals([post.text, post.keyboard], ['💰 Loans due · Wed 28 Oct · nothing due 🎉', []]);
});

Deno.test('a very long list is cut at a line end, and every link still sits on a name', () => {
   const post = buildTeamLoansDue(Array.from({ length: 200 }, () => loan('2026-10-20T00:00:00Z', { name: 'Somebody Longname' })), now);
   assertEquals(post.text.length <= 4000 && post.text.endsWith('\n…'), true);
   assertEquals(new Set(marked(post, 'text_link')), new Set(['Somebody Longname']));
});

Deno.test('after a repayment: one line with who paid and what is left', () => {
   const left = [loan('2026-10-20T00:00:00Z', { owedUsd: 10 }), loan('2026-10-30T00:00:00Z', { owedUsd: 12 }), loan('2026-11-20T00:00:00Z')];
   const post = buildRepaidLine({ name: 'Ana Cruz', userId: 'u1', paidUsd: 17.6 }, left, now);
   assertEquals(post.text, '✅ Ana Cruz repaid $17.60 · 2 loans left, $22');
   assertEquals(marked(post, 'text_link'), ['Ana Cruz']);
   assertEquals(buildRepaidLine({ name: 'Ana Cruz', paidUsd: 0 }, [], now).text, '✅ Ana Cruz repaid · no loans left on the list 🎉');
});

Deno.test('one tail behind a line: broken promise, promise, more days, asked, called', () => {
   const all = { promised_on: '2026-10-26', extended_to: '2026-10-30', asked_days: true, no_answer: true };
   assertEquals(saidTail(all, now), ' · broke a promise of Mon 26 Oct');
   assertEquals(saidTail({ ...all, promised_on: '2026-10-28' }, now), ' · promised Wed 28 Oct');
   assertEquals(saidTail({ ...all, promised_on: null }, now), ' · extended to 30 Oct');
   // The new day is over too: the line says how late they are.
   assertEquals(saidTail({ ...all, promised_on: null, extended_to: '2026-10-27' }, now), ' · asked for more days');
   assertEquals([saidTail({ no_answer: true }, now), saidTail({}, now), saidTail(null, now)], [' · called, no answer', '', '']);
   const plain = [loan('2026-10-25T00:00:00Z'), loan('2026-10-30T00:00:00Z')];
   const post = buildTeamLoansDue([{ ...plain[0], said: all }, plain[1]], now);
   assertStringIncludes(post.text, '\n3d · Ana Cruz · $21.50 · broke a promise of Mon 26 Oct\n');
   // Nothing else changes: the totals, the other lines.
   assertEquals(post.text.replace(' · broke a promise of Mon 26 Oct', ''), buildTeamLoansDue(plain, now).text);
});
