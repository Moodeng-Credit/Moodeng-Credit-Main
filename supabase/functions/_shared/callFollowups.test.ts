// Made-up people only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { billNameIsNotSerious, plainNotes } from './callFollowups.ts';

const read = (...lines: string[]) => billNameIsNotSerious({ lines, worry: 'serious' }).worry;

Deno.test('a bill in another name is never red by itself', () => {
   assertEquals(read('Electric bill is in the name of "Reyes, Maria", a different person', 'Two payslips, net ₱17,000 each, name matches'), 'some');
   assertEquals(read('Proof of address: the name does not match the borrower'), 'some');
});

Deno.test('a real reason stays red', () => {
   assertEquals(read('Electric bill is in another name', 'Payslip shows a different person, not the borrower'), 'serious');
   assertEquals(read('Electric bill is in another name', 'Statement: 9 Casino Plus cash-ins'), 'serious');
   assertEquals(read('The electric bill was edited: the total is in another font'), 'serious');
   assertEquals(read('Payslip is in a different name'), 'serious');
   assertEquals(read('Electric bill is in another name', 'Payslip is in the name of Pedro Santos'), 'serious');
   assertEquals(read('Payslip from Manila Water is in a different name'), 'serious');
   assertEquals(read('Electric bill is in another name, and so is the payslip'), 'serious');
   assertEquals(read('Electric bill for November, ₱2,100', 'Something else is very wrong'), 'serious');
});

Deno.test('a password in the call notes never reaches the AI', () => {
   assertEquals(plainNotes('Works in Cebu\nask: payslip\nPassword is JUAN1990'), 'Works in Cebu\nPassword is 🔒 (hidden)');
});
