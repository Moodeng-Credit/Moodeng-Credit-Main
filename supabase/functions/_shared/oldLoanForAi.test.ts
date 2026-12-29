// deno test --no-check -A supabase/functions/_shared/oldLoanForAi.test.ts
// What the papers AI is told about a loan our team closed (2026-12-25). Everyone and every amount here is made up. The whole
// read, from the saved note to what the AI is sent, is in incomeDocPhotos.test.ts.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { aboutOldLoan, CLOSED_STATUS, CLOSED_UNREAD_STATUS, closedLoanForAi, earlierOpinions, OLD_LOAN_RULE, OLD_LOAN_STATUS, withoutOldLoanReason } from './oldLoanForAi.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_BOT_TOKEN: 'made-up' })) Deno.env.set(k, v);
const { borrowerContext, opinionSystem } = await import('./incomeDocs.ts');

// deno-lint-ignore no-explicit-any
type Any = any;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const loan = (id: string, over: Any = {}) => ({
   id, loan_amount: 12, total_repayment_amount: 13.2, reason: 'test', loan_status: 'Lent', repayment_status: 'Unpaid', created_at: daysAgo(61), funded_at: daysAgo(60),
   due_date: daysAgo(30), repaid_at: null, repaid_amount: 0, offplatform_settled_at: null, ...over
});
const CLOSED = { repayment_status: 'Paid', offplatform_settled_at: daysAgo(2), refunded_at: daysAgo(2) };
type Part = { amount: number; loans: { repayment_status: string; refunded_at: null } };
const part = (repayment_status: string): Part => ({ amount: 1, loans: { repayment_status, refunded_at: null } });

/** The person's loans and their old loan program ('unread' = the table does not answer). */
const context = (loans: Any[], plan: { old_loan_id: string; owed: number; status?: string; parts?: Part[] } | null | 'unread' = null) => {
   const answer = (table: string, eq: Record<string, unknown>) => {
      if (table === 'loans') return { data: loans, error: null };
      if (table === 'old_loan_plan_loans') return { data: plan && plan !== 'unread' ? (plan.parts ?? []) : [], error: null };
      if (table !== 'old_loan_plans') return { data: null, error: null };
      if (plan === 'unread') return { data: null, error: { message: 'offline' } };
      return { data: plan && (plan.status ?? 'active') === eq.status ? [{ id: 'plan1', old_loan_id: plan.old_loan_id, owed: plan.owed }] : [], error: null };
   };
   const from = (table: string) => {
      const eq: Record<string, unknown> = {};
      const q: Any = {};
      for (const m of ['select', 'not', 'order', 'limit']) q[m] = () => q;
      q.eq = (k: string, v: unknown) => ((eq[k] = v), q);
      q.maybeSingle = () => Promise.resolve({ data: null, error: null });
      q.then = (ok: Any, bad: Any) => Promise.resolve(answer(table, eq)).then(ok, bad);
      return q;
   };
   return borrowerContext({ from } as Any, 'u1');
};

Deno.test('closed under an active program: the AI is told we closed it on purpose, and it is no default and not late', async () => {
   const c = await context([loan('old', CLOSED)], { old_loan_id: 'old', owed: 13.2, parts: [part('Paid'), part('Unpaid')] });
   const [l] = c.loans_with_us;
   assertEquals(l.status, OLD_LOAN_STATUS);
   assertEquals([l.due, l.days_late, c.repaid_count, c.late_count], [null, 0, 0, 0]);
   const said = l.about_this_loan ?? '';
   for (const words of ['closed this loan on purpose', 'offered them a new one', 'still paying it back, a little with each new loan', 'not a default', 'not late', 'never a reason to decline', 'nothing to ask about']) assert(said.includes(words), words);
   assert(!JSON.stringify(c).includes('no repayment seen'));
});

Deno.test('all of it paid back with the new loans: said so, not "still paying"', async () => {
   const c = await context([loan('old', CLOSED)], { old_loan_id: 'old', owed: 2, parts: [part('Paid'), part('Paid')] });
   assertEquals(c.loans_with_us[0].status, OLD_LOAN_STATUS);
   assertEquals(c.loans_with_us[0].about_this_loan, aboutOldLoan(false));
   assert(/paid it all back/.test(aboutOldLoan(false)) && !/still paying/.test(aboutOldLoan(false)));
   // What is left could not be added up: the program is active, so it is still being paid.
   assertEquals(aboutOldLoan(null), aboutOldLoan(true));
});

Deno.test('closed for another reason (no program, a cancelled one, or a program for another loan): what it said before', async () => {
   for (const plan of [null, { old_loan_id: 'old', owed: 13.2, status: 'cancelled' }, { old_loan_id: 'old', owed: 13.2, status: 'offered' }, { old_loan_id: 'other', owed: 13.2 }]) {
      const l = (await context([loan('old', CLOSED)], plan)).loans_with_us[0];
      assertEquals([l.status, 'about_this_loan' in l, l.days_late], ['closed by us, no repayment seen', false, 0], JSON.stringify(plan));
      assert(l.due);
   }
   assertEquals(CLOSED_STATUS, 'closed by us, no repayment seen');
});

Deno.test('the program could not be read: neither repaid nor held against them', async () => {
   const c = await context([loan('old', CLOSED), loan('new', { due_date: daysAgo(-5) })], 'unread');
   assertEquals(c.loans_with_us.map((l) => l.status), [CLOSED_UNREAD_STATUS, 'open']);
   assert(/do not hold it against them/.test(c.loans_with_us[0].about_this_loan ?? ''));
   assertEquals(c.repaid_count, 0);
});

Deno.test('a repaid loan and a late one read as before, also next to an old loan we closed', async () => {
   const repaid = loan('a', { repayment_status: 'Paid', repaid_at: daysAgo(35), repaid_amount: 13.2 });
   const repaidLate = loan('b', { repayment_status: 'Paid', repaid_at: daysAgo(26), repaid_amount: 13.2 });
   const late = loan('c');
   for (const plan of [null, { old_loan_id: 'old', owed: 13.2 }]) {
      const c = await context([repaid, repaidLate, late, loan('old', CLOSED)], plan);
      assertEquals(
         c.loans_with_us.slice(0, 3).map((l) => [l.status, l.days_late, 'about_this_loan' in l]),
         [['repaid', 0, false], ['repaid', 4, false], ['open', 30, false]]
      );
      assert(c.loans_with_us.slice(0, 3).every((l) => l.due));
      assertEquals([c.repaid_count, c.late_count], [2, 2]);
   }
});

Deno.test('the instructions: the same words as the status, and the other closed loans keep their own line', () => {
   for (const definitions of [false, true]) {
      const system = opinionSystem(definitions);
      assert(system.includes(OLD_LOAN_RULE) && system.includes(`"${OLD_LOAN_STATUS}"`));
      assert(system.includes(`A past loan "${CLOSED_STATUS}" is not a loan they repaid: never count it as repaid.`));
   }
   // George: "closed", never "refunded".
   for (const words of [OLD_LOAN_RULE, aboutOldLoan(true), aboutOldLoan(false), ...(['unread', null] as const).map((p) => JSON.stringify(closedLoanForAi('x', p)))]) assert(!/refund/i.test(words));
});

// ── The notes saved before this ──────────────────────────────────────────────────────────────────────────────
const WRONG =
   'DECLINE (decline, decline, decline, with their answers): A previous $12 loan was closed by us with no repayment seen, which counts as an unpaid default. The payslip has no name printed on it. We cannot approve a new loan while the prior balance was never repaid. Ask: Why was your previous $12 loan closed without repayment? Can you send a full month?';

Deno.test('an earlier note that held the closed loan against them: that reason, the verdict and the questions go, the rest stays', () => {
   const said = withoutOldLoanReason(WRONG) ?? '';
   assert(said.endsWith(' The payslip has no name printed on it.'), said);
   assert(!/DECLINE|\bdecline|default|unpaid|repay|cannot|Ask:|Why was/i.test(said), said);
});

Deno.test('the ways the AI wrote it: none is handed on', () => {
   for (const s of [
      'Their most recent loan of $12 was closed by us with no repayment seen.',
      'The prior loan with us was closed without any repayment seen.',
      'The outstanding default is a serious risk.',
      'A defaulted loan cannot be overlooked.',
      'We cannot lend to a borrower with an unresolved default.',
      'We cannot offer a new loan with an unpaid prior balance and no pay seen landing.',
      'We cannot issue another loan given the uncollected prior balance.',
      'A new loan cannot be granted while a previous loan remains unpaid.',
      'The borrower confirms the previous loan was not repaid, saying someone else took the money.',
      'Their loan with us is 12 days late.',
      'Their old loan is overdue.'
   ])
      assertEquals(withoutOldLoanReason(`DECLINE (decline, decline, maybe): ${s} Ask: What happened?`), null, s);
   // Only the question spoke of it: the verdict goes with it.
   const said = withoutOldLoanReason('MAYBE (maybe, maybe, decline): Pay comes in twice a month. Ask: Can you send proof of payment for your old loan?');
   assert(said?.endsWith(' Pay comes in twice a month.') && !/MAYBE|proof of payment/.test(said), said ?? 'null');
});

Deno.test('a real reason in the same note is kept: betting lines, an edited paper, a payslip loan they did not name', () => {
   for (const s of [
      'A gambling check found 12 betting lines totaling PHP 9,000 out, which is a hard stop for any new loan.',
      'The payslip image carries signs of editing.',
      'They said they have no loans, yet the payslip shows PHP 1,234 deducted for loan repayments.'
   ])
      assert(withoutOldLoanReason(`DECLINE (decline, decline, decline): ${s} In addition, the previous loan was closed by us with no repayment seen.`)?.endsWith(` ${s}`), s);
});

Deno.test('a note that never spoke of it is handed on word for word', () => {
   for (const note of [
      'LEND (lend, lend, lend): Pay lands twice a month and easily covers the repayment. No prior loans or late payments. Ask: Can you send the second payslip?',
      'LEAN LEND (lend, lend, maybe): The loan they have is being repaid on time; the closing balance is low.'
   ])
      assertEquals(withoutOldLoanReason(note), note);
});

Deno.test('earlier opinions: cleaned only for someone with such a loan, everyone else exactly as before', async () => {
   const notes = [{ created_at: '2026-12-24T05:00:00Z', ai_note: WRONG }, { created_at: '2026-12-23T05:00:00Z', ai_note: 'DECLINE (decline): A defaulted loan cannot be overlooked.' }];
   const asBefore = [{ on: '2026-12-24', said: notes[0].ai_note }, { on: '2026-12-23', said: notes[1].ai_note }];
   assertEquals(earlierOpinions(await context([loan('late')]), notes), asBefore);
   assertEquals(earlierOpinions(await context([loan('old', CLOSED)]), notes), asBefore);
   for (const plan of [{ old_loan_id: 'old', owed: 13.2 }, 'unread' as const])
      assertEquals(earlierOpinions(await context([loan('old', CLOSED)], plan), notes), [{ on: '2026-12-24', said: withoutOldLoanReason(WRONG)! }]);
});
