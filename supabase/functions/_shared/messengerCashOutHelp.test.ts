import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   buildCashOutReply,
   CASH_OUT_QUESTION,
   CASH_OUT_QUESTION_FIRST,
   cashOutQuestion,
   handleCashOutMessage,
   OWN_FIRST_FROM,
   parseCashOutChoice,
   TWO_WAY_MENU_FROM
} from './messengerCashOutHelp.ts';

Deno.test('numbers and names pick a cash-out way', () => {
   assertEquals(parseCashOutChoice('1'), { choice: 'gcrypto', by: 'number' });
   assertEquals(parseCashOutChoice(' 2. '), { choice: 'pdax', by: 'number' });
   assertEquals(parseCashOutChoice('2️⃣'), { choice: 'pdax', by: 'number' });
   assertEquals(parseCashOutChoice('3'), { choice: 'maya', by: 'number' });
   assertEquals(parseCashOutChoice('4'), { choice: 'maya', by: 'number' });
   assertEquals(parseCashOutChoice('QR'), { choice: 'qr', by: 'name' });
   assertEquals(parseCashOutChoice('bank qr'), { choice: 'qr', by: 'name' });
   assertEquals(parseCashOutChoice('GCrypto'), { choice: 'gcrypto', by: 'name' });
   assertEquals(parseCashOutChoice('PDAX!'), { choice: 'pdax', by: 'name' });
   assertEquals(parseCashOutChoice('Maya'), { choice: 'maya', by: 'name' });
});

Deno.test('the old menu (1 QR, 2 GCrypto, 3 PDAX) keeps its numbers', () => {
   assertEquals(parseCashOutChoice('1', true), { choice: 'qr', by: 'number' });
   assertEquals(parseCashOutChoice('2', true), { choice: 'gcrypto', by: 'number' });
   assertEquals(parseCashOutChoice('3', true), { choice: 'pdax', by: 'number' });
   assertEquals(parseCashOutChoice('4', true), { choice: 'maya', by: 'number' });
   assertEquals(parseCashOutChoice('1 2 3', true), { choice: 'gcrypto', by: 'number' });
   assertEquals(parseCashOutChoice('pdax', true), { choice: 'pdax', by: 'name' });
});

Deno.test('the loan\'s funding time picks which menu a number answers', async () => {
   const logs: string[] = [];
   const realLog = console.log;
   const realNow = Date.now;
   const choiceFor = async (fundedAt: number, text: string) => {
      const q = (data: unknown) => {
         // deno-lint-ignore no-explicit-any
         const o: any = { maybeSingle: () => Promise.resolve({ data }), then: (f: (v: unknown) => unknown) => Promise.resolve({ data }).then(f) };
         for (const k of ['select', 'eq', 'not', 'order', 'limit']) o[k] = () => o;
         return o;
      };
      const svc = { from: (t: string) => q(t === 'loans' ? [{ funded_at: new Date(fundedAt).toISOString() }] : { market: 'PH', preferred_locale: 'en' }) };
      logs.length = 0;
      await handleCashOutMessage(svc, 'u', 'psid', text); // send isn't configured in tests: the log names the pick
      return logs.join(' ').match(/messenger-cashout-help: (\w+)/)?.[1] ?? null;
   };
   console.log = (...a: unknown[]) => void logs.push(a.join(' '));
   Date.now = () => TWO_WAY_MENU_FROM + 60 * 60 * 1000;
   try {
      const before = TWO_WAY_MENU_FROM - 60_000;
      const after = TWO_WAY_MENU_FROM + 60_000;
      assertEquals([await choiceFor(before, '1'), await choiceFor(before, '2'), await choiceFor(before, '3')], ['qr', 'gcrypto', 'pdax']);
      assertEquals([await choiceFor(after, '1'), await choiceFor(after, '2'), await choiceFor(after, '3')], ['gcrypto', 'pdax', 'maya']);
      assertEquals(await choiceFor(after, 'yes'), 'gcrypto');
      Date.now = () => OWN_FIRST_FROM + 60 * 60 * 1000;
      assertEquals([await choiceFor(OWN_FIRST_FROM, 'yes'), await choiceFor(OWN_FIRST_FROM, '2'), await choiceFor(OWN_FIRST_FROM - 60_000, 'yes')], ['own', 'pdax', 'gcrypto']);
   } finally {
      console.log = realLog;
      Date.now = realNow;
   }
});

Deno.test('Bank QR is gone: only a "QR" answer names it, to say it has ended', () => {
   for (const lang of ['en', 'fil'] as const) {
      for (const text of [cashOutQuestion(lang), cashOutQuestion(lang, true)]) assert(!/\bqr\b/i.test(text), `${lang} question`);
      for (const choice of ['gcrypto', 'pdax', 'maya'] as const) assert(!/\bqr\b/i.test(buildCashOutReply(choice, lang).text), `${lang} ${choice}`);
      const { text, card } = buildCashOutReply('qr', lang);
      assert(/Bank QR has ended|Wala na ang Bank QR/.test(text), lang);
      assert(text.includes('GCrypto') && text.includes('PDAX'), lang);
      assert(!/qr/i.test(JSON.stringify(card)), `${lang} card`);
   }
});

Deno.test('other messages are not answers', () => {
   for (const text of ['5', '12', 'how do i cash out with gcash?', 'menu', 'REWARD', 'usdc', '']) {
      assertEquals(parseCashOutChoice(text), null, text);
   }
});

Deno.test('every way names the exact coin and network', () => {
   for (const choice of ['gcrypto', 'pdax'] as const) {
      const { text } = buildCashOutReply(choice);
      assert(text.includes('USD Coin (Base)') || text.includes('USDCBASE'), choice);
      assert(text.includes('Not USDT, not Ethereum'), choice);
   }
   assert(CASH_OUT_QUESTION.includes('Reply 1 or 2'));
   assert(!/[34]/.test(CASH_OUT_QUESTION));
});

Deno.test('the video button opens that way\'s video in their language', () => {
   for (const choice of ['gcrypto', 'pdax'] as const)
      for (const lang of ['en', 'fil'] as const) {
         const { card } = buildCashOutReply(choice, lang);
         assertEquals(card.button.url, 'https://moodeng.app/withdraw');
         assertEquals(card.moreButtons?.map((b) => b.url), [`https://moodeng.app/watch/${choice}/${lang}`]);
         assert([...(card.moreButtons?.[0].title ?? '')].length <= 20);
      }
   for (const choice of ['qr', 'maya'] as const) assertEquals(buildCashOutReply(choice, 'fil').card.moreButtons, undefined);
});

Deno.test('card button titles fit Messenger (≤ 20 chars)', () => {
   for (const choice of ['own', 'qr', 'gcrypto', 'pdax', 'maya'] as const) {
      const { card } = buildCashOutReply(choice);
      for (const b of [card.button, ...(card.moreButtons ?? [])]) assert([...b.title].length <= 20, b.title);
      assert(card.title.length <= 80);
   }
});

Deno.test('plain "bank" / "gcash" stay with support', () => {
   for (const text of ['bank', 'gcash', 'Gcash']) assertEquals(parseCashOutChoice(text), null, text);
});

Deno.test('Filipino copy: same ways, same coin warnings, same buttons but the video in Tagalog', () => {
   assert(cashOutQuestion('fil').includes('1 o 2'));
   assertEquals(cashOutQuestion('en'), CASH_OUT_QUESTION);
   for (const choice of ['own', 'qr', 'gcrypto', 'pdax', 'maya'] as const) {
      const en = buildCashOutReply(choice);
      const fil = buildCashOutReply(choice, 'fil');
      assert(fil.text !== en.text, choice);
      assertEquals({ ...fil.card, moreButtons: undefined }, { ...en.card, moreButtons: undefined });
      assertEquals(fil.card.moreButtons?.length, en.card.moreButtons?.length);
   }
   assert(buildCashOutReply('gcrypto', 'fil').text.includes('Hindi USDT, hindi Ethereum'));
});

Deno.test('Send to Maya is off: no bot text offers it, "Maya" / "4" get the two ways', () => {
   for (const lang of ['en', 'fil'] as const) {
      for (const text of [cashOutQuestion(lang), cashOutQuestion(lang, true)]) assert(!/maya/i.test(text), `${lang} question`);
      for (const choice of ['own', 'qr', 'gcrypto', 'pdax', 'maya'] as const) {
         const { text, card } = buildCashOutReply(choice, lang);
         assert(!/maya/i.test(text), `${lang} ${choice}: ${text}`);
         assert(!/maya/i.test(JSON.stringify(card)), `${lang} ${choice} card`);
         assert(!/not open|hindi pa|isn.t open|coming soon/i.test(text), `${lang} ${choice}`);
      }
      const ways = buildCashOutReply('maya', lang).text;
      assert(ways.includes('GCrypto') && ways.includes('PDAX'), lang);
   }
});

Deno.test('first loan: our own cash-out is recommended, YES shows its steps; a YES to an older message still gets GCrypto', () => {
   assertEquals(cashOutQuestion('en', true), CASH_OUT_QUESTION_FIRST);
   assert(CASH_OUT_QUESTION_FIRST.includes('“Recommended”') && CASH_OUT_QUESTION_FIRST.includes('Reply YES'));
   for (const lang of ['en', 'fil'] as const)
      for (const first of [true, false]) assert(!/recommend GCrypto|GCrypto ang recommended|no fees|walang fee/i.test(cashOutQuestion(lang, first)));
   assert(!CASH_OUT_QUESTION_FIRST.includes('1, 2'));
   assert(cashOutQuestion('fil', true).includes('YES'));
   for (const text of ['yes', 'YES', 'Yes!', 'oo', 'Opo', 'ok', 'go', 'sige', '1 2', '1,2', '1 2 3', '123', '1, 2, 3', '1 2 3 4', '1234', '1,2,3,4', '1, 2, 3, 4']) {
      assertEquals(parseCashOutChoice(text), { choice: 'gcrypto', by: 'number' }, text);
      assertEquals(parseCashOutChoice(text, false, true), { choice: 'own', by: 'number' }, text);
   }
   assertEquals(parseCashOutChoice('1', false, true), { choice: 'gcrypto', by: 'number' });
   for (const text of ['yes I paid', 'ok thanks', '12']) assertEquals(parseCashOutChoice(text), null, text);
});

Deno.test('step footers name the other ways, not menu numbers', () => {
   for (const lang of ['en', 'fil'] as const) {
      for (const choice of ['own', 'qr', 'gcrypto', 'pdax', 'maya'] as const) {
         assert(!/1, 2|1 or 2|1 o 2/.test(buildCashOutReply(choice, lang).text), `${lang} ${choice}`);
      }
   }
});

Deno.test('first-loan message ends with the cash-out link', () => {
   assert(CASH_OUT_QUESTION_FIRST.endsWith('https://moodeng.app/withdraw'));
   assert(cashOutQuestion('fil', true).endsWith('https://moodeng.app/withdraw'));
});
