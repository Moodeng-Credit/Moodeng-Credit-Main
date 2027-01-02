import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { NOT_LOOKED } from './notLooked.ts';
import { checkSummary, summaryOn, SUMMARY_SWITCH } from './plainSummary.ts';
import { foundLines, IN_SHORT_HEADING, limitWords, openLines, paperLine, type ProofPostInput, proofPostText, summaryFacts, whyItWaits } from './proofPost.ts';

// Everyone here is invented.
const BET_RULE = '⚠️ Betting in their proof of income: ₱640. Not over ₱1,000 that we can see, so nobody is turned down: you decide. Their next loan request will wait for you too.';
const base = (over: Partial<ProofPostInput> = {}): ProofPostInput => ({
   who: 'Ana Reyes',
   whoLine: '@ana · ID name: Ana Reyes Cruz · says they earn under ₱12k a month',
   loanLine: 'Asking $15 → repay $16.50',
   outcome: 'decide',
   betting: BET_RULE,
   paper: { doc_type: 'bank_statement', from: 'Harbor Bank', currency: 'PHP', period_start: '2026-12-17', period_end: '2026-12-31', months: 0.49, holder: null },
   money: { in: 45200.4, out: 45100, net: null, gross: null, pay: null },
   flags: [
      { code: 'no_regular_income', severity: 'orange', detail: 'No deposit that looks like regular pay (about the same amount, about a month apart, a real share of the money in).' },
      { code: 'garbled_not_checked', severity: 'orange', detail: 'Not looked at for printed words that came out wrong: photo-1.jpg. Our check gave no answer, nothing the borrower did. Please open it yourself.' },
      { code: 'gambling_small', severity: 'orange', detail: '🎰 Gambling in the history: 7 lines (Lucky Site 7). PHP 640 out. Bet: ₱640. Not over ₱1,000 that we can see, so nobody is turned down: you decide.' },
      { code: 'no_name', severity: 'info', detail: 'No name is printed on this document, so nothing was compared with their ID.' },
      { code: 'one_big_deposit', severity: 'info', detail: '61% of money in is one deposit — could be a loan or a top-up, not income.' },
      { code: 'spending_account_not_sent', severity: 'info', detail: 'We can’t see where their money goes: 16 transfers out with no name on them, ₱30,100 of the ₱45,100 that left. Get the history of the account it went to before deciding.' }
   ],
   notLooked: NOT_LOOKED,
   missing: ['the history of the account their money goes to', 'their pay arriving in a bank or GCash', '2+ months of history'],
   asked: [],
   onFile: '🏦 Harbor Bank (2026-12-01 to 2026-12-16): ₱45,067 in, ₱56,726 out\n📱 otherbank (2026-11-03 to 2026-12-27): read\n🔒 thirdbank: STILL LOCKED. They have not given a password that opens it.',
   loans: { repaid: 2, late: 0, open: 0, overdue: 0 },
   limit: limitWords({ outcome: 'decide', plan: 'Limit plan: starts at $15, up to $80, at most +$10 in 30 days', monthlyPhp: 86465, payProven: false }),
   ...over
});

Deno.test('the post says the outcome and the person first, and each thing once', () => {
   const text = proofPostText(base({ inShort: 'Money comes in and leaves again, and none of it looks like pay.' }));
   const lines = text.split('\n');
   assertEquals(lines[0], '👉 YOUR DECISION · Ana Reyes · betting was found');
   assertEquals(lines[3], '📄 Harbor Bank bank statement, Dec 17 to Dec 31 (about 2 weeks) · ₱45,200 came in, ₱45,100 went out · no name printed on it');
   // Betting: the rule's own line once, and where it was seen once, without "you decide" a second time.
   assertEquals(text.split('you decide').length - 1, 1);
   assert(text.includes('🟠 Gambling in the history: 7 lines (Lucky Site 7). PHP 640 out.'));
   // What the old post had and this one does not.
   for (const gone of ['score', 'Score', '✅ Readable', 'What the AI noticed', '/month', 'T1', 'Needs your review']) assert(!text.includes(gone), gone);
   // Our own look that got no answer is under its own heading, not under what was found.
   const [found, open] = [text.indexOf('⚠️ FOUND'), text.indexOf('👀 OPEN IT YOURSELF')];
   assert(found > 0 && open > found);
   assert(text.indexOf('photo-1.jpg') > open);
   assert(text.includes('❌ NOT PROVEN YET\n• The history of the account their money goes to\n• Their pay arriving in a bank or GCash\n• 2+ months of history\nTheir list in the app asks them for these.'));
   assert(text.includes('🤝 With us: 2 loans repaid, none late'));
   assert(text.includes('📁 Also on file: Harbor Bank Dec 1 to Dec 16 · otherbank Nov 3 to Dec 27\n🔒 thirdbank: STILL LOCKED.'));
   assert(text.includes('🪜 If you approve: limit starts at $15, up to $80, at most +$10 in 30 days (counted from about ₱86,465 a month, which is money coming in, not proven pay)'));
   assert(text.includes(`${IN_SHORT_HEADING}\nMoney comes in and leaves again`));
   assert(text.length < 1700, String(text.length));
});

Deno.test('without a summary the post is whole: the part is just not there', () => {
   const text = proofPostText(base());
   assert(!text.includes('In short'));
   assert(text.includes('⚠️ FOUND'));
});

Deno.test('a tick that says what no flag says is kept, the others are not', () => {
   const text = proofPostText(
      base({
         checks: [
            { key: 'readable', label: 'Readable', status: 'pass', notes: [] },
            { key: 'recent', label: 'Recent and 2+ months', status: 'skip', notes: ['Not shown yet: this covers about 2 weeks'] },
            { key: 'income', label: 'Regular income', status: 'warn', notes: ['No deposit that looks like regular pay (about the same amount, about a month apart, a real share of the money in).'] },
            { key: 'afford', label: 'Can afford the repayment', status: 'skip', notes: ['Not shown yet: Harbor Bank shows ₱45,100 of ₱45,200 going out again'] },
            { key: 'list_top', label: 'Newest days', status: 'skip', notes: ['The photos start in the middle of the list: there may be rows after 5 Dec.'] }
         ]
      })
   );
   assert(text.includes('⚪ Can afford the repayment: not shown yet: Harbor Bank shows ₱45,100 of ₱45,200 going out again'));
   assert(text.includes('⚪ Newest days: the photos start in the middle of the list: there may be rows after 5 Dec.'));
   assert(!text.includes('Readable') && !text.includes('Recent and 2+ months') && !text.includes('Regular income:'));
});

Deno.test('the advice after a fact and a cut-off sentence are left out of what was found', () => {
   const found = foundLines(base());
   assert(found.includes('• We can’t see where their money goes: 16 transfers out with no name on them, ₱30,100 of the ₱45,100 that left.'));
   assert(found.includes('• 61% of money in is one deposit: could be a loan or a top-up, not income.'));
   assert(!found.some((l) => l.includes('No name is printed')));
   const long = foundLines(
      base({
         betting: null,
         flags: [
            {
               code: 'web_pay',
               severity: 'orange',
               detail: 'May be betting: “Web Pay” payments with no name, again and again: 15 on 17 Dec (₱1,971), 5 on 16 Dec (₱1,085) and 7 more. Online betting sites are often paid this way. Please ask for their betting account history and look at it yourself first.'
            },
            { code: 'pdf_changed', severity: 'orange', detail: "PDF was changed after it was made (D:20261214001534-05'00' → D:20261214004916-05'00')." }
         ]
      })
   );
   assertEquals(long[0], '🟠 May be betting: “Web Pay” payments with no name, again and again: 15 on 17 Dec (₱1,971), 5 on 16 Dec (₱1,085) and 7 more. Online betting sites are often paid this way.');
   assertEquals(long[1], '🟠 PDF was changed after it was made.');
});

Deno.test('why it waits names the worst thing', () => {
   assertEquals(whyItWaits(base()), 'betting was found');
   assertEquals(whyItWaits(base({ betting: null, flags: [] })), 'their income is not proven yet');
   assertEquals(whyItWaits(base({ betting: null, flags: [], missing: [] })), 'every check passed');
   assertEquals(whyItWaits(base({ flags: [{ code: 'running_balance', severity: 'red', detail: 'x' }] })), 'betting and a serious problem were found');
   assertEquals(whyItWaits(base({ betting: null, missing: [], flags: [{ code: 'garbled_not_checked', severity: 'orange', detail: 'x' }] })), 'we could not check everything ourselves');
});

Deno.test('a betting check that failed is never "betting was found"', () => {
   const unchecked = { code: 'gambling_not_checked', severity: 'orange' as const, detail: 'The photos couldn’t be checked for gambling (our check failed, nothing the borrower did). Please look at them yourself.' };
   const post = base({ betting: null, flags: [unchecked] });
   assertEquals(whyItWaits(post), 'we could not check for betting');
   assertEquals(foundLines(post), []);
   assert(openLines(post)[0].includes('couldn’t be checked for gambling'));
   assert(!proofPostText(post).includes('betting was found'));
   // A real find next to it, or the rule's own lines: still said.
   assertEquals(whyItWaits(base({ betting: null, flags: [unchecked, { code: 'gambling', severity: 'red', detail: 'x' }] })), 'betting was found');
   assertEquals(whyItWaits(base({ flags: [unchecked] })), 'betting was found');
   assertEquals(whyItWaits(base({ betting: null, flags: [unchecked, { code: 'gambling_maybe', severity: 'orange', detail: 'x' }] })), 'there may be betting');
   assertEquals(whyItWaits(base({ betting: null, flags: [unchecked, { code: 'running_balance', severity: 'red', detail: 'x' }] })), 'a check found a serious problem');
});

Deno.test('the other outcomes', () => {
   const approved = proofPostText(base({ outcome: 'approved', betting: null, flags: [], outcomeWhy: 'Rule: the $20 step approves itself when every check passes.', missing: ['2+ months of history'], limit: null }));
   assert(approved.startsWith('✅ APPROVED BY ITSELF · Ana Reyes · nothing to do\nRule: the $20 step'));
   assert(approved.includes('⚪ NOT PROVEN, AND APPROVED BY THE RULE ANYWAY\n• 2+ months of history'));
   assert(!approved.includes('Their list in the app'));
   const no = proofPostText(base({ outcome: 'turned_down', betting: '🤖 Rejected automatically: gambling in their proof of income.\nWrong? /reopen @ana', missing: [] }));
   assert(no.startsWith('🚫 TURNED DOWN BY ITSELF · Ana Reyes · nothing to do'));
   assert(no.includes('Wrong? /reopen @ana'));
   assert(!no.includes('NOT PROVEN'));
   const back = proofPostText(base({ outcome: 'sent_back', betting: null, outcomeWhy: 'We asked them: the photo is cut off at the top.', missing: [], limit: null }));
   assert(back.startsWith('↩️ SENT BACK TO THEM · Ana Reyes\nWe asked them: the photo is cut off at the top.'));
   // Nothing acts on a late read or on a blocked person by itself: not put to the team as a decision, and no limit talk.
   const late = proofPostText(base({ onlyForTeam: 'ℹ️ They sent another paper after this one.' }));
   assert(late.startsWith('👀 FOR YOUR EYES · Ana Reyes · betting was found\nℹ️ They sent another paper after this one.'));
   assert(!late.includes('If you approve') && !late.includes('Their list in the app'));
   // A paper the AI would like: the words of paperAskWords.ts as they are, and then not "their list asks" a second time.
   const wanted = proofPostText(base({ wanted: '📄 A paper the AI would like. Not asked: what is missing is asked in one place, their list.\n• A payslip, please.' }));
   assert(wanted.includes('\n\n📄 A paper the AI would like. Not asked') && !wanted.includes('Their list in the app'));
});

Deno.test('a payslip says its pay and no "covers"', () => {
   assertEquals(
      paperLine({ paper: { doc_type: 'payslip', from: 'Bakery Corp', currency: 'PHP', period_start: '2026-12-06', period_end: '2026-12-20', months: 1, holder: 'Ana Reyes' }, money: { net: 17097, gross: 21000 } }),
      '📄 Bakery Corp payslip, Dec 6 to Dec 20 · ₱17,097 take-home, ₱21,000 before deductions'
   );
});

Deno.test('the facts for the summary carry no name of the person', () => {
   const facts = JSON.stringify(summaryFacts(base(), { work: 'Cashier', firstReaderNote: 'Steady work at a bakery. We must decline.' }));
   assert(!facts.includes('Ana') && !facts.includes('@ana'), facts);
   assert(facts.includes('says they earn under ₱12k a month'));
   assert(facts.includes('2 loans repaid, none late'));
});

Deno.test('a summary goes out only when it adds nothing and decides nothing', () => {
   const facts = summaryFacts(base());
   const ok = 'Money comes in and leaves again almost at once, and no deposit looks like pay. 16 transfers out have no name on them. There are 7 small bets, PHP 640 in all, and they repaid 2 loans with us.';
   assertEquals(checkSummary({ in_short: ok }, facts).text, ok);
   // An amount that is in none of the facts.
   assertEquals(checkSummary({ in_short: ok.replace('PHP 640', 'PHP 6,400') }, facts).text, null);
   // A rounded amount is the same amount.
   assert(checkSummary({ in_short: `${ok} ₱45,200 came in.` }, facts).text);
   // It says what to do.
   assert(checkSummary({ in_short: `${ok} We must decline.` }, facts).why?.startsWith('says what to do'));
   assert(checkSummary({ in_short: 'Betting of PHP 640 is a hard stop for a new loan here, as the rules say.' }, facts).why?.startsWith('says what to do'));
   // It leaves out the betting the facts have.
   assertEquals(checkSummary({ in_short: 'Money comes in and leaves again almost at once, and no deposit looks like pay.' }, facts).why, 'leaves out the betting');
   assertEquals(checkSummary({ in_short: 'x'.repeat(600) }, facts).why, 'too long');
   assertEquals(checkSummary({ nothing: 1 }, facts).text, null);
});

Deno.test('the summary is on unless the setting says off', () => {
   assert(summaryOn([]));
   assert(summaryOn(null));
   assert(!summaryOn([{ key: SUMMARY_SWITCH, value: ' OFF ' }]));
   assert(summaryOn([{ key: SUMMARY_SWITCH, value: 'on' }]));
});
