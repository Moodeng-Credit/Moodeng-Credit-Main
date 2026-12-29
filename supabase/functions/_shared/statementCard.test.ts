import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type CardStatement, statementCardKeyboard, statementCardText, statementGamblingNames, statementPages } from './statementCard.ts';

// Made-up statement and borrower (no real names or ids).
const USER = '00000000-0000-4000-8000-0000000000aa';
const base: CardStatement = {
   id: '00000000-0000-4000-8000-0000000000bb',
   user_id: USER,
   context: 'loan_request',
   status: 'complete',
   source_app: 'gcash',
   route: 'file',
   files: [{ path: `${USER}/statement-x.pdf`, mime: 'application/pdf', pages: 2 }],
   income_in_php: 18240,
   date_from: '2026-11-07',
   date_to: '2026-12-06',
   days_covered: 30,
   bet_total_php: 0,
   bet_days: 0,
   lender_out_php: 0,
   holder_match: null,
   holder_said_mine: false,
   unlock: 'standard',
   page_capped: false,
   problems: ['no_screenshot']
};

Deno.test('a clean GCash statement with a loan request: the whole card', () => {
   assertEquals(
      statementCardText(base, { who: 'Test Borrower (@test-1)', tier: { tier: 2, name: 'STARTER', ceiling: 25 }, limitUsd: 16 }),
      [
         '🧾 Statement uploaded with a loan request (2 pages) — result',
         '👤 Test Borrower (@test-1)',
         '✅ Nothing to worry about',
         '',
         'GCash · Nov 7 → Dec 6 (30/30 days)',
         '💰 Money in: ₱18,240',
         '✅ Betting: ₱0',
         '✅ Other lenders: ₱0',
         '🔒 Opened with the standard password',
         '⚪ No name on the file to check',
         '↪️ On the way: could not screenshot',
         '🪜 Now: tier 2 STARTER · limit $16 (ceiling $25)'
      ].join('\n')
   );
});

Deno.test('two histories that contradict each other: red, first, and the money in is not said', () => {
   const clash = "Two SunnyBank histories for the same days can't both be true for one account: money in ₱0 on one, ₱80,000 on the other.";
   const t = statementCardText({ ...base, income_in_php: 0, files: [{ path: 'a', clash }, { path: 'b' }] });
   assertStringIncludes(t, '🔴 Look at: two histories that can’t both be true');
   assertEquals(t.split('\n\n')[1].split('\n')[0], `🔴 ${clash}`);
   assertStringIncludes(t, '🔴 Money in: not counted, see above');
   assertEquals(/no money in|💰/.test(t), false);
});

Deno.test('a date or address that can not be real: red, with the words, from the file or from its saved copy', () => {
   const made_up = 'A payment on it is dated 20 Dec 2026, but they sent it on 27 Nov, before that day. Look at it closely.';
   const t = statementCardText({ ...base, files: [{ path: 'a', made_up }] });
   assertStringIncludes(t, '🔴 Look at: a name, date or address that can’t be real');
   assertStringIncludes(t, `🔴 ${made_up}`);
   assertEquals(statementCardText({ ...base, files: [{ path: 'a' }] }, { madeUp: made_up }), t);
});

Deno.test('an AI stamp on one of the files, also one our reader could not use: red, with what to do', () => {
   const t = statementCardText(base, { stamped: true });
   assertStringIncludes(t, '🔴 Look at: an AI stamp on a file');
   assertStringIncludes(t, '🔴 On one of the files: the photo file says an AI made or redrew it');
   assertStringIncludes(t, '💰 Money in: ₱18,240');
   // Marked on the file itself when it was read: the same card.
   assertEquals(statementCardText({ ...base, files: [{ path: 'a', ai_stamp: true }] }), statementCardText({ ...base, files: [{ path: 'a' }] }, { stamped: true }));
});

Deno.test('worries: betting, other lenders, other name, partial, typed password', () => {
   const t = statementCardText({
      ...base,
      context: 'registration',
      status: 'partial',
      source_app: 'maya',
      days_covered: 17,
      bet_total_php: 2400,
      bet_days: 4,
      bet_names: ['BingoPlus', 'Arena Plus', 'Color Game', 'Extra'],
      lender_out_php: 900,
      lender_names: ['Some Lending App'],
      holder_match: false,
      holder_said_mine: true,
      unlock: 'typed',
      unlock_surname_match: false,
      page_capped: true,
      problems: []
   });
   assertStringIncludes(t, '🧾 Statement uploaded with pre-screening (2 pages) — result');
   assertStringIncludes(t, '🟡 Look at: partial, betting, other lenders, other name on it');
   assertStringIncludes(t, 'Maya · Nov 7 → Dec 6 (17/30 days)');
   assertStringIncludes(t, '🟠 Partial: only 17 of 30 days');
   assertStringIncludes(t, '🔴 Betting: ₱2,400 on 4 days (BingoPlus, Arena Plus, Color Game)');
   assertStringIncludes(t, '🟠 Other lenders: ₱900 (Some Lending App)');
   assertStringIncludes(t, '🔴 Other name on it (they say it is theirs)');
   assertStringIncludes(t, '🔒 Password typed by the borrower (not their surname)');
   assertStringIncludes(t, '📄 Long PDF: not every page was read for amounts; every page was checked for gambling names');
   assertEquals(t.includes('On the way'), false);
   assertEquals(t.includes('🪜'), false);
});

Deno.test('could not check / could not open / no statement', () => {
   const failed = statementCardText({ ...base, status: 'no_statement', alternative: 'none', unlock: null, problems: ['read_failed'] });
   assertStringIncludes(failed, '🟡 Look at: could not check the files');
   assertStringIncludes(failed, '🔴 Could not check the files — a person looks');
   assertEquals(failed.includes('Money in'), false);
   const locked = statementCardText({ ...base, unlock: 'failed', income_in_php: 0 });
   assertStringIncludes(locked, '🟡 Look at: could not open, no money in');
   assertStringIncludes(locked, '🔴 Could not open (locked)');
   const alt = statementCardText({ ...base, status: 'alternative', alternative: 'passbook', unlock: null, problems: [] });
   assertStringIncludes(alt, '📎 No statement — passbook photo');
});

Deno.test('pages: a PDF counts its pages, a screenshot or photo counts one', () => {
   assertEquals(statementPages([{ pages: 3 }, { pages: null }, {}]), 5);
   assertEquals(statementPages([]), 0);
   assertStringIncludes(statementCardText({ ...base, route: 'screenshots', files: [{ pages: null }] }), '(1 page) — result');
});

Deno.test('the buttons: the document at the Statements row, and 👤 Open profile beside it', () => {
   assertEquals(statementCardKeyboard(USER), [
      [
         { text: '👀 Open this document', url: `https://moodeng.app/admin/user/${USER}#statements` },
         { text: '👤 Open profile', url: `https://moodeng.app/admin/user/${USER}` }
      ]
   ]);
});

Deno.test('gambling names that turn them down: listed names only, and only on their own statement', () => {
   assertEquals(statementGamblingNames({ bet_names: ['BingoPlus', 'Play Zone'], holder_match: true }), ['BingoPlus', 'Play Zone']);
   assertEquals(statementGamblingNames({ bet_names: ['NuStar'], holder_match: null }), ['NuStar']);
   // A generic word alone: the team looks (it can be a shop or a surname).
   assertEquals(statementGamblingNames({ bet_names: ['casino', 'bet'], holder_match: true }), []);
   assertEquals(statementGamblingNames({ bet_names: ['casino', 'OKBet'], holder_match: true }), ['OKBet']);
   // Another person's name on the statement: not automatic.
   assertEquals(statementGamblingNames({ bet_names: ['BingoPlus'], holder_match: false }), []);
   assertEquals(statementGamblingNames({ bet_names: [], holder_match: true }), []);
   assertEquals(statementGamblingNames({ bet_names: null, holder_match: true }), []);
});

Deno.test('a quiet account: the card says whether they added a second one or it is their only one', () => {
   const only = statementCardText({ ...base, income_in_php: 0, second_account: 'none' }, { who: 'Test Borrower (@test-1)' });
   assertEquals(only.includes('🟠 Little money here — they say it is the only account they use'), true);
   const added = statementCardText({ ...base, second_account: 'maya' }, { who: 'Test Borrower (@test-1)' });
   assertEquals(added.includes('➕ We asked for a second account — they added Maya too'), true);
   // A Wise account full of money is asked too: never "little money" then.
   const wise = statementCardText({ ...base, income_in_php: 60_000, second_account: 'none' }, { who: 'Test Borrower (@test-1)' });
   assertEquals(wise.includes('🟠 We asked for the account they spend from — they say it is the only account they use'), true);
   assertEquals(statementCardText(base, { who: 'Test Borrower (@test-1)' }).includes('Little money'), false);
});

Deno.test('photos: ✅ Betting: ₱0 only when every one was read line by line', () => {
   const shots = (...marks: Array<{ ok: boolean; names?: string[]; ai?: string[] } | undefined>) => marks.map((gambling, i) => ({ path: `${USER}/s${i}.jpg`, mime: 'image/jpeg', gambling }));
   const card = (over: Partial<CardStatement>) => statementCardText({ ...base, ...over }, { who: 'Test Borrower' });
   assertStringIncludes(card({ files: shots({ ok: true }, { ok: true }) }), '✅ Betting: ₱0');

   const failed = card({ files: shots({ ok: true }, { ok: false }, undefined) });
   assertStringIncludes(failed, '⚪ Betting: 2 of 3 photos couldn’t be checked for gambling');
   assertEquals(/✅ Betting|Nothing to worry about/.test(failed), false);

   const found = card({ files: shots({ ok: true, names: ['ArionPlay'] }), bet_names: ['ArionPlay'] });
   assertStringIncludes(found, '🔴 Betting: found (ArionPlay), amount not read');
   assertEquals(/✅ Betting|Nothing to worry about/.test(found), false);

   const maybe = card({ files: shots({ ok: true, ai: ['New Site'] }) });
   assertStringIncludes(maybe, 'please look: New Site');
   assertEquals(/Nothing to worry about/.test(maybe), false);
   // A name only the AI calls betting turns nobody down.
   assertEquals(statementGamblingNames({ bet_names: [], holder_match: null }), []);
});
