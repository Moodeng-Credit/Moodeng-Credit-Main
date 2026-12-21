import { assert, assertEquals } from 'jsr:@std/assert@1';
import { blockRows, hasLinkedFlag, parseBlockCallback } from './blockForGood.ts';
import { linkedRedFlag } from './linkedAccounts.ts';

const ID = '11111111-2222-3333-4444-555555555555';

Deno.test('block button round-trips its user id', () => {
   const [[button]] = blockRows(ID);
   assert('callback_data' in button);
   assertEquals(parseBlockCallback(button.callback_data), { userId: ID });
   assert(button.callback_data.length <= 64, 'Telegram callback_data limit');
   assertEquals(parseBlockCallback('pq:ask:' + ID), null);
   assertEquals(parseBlockCallback(undefined), null);
});

Deno.test('the button shows only for the linked-account red flag', () => {
   const linked = linkedRedFlag([{ user_id: ID, username: 'borrower-b', status: 'rejected', via: ['same WhatsApp number'], bad: true, why: 'rejected' }]);
   assert(linked);
   assert(hasLinkedFlag(['payslip date is old', linked]));
   assertEquals(hasLinkedFlag(['payslip date is old', 'the AI red-flag check didn’t run']), false);
});

Deno.test('automatic block: evidence leaves out automatic decisions and "Not yet" rejects', async () => {
   const { blockEvidence } = await import('./linkedAccounts.ts');
   const link = (id: string, why = 'rejected') => ({ user_id: id, username: id, status: 'rejected', via: ['same home internet'], bad: true, why });
   const links = [link('team'), link('auto-ghost', 'rejected, ghosted'), link('same-person'), link('not-yet'), link('late', 'loan 5 days late'), link('gambling-auto'), link('no-papers'), link('no-papers-late', 'rejected, loan overdue'), { ...link('good'), bad: false }];
   const others = [
      { id: 'team', loan_access_reject_reason: null, ghosted_by: null },
      { id: 'auto-ghost', loan_access_reject_reason: null, ghosted_by: 'auto: linked to a bad account' },
      { id: 'same-person', loan_access_reject_reason: 'linked_account', ghosted_by: null },
      { id: 'not-yet', loan_access_reject_reason: 'no_income', ghosted_by: null },
      { id: 'late', loan_access_reject_reason: null, ghosted_by: null },
      { id: 'gambling-auto', loan_access_reject_reason: 'gambling', ghosted_by: null },
      { id: 'no-papers', loan_access_reject_reason: 'no_papers', ghosted_by: null },
      { id: 'no-papers-late', loan_access_reject_reason: 'no_papers', ghosted_by: null }
   ];
   assertEquals(
      blockEvidence(links, others).map((a) => a.user_id),
      ['team', 'late', 'no-papers-late']
   );
});
