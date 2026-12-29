import { assert, assertEquals } from 'jsr:@std/assert@1';

import { buildMessengerContent, buildViberReminderText, withPayOnlyLine } from './borrowerNotificationDelivery.ts';
import { buildCashoutMessengerText } from './cashoutRepayReminder.ts';
import { buildIdMessage, type IdEvent } from './idTrack.ts';
import { buildLoanNotificationEmail, buildLoanNotificationTelegram, type LoanNotificationType } from './loanNotifications.ts';
import { payOnlyInApp, payOnlyInAppShort, payOnlyLine } from './payOnlyInApp.ts';

const loan = {
   tracking_id: 'LOAN-1',
   loan_amount: 15,
   total_repayment_amount: 16.5,
   due_date: '2026-11-12T00:00:00Z',
   funded_at: '2026-10-13T07:23:12Z',
   borrower_user_id: 'b',
   lender_user_id: 'l'
};
const recipient = { username: 'ana_test', email: 'ana@example.test' };
const aggregate = { count: 1, totalAmount: 16.5, dueLabel: '1 day', nextDueDate: '2026-11-12T00:00:00Z' };
const TYPES: LoanNotificationType[] = ['funded', 'urgent_reminder', 'final_reminder', 'due_today', 'overdue'];

Deno.test('the words: every language names moodeng.app; an unknown language is English', () => {
   const all = ['en', 'fil', 'id', 'th', 'vi'];
   for (const l of all) {
      assert(payOnlyInApp(l).includes('moodeng.app'));
      assert(payOnlyInAppShort(l).length <= 48, l);
   }
   assertEquals(new Set(all.map((l) => payOnlyInApp(l))).size, 5);
   assertEquals(payOnlyInApp('xx'), payOnlyInApp('en'));
   assertEquals(payOnlyInApp(null), payOnlyInApp());
});

for (const type of TYPES) {
   Deno.test(`${type}: email, Telegram, Messenger and push all say where to pay`, () => {
      // deno-lint-ignore no-explicit-any
      const mail = buildLoanNotificationEmail(type, loan as any, recipient as any, aggregate as any);
      assert(mail.text.includes(payOnlyLine()));
      assert(mail.html.includes(payOnlyLine()));
      // deno-lint-ignore no-explicit-any
      assert(buildLoanNotificationTelegram(type, loan as any, recipient as any, aggregate as any).text.includes(payOnlyLine()));
      // deno-lint-ignore no-explicit-any
      const messenger = (o: object) => buildMessengerContent(type, loan as any, aggregate as any, o)?.text ?? '';
      assert(messenger({}).endsWith(payOnlyLine()));
      assert(messenger({ firstLoan: true, locale: 'fil' }).endsWith(payOnlyLine('fil')));
      // deno-lint-ignore no-explicit-any
      const push = withPayOnlyLine({ title: 't', body: 'b' } as any, type, 'fil');
      assertEquals(push.body, `b\n${payOnlyInAppShort('fil')}`);
   });
}

Deno.test('other notices are left alone', () => {
   for (const type of ['repayment_received', 'request_expired', 'weekly_digest'] as LoanNotificationType[]) {
      // deno-lint-ignore no-explicit-any
      assertEquals(withPayOnlyLine({ title: 't', body: 'b' } as any, type).body, 'b');
      // deno-lint-ignore no-explicit-any
      assert(!buildLoanNotificationEmail(type, loan as any, recipient as any, aggregate as any).text.includes(payOnlyLine()));
   }
});

Deno.test('Viber and the cash-out reminder say it; a cash-out with nothing owed does not', () => {
   // deno-lint-ignore no-explicit-any
   assert(buildViberReminderText('due_today', recipient as any, aggregate as any)?.endsWith(payOnlyLine()));
   assert(buildCashoutMessengerText(15, 'GCash', { amount: 16.5, dueIso: '2099-01-01T00:00:00Z' }).endsWith(payOnlyLine()));
   assert(!buildCashoutMessengerText(15, 'GCash', null).includes('⚠️'));
});

Deno.test('Indonesia: funded and reminders name the bot too, nothing else changes', () => {
   for (const event of ['loan_funded', 'loan_funded_walt', 'due_soon', 'due_tomorrow', 'due_today', 'overdue'] as IdEvent[]) {
      assert(buildIdMessage(event, 'id', { amount: 5 }).text.endsWith(payOnlyLine('id')), event);
      assert(buildIdMessage(event, 'en', { amount: 5 }).text.includes('at moodeng.app or in this bot. Never pay a person'), event);
   }
   assert(!buildIdMessage('repaid', 'id', { amount: 5 }).text.includes('⚠️'));
});
