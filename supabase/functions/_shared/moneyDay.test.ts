// deno test supabase/functions/_shared/moneyDay.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type MoneyDayFacts, moneyDayPost, sendMoneyDay } from './moneyDay.ts';

const none = { n: 0, sum: 0 };
const facts = (over: Partial<MoneyDayFacts> = {}): MoneyDayFacts => ({
   since: '2026-12-31T14:00:00Z', till: '2027-01-01T14:00:00Z', repaid: { ...none, parts: 0 }, auto: none, parts_open: 0, funded: none, cashed_out: none,
   partners: none, vault_out: none, vault_in: none, lenders: none, odd: [], ...over
});
const full = facts({
   repaid: { n: 3, sum: '60.5', parts: 1 }, auto: { n: 1, sum: 18 }, parts_open: 1, funded: { n: 2, sum: 45 }, cashed_out: { n: 4, sum: 65 }, partners: { n: 1, sum: 15 },
   vault_out: { n: 1, sum: 20.25 },
   odd: [
      { what: 'held', line: '🛑 Payment to check · $23.00 · @anatest · T-12', user: 'u1', name: 'Ana Test', today: true },
      { what: 'cashout', line: 'NEEDS YOU · 🚨 Cash-out check-in: needs help', user: 'u2', name: 'Ben Test', today: false }
   ]
});

Deno.test('the whole post', () => {
   const post = moneyDayPost(full)!;
   assertEquals(
      post.text,
      `💵 Money today · Fri 1 Jan · in $60.50 · out $80.25

In
✅ Repaid · 3 · $60.50 · 1 is a part · $18.00 of it by auto-pay
✅ And 1 more part payment, amount only on the 🟡 post

Out
💰 Lent to borrowers · 2 · $45.00
🎁 To partners · 1 · $15.00
🏦 Back to the vault · 1 · $20.25
💸 Borrowers cashed out · 4 · $65.00 · not in the sums

👀 Look at
🛑 Payment to check · $23.00 · anatest · T-12 · Ana Test
🚨 Cash-out check-in: needs help · Ben Test · still open

9 PM to 9 PM, Bangkok`
   );
   assertEquals(post.entities.filter((e) => e.type === 'text_link').map((e) => post.text.slice(e.offset, e.offset + e.length)), ['Ana Test', 'Ben Test']);
});

Deno.test('only what moved has a line; nothing moved = no post', () => {
   assertEquals(moneyDayPost(facts()), null);
   // Something old that is still open is no reason for a post by itself; something of today is.
   assertEquals(moneyDayPost(facts({ odd: [full.odd[1]] })), null);
   assert(moneyDayPost(facts({ odd: [full.odd[0]] }))?.text.includes('in $0.00 · out $0.00'));
   assertEquals(moneyDayPost(facts({ cashed_out: { n: 1, sum: 5 } }))!.text, '💵 Money today · Fri 1 Jan · in $0.00 · out $0.00\n\n💸 Borrowers cashed out · 1 · $5.00 · not in the sums\n\n9 PM to 9 PM, Bangkok');
   const many = moneyDayPost(facts({ odd: Array.from({ length: 7 }, (_, i) => ({ ...full.odd[0], line: `🛑 Payment to check · ${i}` })) }))!;
   assertEquals([many.text.split('🛑').length - 1, many.text.includes('\n+2 more')], [5, true]);
   assert(moneyDayPost(facts({ repaid: { n: 2, sum: 30, parts: 0 }, auto: { n: 1, sum: '30.000000' } }))!.text.includes('✅ Repaid · 2 · $30.00 · all by auto-pay\n'));
   // Auto-pay can send only the last cents of a repayment.
   assert(moneyDayPost(facts({ repaid: { n: 2, sum: 30, parts: 0 }, auto: { n: 2, sum: 0.14 } }))!.text.includes('✅ Repaid · 2 · $30.00 · $0.14 of it by auto-pay\n'));
   assert(moneyDayPost(facts({ repaid: { n: 2, sum: 30, parts: 0 } }))!.text.includes('✅ Repaid · 2 · $30.00\n'));
});

Deno.test('off: one look at the switch and nothing else; on: once a day; not sent = tried again', async () => {
   const settings: Record<string, string> = { team_group_chat_id: '-1' };
   let asked = 0;
   const sent: string[] = [];
   const ats: Array<string | undefined> = [];
   const svc = {
      rpc: (_f: string, a: { p_at?: string }) => ((asked += 1), ats.push(a.p_at), Promise.resolve({ data: a.p_at ? { ...full, till: '2026-12-30T14:00:00+00:00' } : full, error: null })),
      from: () => ({
         select: () => ({ in: () => Promise.resolve({ data: Object.entries(settings).map(([key, value]) => ({ key, value })), error: null }) }),
         upsert: (r: { key: string; value: string }) => ((settings[r.key] = r.value), Promise.resolve({ error: null }))
      })
   };
   // deno-lint-ignore no-explicit-any
   const send = ((_c: string, text: string) => Promise.resolve(sent.push(text))) as any;
   assertEquals((await sendMoneyDay(svc, {}, send)).skipped, 'switched off');
   settings.money_day_post = 'true';
   assertEquals((await sendMoneyDay(svc, {}, send)).skipped, 'switched off');
   assertEquals([asked, sent.length], [0, 0]);
   assert((await sendMoneyDay(svc, { dry: true }, send)).text);
   settings.money_day_post = 'on';
   let down = false;
   await sendMoneyDay(svc, {}, () => Promise.reject(new Error('down'))).catch(() => (down = true));
   assertEquals([down, settings.money_day_last], [true, '']);
   assertEquals((await sendMoneyDay(svc, {}, send)).sent, true);
   assertEquals((await sendMoneyDay(svc, {}, send)).skipped, 'already sent');
   assertEquals(sent.length, 1);
   // A missed day: only with force, and the newest day stays remembered.
   const at = '2026-12-30T15:00:00Z';
   assertEquals((await sendMoneyDay(svc, { at }, send)).skipped, 'already sent');
   assertEquals(ats.at(-1), undefined);
   assertEquals((await sendMoneyDay(svc, { at, force: true }, send)).sent, true);
   assertEquals([ats.at(-1), sent.length, sent[1].startsWith('💵 Money today · Wed 30 Dec'), settings.money_day_last], [at, 2, true, full.till]);
});
