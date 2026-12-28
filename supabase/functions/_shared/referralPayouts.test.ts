import { assert, assertEquals } from 'jsr:@std/assert@1';

import { buildPayoutCard, paydayCard, type PaydayPartner } from './referralPayouts.ts';

const partner: PaydayPartner = {
   id: 'p1',
   username: 'ana_test',
   display_name: 'Ana Test',
   email: 'ana@example.test',
   wallet_address: '0xabc',
   owed: '15.00',
   ahead: 5,
   amount: 10,
   items: [
      { id: '3f9a2c1b-0000-4000-8000-000000000001', amount: '5.00', label: 'CODE: Friend A repaid' },
      { id: '8b41d703-0000-4000-8000-000000000002', amount: 10, label: 'CODE: Friend B repaid' }
   ],
   rules_missing: false
};

Deno.test('payday card: what to send, where, each line, money already sent ahead', () => {
   const text = paydayCard(partner, 'Dec 30');
   assert(text.startsWith('💸 Payday Dec 30: pay Ana Test $10.00 USDC'));
   assert(text.includes('To (USDC on Base): 0xabc'));
   assert(text.includes('• $5.00 — ID 3F9A2C1B'));
   // The payday group must never learn who was funded or repaid.
   assert(!text.includes('Friend A') && !text.includes('Friend B') && !text.includes('repaid'));
   assert(text.includes('Already paid ahead: −$5.00 (total owed $15.00)'));
   assert(!text.includes('not signed'));
});

Deno.test('payday card: rules not signed, no wallet, a long list, a test post', () => {
   const items = Array.from({ length: 33 }, (_, i) => ({ amount: 5, label: `line ${i}` }));
   const text = paydayCard({ ...partner, rules_missing: true, wallet_address: null, items, ahead: 0 }, 'Dec 30', '🧪 TEST — ');
   assert(text.startsWith('🧪 TEST — 💸 Payday'));
   assert(text.includes('not signed the partner rules'));
   assert(text.includes('NO WALLET ON FILE'));
   assert(text.includes('…and 3 more'));
   assert(!text.includes('paid ahead'));
   assertEquals(paydayCard({ ...partner, items: null }, 'Dec 30').includes('•'), false);
});

Deno.test('a new reward waits for payday, it is not "needs money now"', () => {
   const text = buildPayoutCard({
      id: 'x',
      code: 'CODE',
      status: 'unpaid',
      paid_by: null,
      owner_user_id: 'p1',
      referred_user_id: 'r1',
      created_at: '2026-12-01T00:00:00Z',
      owner: { display_name: 'Ana Test' },
      referred: { display_name: 'Friend A' }
   });
   assert(text.includes('next payday (15th or 30th)'));
   assert(!text.includes('needs money now'));
});
