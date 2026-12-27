// Made-up people only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { billNameIsNotSerious, plainNotes, toFollowupRead, toItemMarks } from './callFollowups.ts';

const bill = 'Meralco bill is in the name of Rosa Lim, not the borrower.';
const read = (why: unknown, ...lines: string[]) => {
   const r = toFollowupRead({ lines: [bill, ...lines], worry: 'serious', why });
   return r && billNameIsNotSerious(r);
};

Deno.test('a bill in another name is never red by itself', () => {
   assertEquals(read(['bill_name'])?.worry, 'some');
   assertEquals(read(['bill_name'], 'Two payslips, net ₱17,000 each, name matches', 'Salary arrives on the 15th and 30th')?.worry, 'some');
   // The reasons are for this rule only; they are not saved.
   assertEquals(read(['bill_name']), { lines: [bill], worry: 'some' });
});

Deno.test('any other reason, or none given, stays red', () => {
   for (const why of [undefined, null, [], ['other'], ['bill_name', 'gambling'], ['edited'], 'bill_name', [1]])
      assertEquals(read(why)?.worry, 'serious', JSON.stringify(why));
});

Deno.test('a line that hints at more keeps it red, whatever the reasons say', () => {
   for (const line of [
      'Payslip is issued to Mario Lopez; the borrower is Juan Reyes.',
      'GCash statement belongs to Pedro Santos.',
      'Payslip shows a different person, not the borrower',
      'Statement name does not match',
      'Payslip: net pay digits look pasted over, the numbers do not add up.',
      'Payslip total has been modified.',
      'Payslip: the fonts differ on the net pay line.',
      'Statement: 9 cash-ins to NuStar in Oct',
      '4 payments to Solaire Online',
      'PlayTime and Playmate',
      'Name on the payslip is Rosa Lim, not the borrower',
      'The name on the GCash history is Rosa Lim',
      'BPI account holder: Rosa Lim',
      'Statement: account name Rosa Lim matches the bill',
      '9 cash-ins to PAGCOR sites',
      '1xBet deposits, 5 in Oct',
      'Statement: 9 Casino Plus cash-ins',
      'The electric bill, pay stub and GCash account belong to Rosa Lim, a different person.'
   ])
      assertEquals(read(['bill_name'], line)?.worry, 'serious', line);
});

Deno.test('a password in the call notes never reaches the AI', () => {
   assertEquals(plainNotes('Works in Cebu\nask: payslip\nPassword is JUAN1990'), 'Works in Cebu\nPassword is 🔒 (hidden)');
});

const ASKED = [{ id: 'papers_history' }, { id: 'papers_payslips' }, { id: 'p_custom' }];

Deno.test('toItemMarks: one mark per thing we asked for, by its number, in our order', () => {
   const raw = {
      papers: [
         { n: 2, mark: 'missing', why: ' Only one of the two payslips is here. ' },
         { n: 1, mark: 'ok', why: 'fine' },
         { n: 3, mark: 'problem', why: 'The totals look typed over.' }
      ]
   };
   assertEquals(toItemMarks(raw, ASKED), [
      { item: 'papers_history', mark: 'ok' },
      { item: 'papers_payslips', mark: 'missing', why: 'Only one of the two payslips is here.' },
      { item: 'p_custom', mark: 'problem', why: 'The totals look typed over.' }
   ]);
});

Deno.test('toItemMarks: a number we never showed, a mark we do not know, or a second mark for one thing is left out', () => {
   const raw = {
      papers: [
         { n: 1, mark: 'ok' },
         { n: 1, mark: 'problem' },
         { n: 9, mark: 'ok' },
         { n: 2, mark: 'approve' },
         { n: '3', mark: 'ok' },
         null,
         'ok'
      ]
   };
   assertEquals(toItemMarks(raw, ASKED), [{ item: 'papers_history', mark: 'ok' }]);
});

Deno.test('toItemMarks: no list, or not a list = no marks, so the link is never closed by itself', () => {
   assertEquals(toItemMarks({ lines: ['x'], worry: 'none' }, ASKED), []);
   assertEquals(toItemMarks({ papers: 'ok' }, ASKED), []);
   assertEquals(toItemMarks(null, ASKED), []);
});

Deno.test('toItemMarks: files the AI did not get are "unseen", never ok', () => {
   assertEquals(toItemMarks({ papers: [{ n: 1, mark: 'unseen', why: '' }] }, ASKED), [{ item: 'papers_history', mark: 'unseen' }]);
});

Deno.test('toItemMarks: a missing paper keeps what they have to do, when it is one of the kinds we know', () => {
   const raw = {
      papers: [
         { n: 1, mark: 'missing', why: 'Only the first page', need: 'part' },
         { n: 2, mark: 'missing', why: 'A selfie', need: 'send something nice' },
         { n: 3, mark: 'ok', why: '', need: 'part' }
      ]
   };
   assertEquals(toItemMarks(raw, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]), [
      { item: 'a', mark: 'missing', why: 'Only the first page', need: 'part' },
      { item: 'b', mark: 'missing', why: 'A selfie' },
      { item: 'c', mark: 'ok' }
   ]);
});
