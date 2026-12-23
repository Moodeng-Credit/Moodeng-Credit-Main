import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { holdLine, holdModeOf, homeWarning, type HomePerson, samePersonWhy, strongLoansOf } from './linkedHold.ts';

Deno.test('hold mode: hold/on hold, off/false off, anything else observe', () => {
   assertEquals(holdModeOf('hold'), 'hold');
   assertEquals(holdModeOf('on'), 'hold');
   assertEquals(holdModeOf('off'), 'off');
   assertEquals(holdModeOf('false'), 'off');
   assertEquals(holdModeOf('observe'), 'observe');
   assertEquals(holdModeOf(null), 'observe');
   assertEquals(holdModeOf('typo'), 'observe');
});

Deno.test('strong loans: 1–10, default 2', () => {
   assertEquals(strongLoansOf('3'), 3);
   assertEquals(strongLoansOf(null), 2);
   assertEquals(strongLoansOf('0'), 2);
   assertEquals(strongLoansOf('abc'), 2);
   assertEquals(strongLoansOf('11'), 2);
});

Deno.test('hold line names the link and the record', () => {
   assertEquals(
      holdLine({ user_id: 'aaaaaaaa-1', username: 'first', via: ['same home internet'], funded: 1, on_time: 0, late: 0, overdue: false }),
      '@first — same home internet (1 loan, 0 repaid on time)'
   );
   assertEquals(
      holdLine({ user_id: 'bbbbbbbb-2', username: null, via: ['same phone/device', 'same WhatsApp number'], funded: 3, on_time: 2, late: 1, overdue: true }),
      'bbbbbbbb — same phone/device, same WhatsApp number (3 loans, 2 repaid on time, 1 late, one past due now)'
   );
});

// Made-up people only.
const who = (display_name: string, email: string | null = null, facebook_name: string | null = null): HomePerson => ({
   username: null,
   display_name,
   facebook_name,
   email
});
const HOME = ['same home internet'];

Deno.test('one person with two accounts: sure on the same name, maybe on a first name or email, else nobody', () => {
   assertEquals(samePersonWhy(who('Lina Torres'), who('LINA TORRES'), HOME), { sure: true, why: 'same name' });
   // Married name on the account, own name on Facebook.
   assertEquals(samePersonWhy(who('Lina Cruz'), who('Lina Torres', null, 'Lina Cruz'), HOME)?.sure, true);
   // A two-letter surname and "Mae" are no name match for the strict rule: still said as "maybe".
   assertEquals(samePersonWhy(who('Lina Mae Uy', 'linamaeuy2024@x.test'), who('Lina Mae Torres', 'linamaetorres@x.test'), HOME), {
      sure: false,
      why: 'same first name, emails start the same'
   });
   assertEquals(samePersonWhy(who('Pedro Torres'), who('Lina Torres'), HOME), null);
   // Made-up sign-up addresses all start the same.
   assertEquals(samePersonWhy(who('Pedro Uy', 'facebook_abc@x.test'), who('Lina Torres', 'facebook_def@x.test'), HOME), null);
   assertEquals(samePersonWhy(who('Pedro Uy'), who('Lina Torres'), ['same wallet']), { sure: true, why: 'same wallet' });
});

Deno.test('the warning says who, what matched, our read, that nothing was stopped, and what to do', () => {
   const link = { user_id: 'b', username: 'lina_t', via: HOME, funded: 1, on_time: 1, late: 0, overdue: false };
   const me = { ...who('Lina Mae Uy'), id: 'a', username: 'lina2' };
   assertEquals(
      homeWarning(me, [link], new Map([['b', who('Lina Mae Torres')]]), null),
      [
         '⚠️ Second account? @lina2 may be the same person as another account',
         '',
         'New account: @lina2 (“Lina Mae Uy”)',
         'Other account: @lina_t (“Lina Mae Torres”)',
         '• Their record: 1 loan, 1 repaid on time',
         '• What matched: same home internet',
         '• Our read: maybe one person with two accounts (same first name)',
         '',
         'Nothing was stopped. They can carry on, and we told them nothing.',
         'If it is one person: ask them to use their first account.',
         'Look: https://moodeng.app/admin?user=a'
      ].join('\n')
   );
   const other = homeWarning({ ...me, display_name: 'Pedro Uy' }, [link], new Map([['b', who('Lina Mae Torres')]]), null);
   assertEquals(other.includes('⚠️ Same home: @lina2') && other.includes('probably family or a housemate'), true);
   assertEquals(homeWarning(me, [link], new Map(), null).includes('could not compare the names'), true);
});
