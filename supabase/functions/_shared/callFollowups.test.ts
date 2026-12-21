// Made-up people only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { billNameIsNotSerious, plainNotes, toFollowupRead } from './callFollowups.ts';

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
   for (const why of [undefined, null, [], ['other'], ['bill_name', 'gambling'], ['edited'], 'bill_name', [1]]) assertEquals(read(why)?.worry, 'serious', JSON.stringify(why));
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
