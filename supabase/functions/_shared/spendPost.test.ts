import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type SpendAd, type SpendClockRow, spendPostPayload, type SpendReport } from './spendPost.ts';

// Invented numbers and names.
const NOW = Date.parse('2030-03-08T11:52:00Z');
const ad = (campaign: string, name: string, spend: number, more: Partial<SpendAd> = {}): SpendAd => ({
   campaign,
   name,
   spend,
   status: 'PAUSED',
   clicks: 10,
   signups: 2,
   ...more
});
const row = (hour: number, step: number, campaign?: string | null): SpendClockRow =>
   campaign === undefined ? [hour, '2030-03-08', 'ad', step, false, false] : [hour, '2030-03-08', 'ad', step, false, false, campaign];
const report = (spend: number, people: number[], more: Partial<SpendReport> = {}): SpendReport => {
   const [account = 0, approved = 0, funded = 0, repaid = 0] = people;
   return {
      to: '2030-03-08',
      adsStarted: '2030-03-01',
      thbPerUsd: 40,
      meta: { spend },
      people: { all: { account, approved, funded, repaid } },
      ads: [],
      clock: [],
      clockMarks: [],
      ...more
   };
};
const textOf = (today: SpendReport, all: SpendReport) => {
   const text = spendPostPayload({ today, all }, NOW).embeds![0].description!;
   assert(!/NaN|Infinity|undefined|null/.test(text), text);
   return text;
};

Deno.test('a normal day', () => {
   const today = report(80, [5], { clock: [row(1, 1), row(7, 1), row(9, 2), row(18, 4), row(23, 1)] });
   const all = report(1200, [1234, 8, 4, 0], {
      ads: [
         ad('Spring test', 'Blue poster', 200, { clicks: 900, signups: 40 }),
         ad('Spring test', 'Green poster', 600, { clicks: 1100, signups: 1, status: 'ACTIVE' }),
         ad('Spring test', 'Never shown', 0),
         ad('One poster', 'Only ad', 400, { clicks: 1 })
      ],
      clock: [row(1, 1, 'Spring test'), row(2, 4, 'Spring test'), row(3, 6, 'Spring test'), row(3, 7, null)],
      clockMarks: [
         { day: '2030-03-02', words: 'Old' },
         { day: '2030-03-05', words: 'Ads start at 6 pm, not at midnight' }
      ]
   });
   const payload = spendPostPayload({ today, all }, NOW);
   const embed = payload.embeds![0];
   assertEquals(embed.title, 'Facebook ads · Fri 8 Mar');
   assertEquals(embed.url, 'https://moodeng.app/admin/ads');
   assertEquals(embed.footer, { text: 'Updated 6:52 pm Bangkok time. It updates every hour.' });
   assertEquals(payload.components![0].components[0].label, 'Open the ads page');
   assertEquals(payload.components![0].components[0].url, 'https://moodeng.app/admin/ads');
   assertEquals(
      textOf(today, all),
      `**Today**
Spent $2.00 · 5 new accounts · $0.40 each

**Since the ads began (1 Mar)**
Spent $30.00 · 1,234 new accounts · 8 got our yes · 4 got a loan · 0 paid back
One person with a loan costs $7.50.

**Each campaign, since it began**
**Spring test** · Running
Meta: spent $20.00 · 2,010 clicks · 43 sign-ups by Meta's count
Ours: 3 new accounts · 2 got our yes · 1 got a loan
  - Green poster: $15.00 · 1,100 clicks · 1 sign-up by Meta's count
  - Blue poster: $5.00 · 900 clicks · 40 sign-ups by Meta's count
**One poster** · Off
Meta: spent $10.00 · 1 click · 2 sign-ups by Meta's count
Ours: no account with this campaign's tag yet

**Today by the hour they first opened our site (Philippine time)**
Midnight to 6 am: **1** · 6 to 10 am: **2** · 10 am to 2 pm: **0** · 2 to 6 pm: **0** · 6 to 9 pm: **1** · 9 pm to midnight: **1**

Ads start at 6 pm, not at midnight, since 5 Mar.`
   );
});

Deno.test('today: nothing spent, no account yet, accounts without spend', () => {
   const all = report(1200, [10]);
   assertStringIncludes(textOf(report(0, []), all), '**Today**\nNothing spent yet today.\n');
   assertStringIncludes(textOf(report(80, []), all), '**Today**\nSpent $2.00 · no new account yet\n');
   assertStringIncludes(textOf(report(0, [1]), all), '**Today**\nNothing spent · 1 new account\n');
   assert(!textOf(report(0, [1]), all).includes('One person with a loan'));
});

Deno.test('no exchange rate: baht, never a broken dollar', () => {
   const text = textOf(report(65, [10], { thbPerUsd: null }), report(6500, [20, 2, 1], { thbPerUsd: null }));
   assertStringIncludes(text, 'Spent ฿65 · 10 new accounts · ฿6.50 each');
   assertStringIncludes(text, 'One person with a loan costs ฿6,500.');
   assert(!text.includes('$'));
});

Deno.test('money: whole dollars from $100, and never zero for something', () => {
   assertStringIncludes(textOf(report(0.1, [1]), report(49_400, [1])), 'Spent under $0.01');
   assertStringIncludes(textOf(report(0, []), report(49_400, [1])), 'Spent $1,235 · 1 new account ·');
});

Deno.test('campaigns: most expensive first, five at most, four ads each, long names cut', () => {
   const long = 'x'.repeat(80);
   const text = textOf(
      report(0, []),
      report(9999, [1], {
         ads: [
            ...[1, 2, 3, 4, 5, 6].map((n) => ad(`Small ${n}`, 'a', n)),
            ...[1, 2, 3, 4, 5].map((n) => ad(long, n === 5 ? long : `Ad ${n}`, n * 100))
         ]
      })
   );
   assertEquals(
      [...text.matchAll(/^\*\*(.+)\*\* · Off$/gm)].map((m) => m[1]),
      [`${'x'.repeat(59)}…`, 'Small 6', 'Small 5', 'Small 4', 'Small 3']
   );
   assertEquals(
      [...text.matchAll(/^ {2}- (.+?):/gm)].map((m) => m[1]),
      [`${'x'.repeat(49)}…`, 'Ad 4', 'Ad 3', 'Ad 2']
   );
   assert(text.endsWith('\nand 2 more'));
});

Deno.test('a name with marks in it stays plain text', () => {
   const text = textOf(report(0, []), report(10, [1], { ads: [ad('PH_*new*\n[x](y)', 'a', 10)] }));
   assertStringIncludes(text, '**PH\\_\\*new\\* \\[x\\](y)** · Off');
});

Deno.test('clock rows without the campaign, or no clock at all', () => {
   const ads = [ad('Spring test', 'a', 10)];
   for (const clock of [[row(1, 6), row(2, 1)], undefined]) {
      assertStringIncludes(
         textOf(report(0, [], { clock: undefined }), report(10, [2], { ads, clock })),
         "Ours: no account with this campaign's tag yet"
      );
   }
});

Deno.test('an empty report is a short post', () => {
   const empty = report(0, [], { adsStarted: null, thbPerUsd: null });
   assertEquals(textOf(empty, empty), '**Today**\nNothing spent yet today.\n\n**Since the ads began**\nNothing spent yet.');
});

Deno.test('too long: the ads under the last campaigns go first, the campaigns stay', () => {
   // Every _ needs a backslash, so these names are twice as long as they look.
   const ads = [1, 2, 3, 4, 5, 6].flatMap((c) =>
      [1, 2, 3, 4].map((n) => ad(`${c}${'_'.repeat(70)}`, `${n}${'_'.repeat(70)}`, 1000 - c * 10 - n))
   );
   const text = textOf(report(0, []), report(9999, [1], { ads }));
   assert(text.length < 3_800, String(text.length));
   assertEquals(text.match(/ · Off$/gm)?.length, 5);
   const lists = text.match(/^ {2}- /gm)?.length ?? 0;
   assert(lists > 0 && lists < 20, String(lists));
   assert(text.indexOf('  - ') < text.indexOf('**2'));
   assertStringIncludes(text, 'and 1 more');
});
