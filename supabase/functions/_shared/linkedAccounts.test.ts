import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type NamedLink, nameParts, sameHandset, sameName, samePersonLinks } from './linkedAccounts.ts';

const link = (over: Partial<NamedLink>): NamedLink => ({
   user_id: '00000000-0000-0000-0000-000000000001',
   username: 'old_account',
   status: 'rejected',
   via: ['same WhatsApp number'],
   bad: true,
   why: 'rejected',
   names: nameParts(),
   rejectReason: null,
   ...over
});

Deno.test('name parts: lowercase, accents gone, short and common parts dropped', () => {
   assertEquals([...nameParts('José Dela Peña', null).parts].sort(), ['jose', 'pena']);
   assertEquals([...nameParts('Ana Mae B. Lopez', 'ana_lopez').parts].sort(), ['ana', 'lopez']);
   assertEquals([...nameParts('Ana Mae B. Lopez').firsts], ['ana']);
});

Deno.test('same name needs first name and surname, in any order; surname alone is family', () => {
   assertEquals(sameName(nameParts('Juan Pablo Tester'), nameParts('Tester Juan')), true);
   assertEquals(sameName(nameParts('Juan Tester'), nameParts('Pedro Tester')), false);
   assertEquals(sameName(nameParts('Anna Mae Tester'), nameParts('Lyn Mae Tester')), false);
   assertEquals(sameName(nameParts(null), nameParts('Juan Tester')), false);
   // Siblings: same middle name (the mother's surname) and surname, different first names.
   assertEquals(sameName(nameParts('Ana Sample Tester'), nameParts('Pedro Luis Sample Tester')), false);
   // Surname written first on one of them.
   assertEquals(sameName(nameParts('Tester M. Christine'), nameParts('Christine Tester')), true);
});

Deno.test('same person: a person-level link alone is enough', () => {
   const fb = link({ via: ['same Facebook'] });
   assertEquals(samePersonLinks(nameParts('Someone Else'), [fb]).length, 1);
   const id = link({ via: ['ID check: same person'] });
   assertEquals(samePersonLinks(nameParts(), [id]).length, 1);
});

Deno.test('same person: a household link needs the same name too', () => {
   const me = nameParts('Juan Tester');
   assertEquals(samePersonLinks(me, [link({ names: nameParts('Juan Pablo Tester') })]).length, 1);
   // A relative on the same WhatsApp and home internet, different name: left for the team.
   assertEquals(
      samePersonLinks(me, [link({ via: ['same WhatsApp number', 'same home internet'], names: nameParts('Maria Other') })]).length,
      0
   );
   assertEquals(samePersonLinks(me, [link({ via: ['same home internet'], names: nameParts('Pedro Tester') })]).length, 0);
});

Deno.test('only bad accounts count, and not ones this rule rejected itself', () => {
   const me = nameParts('Juan Tester');
   assertEquals(samePersonLinks(me, [link({ bad: false, via: ['same Facebook'] })]).length, 0);
   assertEquals(samePersonLinks(me, [link({ via: ['same Facebook'], rejectReason: 'linked_account' })]).length, 0);
   // ...unless it's bad for another reason too.
   assertEquals(
      samePersonLinks(me, [link({ via: ['same Facebook'], rejectReason: 'linked_account', why: 'rejected, loan overdue' })]).length,
      1
   );
});

Deno.test('a "Not yet" from the income questions is not evidence against anyone', () => {
   const me = nameParts('Juan Tester');
   assertEquals(samePersonLinks(me, [link({ via: ['same Facebook'], rejectReason: 'no_income' })]).length, 0);
   assertEquals(
      samePersonLinks(me, [link({ via: ['same Facebook'], rejectReason: 'no_income', why: 'rejected, loan overdue' })]).length,
      1
   );
});

Deno.test('same phone AND same WhatsApp = same person, even under another name and even if that account is fine', () => {
   const me = nameParts('Rosa Tester');
   const handset = ['same phone/device', 'same WhatsApp number'];
   assertEquals(sameHandset(handset), true);
   assertEquals(
      samePersonLinks(me, [link({ bad: false, why: '', status: 'approved', via: handset, names: nameParts('Someone Else') })]).length,
      1
   );
   assertEquals(samePersonLinks(me, [link({ via: handset, names: nameParts('Someone Else') })]).length, 1);
   // one of the two alone is still family: a flag, not a reject
   assertEquals(
      samePersonLinks(me, [link({ bad: false, why: '', via: ['same WhatsApp number'], names: nameParts('Someone Else') })]).length,
      0
   );
   assertEquals(
      samePersonLinks(me, [link({ bad: false, why: '', via: ['same phone/device'], names: nameParts('Someone Else') })]).length,
      0
   );
   // no chains: an account this rule rejected is not evidence
   assertEquals(samePersonLinks(me, [link({ via: handset, rejectReason: 'linked_account', names: nameParts('Someone Else') })]).length, 0);
});
