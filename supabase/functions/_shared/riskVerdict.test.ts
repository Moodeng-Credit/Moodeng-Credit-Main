import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { loadDoubtLines } from './notAddingUpLoad.ts';
import { loadPayRouteLines } from './payRouteLine.ts';
import { aiFailedLine, aiInput, finalVerdict, readRisk, RISK_SYSTEM, riskChecks, runRiskVerdict, riskVerdictText, ruleVerdict, sameChecks, toRiskAi, type RiskVerdict, withPayLanding } from './riskVerdict.ts';

// Shapes copied from public.risk_check_input_for on 2026-12-02, names and ids made up.
const clean = {
   account: { loan_access: 'approved', account_status: 'active', didit_id: 'Approved', is_test: false },
   shared_with: [],
   devices: { devices: 1, hosting_ip_days: 0, device_shared_accounts: 0 },
   risk_score: { band: 'Low', score: 22 },
   pre_screening: { score: 86, repay_chance: 86, team_decision: 'good', flags: [] },
   income_documents: [
      {
         type: 'payslip',
         verdict: 'looks_good',
         score: 85,
         risk: 'green',
         flags: ['name_matched_after_id'],
         repay_chance: 83,
         monthly_php: 16450
      }
   ],
   call: { outcome: 'attended', moves: 0, no_shows: 0, sheet: { score: 4, notes: 'BPO agent, 2 years' } },
   loan_history: { funded: 2, repaid_on_time: 2, repaid_late: 0, open: 0, open_past_due: 0 },
   ai_review: { verdict: 'lend', repay_chance: 84, at: '2026-12-01', flags: [] }
};

const byKey = (f: Record<string, unknown>) => Object.fromEntries(riskChecks(f).map((c) => [c.key, c]));

Deno.test('a clean borrower: every check in order, GO', () => {
   const checks = riskChecks(clean);
   assertEquals(
      checks.map((c) => c.key),
      ['account', 'identity', 'shared', 'linked_bad', 'linked_new', 'mule', 'device', 'income', 'prescreen', 'call', 'loans', 'ai_review']
   );
   assertEquals(
      checks.filter((c) => c.status !== 'ok').map((c) => c.key),
      []
   );
   assertEquals(ruleVerdict(checks), 'go');
});

Deno.test('a history says money coming in, a payslip says pay: never one figure for both', () => {
   const history = { ...clean.income_documents[0], type: 'bank_statement', monthly_php: 24000 };
   assertStringIncludes(byKey(clean).income.lines[0], ', payslip shows ~₱16,450/month');
   const both = byKey({ ...clean, income_documents: [history, clean.income_documents[0]] }).income.lines[0];
   assertStringIncludes(both, ', payslip shows ~₱16,450/month, ~₱24,000/month coming in (can be more than pay)');
   const none = byKey({ ...clean, income_documents: [{ ...history, monthly_php: null }] }).income.lines[0];
   assert(!none.includes('/month'));
});

Deno.test('pay that landed is said once: never next to "not landed", and no status changes', () => {
   const landing = { status: 'landed', payslip_net: '8100', landed_on: '2026-11-30', landed_in: 'Sample Bank' };
   const papers = [{ ...clean.income_documents[0], flags: ['salary_not_landed', 'story_mismatch'] }];
   const ai_review = { ...clean.ai_review, flags: ['Income not seen landing in account statements.', 'Repaid very early.'] };
   const facts = { ...clean, income_documents: papers, ai_review };
   const was = byKey(facts);
   const now = byKey({ ...facts, pay_landing: landing });
   assertEquals([now.income.status, now.ai_review.status], [was.income.status, was.ai_review.status]);
   assertStringIncludes(was.income.lines.join('|'), 'salary not landed');
   assertEquals(now.income.lines.slice(1), [
      'doesn’t fit: story mismatch',
      'pay seen landing: the payslip’s ₱8,100, landed on 30 Nov in Sample Bank (one paper on its own did not show it). Who sent it is not checked.'
   ]);
   assert(!now.ai_review.lines.join('|').includes('not seen landing'));
   assertStringIncludes(now.ai_review.lines.join('|'), 'Repaid very early.');
   // Not found, or nothing to look in: every line stays as it was.
   assertEquals(byKey({ ...facts, pay_landing: { ...landing, status: 'not_landed' } }), was);
});

Deno.test('mule: same cash-out address as an approved borrower + shared wallet = STOP', () => {
   const c = byKey({
      ...clean,
      shared_with: [{ username: 'other-1', status: 'approved', loans: 2, owed: 0, via: ['same cash-out address'] }],
      fraud_alerts: [
         { type: 'shared_wallet', review: 'open' },
         { type: 'shared_wallet', review: 'open' },
         { type: 'high_mule_risk', review: 'open' }
      ]
   });
   assertEquals(c.shared.status, 'stop');
   assertStringIncludes(c.shared.lines[0], '@other-1 (approved, 2 loans) — same cash-out address');
   assertEquals(c.mule.status, 'stop');
   assertStringIncludes(c.mule.lines.join('|'), '(×2)');
});

Deno.test('weak links stay yellow: same phone fingerprint, home internet, mule score alone, ignored alerts', () => {
   const c = byKey({
      ...clean,
      shared_with: [{ username: 'x', status: 'approved', loans: 1, owed: 0, via: ['same phone/device'] }],
      linked_bad: [{ other: 'y', why: 'rejected', via: ['same home internet'] }],
      fraud_alerts: [
         { type: 'high_mule_risk', review: 'open' },
         { type: 'shared_wallet', review: 'ignored' }
      ]
   });
   assertEquals(c.shared.status, 'watch');
   assertEquals(c.linked_bad.status, 'watch');
   assertEquals(c.mule.status, 'watch');
   assertEquals(ruleVerdict(riskChecks({ ...clean, linked_bad: [{ other: 'y', why: 'rejected', via: ['same home internet'] }] })), 'go');
});

Deno.test('linked to a rejected account by Facebook = STOP; team /reopen is noted', () => {
   const c = byKey({
      ...clean,
      linked_bad: [{ other: 'z', why: 'rejected, ghosted', via: ['same Facebook'] }],
      linked_alert: { team_cleared: true }
   });
   assertEquals(c.linked_bad.status, 'stop');
   assertStringIncludes(c.linked_bad.lines.join('|'), 'team cleared');
});

Deno.test('STOP needs evidence: weak signs on a paper are 🟡 in plain words, hard ones stay 🔴', () => {
   const paper = (...flags: string[]) => riskChecks({ ...clean, income_documents: [{ ...clean.income_documents[0], flags }] });
   const income = (checks: ReturnType<typeof paper>) => checks.find((c) => c.key === 'income')!;
   for (const code of ['ai_image_size', 'edited_image', 'made_in_editor', 'edited_after_creation']) {
      const checks = paper(code);
      assertEquals([code, income(checks).status, ruleVerdict(checks)], [code, 'watch', 'go']);
      const said = income(checks).lines.join('|');
      assertStringIncludes(said, 'weak signs, not proof of a fake: a ');
      assert(!said.includes('fake / someone') && !said.includes(code.replace(/_/g, ' ')), said);
   }
   for (const code of ['ai_generator', 'same_file_other_account', 'same_rows_other_account', 'same_id_other_account', 'gcash_ref_repeated']) {
      const checks = paper(code);
      assertEquals([code, income(checks).status, ruleVerdict(checks)], [code, 'stop', 'stop']);
      assertStringIncludes(income(checks).lines.join('|'), `fake / someone else’s signs: ${code.replace(/_/g, ' ')}`);
   }
   // Both on one paper: still STOP, and only the hard one is called fake.
   const both = income(paper('ai_generator', 'ai_image_size'));
   assertEquals(both.status, 'stop');
   assert(both.lines.includes('fake / someone else’s signs: ai generator'));
   // An AI stamp alone may be a photo enhancer: careful by itself, never STOP, never GO, never called fake.
   const stamped = paper('ai_label');
   assertEquals([income(stamped).status, ruleVerdict(stamped)], ['watch', 'careful']);
   assertStringIncludes(income(stamped).lines.join('|'), 'Ask for the original');
   assert(!income(stamped).lines.join('|').includes('fake / someone'));
   assertEquals(ruleVerdict(paper('ai_label', 'ai_generator')), 'stop');
   // A date or address that can't be real: a person looks first, never STOP by itself.
   const madeUp = paper('made_up_paper');
   assertEquals([income(madeUp).status, ruleVerdict(madeUp)], ['watch', 'careful']);
   assertStringIncludes(income(madeUp).lines.join('|'), 'can’t be real');
   const passed = riskChecks({ ...clean, income_documents: [{ ...clean.income_documents[0], flags: ['ai_label'], team_decision: 'approved' }] });
   assertEquals(ruleVerdict(passed), 'go');
   assertStringIncludes(RISK_SYSTEM, 'ai_label');
   // The AI reads the codes themselves, so its rules say what they are worth.
   assertStringIncludes(RISK_SYSTEM, 'ai_image_size');
});

Deno.test('income history: fake signs = STOP, story mismatch / declined = watch, nothing = watch', () => {
   assertEquals(
      byKey({ ...clean, income_documents: [{ verdict: 'needs_review', score: 30, flags: ['ai_generator', 'name_mismatch'] }] }).income
         .status,
      'stop'
   );
   const story = byKey({
      ...clean,
      income_documents: [{ verdict: 'needs_review', score: 55, risk: 'orange', flags: ['story_mismatch'], team_decision: 'declined' }]
   }).income;
   assertEquals(story.status, 'watch');
   assertStringIncludes(story.lines.join('|'), '1 declined');
   assertEquals(byKey({ ...clean, income_documents: [] }).income.lines, ['no proof of income anywhere yet']);
   assertEquals(
      byKey({ ...clean, income_documents: [], pre_screening: { score: 80, income_proof: { type: 'payslip' } } }).income.status,
      'none'
   );
   const worry = byKey({ ...clean, proof_reads: [{ at: '2026-12-02', worry: ['big transfers out every week'] }] }).income;
   assertEquals(worry.status, 'watch');
});

// A statement from the loan-request statement step, the shape app_private.statement_facts returns (made up).
const gcashStatement = {
   at: '2026-12-06',
   context: 'loan_request',
   status: 'complete',
   source_app: 'gcash',
   route: 'file',
   unlock: 'standard',
   days_covered: 30,
   income_in_php: 18240,
   bet_days: 0,
   bet_total_php: 0,
   lender_out_php: 0,
   holder_said_mine: false,
   problems: ['no_screenshot']
};

Deno.test('a statement is proof of income: never "no proof of income anywhere yet"', () => {
   const c = byKey({ ...clean, income_documents: [], statements: [gcashStatement] }).income;
   assertEquals(c.status, 'ok');
   assertEquals(c.lines, ['GCash statement (Dec 6): ₱18,240 in over 30 days · betting ₱0 · other lenders ₱0']);
   // With income documents too: both are listed, the docs' own status stands.
   const both = byKey({ ...clean, statements: [gcashStatement] }).income;
   assertEquals(both.status, 'ok');
   assertEquals(both.lines.length, 2);
   assertStringIncludes(both.lines[1], 'GCash statement (Dec 6)');
});

Deno.test('a statement is a worry when: betting, other lenders, other name, partial, could not open, no money, not finished', () => {
   const status = (s: Record<string, unknown>) =>
      byKey({ ...clean, income_documents: [], statements: [{ ...gcashStatement, ...s }] }).income;
   const bet = status({ bet_total_php: 1200, bet_days: 3 });
   assertEquals(bet.status, 'watch');
   assertEquals(bet.lines[0], 'GCash statement (Dec 6): ₱18,240 in over 30 days · betting ₱1,200 on 3 days · other lenders ₱0');
   assertEquals(status({ lender_out_php: 500 }).status, 'watch');
   const other = status({ holder_match: false, holder_said_mine: true });
   assertEquals(other.status, 'watch');
   assertStringIncludes(other.lines[0], 'other name on it (they say it is theirs)');
   const partial = status({ status: 'partial', days_covered: 17, source_app: 'maya' });
   assertEquals(partial.status, 'watch');
   assertEquals(partial.lines[0], 'Maya statement (Dec 6): ₱18,240 in over 17 days · betting ₱0 · other lenders ₱0 · partial');
   assertEquals(status({ unlock: 'failed' }).status, 'watch');
   assertEquals(status({ income_in_php: 0 }).status, 'watch');
   const open = status({ status: 'open', source_app: null });
   assertEquals(open.status, 'watch');
   assertEquals(open.lines, ['Bank / e-wallet statement (Dec 6): not finished']);
   const failed = status({ status: 'no_statement', problems: ['read_failed'] });
   assertEquals(failed.status, 'watch');
   assertStringIncludes(failed.lines[0], 'could not check the files');
   // UX notes from the step (no_screenshot, picker_blocked) and a matched name never make it a worry.
   assertEquals(status({ problems: ['no_screenshot', 'picker_blocked'], holder_match: true }).status, 'ok');
});

Deno.test('statements: the newest finished one decides, an unfinished newer one is only listed', () => {
   const c = byKey({
      ...clean,
      income_documents: [],
      statements: [{ ...gcashStatement, status: 'open', at: '2026-12-07' }, gcashStatement, { ...gcashStatement, bet_total_php: 900 }]
   }).income;
   assertEquals(c.status, 'ok');
   assertEquals(c.lines.length, 2);
   assertStringIncludes(c.lines[0], 'not finished');
   // A worry in the statement adds to a doc check that was ok, never lowers a stop.
   assertEquals(byKey({ ...clean, statements: [{ ...gcashStatement, lender_out_php: 300 }] }).income.status, 'watch');
   // Photos nobody could check for gambling, or a listed name with no amount: never "betting ₱0" (2026-12-16).
   const open = byKey({ ...clean, statements: [{ ...gcashStatement, gambling_photos: 2, gambling_unchecked: 2 }] }).income;
   assertEquals([open.status, /betting ₱0/.test(open.lines.join(' ')), /2 of 2 photos couldn’t be checked for gambling/.test(open.lines.join(' '))], ['watch', false, true]);
   const named = byKey({ ...clean, statements: [{ ...gcashStatement, bet_names: ['ArionPlay'] }] }).income;
   assertEquals([named.status, /betting found: ArionPlay/.test(named.lines.join(' '))], ['watch', true]);
   assertEquals(
      byKey({ ...clean, income_documents: [{ verdict: 'needs_review', score: 30, flags: ['ai_generator'] }], statements: [gcashStatement] })
         .income.status,
      'stop'
   );
});

Deno.test('the AI sees the statements fact', () => {
   const f = { ...clean, statements: [gcashStatement] };
   const input = aiInput(riskChecks(f), f) as { facts: { statements?: unknown[] } };
   assertEquals(input.facts.statements?.length, 1);
});

Deno.test('pre-screen, call and loans', () => {
   assertEquals(byKey({ ...clean, pre_screening: { score: 70, team_decision: 'not_fit' } }).prescreen.status, 'stop');
   assertEquals(
      byKey({ ...clean, pre_screening: { score: 80, flags: ['🎥 intro: someone else is there or prompting'] } }).prescreen.status,
      'watch'
   );
   assertEquals(byKey({ ...clean, pre_screening: undefined }).prescreen.status, 'none');
   assertEquals(byKey({ ...clean, call: { sheet: { score: 1 } } }).call.status, 'stop');
   assertEquals(
      byKey({ ...clean, call: { no_shows: 1, moves: 0, sheet: { score: 2, red_flags: 'only one phone' } } }).call.status,
      'watch'
   );
   assertEquals(byKey({ ...clean, call: { moves: 0, no_shows: 0 } }).call.status, 'none');
   assertEquals(byKey({ ...clean, loan_history: { funded: 3, repaid_on_time: 1, open: 1, open_past_due: 1 } }).loans.status, 'stop');
   assertEquals(byKey({ ...clean, loan_history: { funded: 0 } }).loans.lines, ['first loan']);
});

Deno.test('account and ID', () => {
   assertEquals(byKey({ ...clean, account: { ...clean.account, loan_access: 'rejected', blocked_for_good: true } }).account.status, 'stop');
   assertEquals(byKey({ ...clean, account: { ...clean.account, didit_id: 'Declined' } }).identity.status, 'stop');
   assertEquals(byKey({ ...clean, account: { ...clean.account, didit_id: null } }).identity.status, 'none');
   assertEquals(
      byKey({ ...clean, id_matches: [{ kind: 'same_document', severity: 'red', other: 'q', other_status: 'rejected' }] }).identity.status,
      'stop'
   );
   assertEquals(byKey({ ...clean, id_matches: [{ kind: 'nearby_address', severity: 'orange', other: 'q' }] }).identity.status, 'watch');
   // One person with two IDs, stored three times: one yellow line.
   const twice = byKey({
      ...clean,
      id_matches: [1, 2, 3].map(() => ({ kind: 'multiple_ids', severity: 'red', other: 'q', other_status: 'approved' }))
   }).identity;
   assertEquals([twice.status, twice.lines.length], ['watch', 1]);
   // Photo-quality warnings are ignored; screen capture is not.
   assertEquals(byKey({ ...clean, didit_warnings: ['QR_NOT_DETECTED', 'UNPARSED_ADDRESS'] }).identity.status, 'ok');
   assertEquals(byKey({ ...clean, didit_warnings: ['SCREEN_CAPTURE_DETECTED'] }).identity.status, 'watch');
});

Deno.test('an empty second account on the same Facebook is yellow; one with history is red', () => {
   const empty = [{ username: 'e', status: 'none', loans: 0, owed: 0, via: ['same Facebook'] }];
   assertEquals(byKey({ ...clean, shared_with: empty }).shared.status, 'watch');
   assertEquals(byKey({ ...clean, shared_with: [{ ...empty[0], status: 'rejected' }] }).shared.status, 'stop');
});

Deno.test('payout convergence alone (exchange deposit addresses) is yellow', () => {
   assertEquals(byKey({ ...clean, fraud_alerts: [{ type: 'shared_payout_destination', review: 'open' }] }).mule.status, 'watch');
});

Deno.test('verdicts: two yellows = careful; the AI can raise to careful, never to stop, never lower', () => {
   const two = riskChecks({ ...clean, income_documents: [], devices: { hosting_ip_days: 2 } });
   assertEquals(ruleVerdict(two), 'careful');
   assertEquals(finalVerdict('careful', 'stop'), 'careful');
   assertEquals(finalVerdict('go', 'stop'), 'careful');
   assertEquals(finalVerdict('go', 'careful'), 'careful');
   assertEquals(finalVerdict('stop', 'go'), 'stop');
   assertEquals(finalVerdict('go', null), 'go');
});

Deno.test('AI output is cleaned; the AI never sees usernames, names or ids', () => {
   assertEquals(toRiskAi({ verdict: 'STOP', summary: ' x ', worries: ['a', 3, 'b', 'c', 'd'], ask_on_call: 'no' }), {
      verdict: 'stop',
      summary: 'x',
      worries: ['a', 'b', 'c'],
      ask_on_call: [],
      ask_borrower: []
   });
   assertEquals(toRiskAi(null).verdict, null);
   const f = {
      ...clean,
      shared_with: [
         {
            username: 'real-name-123',
            name: 'Juan Dela Cruz',
            user_id: '7cf73263-fdfd-4acb-8e96-21e7ebb7b969',
            status: 'approved',
            loans: 1,
            owed: 0,
            via: ['same WhatsApp number']
         }
      ]
   };
   const text = JSON.stringify(aiInput(riskChecks(f), f));
   assert(!text.includes('real-name-123'));
   assert(!text.includes('Juan'));
   assert(!text.includes('7cf73263'));
   assertStringIncludes(text, 'same WhatsApp number');
   // The borrower's own name inside older AI write-ups is replaced too.
   const named = {
      ...clean,
      pre_screening: { score: 80, summary: 'Ana-Marie is a CSR; ANA-MARIE says Santos family helps. Banana farm.' }
   };
   const out = JSON.stringify(aiInput(riskChecks(named), named, ['Ana-Marie Santos', 'Ana']));
   assert(!/ana-marie|santos/i.test(out));
   assertStringIncludes(out, 'the borrower is a CSR');
   assertStringIncludes(out, 'Banana farm');
});

Deno.test('team post: heading per stage, numbered checks, what to do', () => {
   const checks = riskChecks({
      ...clean,
      shared_with: [{ username: 'm', status: 'approved', loans: 1, owed: 16.5, via: ['same WhatsApp number'] }]
   });
   const v: RiskVerdict = {
      user_id: 'u',
      stage: 'pre_fund',
      verdict: 'stop',
      rule_verdict: 'stop',
      checks,
      ai: {
         verdict: 'stop',
         summary: 'Second account on a borrower’s WhatsApp.',
         worries: ['mule'],
         ask_on_call: ['Whose phone is this?']
      },
      at: ''
   };
   const text = riskVerdictText(v, '@borrower');
   assertStringIncludes(text, '🛡️ FINAL risk check before funding — @borrower\n🔴 STOP');
   assertStringIncludes(
      text,
      '3. 🔴 Same WhatsApp / Facebook / cash-out as another account\n    @m (approved, 1 loan · owes $16.50) — same WhatsApp number'
   );
   assertStringIncludes(text, '1. ✅ Account standing');
   assertStringIncludes(text, 'Do not fund until');
   assert(!text.includes('Ask on the call'));
   const call = riskVerdictText({ ...v, stage: 'pre_call', verdict: 'careful', rule_verdict: 'go' });
   assertStringIncludes(call, '🟡 CAREFUL (raised by the AI)');
   assertStringIncludes(call, 'Ask on the call:\n• Whose phone is this?');
});

// 2026-12-13: app_private.shared_payout_lines sends the whole sentence as the alert "type". Made-up names.
Deno.test('mule: a ready sentence from SQL prints as is (underscores in a username stay) and is yellow', () => {
   const line = "loan money ends at the same address as @ana_cruz: 0xaaaa…0001 = this borrower's own GCrypto cash-out address";
   const c = byKey({ ...clean, fraud_alerts: [{ type: line, at: '2026-12-13' }, { type: 'some_new_alert', review: 'open' }] });
   assertEquals(c.mule.status, 'watch');
   assertEquals(c.mule.lines[0], line);
   assertEquals(c.mule.lines[1], 'some new alert');
});

Deno.test('the pay look is read for this person, and a failed read changes nothing', async () => {
   const asked: string[] = [];
   const svc = (data: unknown, error: unknown) =>
      ({
         from: (t: string) => ({
            select: () => ({ eq: (_: string, id: string) => (asked.push(`${t} ${id}`), { maybeSingle: () => Promise.resolve({ data, error }) }) })
         })
         // deno-lint-ignore no-explicit-any
      }) as any;
   const row = { status: 'landed', payslip_net: 8100, landed_on: '2026-11-30', landed_in: 'Sample Bank' };
   const none = { ...row, status: 'not_landed' };
   assertEquals(await withPayLanding(svc(none, null), 'u1', { a: 1 }), { a: 1, pay_landing: none });
   for (const [d, e] of [[null, null], [null, { message: 'down' }]]) assertEquals(await withPayLanding(svc(d, e), 'u1', { a: 1 }), { a: 1 });
   assertEquals(asked, ['pay_landings u1', 'pay_landings u1', 'pay_landings u1']);
});

Deno.test('pay that came in under their own name: the pay line, the 🔎 line and the risk check say the same', async () => {
   // deno-lint-ignore no-explicit-any
   type Any = any;
   const OWN = 'It came in under their own name.';
   const NOT = 'Who sent it is not checked.';
   const day = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
   const world = (lines: string[], idName: string | null = 'Andres Demo Santos Reyes', decision: string | null = null) => {
      const at = '2026-12-16T01:00:00Z';
      const transactions = lines.map((description) => ({ date: day, amount: 8140, description, source_text: description, page: 1 }));
      return fakeSvc({
         users: [{ id: 'u1', pay_route: { where: 'bank', account: 'BPI', when: 'twice', days: [5, 20], amount: 22000, who: 'employer', from: 'Sample Trading' }, pay_route_at: at }],
         // Saved before the sender was looked at: its own words say nothing about a name.
         pay_route_checks: [{ user_id: 'u1', status: 'not_found', detail: 'BPI history covers payday: no pay like that in it.', payday: day, route_at: at }],
         pay_landings: [{ user_id: 'u1', status: 'landed', payslip_net: 8150, landed_on: day, landed_in: 'BPI' }],
         kyc_identities: idName ? [{ user_id: 'u1', session_status: 'Approved', full_name: idName, session_created_at: at }] : [],
         income_documents: [{ user_id: 'u1', doc_type: 'bank_statement', decision, created_at: at, files: [{ path: 'u1/a.png' }], extracted: { readable: true, currency: 'PHP', transactions } }]
      } as Any) as Any;
   };
   const all = async (svc: Any) => {
      const facts = await withPayLanding(svc, 'u1', { ...clean });
      const risk = byKey(facts).income;
      return { pay: (await loadPayRouteLines(svc, 'u1')).join(), doubts: (await loadDoubtLines(svc, 'u1')).join(), risk: risk.lines.join(' | '), status: risk.status, sent: JSON.stringify(aiInput(riskChecks(facts), facts)) };
   };
   // One letter off, as a bank prints it.
   const own = await all(world(['Andrs Demo Santos Reyes — Transfer']));
   assert(own.pay.endsWith(OWN), own.pay);
   assertStringIncludes(own.doubts, 'came in under their own name');
   assert(own.risk.endsWith(OWN), own.risk);
   assert(!`${own.pay}${own.risk}${own.sent}`.includes(NOT));
   // The words only: no status moves, and the printed name never goes to the AI.
   assertEquals(own.status, byKey({ ...clean }).income.status);
   assert(!/andrs|santos/i.test(own.sent), own.sent);
   // A brother, a hidden name, an employer, two senders of that amount, a payslip line, no ID name, a paper turned down.
   for (const w of [
      world(['Jo Santos Reyes — Transfer']),
      world(['AN***S R. — Transfer']),
      world(['Sample Trading Corp']),
      world(['Andres Demo Santos Reyes', 'Sample Trading Corp']),
      world(['PAYROLL Andres Demo Santos Reyes']),
      world([]),
      world(['Andres Demo Santos Reyes'], null),
      world(['Andres Demo Santos Reyes'], undefined, 'declined')
   ]) {
      const x = await all(w);
      assert(x.pay.endsWith(NOT), x.pay);
      assert(x.risk.endsWith(NOT), x.risk);
      assert(!x.doubts.includes('own name'), x.doubts);
   }
   // Their papers could not be read: said as not checked, and the check still runs.
   const down = world(['Andres Demo Santos Reyes']);
   const from = down.from.bind(down);
   down.from = (t: string) => {
      if (t === 'income_documents') throw new Error('down');
      return from(t);
   };
   assert(byKey(await withPayLanding(down, 'u1', { ...clean })).income.lines.join().endsWith(NOT));
});

Deno.test('a payslip in another name: its pay is not said, and alone it is at least CAREFUL', () => {
   const { monthly_php: _m, ...rest } = clean.income_documents[0];
   const other = { ...rest, flags: ['name_mismatch', 'old_document'], other_name: true };
   const checks = riskChecks({ ...clean, income_documents: [other] });
   const income = checks.find((c) => c.key === 'income')!;
   assertEquals([income.status, income.careful], ['watch', true]);
   assertEquals(income.lines[0], 'a payslip is in another person’s name: its pay is not counted. Ask whose it is');
   assert(!income.lines.join('|').includes('name mismatch'));
   assert(!income.lines.join('|').includes('/month'));
   assertEquals(checks.filter((c) => c.status === 'watch').length, 1);
   assertEquals(ruleVerdict(checks), 'careful');
   // Asked in the app: the line says where that stands. An answer does not turn it back to GO: a person reads it.
   const first = (...docs: unknown[]) => riskChecks({ ...clean, income_documents: docs } as typeof clean).find((c) => c.key === 'income')!;
   assertStringIncludes(first({ ...other, other_name_asked: 'asked' }).lines[0], 'The app asked them whose it is, no answer yet');
   const told = first({ ...other, other_name_asked: 'answered' });
   assertStringIncludes(told.lines[0], 'They told us whose it is');
   assertEquals(told.careful, true);
   assertStringIncludes(first({ ...other, other_name_asked: 'answered' }, { ...other, other_name_asked: 'asked' }).lines[0], 'no answer yet');
   // Their own payslip beside it still says its pay, and a red line still stops it.
   const both = riskChecks({ ...clean, income_documents: [other, clean.income_documents[0]] });
   assertStringIncludes(both.find((c) => c.key === 'income')!.lines[1], 'payslip shows ~₱16,450/month');
   assertEquals(ruleVerdict([...checks, { key: 'x', title: 'x', status: 'stop', lines: [] }]), 'stop');
   // The flag on its own (the team approved it, or the name turned out theirs) does not.
   assertEquals(
      ruleVerdict(riskChecks({ ...clean, income_documents: [{ ...clean.income_documents[0], flags: ['name_mismatch'] }] })),
      'go'
   );
});

Deno.test('saved reads say their day; an old worry says which paper', () => {
   const c = byKey({
      ...clean,
      pre_screening: { ...clean.pre_screening, graded: '2026-11-30' },
      income_documents: [
         { ...clean.income_documents[0], at: '2026-12-16', flags: [] },
         { ...clean.income_documents[0], at: '2026-11-30', flags: ['story_mismatch'] }
      ]
   });
   assertStringIncludes(c.income.lines[0], '2 sends: latest (Dec 16) payslip');
   assertEquals(c.income.lines[1], 'doesn’t fit: story mismatch (paper of Nov 30)');
   assertStringIncludes(c.prescreen.lines[0], 'read Nov 30: score 86');
   assertStringIncludes(c.ai_review.lines[0], '(read Dec 1)');
});

Deno.test('a careful AI read and an unread paper are 🟡, and do not change the answer', () => {
   const checks = riskChecks({ ...clean, ai_review: { ...clean.ai_review, verdict: 'careful' }, unread_papers: ['electric bill (sent Dec 19)'] });
   const c = Object.fromEntries(checks.map((x) => [x.key, x]));
   assertEquals([c.ai_review.status, c.income.status], ['watch', 'watch']);
   assertEquals(c.income.lines[0], 'not read by any AI yet: electric bill (sent Dec 19). Please open it by hand');
   assertEquals(ruleVerdict(checks), 'go');
   // A real worry about the income still counts with the unread paper next to it.
   const story = riskChecks({
      ...clean,
      pre_screening: { score: 49 },
      income_documents: [{ ...clean.income_documents[0], flags: ['story_mismatch'] }],
      unread_papers: ['bill (sent Dec 19)']
   });
   assertEquals(ruleVerdict(story), 'careful');
   // 'hold' counts as before.
   assertEquals(ruleVerdict(riskChecks({ ...clean, pre_screening: { score: 49 }, ai_review: { ...clean.ai_review, verdict: 'hold' } })), 'careful');
});

Deno.test('no new AI read: says why, and that the rest is saved', () => {
   assertStringIncludes(aiFailedLine('Gemini 402'), 'the Gemini account has no credit');
   assert(!aiFailedLine('Gemini 503').includes('credit'));
   assertStringIncludes(aiFailedLine('Gemini 503'), 'saved ones');
});

Deno.test('let through without papers: nothing is missing, and nothing else is hidden by it', () => {
   const none = { ...clean, income_documents: [] };
   assertEquals(byKey({ ...none, papers_pass: true }).income, { key: 'income', title: 'Proof of income (AI history)', status: 'none', lines: ['no papers needed for this loan'] });
   assertEquals(byKey({ ...none, papers_pass: false }).income.status, 'watch');
   const fake = [{ ...clean.income_documents[0], flags: ['ai_generator'] }];
   assertEquals(byKey({ ...clean, income_documents: fake, papers_pass: true }).income.status, 'stop');
});

Deno.test('what our code found on a proof link is said word for word, and alone does not change the answer', () => {
   const found = 'Payslip 1 Dec to 15 Dec: net ₱9,000.00, but the sum can’t be checked';
   const checks = riskChecks({ ...clean, proof_warnings: [found] });
   const income = checks.find((c) => c.key === 'income')!;
   assertEquals([income.status, income.uncounted, income.lines.at(-1)], ['watch', true, `our check: ${found}`]);
   assertEquals(ruleVerdict(checks), 'go');
   const landed = { ...clean, proof_warnings: ['The pay is not seen landing'], pay_landing: { status: 'landed', payslip_net: '8100', landed_on: '2026-11-30', landed_in: 'Sample Bank' } };
   assert(!byKey(landed).income.lines.some((l) => l.startsWith('our check')));
});

Deno.test('the same checks are the same answer: only the AI read may differ', () => {
   const again = riskChecks({ ...clean, ai_review: { ...clean.ai_review, verdict: 'careful', flags: ['Other words'] } });
   assert(sameChecks(riskChecks(clean), JSON.parse(JSON.stringify(again))));
   assert(!sameChecks(riskChecks(clean), riskChecks({ ...clean, income_documents: [] })));
   assert(!sameChecks(riskChecks(clean), null));
});

Deno.test('betting in a paper is our own count: said once, and it counts like betting in a statement', () => {
   const income = byKey({ ...clean, betting: { php: 977, open: 0 } }).income;
   assertEquals([income.status, income.uncounted, income.lines.at(-1)], ['watch', undefined, 'our check: Betting ₱977 in the papers they sent']);
   assertEquals(byKey({ ...clean, betting: { php: null, open: 2 } }).income.lines.at(-1), 'our check: Betting (amount not read) in the papers they sent');
   const said = byKey({ ...clean, betting: { php: 977, open: 0 }, proof_warnings: ['🎰 Gambling in the history: Sample Bets ×3'] }).income.lines;
   assertEquals(said.filter((l) => /bet|gambl/i.test(l)).length, 1);
   for (const none of [undefined, null, { php: null, open: 0 }]) assertEquals(byKey({ ...clean, betting: none }).income, byKey(clean).income);
});

Deno.test('a pay we found is not also said to be missing; another pay that is missing still is', () => {
   const line = (sum: string) => `The ₱${sum} pay (payday 30 Nov) is not in their GCash history, which covers that week.`;
   const pay_landing = { status: 'landed', payslip_net: '7000.5', landed_on: '2026-11-27', landed_in: null };
   const said = (landing: unknown) =>
      byKey({ ...clean, pay_landing: landing, proof_warnings: [line('7,000.50'), line('20,000.00')] }).income.lines.filter((l) => l.startsWith('our check'));
   assertEquals(said(pay_landing), [`our check: ${line('20,000.00')}`]);
   assertEquals(said(null).length, 2);
});

Deno.test('the Fund window’s quick read: every source is asked at the same time, no AI, nothing saved', async () => {
   const saved: unknown[] = [];
   let open = 0;
   let most = 0;
   const answer = async (data: unknown) => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return { data, error: null };
   };
   const rows = (data: unknown) => {
      // deno-lint-ignore no-explicit-any
      const q: any = { then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => answer(data).then(ok, no) };
      for (const k of ['select', 'eq', 'in', 'not', 'or', 'gte', 'order', 'limit', 'maybeSingle']) q[k] = () => q;
      q.insert = (row: unknown) => {
         saved.push(row);
         return Promise.resolve({ error: null });
      };
      return q;
   };
   const svc = {
      rpc: (name: string) => {
         if (name === 'gemini_api_key') throw new Error('the AI was asked');
         return answer(name === 'risk_check_input_for' ? clean : name === 'betting_size' ? { php: 5000, open: 0 } : null);
      },
      from: (table: string) =>
         rows(
            table === 'proof_requests'
               ? [{ submitted_at: '2026-12-01T00:00:00Z', ai_read: { checks: [{ tone: 'warn', text: 'the sum is off' }] } }]
               : table === 'telegram_bot_settings' || table === 'evidence_card_attempts' || table === 'income_documents'
                 ? []
                 : null
         )
   };
   const read = await readRisk(svc, 'u1');
   assert(most >= 5, `asked ${most} at a time`);
   const said = JSON.stringify(read?.checks);
   assert(said.includes('the sum is off') && said.includes('5,000'), said);
   const quick = await runRiskVerdict(svc, 'u1', { stage: 'pre_fund', loanId: 'l1', read, quick: true });
   assertEquals(quick?.pending, true);
   assertEquals(quick?.ai, null);
   assertEquals(quick?.verdict, quick?.rule_verdict);
   assertEquals(saved.length, 0);
   // The call without quick saves it, with or without the AI's words.
   const full = await runRiskVerdict(svc, 'u1', { stage: 'pre_fund', loanId: 'l1', read });
   assertEquals(full?.pending, undefined);
   assertEquals(saved.length, 1);
});
