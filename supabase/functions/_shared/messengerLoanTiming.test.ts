import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { guessIntent, howToRepayReply, isEarly, limitReply, mentionsLoanTiming, timingReply } from './messengerLoanTiming.ts';

const NOW = Date.parse('2026-11-20T05:00:00Z');
const loan = (dueInDays: number) => ({
   funded_at: '2026-11-18T05:00:00Z',
   due_date: new Date(NOW + dueInDays * 86_400_000).toISOString(),
   due_timezone: 'Asia/Manila',
   owed: 17.5
});
// Funded after both switches (2nd-half rule 11-27, low-income ladder 11-28).
const NEW_NOW = Date.parse('2026-12-04T05:00:00Z');
const newLoan = (low = false) => ({
   funded_at: '2026-12-01T05:00:00Z',
   due_date: '2026-12-31T00:00:00Z',
   due_timezone: 'Asia/Manila',
   owed: 16.5,
   rule: low ? ('old_spin' as const) : ('step' as const)
});
// Funded after the five-group switch (2026-12-08): a monthly-budget loan. 2nd half starts Dec 25 (Manila).
const budgetLoan = () => ({
   funded_at: '2026-12-10T02:00:00Z',
   due_date: '2027-01-09T00:00:00Z',
   due_timezone: 'Asia/Manila',
   owed: 16.5,
   rule: 'budget' as const
});

Deno.test('word check: timing questions in English and Tagalog', () => {
   assert(mentionsLoanTiming('kailan ko babayaran?'));
   assert(mentionsLoanTiming('can I pay back in 1 week'));
   assert(!mentionsLoanTiming('hello po'));
});

Deno.test('guessIntent: extensions and cannot-pay stay with a person', () => {
   assertEquals(guessIntent('can I get an extension, cannot pay this week'), 'other');
   assertEquals(guessIntent('pwede ba magbayad ngayon'), 'early');
   assertEquals(guessIntent('can I borrow again tomorrow'), 'again');
   assertEquals(guessIntent('kailan due date ko'), 'term');
});

Deno.test('early follows the server rule: old loans 48h, new loans 2nd half, low income pays anytime', () => {
   // Funded Nov 18 (before the switch): 48 hours have passed, so paying now is NOT early.
   assert(!isEarly(loan(20), NOW));
   assert(!isEarly(null, NOW));
   // Funded Dec 1: day 3 is early on the 2nd-half rule. The first spin ladder paid any time until the early rule
   // for all (paid from 2026-12-01 12:00 Bangkok, migration 20261202080000): its spin now counts from day 7.
   assert(isEarly(newLoan(), NEW_NOW));
   assert(isEarly(newLoan(true), NEW_NOW));
   assert(isEarly(newLoan(true), Date.parse('2026-12-01T06:00:00Z')));
   assert(!isEarly(newLoan(true), Date.parse('2026-12-08T05:00:00Z')));
   const day8 = Date.parse('2026-12-09T05:00:00Z');
   assert(isEarly(newLoan(), day8));
   assert(!isEarly(newLoan(true), day8));
});

Deno.test('replies: set term, 2nd-half window, repay button only when in the window', () => {
   const term = timingReply('term', loan(20), 'en', NOW);
   assert(term.includes('yours is 2 days') || term.includes('set term'));
   assert(term.includes('2nd half of your loan'));
   // Funded Nov 18, due Dec 10 (Manila): the 2nd half starts Nov 29.
   assert(term.includes('Nov 29 to Dec 10'), term);
   assert(timingReply('early', newLoan(), 'en', NEW_NOW).includes("doesn't help your limit"));
   // First spin ladder, paid from the early rule for all: paying back from day 7 earns a spin. No unlock
   // date worked out here (spins are spaced 3 days apart; the app shows the real one) and no amounts.
   const low = timingReply('term', newLoan(true), 'en', Date.parse('2026-12-02T05:00:00Z'));
   // (day 7 is 13:00 Manila on Dec 8: a date alone says the day after)
   assert(low.includes('Paying back from Dec 9 earns a spin') && !low.includes('pay any time') && !low.includes('2nd half'), low);
   assert(!/unlocks|Dec 4|\+\$|\$\d/.test(low), low);
   assert(!timingReply('early', newLoan(true), 'en', Date.parse('2026-12-02T05:00:00Z')).includes('good time to pay'));
   assert(timingReply('early', newLoan(true), 'en', Date.parse('2026-12-08T05:00:00Z')).includes('good time to pay'));
   assert(timingReply('early', loan(1), 'en', NOW).includes('good time to pay'));
   assert(timingReply('again', null, 'fil', NOW).includes('2 loan sa isang buwan'));
});

Deno.test('the tier rule (loan funded after the switch): the 2nd half, like the step rule; never "pay any time", no amounts', () => {
   const now = Date.parse('2026-12-12T05:00:00Z');
   // Before the 2nd half paying does not grow the limit for sure: the bot says so, also after day 7.
   assert(isEarly(budgetLoan(), now));
   assert(isEarly(budgetLoan(), Date.parse('2026-12-20T03:00:00Z')));
   assert(!isEarly(budgetLoan(), Date.parse('2026-12-26T03:00:00Z')));
   for (const locale of ['en', 'fil'] as const) {
      for (const intent of ['term', 'again'] as const) {
         const reply = timingReply(intent, budgetLoan(), locale, now);
         // The due date and the first day of the 2nd half (Dec 25 in Manila).
         assert(reply.includes('Jan 9') || reply.includes('Ene 9'), reply);
         assert(reply.includes('Dec 25') || reply.includes('Dis 25'), reply);
         assert(reply.includes('2nd half'), reply);
         assert(!reply.includes('pay any time') && !reply.includes('anumang oras'), reply);
         // Their own rule only: no spin amounts, no dollar figures of any tier, no tier names.
         assert(!/\$\s?\d|\+\d|spin for|tier|STARTER|CORE|GROWTH|PRIME/i.test(reply), reply);
      }
   }
   // No loan out: still the 2nd-half rule, and no dates.
   const none = timingReply('again', { funded_at: null, due_date: null, due_timezone: null, owed: 0, rule: 'budget' }, 'en', now);
   assert(none.includes('2nd half of your loan, by your due date') && !none.includes('pay any time'), none);
   const stepNone = timingReply('again', null, 'en', now);
   assert(stepNone.includes('2nd half of your loan, by your due date'), stepNone);
});

Deno.test('loanRuleFor: the rule comes from the group and the funding date; unreadable = no answer', async () => {
   const { loanRuleFor } = await import('./messengerLoanTiming.ts');
   const svc = (data: unknown, error: unknown = null) => ({ rpc: () => Promise.resolve({ data, error }) });
   const after = '2026-12-10T00:00:00Z';
   const before = '2026-12-01T00:00:00Z';
   assertEquals(await loanRuleFor(svc({ ceiling: 35, group: 'g2', old_rule: 'spin' }), 'u', after), 'budget');
   assertEquals(await loanRuleFor(svc({ ceiling: 35, group: 'g2', old_rule: 'spin' }), 'u', before), 'old_spin');
   assertEquals(await loanRuleFor(svc({ ceiling: 25, group: 'g1', old_rule: 'step' }), 'u', before), 'step');
   // Tiers 2 to 5 are all on the tier rule after the switch; tier 1 (no growth) reads as the plain step rule.
   assertEquals(await loanRuleFor(svc({ ceiling: 60, group: 'g4', old_rule: 'step' }), 'u', after), 'budget');
   assertEquals(await loanRuleFor(svc({ ceiling: 35, group: 'g4', old_rule: 'step' }), 'u', after), 'budget');
   assertEquals(await loanRuleFor(svc({ ceiling: 15, group: 'g1', old_rule: 'step' }), 'u', after), 'step');
   assertEquals(await loanRuleFor(svc({ ceiling: 60, group: 'g2', old_rule: 'step' }), 'u', after), 'budget');
   // Legacy joiner (group null): the +$10 path.
   assertEquals(await loanRuleFor(svc({ ceiling: 35, group: null }), 'u', after), 'step');
   // No loan out: the rule a loan taken "now" would get.
   assertEquals(await loanRuleFor(svc({ ceiling: 35, group: 'g2', old_rule: 'spin' }), 'u', null, Date.parse(after)), 'budget');
   // Unreadable: an error, nothing, no ceiling, or the function from before the ladder migration (no group key).
   assertEquals(await loanRuleFor(svc(null, { message: 'down' }), 'u', after), null);
   assertEquals(await loanRuleFor(svc(null), 'u', after), null);
   assertEquals(await loanRuleFor(svc({ ceiling: 0, group: 'g2' }), 'u', after), null);
   assertEquals(await loanRuleFor(svc({ ceiling: 35, source: 'sign_up' }), 'u', after), null);
});

Deno.test('how to repay: "repayment" passes the word check, "how long" stays a term question', () => {
   assert(mentionsLoanTiming('What are the steps to do to make repayment'));
   assert(mentionsLoanTiming('paano magbayad'));
   assertEquals(guessIntent('What are the steps to do to make repayment'), 'how');
   assertEquals(guessIntent('paano magbayad?'), 'how');
   assertEquals(guessIntent('how can I pay now'), 'how');
   assertEquals(guessIntent('how long before I pay'), 'term');
   assertEquals(guessIntent('how do I pay, I cannot pay this week'), 'other');
});

Deno.test('how to repay reply: amount + due, steps, best-time window only when early, no address', () => {
   const early = howToRepayReply(newLoan(), 'en', NEW_NOW);
   assert(early.includes('You owe $16.50, due Dec 31.'), early);
   assert(early.includes('2nd half of your loan'), early);
   assert(early.includes('Tap Repay below') && early.includes('PDAX'), early);
   assert(!/address/i.test(early), early);
   const inWindow = howToRepayReply(newLoan(), 'en', Date.parse('2026-12-20T05:00:00Z'));
   assert(inWindow.includes('You owe $16.50') && !inWindow.includes('2nd half'), inWindow);
   const noFacts = howToRepayReply(newLoan(), 'fil', NEW_NOW, true);
   assert(!noFacts.includes('$') && !noFacts.includes('Dec') && noFacts.includes('I-tap ang Repay'), noFacts);
});

Deno.test('limit questions: worth asking the AI, answered with their rule and where to send proof', () => {
   assert(mentionsLoanTiming('How can i increase?'));
   assert(mentionsLoanTiming('pwede bang taasan ang limit ko'));
   const step = limitReply('step', 'en');
   assert(step.includes('2nd half'));
   assert(step.includes('proof of income here in this chat'));
   assert(!/\$\d/.test(step)); // never amounts
   assert(!limitReply('old_spin', 'en').includes('2nd half'));
   assert(limitReply('step', 'fil').includes('proof of income'));
});
