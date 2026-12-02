import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { aiInput, finalVerdict, riskChecks, type RiskVerdict, riskVerdictText, ruleVerdict, toRiskAi } from './riskVerdict.ts';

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
         monthly_php: 16216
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

Deno.test('income history: fake signs = STOP, story mismatch / declined = watch, nothing = watch', () => {
   assertEquals(
      byKey({ ...clean, income_documents: [{ verdict: 'needs_review', score: 30, flags: ['edited_image', 'name_mismatch'] }] }).income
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
      ask_on_call: []
   });
   assertEquals(toRiskAi(null).verdict, null);
   const f = {
      ...clean,
      shared_with: [
         {
            username: 'real-name-123',
            name: 'Juan Dela Cruz',
            user_id: '2b8f97d0-7b36-4ea6-99ac-140ca814e40c',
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
   assert(!text.includes('2b8f97d0'));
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
