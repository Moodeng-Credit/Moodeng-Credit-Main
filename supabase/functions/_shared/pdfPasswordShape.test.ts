import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';
import { deepWithoutPasswords, looksLikePasswordReply, PASSWORD_HIDDEN, passwordsIn, withoutPasswords } from './pdfPasswordShape.ts';

// The SAME list is in supabase/tests/hide_pdf_passwords.test.sql (app_private.pdf_password_like): keep them equal.
// Made-up examples only.
export const PASSWORD_VECTORS: Array<[string, boolean]> = [
   ['Juan1990', true],
   ['delacruz1234', true],
   ['password: abc123', true],
   ['Password is Delacruz1234 po', true],
   ['ito po 01011990', true],
   ['01011990', true],
   ['DELACRUZ 1234', true],
   ['1234 delacruz', true],
   ['pw: Maria@2020', true],
   ['sandi saya budi1990', true],
   ['"abc12345"', true],
   ['ok po Juan1990', true],
   ['password: delacruz', true],
   ['password ko po ay delacruz', true],
   // A yes skips every other handler, so plain answers must stay plain (income, job, cash-out choice, numbers).
   ['delacruz', false],
   ['Jollibee', false],
   ['Cashier', false],
   ['GCrypto', false],
   ['Accountant', false],
   ['about 15000', false],
   ['php 12000', false],
   ['php 1200', false],
   ['9171234567', false],
   ['150000', false],
   ['juan@gmail.com', false],
   ['what password?', false],
   ['password please', false],
   ['ok', false],
   ['okay po', false],
   ['thank you', false],
   ['Salamat po', false],
   ['Thankyou', false],
   ['PROOF', false],
   ['SPIN', false],
   ['DOCS', false],
   ['menu', false],
   ['REWARD', false],
   ['1', false],
   ['3', false],
   ['15000', false],
   ['15,000', false],
   ['1234', false],
   ['09171234567', false],
   ['+639171234567', false],
   ['0917-123-4567', false],
   ['I forgot my password', false],
   ['When is my call?', false],
   ['hindi ko alam', false],
   ['https://www.ilovepdf.com/unlock_pdf', false],
   ['About the 15,000. Thru cash.', false],
   ['👍', false],
   ['mdng 3d66ad', false],
   ['I will send the unlocked file later po', false],
   [PASSWORD_HIDDEN, false],
   ['', false]
];

Deno.test('looksLikePasswordReply: the shared examples', () => {
   for (const [text, expected] of PASSWORD_VECTORS) assertEquals(looksLikePasswordReply(text), expected, JSON.stringify(text));
});

Deno.test('the placeholder itself never looks like a password (a second scrub changes nothing)', () => {
   assertEquals(looksLikePasswordReply(PASSWORD_HIDDEN), false);
   assertEquals(looksLikePasswordReply(`${PASSWORD_HIDDEN} It was for their locked PDF; we don’t keep it.`), false);
});

Deno.test('a password inside a longer note is hidden, and found to try on the file', () => {
   for (const [text, hidden, found] of [
      ['Password is JUAN1990', 'Password is 🔒 (hidden)', 'JUAN1990'],
      ['password of payslip is cruz0412, works in Cebu', 'password of payslip is 🔒 (hidden), works in Cebu', 'cruz0412'],
      ['Password:MARIA2001.', 'Password:🔒 (hidden).', 'MARIA2001'],
      ['pass word: delacruz', 'pass word: 🔒 (hidden)', 'delacruz']
   ]) {
      assertEquals(withoutPasswords(text), hidden);
      assert(passwordsIn(text).includes(found), text);
   }
});

Deno.test('ordinary notes are not touched', () => {
   for (const text of [
      'The statement is password protected',
      'Password was wrong, ask again',
      'Earns 15,000 a month, paid on the 15th',
      'He passed the call. Works at Acme since 2019',
      'Passport number on file'
   ])
      assertEquals([withoutPasswords(text), passwordsIn(text)], [text, []]);
   assertEquals(deepWithoutPasswords({ a: ['Password is JUAN1990'], n: 5, z: null }), { a: ['Password is 🔒 (hidden)'], n: 5, z: null });
});
