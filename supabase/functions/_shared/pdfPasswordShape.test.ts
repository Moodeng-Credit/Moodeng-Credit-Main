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

Deno.test('every way a host writes it down', () => {
   for (const [text, found] of [
      ['pw:JUAN1990', 'JUAN1990'],
      ['pwd:juan1990', 'juan1990'],
      ['passwd=abc12345', 'abc12345'],
      ['password- JUAN1990', 'JUAN1990'],
      ['password(JUAN1990)', 'JUAN1990'],
      ['Password/JUAN1990', 'JUAN1990'],
      ['**Password:** JUAN1990', 'JUAN1990'],
      ['JUAN1990 is the password', 'JUAN1990'],
      ['PDF opens with JUAN1990 (password)', 'JUAN1990'],
      ['password niya delacruz', 'delacruz'],
      ['PWD is JUAN1990, works at Acme', 'JUAN1990'],
      ['Password for the payslip is delacruz. Paid on the 15th', 'delacruz'],
      ['password: DELACRUZ 1234', 'DELACRUZ1234'],
      ['Password is Juan@2020!', 'Juan@2020!'],
      ['Nurse. Password is 01011990', '01011990'],
      ['GCash PDF password: DE GUZMAN 4821. Nurse', 'DEGUZMAN4821'],
      ['password: DELA CRUZ 1234', 'DELACRUZ1234'],
      ['password DELA CRUZ 1234', 'DELACRUZ1234'],
      ['Password is 104522', '104522'],
      ['Password: 041290', '041290'],
      ['passcode 482155', '482155'],
      ['Passwordnya budi1990', 'budi1990'],
      ['Kata sandinya adalah budi1990', 'budi1990'],
      ['Kata sandi: rahasia', 'rahasia'],
      ['passwords: REYES4821 and SANTOS1234', 'SANTOS1234'],
      ['passwords: REYES4821, SANTOS1234', 'REYES4821'],
      ['juan1990 ang password', 'juan1990'],
      ['password: maria-1990', 'maria-1990']
   ]) {
      const out = withoutPasswords(text);
      assert(out.includes('🔒 (hidden)') && !out.includes(found) && !/1234|4821|CRUZ|GUZMAN/.test(out), `${text} → ${out}`);
      assert(passwordsIn(text).includes(found), `${text}: ${passwordsIn(text)}`);
   }
});

Deno.test('what else the note says stays: pay, paydays, employer, people', () => {
   for (const [text, want] of [
      ['Password is JUAN1990. Salary: 25,000 net', 'Password is 🔒 (hidden). Salary: 25,000 net'],
      ['Password: JUAN1990 Employer: Accenture Manila', 'Password: 🔒 (hidden) Employer: Accenture Manila'],
      ['password is delacruz, salary is 25k monthly', 'password is 🔒 (hidden), salary is 25k monthly']
   ])
      assertEquals(withoutPasswords(text), want);
});

Deno.test('ordinary notes are not touched', () => {
   for (const text of [
      'GCash password needed. Paid every 15th and 30th.',
      'Statement has a password. Salary ₱25k, paid 15th.',
      'Password needed for the Nov2026 payslip, paid 15th, 25k',
      'PDF is password protected. She is married: two kids',
      'Mother is PWD, gets 1000/month',
      'PWD ID is expired',
      'Sandi is employed at SM',
      'Did not pass the call. Employer: Jollibee',
      'slip1.pdf password needed',
      'PWD: mother',
      'PWD: Maria Santos',
      'PWD = disability, gets 1,000',
      'PWD: pension 6000',
      'Sandi: friend',
      'Pass: Nurse at Makati Med',
      'Boarding pass: Manila',
      'password needed, pay 12k-15k',
      'password needed, 20k-25k on the 15th-30th payday',
      'password needed, 8am-5pm shift, Oct-Nov2026, 13th-month',
      'password needed for payslip2, company is Web3Labs',
      'password needed, juan1990@example.com',
      '@juan1990 password needed',
      'juan1990 password needed',
      'password was changed',
      'Password: requested',
      'password is written on the payslip',
      'password: nasa chat',
      '🔒 Locked with a password: payslip-nov.pdf, bill.pdf.',
      'Password of Acme 2026 payslip not given',
      'password-protected, pw/pwd not sent',
      'The statement is password protected',
      'Password was wrong, ask again',
      'Earns 15,000 a month, paid on the 15th',
      'He passed the call. Works at Acme since 2019',
      'Passport number on file'
   ])
      assertEquals([withoutPasswords(text), passwordsIn(text)], [text, []]);
   assertEquals(deepWithoutPasswords({ a: ['Password is JUAN1990'], n: 5, z: null }), { a: ['Password is 🔒 (hidden)'], n: 5, z: null });
});
