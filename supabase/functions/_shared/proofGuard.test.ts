// deno test --no-check -A supabase/functions/_shared/proofGuard.test.ts
// What the borrower and the team are told when info was asked for and never came. Made-up people only.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { borrowerText, emailHtml, type GuardItem, postBackOnBoard, postFundAnyway, postPapersWaiting, runProofGuard, type Senders, teamText } from './proofGuard.ts';

const item = (over: Partial<GuardItem> = {}): GuardItem => ({
   action: 'remind',
   proof_id: 'p1',
   user_id: 'u1',
   loan_id: 'l1',
   token: 'tok123',
   items: [{ label: 'Proof of work' }, { label: 'GCash or Maya history' }],
   asked_by: 'Emma',
   asked_at: '2026-12-14T06:00:00Z',
   opened_at: null,
   remove_at: '2026-12-15T06:00:00Z',
   amount: '26.000000',
   tracking_id: 'LOAN-T',
   ...over
});

type Sent = { to: string; text: string; url?: string };
const setup = (items: GuardItem[], fail: string[] = [], extra: Record<string, unknown> = {}) => {
   const sent: Sent[] = [];
   const updates: unknown[] = [];
   const rpcs: unknown[] = [];
   const rows: Record<string, unknown> = {
      users: { id: 'u1', username: 'ana', display_name: 'Ana Test', email: 'ana@example.com', chat_id: null, messenger_psid: 'm1', notif_account_activity: true },
      telegram_bot_settings: { value: '-100' },
      proof_requests: { id: 'p1', user_id: 'u1', items: item().items, funded_anyway_by: 'George', funded_anyway_reason: 'Repaid two loans on time' }
   };
   // deno-lint-ignore no-explicit-any
   const svc: any = {
      rpc: (fn: string, args: unknown) => (rpcs.push([fn, args]), Promise.resolve({ data: { on: true, items, ...extra }, error: null })),
      from: (t: string) => ({
         select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: rows[t] }) }) }),
         update: (v: unknown) => ({ eq: () => (updates.push(v), Promise.resolve({ error: null })) })
      })
   };
   const no = (n: string) => fail.includes(n);
   const out = {
      push: (_s: unknown, _u: unknown, build: (l: string) => { body: string; url: string }) => {
         if (!no('push')) sent.push({ to: 'push', text: build('en').body, url: build('en').url });
         return Promise.resolve({ sent: no('push') ? 0 : 1 });
      },
      messenger: (_id: unknown, c: { text: string; card: { button: { url: string } } }) => {
         if (!no('messenger')) sent.push({ to: 'messenger', text: c.text, url: c.card.button.url });
         return Promise.resolve(no('messenger') ? { ok: false, reason: 'send_failed' } : { ok: true });
      },
      email: (_to: string, _s: string, text: string) => (no('email') ? Promise.reject(new Error('down')) : (sent.push({ to: 'email', text }), Promise.resolve({}))),
      telegram: (chat: string, text: string) => (sent.push({ to: `team ${chat}`, text }), Promise.resolve({})),
      discord: () => Promise.resolve({})
   } as unknown as Senders;
   return { svc, out, sent, updates, rpcs };
};

Deno.test('borrower reminder: what is missing, by when in Philippine time, and what happens', () => {
   const t = borrowerText(item())!;
   assertStringIncludes(t.body, '• Proof of work\n• GCash or Maya history');
   assertStringIncludes(t.body, 'Tue, Dec 15, 2:00 PM (Philippine time)');
   assertStringIncludes(t.body, '$26 loan request');
   assertStringIncludes(t.body, 'will be removed');
});

Deno.test('every message has its own words; the funded one never threatens removal', () => {
   assertStringIncludes(borrowerText(item({ action: 'last_call' }))!.title, 'Last reminder');
   assertStringIncludes(borrowerText(item({ action: 'remove' }))!.body, 'make a new request');
   const funded = borrowerText(item({ action: 'remind_funded', remove_at: null }))!;
   assert(!/remove/i.test(funded.body));
   assert(!/null|undefined/.test(JSON.stringify([funded, teamText(item({ action: 'remind_funded', remove_at: null }), 'Ana', ['email'])])));
});

Deno.test('team post: do not fund, who asked, opened or not, Bangkok time', () => {
   const t = teamText(item(), 'Ana', ['push'], Date.parse('2026-12-14T10:00:00Z'));
   assertStringIncludes(t, '$26 request is off the board until it comes');
   assertStringIncludes(t, 'Asked by Emma 4h ago · NOT opened yet');
   assertStringIncludes(t, 'Tue, Dec 15, 1:00 PM (Bangkok)');
   assertStringIncludes(teamText(item(), 'Ana', []), 'Could NOT reach the borrower');
});

Deno.test('a sweep tells the borrower on every channel, with their link, and the team', async () => {
   const { svc, out, sent, updates } = setup([item()]);
   const r = await runProofGuard(svc, {}, out);
   assertEquals(r.done?.[0].sent, ['push', 'Messenger', 'email']);
   assertEquals(sent.map((s) => s.to), ['push', 'messenger', 'email', 'team -100']);
   assertEquals(sent[0].url, 'https://moodeng.app/proof/tok123');
   assertEquals(updates, []);
});

Deno.test('last reminder: marked delivered only if a channel took it', async () => {
   const ok = setup([item({ action: 'last_call' })], ['push', 'messenger']);
   await runProofGuard(ok.svc, {}, ok.out);
   assertEquals(ok.updates, [{ last_call_ok: true }]);
   const none = setup([item({ action: 'last_call' })], ['push', 'messenger', 'email']);
   const r = await runProofGuard(none.svc, {}, none.out);
   assertEquals(r.done?.[0].sent, []);
   assertEquals(none.updates, []);
   assertStringIncludes(none.sent[0].text, 'Could NOT reach');
});

Deno.test('dry run sends nothing', async () => {
   const { svc, out, sent, rpcs } = setup([item({ action: 'remove' })]);
   const r = await runProofGuard(svc, { dry: true }, out);
   assertEquals(sent, []);
   assertEquals(rpcs, [['proof_guard_sweep', { p_dry: true }]]);
   assertEquals(r.would?.[0].action, 'remove');
});

Deno.test('too many at once: the team is told nothing was removed', async () => {
   const { svc, out, sent } = setup([], [], { too_many: 6 });
   await runProofGuard(svc, {}, out);
   assertStringIncludes(sent[0].text, 'NONE were removed');
});

Deno.test('fund anyway: the team sees who and why', async () => {
   const { svc, out, sent } = setup([]);
   await postFundAnyway(svc, 'p1', out);
   assertStringIncludes(sent[0].text, 'George chose to fund Ana Test WITHOUT');
   assertStringIncludes(sent[0].text, "This loan only: their next request is checked like anyone's.");
   assertStringIncludes(sent[0].text, 'Repaid two loans on time');
});

Deno.test('email: labels typed by the team are escaped', () => {
   assert(!emailHtml('t', '<img src=x>', 'https://x').includes('<img'));
});

Deno.test('sent another way: the team is told, the borrower is not nagged', async () => {
   const { svc, out, sent } = setup([item({ action: 'elsewhere', remove_at: null })]);
   await runProofGuard(svc, {}, out);
   assertEquals(sent.map((s) => s.to), ['team -100']);
   assertStringIncludes(sent[0].text, 'sent something. Please check');
   assertStringIncludes(sent[0].text, 'stays off the board');
   assert(!sent[0].text.includes('Could NOT reach'));
});

const view = { missing: ['Payslips for the whole month'], in: ['One month of GCash or bank history'], unsure: ['Proof of address'] };

Deno.test('something came in: what our system finds is its view, never a fact, and never an invitation to a blind OK', async () => {
   const one = item({ action: 'elsewhere', remove_at: null, team_view: view });
   const t = teamText(one, 'Ana', []);
   assertStringIncludes(t, "Our system can't find: Payslips for the whole month. One upload can hold several papers, so please check.");
   assertStringIncludes(t, 'In, or waiting for you to check: One month of GCash or bank history');
   assertStringIncludes(t, "Our system can't tell if this came, please look: Proof of address");
   assertStringIncludes(t, 'No reminder goes out and nothing is removed until someone has looked.');
   assertStringIncludes(t, 'look for each thing above first');
   assert(!/Missing:|MISSING|We keep reminding|Removed on its own|undefined|null/.test(t), t);
   // The borrower hears nothing.
   assertEquals(borrowerText(one), null);
   const { svc, out, sent } = setup([one]);
   await runProofGuard(svc, {}, out);
   assertEquals(sent.map((s) => s.to), ['team -100']);
});

Deno.test('our system asked for one more paper by itself: never told as "they sent something"', () => {
   const one = item({ action: 'elsewhere', remove_at: null, ours: true, team_view: { missing: ['Where your pay arrives'], in: [], unsure: [] } });
   const t = teamText(one, 'Ana', []);
   assertStringIncludes(t, 'Our system asked Ana for one more paper by itself. Nothing new came in since.');
   assertStringIncludes(t, "Our system can't find: Where your pay arrives.\n");
   assertStringIncludes(t, 'nothing is removed until someone decides');
   assert(!/sent something|what they sent|One upload/.test(t), t);
   assertEquals(borrowerText(one), null);
});

Deno.test('something came in and our system has no view: what we asked for, to look for', () => {
   for (const team_view of [undefined, null, { missing: [], in: [], unsure: [] }]) {
      const t = teamText(item({ action: 'elsewhere', remove_at: null, team_view }), 'Ana', []);
      assertStringIncludes(t, 'We asked for: Proof of work · GCash or Maya history');
      assert(!/undefined|null|In, or waiting|can't/.test(t), t);
   }
});

Deno.test('sent but not reviewed: only the team is told', async () => {
   const { svc, out, sent } = setup([item({ action: 'review_due', remove_at: null })]);
   await runProofGuard(svc, {}, out);
   assertEquals(sent.map((s) => s.to), ['team -100']);
   assertStringIncludes(sent[0].text, 'Nobody has reviewed it yet');
});

Deno.test('reviewed OK: the team hears the request is back on the board', async () => {
   // The request, the link and what is still open next to it, as postBackOnBoard reads them.
   const say = async (link: Record<string, unknown>, loan: unknown, next: unknown) => {
      const { svc, out, sent } = setup([]);
      const from = svc.from;
      svc.from = (t: string) => {
         if (t !== 'proof_requests' && t !== 'loans') return from(t);
         const q: Record<string, unknown> = {};
         let filters = 0;
         for (const k of ['select', 'is', 'order', 'limit']) q[k] = () => q;
         q.eq = () => (filters++, q);
         q.maybeSingle = () => Promise.resolve({ data: t === 'loans' ? loan : filters > 1 ? next : { id: 'p1', user_id: 'u1', items: [], ...link } });
         return q;
      };
      await postBackOnBoard(svc, 'p1', out);
      return sent[0].text;
   };
   const free = await say({}, { on_hold_since: null }, null);
   assertStringIncludes(free, "Ana Test's info is OK");
   assertStringIncludes(free, 'back on the board');
   // Betting we accepted: the promise comes next, so it is not back yet.
   const sign = await say({}, { on_hold_since: '2026-12-23T00:00:00Z' }, { items: [{ id: 'bet_promise' }] });
   assertStringIncludes(sign, 'waits until they sign the promise');
   assert(!sign.includes('back on the board'));
   assertStringIncludes(await say({}, { on_hold_since: '2026-12-23T00:00:00Z' }, null), 'still waits');
   const signed = await say({ items: [{ id: 'bet_promise' }] }, { on_hold_since: null }, null);
   assertStringIncludes(signed, "Ana Test signed the promise that they don't gamble. Their loan request is back on the board.");
});

Deno.test('papers that wait for a person: the team is told at once, the borrower is not', async () => {
   const { svc, out, sent } = setup([]);
   const from = svc.from;
   const link = (over: Record<string, unknown>, cash: boolean) => {
      svc.from = (t: string) => {
         const row =
            t === 'proof_requests'
               ? { id: 'p1', user_id: 'u1', status: 'submitted', items: [{ id: 'papers_pay_lands', label: 'Where your pay arrives' }], ...over }
               : t === 'paid_in_cash_says'
                 ? cash
                    ? { said_at: '2026-12-15T00:00:00Z' }
                    : null
                 : undefined;
         return row === undefined ? from(t) : { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row }) }) }) };
      };
   };
   link({}, true);
   assertEquals((await postPapersWaiting(svc, 'p1', out)).ok, true);
   assertEquals(sent.map((s) => s.to), ['team -100']);
   assertStringIncludes(sent[0].text, "Ana Test's papers need a look");
   assertStringIncludes(sent[0].text, 'Papers: Where your pay arrives');
   assertStringIncludes(sent[0].text, 'paid in cash');
   link({}, false);
   await postPapersWaiting(svc, 'p1', out);
   assert(!sent[1].text.includes('cash'));
   // "paid in cash" only goes with the paper it is about
   link({ items: [{ id: 'papers_history', label: 'One month of GCash or bank history' }] }, true);
   await postPapersWaiting(svc, 'p1', out);
   assert(!sent[2].text.includes('cash'));
   // reviewed or opened again in the meantime: nothing to say
   link({ status: 'open' }, true);
   assertEquals((await postPapersWaiting(svc, 'p1', out)).ok, false);
   assertEquals(sent.length, 3);
   // asked for 3 times and still not here: said in its own line, next to the paper they did send
   link(
      {
         items: [
            { id: 'papers_payslips', label: 'Payslips for the whole month', waiting: true },
            { id: 'papers_history', label: 'One month of GCash or bank history', waiting: true, enough: true }
         ]
      },
      false
   );
   await postPapersWaiting(svc, 'p1', out);
   assertStringIncludes(sent[3].text, 'Papers: Payslips for the whole month\n');
   assertStringIncludes(
      sent[3].text,
      'Asked for 3 times and still not here: One month of GCash or bank history. The app does not ask again. "Looks good" lets the request go on without it.'
   );
   // only that paper: no empty "Papers:" line
   link({ items: [{ id: 'papers_history', label: 'One month of GCash or bank history', waiting: true, enough: true }] }, false);
   await postPapersWaiting(svc, 'p1', out);
   assert(!sent[4].text.includes('Papers:'));
   // a row the rule only keeps for later is nobody's work: not listed, and alone it is nothing to tell
   link(
      {
         items: [
            { id: 'papers_payslips', label: 'Payslips for the whole month', waiting: true },
            { id: 'papers_bill', label: 'The bill', waiting: true, later: 'night' }
         ]
      },
      false
   );
   await postPapersWaiting(svc, 'p1', out);
   assert(!sent[5].text.includes('The bill'));
   link({ items: [{ id: 'papers_bill', label: 'The bill', waiting: true, later: 'unread' }] }, false);
   assertEquals((await postPapersWaiting(svc, 'p1', out)).ok, false);
   assertEquals(sent.length, 6);
});
