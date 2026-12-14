import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type FundingLink, fundingLinkLine, fundingLinksNote, loadFundingLinks } from './fundingLinks.ts';

const link: FundingLink = {
   user_id: 'aaaaaaaa-1111-2222-3333-444444444444',
   username: 'firstacct',
   name: 'First Person',
   status: 'approved',
   via: ['same WhatsApp number', 'same phone/device'],
   loans: 1,
   owed: 16.5
};

Deno.test('line: who, standing, loans, owed, what they share', () => {
   assertEquals(
      fundingLinkLine(link),
      '@firstacct (First Person) · approved · 1 loan · owes $16.50 — same WhatsApp number, same phone/device'
   );
   assertEquals(
      fundingLinkLine({ ...link, username: null, name: null, status: null, loans: 2, owed: 0 }),
      'aaaaaaaa · none · 2 loans — same WhatsApp number, same phone/device'
   );
});

Deno.test('note: empty when clean, loud when linked, says so when the check failed', () => {
   assertEquals(fundingLinksNote([]), '');
   const note = fundingLinksNote([link]);
   assert(note.startsWith('🚨 SAME PERSON? Shares details with another account:'));
   assert(note.includes('• @firstacct'));
   assert(note.includes('Check before anyone funds it.'));
   assert(fundingLinksNote(null).startsWith('⚠️ Couldn’t check'));
});

Deno.test('load: no user → clean without a lookup; error → null', async () => {
   let called = false;
   assertEquals(await loadFundingLinks({ rpc: () => ((called = true), Promise.resolve({ data: [], error: null })) }, null), []);
   assertEquals(called, false);
   assertEquals(await loadFundingLinks({ rpc: () => Promise.resolve({ data: null, error: { message: 'x' } }) }, 'u'), null);
   assertEquals(await loadFundingLinks({ rpc: () => Promise.resolve({ data: [link], error: null }) }, 'u'), [link]);
});
