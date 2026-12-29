// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/decemberYear.test.ts
// "As of Dec 29, 2027" on December 29, 2026 is the wallet app's own label, not an edit. Made-up text only.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { decemberYearIsNoEdit, type FollowupRead, followupReadSystem } from './callFollowups.ts';

const SENT = '2026-12-29';
const read = (why: string, lines: string[], reasons = ['edited', 'missing']): FollowupRead & { why?: string[] } => ({
   lines, worry: 'serious', why: reasons, reasons, marks: [{ item: 'wallet', mark: 'problem', why }]
});
const short = (r: FollowupRead) => [r.worry, r.reasons, r.marks?.map((m) => [m.mark, m.need])];

Deno.test('the December label alone: not edited; missing when days are, else ok', () => {
   const line = 'Wallet history: header says "As of Dec 29, 2027", a future date, a sign of editing';
   const part = read('Edited: header shows As of Dec 29, 2027 and days before Dec 5 are missing', [line, 'Only Dec 5 to Dec 12 is shown']);
   assertEquals(short(decemberYearIsNoEdit(part, SENT)), ['some', ['missing'], [['missing', 'part']]]);
   assertEquals(decemberYearIsNoEdit(part, SENT).lines, part.lines);
   for (const why of ['Signs of editing: the date is Dec 29, 2027', 'The screen says 2027-12-29, the year 2027 is in the future', 'As of 29 December 2027 is a future date'])
      assertEquals(short(decemberYearIsNoEdit(read(why, [line], ['edited']), SENT)), ['some', [], [['ok', undefined]]]);
   // Sent a few days later, in the new year.
   assertEquals(short(decemberYearIsNoEdit(read('Edited: As of Dec 29, 2027', ['x'], ['edited']), '2027-01-02')), ['some', [], [['ok', undefined]]]);
});

Deno.test('a real sign next to it stays a problem', () => {
   for (const r of [
      read('Header says Dec 29, 2027 and the fonts of the amounts are different', ['x']),
      read('Edited: As of Dec 29, 2027', ['The balance looks edited']),
      read('Edited: As of Dec 29, 2027', ['The payslip lines do not add up']),
      read('Edited: As of Dec 29, 2027 and a payment on Mar 3, 2027', ['x']),
      read('Edited: As of Dec 29, 2027 and rows of March 2027', ['x']),
      { ...read('', ['Header says As of Dec 29, 2027']), marks: [{ item: 'wallet', mark: 'problem' as const }] }
   ]) assert(decemberYearIsNoEdit(r, SENT) === r);
});

Deno.test('another reason keeps it serious', () => {
   const bets = decemberYearIsNoEdit(read('Edited: As of Dec 29, 2027', ['x'], ['edited', 'gambling']), SENT);
   assertEquals(short(bets), ['serious', ['gambling'], [['ok', undefined]]]);
   const other = read('Edited: As of Dec 29, 2027', ['x'], ['edited', 'other_name']);
   other.marks!.push({ item: 'slip', mark: 'problem', why: 'The payslip has the name Pedro Reyes' });
   assertEquals(short(decemberYearIsNoEdit(other, SENT)), ['serious', ['other_name'], [['ok', undefined], ['problem', undefined]]]);
});

Deno.test('a next-year date in another month, or December seen in June, stays as it is', () => {
   const march = read('Edited: header says As of Mar 29, 2027', ['x']);
   assert(decemberYearIsNoEdit(march, SENT) === march);
   const june = read('Edited: header says As of Dec 29, 2027', ['x']);
   assert(decemberYearIsNoEdit(june, '2026-06-10') === june);
   const none = read('The totals were edited', ['x']);
   assert(decemberYearIsNoEdit(none, SENT) === none);
   assert(followupReadSystem().includes("is the app's own label"));
});
