import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { askedByTeam, addedSince, BETTING_RULE, historiesOnFile, needsPerson, PAPERS_RULE, readPostHead, sendMessage, sendProofRequest, signupShort, WEB_PAY_CHECK, whyAgain } from './proofRequests.ts';

const items = [
   { id: 'papers_history', kind: 'proof' as const, label: 'One month of GCash or bank history' },
   { id: 'papers_payslips', kind: 'proof' as const, label: 'Payslips for the whole month' }
];

Deno.test('a team ask thanks for the call only when it was made on the call sheet, whoever made it', () => {
   const title = 'One more step for your loan 📎';
   const byHand = { title, body: 'Please send 2 documents. It takes about 2 minutes, no sign-in needed.' };
   assertEquals(sendMessage(items, null), byHand);
   assertEquals(sendMessage(items, null, 'Tess'), byHand);
   const sheet = [
      { id: 'cf_bank', kind: 'proof' as const, label: 'Your GCash or bank statement' },
      { id: 'cfq_1', kind: 'question' as const, label: 'Who else in your house works?' }
   ];
   assertEquals(sendMessage(sheet, null, 'Tess'), {
      title,
      body: 'Thanks for the call! Please send 1 document and 1 question to back up what you told us. It takes about 2 minutes, no sign-in needed.'
   });
   assertEquals(sendMessage(items, 'Send the other payslip.', PAPERS_RULE), {
      title: 'We need a bit more from you',
      body: 'Send the other payslip. Tap below to add it — it only takes a minute.'
   });
});

Deno.test('the papers rule: waiting, not rejected, and what to send', () => {
   assertEquals(sendMessage(items, null, PAPERS_RULE), {
      title: 'One more thing for your loan 📎',
      body: 'Your request is waiting, not rejected. Please send: One month of GCash or bank history, Payslips for the whole month. It takes about 2 minutes, no sign-in needed.'
   });
});

Deno.test('the PDF for Web Pay payments: the exact words, no call is thanked for, no request is said to wait, betting is not named', () => {
   const web = [{ id: 'web_pay_pdf', kind: 'proof' as const, label: 'Your GCash history as a PDF, last 30 days' }];
   const said = sendMessage(web, null, WEB_PAY_CHECK);
   assertEquals(said, {
      title: 'One more thing for your loan 📎',
      body: 'Some payments in your GCash screenshots do not show who got the money. Please send your GCash history for the last 30 days as a PDF. In GCash, open Transactions, then Request transaction history. GCash will email it to you. Tap below to send it.'
   });
   assert(!/gambl|casino|\bbets?\b|betting|sabong|bingo|slot|lotto|games?|gaming/i.test(`${said.title} ${said.body}`));
   // The note of an "Ask again" wins.
   assertEquals(sendMessage(web, 'Please send a clear photo.', WEB_PAY_CHECK), {
      title: 'We need a bit more from you',
      body: 'Please send a clear photo. Tap below to add it — it only takes a minute.'
   });
});

Deno.test('a history they already sent is asked for again with the reason (2026-12-24)', () => {
   const seen = [{ id: 'papers_history', state: 'not_enough', code: 'short_history', days: 18 }];
   assertEquals(whyAgain(items, seen), 'The history you sent shows only 18 days, so please send the rest.');
   assertEquals(whyAgain(items, seen, '2026-12-01'), 'The history you sent stops on Nov 30, so please send all its pages.');
   assertEquals(
      sendMessage([items[0]], null, PAPERS_RULE, whyAgain(items, seen, '2026-11-17')).body,
      'Your request is waiting, not rejected. Please send: One month of GCash or bank history. The history you sent stops on Nov 16, so please send all its pages. It takes about 2 minutes, no sign-in needed.'
   );
   // Not sent yet, something else wrong with it, not asked for now, or nothing known: no reason is made up.
   assertEquals(whyAgain(items, [{ id: 'papers_history', state: 'missing' }], '2026-11-17'), null);
   assertEquals(whyAgain(items, [{ ...seen[0], code: 'wrong_paper' }], '2026-11-17'), null);
   assertEquals(whyAgain([items[1]], seen, '2026-11-17'), null);
   assertEquals(whyAgain(items, [{ ...seen[0], days: null }]), null);
   assertEquals(whyAgain(items, null), null);
   // The team's own note stays as they wrote it.
   assertEquals(sendMessage(items, 'Send the other payslip.', PAPERS_RULE, 'x').body.includes(' x '), false);
});

Deno.test('a short history from the sign-up: the message says where it stops', async () => {
   const st = { days_covered: 14, date_to: '2026-11-14', files: [{ printed: { to: '2026-11-30' } }, {}] };
   assertEquals(signupShort(st), { days: 14, cutFrom: '2026-11-15' });
   assertEquals(signupShort({ ...st, files: [{}] }), { days: 14, cutFrom: null });
   assertEquals([signupShort({ ...st, days_covered: 30 }), signupShort({ ...st, days_covered: null }), signupShort(null)], [null, null, null]);

   const realFetch = globalThis.fetch;
   const bodies: string[] = [];
   globalThis.fetch = ((_url: string, init?: RequestInit) => (bodies.push(String(init?.body ?? '')), Promise.resolve(new Response(JSON.stringify({ ok: true, result: {} }))))) as typeof fetch;
   const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
   try {
      const svc = fakeSvc({
         proof_requests: [{ id: 'p1', token: 't', user_id: 'u1', items, status: 'open', review: null, review_note: null, created_by: PAPERS_RULE, sent_at: null, papers: [{ id: 'papers_history', state: 'missing' }] }],
         users: [{ id: 'u1', chat_id: 5, notif_account_activity: true, messenger_psid: null }],
         borrower_statements: [{ user_id: 'u1', status: 'complete', submitted_at: new Date().toISOString(), ...st }]
      });
      await sendProofRequest(svc as never, 'p1');
      assert(bodies.some((b) => b.includes('Payslips for the whole month. The history you sent stops on Nov 14, so please send all its pages. It takes about 2 minutes')), bodies.join());
   } finally {
      globalThis.fetch = realFetch;
      if (token == null) Deno.env.delete('TELEGRAM_BOT_TOKEN');
      else Deno.env.set('TELEGRAM_BOT_TOKEN', token);
   }
});

Deno.test('a paper added to a link that is already out: only that paper is named, on a team link too', async () => {
   const sentAt = '2026-12-14T02:00:00Z';
   const bill = { id: 'papers_bill', kind: 'proof' as const, label: 'The bill', added_at: '2026-12-15T02:00:00Z' };
   assertEquals(addedSince([...items, bill], sentAt), [bill]);
   assertEquals(addedSince([...items, bill], '2026-12-15T03:00:00Z'), [], 'told about it already');
   assertEquals(addedSince([...items, bill], null), [], 'never sent: the whole link is new');

   const realFetch = globalThis.fetch;
   const bodies: string[] = [];
   globalThis.fetch = ((_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: {} })));
   }) as typeof fetch;
   const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
   try {
      const svc = fakeSvc({
         proof_requests: [
            {
               id: 'p1',
               token: 't',
               user_id: 'u1',
               items: [...items, bill],
               status: 'open',
               review: 'ask_again',
               review_note: 'Old note.',
               created_by: 'Emma',
               sent_at: sentAt
            }
         ],
         users: [{ id: 'u1', chat_id: 5, notif_account_activity: true, messenger_psid: null }]
      });
      await sendProofRequest(svc as never, 'p1');
      const text = bodies.join('\n');
      assert(text.includes('Please send: The bill.'), text);
      assert(!text.includes('Old note') && !text.includes('Thanks for the call') && !text.includes('Payslips'), text);
   } finally {
      globalThis.fetch = realFetch;
      if (token === undefined) Deno.env.delete('TELEGRAM_BOT_TOKEN');
      else Deno.env.set('TELEGRAM_BOT_TOKEN', token);
   }
});

Deno.test('the real send looks up where their statement stops; a failed look-up still sends', async () => {
   const realFetch = globalThis.fetch;
   const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
   const textFor = async (doc: Record<string, unknown>[]) => {
      const bodies: string[] = [];
      globalThis.fetch = ((_url: string, init?: RequestInit) => {
         bodies.push(String(init?.body ?? ''));
         return Promise.resolve(new Response(JSON.stringify({ ok: true, result: {} })));
      }) as typeof fetch;
      const svc = fakeSvc({
         proof_requests: [
            {
               id: 'p1',
               token: 't',
               user_id: 'u1',
               items: [items[0]],
               status: 'open',
               created_by: PAPERS_RULE,
               papers: [{ id: 'papers_history', state: 'not_enough', code: 'short_history', days: 18, doc: 'd1' }]
            }
         ],
         users: [{ id: 'u1', chat_id: 5, notif_account_activity: true, messenger_psid: null }],
         income_documents: doc
      });
      await sendProofRequest(svc as never, 'p1');
      return bodies.join('\n');
   };
   try {
      const cut = await textFor([{ id: 'd1', unseen: [{ from: '2026-11-17', to: '2026-11-27', tail: true }] }]);
      assert(cut.includes('stops on Nov 16, so please send all its pages'), cut);
      const gap = await textFor([{ id: 'd1', unseen: [{ from: '2026-11-05', to: '2026-11-08' }] }]);
      assert(gap.includes('shows only 18 days'), gap);
      assert((await textFor([])).includes('shows only 18 days'));
   } finally {
      globalThis.fetch = realFetch;
      if (token === undefined) Deno.env.delete('TELEGRAM_BOT_TOKEN');
      else Deno.env.set('TELEGRAM_BOT_TOKEN', token);
   }
});

Deno.test('betting we accepted before: the ask says it waits, and never what we saw; the promise is its own message', () => {
   const ask = sendMessage(
      [
         {
            id: 'bet_business',
            kind: 'proof',
            label: 'Proof that people sent you the money',
            hint: 'We saw payments to Play Zone in your history.'
         }
      ],
      null,
      BETTING_RULE
   );
   assert(ask.body.startsWith('Your request is waiting, not rejected. We need one more thing about your money history. It takes'));
   const sign = sendMessage([{ id: 'bet_promise', kind: 'promise', label: 'Sign your promise' }], null, BETTING_RULE);
   assert(sign.title.includes('we accept your proof') && sign.body.includes('type your full name'));
   assert(!/call/i.test(ask.body + sign.body));
});

Deno.test('a statement from sign-up or the pre-screening is on file for the payday check too', async () => {
   const now = new Date().toISOString();
   const read = (institution: string, doc_type = 'bank_statement') => ({
      doc_type, institution, currency: 'PHP', readable: true, period_start: '2026-11-16', period_end: '2026-12-18',
      transactions: [{ date: '2026-11-19', amount: 17000, description: 'PAYROLL' }]
   });
   const scan = (id: string, origin: string, extracted: ReturnType<typeof read>) => ({ id, user_id: 'u1', origin, pre_screening_id: null, slot: null, doc_type: extracted.doc_type, extracted, created_at: now });
   const svc = fakeSvc({
      income_documents: [{ id: 'd1', user_id: 'u1', status: 'done', doc_type: 'gcash_history', decision: null, extracted: read('GCash', 'gcash_history'), created_at: now }],
      document_scans: [scan('s1', 'prescreen_grade', read('UnionBank')), scan('s2', 'proof_request', read('Acme', 'payslip')), { ...scan('s3', 'statement', read('BPI')), user_id: 'u2' }],
      pre_screenings: []
   });
   assertEquals((await historiesOnFile(svc as never, 'u1')).map((h) => [h.institution, h.money_in[0].amount]), [['GCash', 17000], ['UnionBank', 17000]]);
});

Deno.test('an agent: what to show and why, and nothing about how the application stands', () => {
   const items = [
      { id: 'bet_business', kind: 'proof' as const, label: 'Receipts from the people you paid for' },
      { id: 'agent_page', kind: 'proof' as const, label: 'Your agent page' }
   ];
   for (const by of ['Agent check', 'George']) {
      const said = sendMessage(items, null, by);
      assert(said.title.includes('the work you do') && said.body.includes('were for them'));
      assert(!/reject|approved|waiting|the call/i.test(said.title + said.body));
   }
   // Asked again: the team's own words, as on any link.
   assert(sendMessage(items, 'Please send the receipt for ₱500.', 'Agent check').body.includes('Please send the receipt for ₱500.'));
});

Deno.test('no message about a betting link says betting: it shows on a locked phone, and people hide what we name', () => {
   const named = /\b(bet|bets|betting|gambl\w*|casino|sabong|player\w*|play zone)\b/i;
   const hint = 'We saw payments to Play Zone in your history. Betting, or for a player?';
   for (const by of [BETTING_RULE, 'Agent check', 'George'])
      for (const items of [
         [{ id: 'bet_explain', kind: 'question' as const, label: 'Who made the betting payments?', hint }],
         [{ id: 'bet_business', kind: 'proof' as const, label: 'Proof', hint }],
         [{ id: 'bet_promise', kind: 'promise' as const, label: 'Sign your promise', terms: 'limit' }],
         [{ id: 'bet_business', kind: 'proof' as const, label: 'x', hint }, { id: 'agent_page', kind: 'proof' as const, label: 'y' }]
      ]) {
         const said = sendMessage(items as Parameters<typeof sendMessage>[0], null, by);
         assert(!named.test(`${said.title} ${said.body}`), `${by}: ${said.title} ${said.body}`);
      }
});

Deno.test('askedByTeam: a person made the link or asked again on it; our own rules did not', () => {
   assertEquals(['Tess', 'Papers rule', 'Betting rule', 'Web Pay check', 'Agent check', 'Email', null].map((created_by) => askedByTeam({ created_by })), [true, false, false, false, false, false, false]);
   assertEquals(['Tess', 'Papers ask again', null].map((reviewed_by) => askedByTeam({ created_by: 'Papers rule', review: 'ask_again', reviewed_by })), [true, false, false]);
   assertEquals(askedByTeam({ created_by: 'Tess', review: 'ask_again', reviewed_by: 'Papers ask again' }), false);
});

Deno.test('the post of a read: "your decision" only when the link waits for a person (2027-01-01)', () => {
   const person = { mark: 'person', why: 'they say they cannot get one of them: a person decides' };
   assertEquals(needsPerson(person), '👉 They say they cannot get one of them: a person decides');
   assertEquals(needsPerson({ mark: 'problem', why: 'a check of the numbers did not add up' }), '👉 A check of the numbers did not add up');
   const both = { mark: 'missing', why: 'something missing: One month of GCash or bank history', also: 'they say they cannot get: Where your pay arrives' };
   assertEquals(needsPerson(both), '👉 They say they cannot get: Where your pay arrives. The app asks them for the rest by itself.');
   // The app has asked twice already: it does not say that it will.
   assertEquals(needsPerson({ ...both, skip: true }), '👉 They say they cannot get: Where your pay arrives.');
   for (const mark of [null, undefined, {}, { mark: 'clean' }, { mark: 'wait', why: 'not read yet' }, { mark: 'missing', why: 'nothing sent: X' }])
      assertEquals(needsPerson(mark), null);

   // Nothing to decide: the first lines as they always were.
   assertEquals(readPostHead({ worry: 'some' }, '@maria', null), {
      telegram: ["🟡 AI read of @maria's proof (not a decision)"],
      discord: '🟡 AI read — @maria'
   });
   assertEquals(readPostHead({ worry: 'none', by: 'Claude' }, '@maria', null).telegram, [
      "🟢 AI read of @maria's proof (not a decision) · read by Claude, our backup AI"
   ]);
   const head = readPostHead({ worry: 'some', by: 'Claude' }, '@maria', needsPerson(person));
   assertEquals(head, {
      telegram: [
         "🟡 AI read of @maria's proof · your decision · read by Claude, our backup AI",
         '👉 They say they cannot get one of them: a person decides'
      ],
      discord: '🟡 AI read — @maria · your decision'
   });
   // The rule that makes these posts one to act on (team_post_rules, migration 20270101130000).
   const rule = /^\S+ AI read (of|—) .+ · your decision/i;
   assert(rule.test(head.telegram[0]) && rule.test(head.discord));
   assert(!rule.test(readPostHead({ worry: 'none' }, '@maria', null).telegram[0]));
});
