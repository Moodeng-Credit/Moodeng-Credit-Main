import { assert, assertEquals } from 'jsr:@std/assert@1';

import { INBOX_FLAG, INBOX_PART_TEXT, INBOX_TEXT, inboxIn, isInbox } from './gcashInbox.ts';
import type { Extracted } from './incomeDocChecks.ts';
import { resendText, verdictOf } from './incomeDocs.ts';

const rows = (...lines: string[]) => lines.map((description, i) => ({ date: `2026-12-${10 + i}`, description, amount: 100, balance: null }));
// Made-up people, the Inbox's own words.
const INBOX = rows(
   'GCash Funds Received: You have received 200.00 of GCash from BDO Uni...',
   'Express Send Notification: You have received PHP 350.00 from AB**C D. +...',
   'Express Send Notification: You have sent PHP 510.00 to EF***G H. +639...',
   'Your Buy Load Transaction Update: You have paid P101.00 of GCash to purchase Go...',
   'You have paid via GCash 120.00 to ...',
   'Express Send Notification: You have received PHP 1000.00 from IJ***K L.'
);
const LIST = rows('Transfer from 09171234567 to 09181234567', 'Payment to Some Shop', 'Received GCash from Some Bank', 'Bills payment', 'Buy Load', 'Cash-in from Some Bank');
const doc = (transactions: unknown, accounts?: unknown) => ({ doc_type: 'gcash_history', transactions, accounts }) as unknown as Extracted;

Deno.test('the Inbox is seen by its own titles; the real list is not', () => {
   assert(isInbox(doc(INBOX)));
   assertEquals(isInbox(doc(LIST)), false);
   // One line of it in a long list, and one single message: no Inbox.
   assertEquals(isInbox(doc([...LIST, ...LIST, INBOX[0]])), false);
   assertEquals(isInbox(doc(INBOX.slice(0, 1))), false);
   assertEquals(isInbox(doc([])), false);
});

Deno.test('everything, or only the GCash part of a send', () => {
   assertEquals(inboxIn(doc(INBOX)), 'all');
   assertEquals(inboxIn(doc(LIST, [{ doc_type: 'gcash_history', transactions: INBOX }])), 'part');
   assertEquals(inboxIn(doc(INBOX, [{ doc_type: 'bank_statement', transactions: LIST }])), 'part');
   assertEquals(inboxIn(doc(LIST)), null);
});

Deno.test('they are told the way to the right screen, not "this is no proof of income"', () => {
   const inbox = { code: INBOX_FLAG, severity: 'orange' as const, detail: 'x' };
   assertEquals(verdictOf([inbox], 'gcash_history'), { verdict: 'resend', reason: 'not_financial' });
   assertEquals(resendText('not_financial', doc(INBOX)), INBOX_TEXT.en);
   assertEquals(resendText('not_financial', doc(LIST)) === INBOX_TEXT.en, false);
   // A sign of a fake still goes to a person, and they are told nothing.
   assertEquals(verdictOf([inbox, { code: 'edited_image', severity: 'red', detail: 'x' }], 'gcash_history').verdict, 'needs_review');
});

Deno.test('the words never say that we look for betting', () => {
   for (const text of [...Object.values(INBOX_TEXT), ...Object.values(INBOX_PART_TEXT)]) assertEquals(/gambl|betting|\bbets?\b|casino/i.test(text), false);
});
