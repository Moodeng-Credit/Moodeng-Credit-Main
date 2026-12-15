import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type Household, householdCardLines, type HouseholdLink, householdLine, householdNews, householdRequestLines, tellHousehold } from './householdLinks.ts';

const link = (o: Partial<HouseholdLink> = {}): HouseholdLink => ({
   user_id: 'aaaaaaaa-1',
   username: 'first',
   status: 'approved',
   via: ['same home internet'],
   bad: false,
   i_said: false,
   they_said: false,
   same_name: false,
   funded: 0,
   on_time: 0,
   late: 0,
   owed: 0,
   due: null,
   overdue: false,
   requested: 0,
   applying: false,
   ...o
});
const home = (links: HouseholdLink[], o: Partial<Household> = {}): Household => ({ said: null, self: false, started: true, links, ...o });

Deno.test('line: said so, linked, with an open loan', () => {
   assertEquals(
      householdLine(link({ i_said: true, funded: 3, on_time: 2, owed: 28.6, due: '2027-01-13T00:00:00+00:00' })),
      '🏠 Lives with @first (said so + same home internet) · approved · 3 loans, 2 repaid on time · owes $28.60, due Jan 13'
   );
});

Deno.test('line: who said it, name only, second account, other links', () => {
   assertEquals(householdLine(link({ they_said: true, via: [], status: 'none', applying: true })), '🏠 Lives with @first (@first said so + name match only) · no loans · applying now');
   assertStringIncludes(householdLine(link({ same_name: true })), 'Same name as @first, maybe a second account');
   assertStringIncludes(householdLine(link()), 'Same home as @first (same home internet)');
   assertStringIncludes(householdLine(link({ via: ['same WhatsApp number'] })), 'Shares details with @first');
   assertStringIncludes(householdLine(link({ funded: 1, owed: 10, overdue: true, due: '2026-12-01' })), 'owes $10, PAST DUE');
});

Deno.test('card: nothing to say, a name nobody has, their own name, at most 3 people', () => {
   assertEquals(householdCardLines(null), []);
   assertEquals(householdCardLines(home([])), []);
   assertEquals(householdCardLines(home([], { said: 'somebody' })), ['🏠 Says they live with “somebody”. No single account goes by that name.']);
   assertEquals(householdCardLines(home([], { said: 'me myself', self: true })), []);
   assertEquals(householdCardLines(home([link(), link(), link(), link(), link()])).at(-1), '🏠 …and 2 more in the same home');
});

Deno.test('request card: only people borrowing, asking or applying, and not twice', () => {
   const idle = link({ user_id: 'idle', funded: 2, on_time: 2 });
   const owes = link({ user_id: 'owes', owed: 5 });
   const applying = link({ user_id: 'applying', applying: true });
   assertEquals(householdRequestLines(home([idle, owes, applying])).length, 2);
   assertEquals(householdRequestLines(home([idle, owes, applying]), ['owes']).length, 1);
   assertEquals(householdRequestLines(null), []);
});

Deno.test('admin chat: current borrowers and named people, not empty accounts', () => {
   assertEquals(householdNews(home([link({ user_id: 'empty' }), link({ user_id: 'borrower', funded: 1 }), link({ user_id: 'named', i_said: true })], { said: 'x' })).map((n) => n.key), ['borrower', 'named']);
   assertEquals(householdNews(home([link({ funded: 1 })], { started: false })), []);
   assertEquals(householdNews(home([link({ funded: 1 })], { started: false, said: 'me', self: true })), []);
   assertEquals(householdNews(home([link({ funded: 1, i_said: true })], { started: false, said: 'first' })).length, 1);
   assertEquals(householdNews(home([], { said: 'Some Body' })).map((n) => n.key), ['said:some body']);
});

const fakeSvc = (h: Household, told: string[] = []) => {
   const marked: string[] = [];
   return {
      marked,
      rpc: () => Promise.resolve({ data: h, error: null }),
      from: () => ({
         select: () => ({ eq: () => Promise.resolve({ data: told.map((other_key) => ({ other_key })), error: null }) }),
         upsert: (rows: Array<{ other_key: string }>) => {
            marked.push(...rows.map((r) => r.other_key));
            return Promise.resolve({ error: null });
         }
      })
   };
};
const person = { id: 'bbbbbbbb-2', username: 'newone', display_name: null };

Deno.test('tell: once per housemate; dry sends and marks nothing; a failed send is not marked', async () => {
   const h = home([link({ i_said: true })]);
   const sent: string[] = [];
   const send = (t: string) => Promise.resolve(sent.push(t));

   const dry = fakeSvc(h);
   assertEquals((await tellHousehold(dry, person, { dry: true, send }))?.lines.length, 1);
   assertEquals([sent.length, dry.marked.length], [0, 0]);

   const live = fakeSvc(h);
   await tellHousehold(live, person, { send });
   assertEquals(live.marked, ['aaaaaaaa-1']);
   assertStringIncludes(sent[0], 'new account @newone');

   assertEquals(await tellHousehold(fakeSvc(h, ['aaaaaaaa-1']), person, { send }), null);
   assertEquals(sent.length, 1);

   const broken = fakeSvc(h);
   assertEquals(await tellHousehold(broken, person, { send: () => Promise.reject(new Error('down')) }), null);
   assertEquals(broken.marked, []);
});
