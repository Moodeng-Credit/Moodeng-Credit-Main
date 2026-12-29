// deno test --no-check --no-lock --node-modules-dir=none -A supabase/functions/_shared/decemberYear.test.ts
// "As of Dec 29, 2027" on December 29, 2026 is the wallet app's own label, not an edit. Made-up text only.
// Unchanged is the safe side (a person looks), so most cases here must come back exactly as they went in.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { decemberYearIsNoEdit, type FollowupRead, followupReadSystem, type ItemMark } from './callFollowups.ts';

type Read = FollowupRead & { why?: string[] };
const SENT = '2026-12-29';
/** The reasons go into both lists, as the caller does. */
const withMarks = (marks: ItemMark[] | undefined, lines: string[], reasons: string[] | undefined, worry: Read['worry'] = 'serious'): Read => ({
   lines, worry, ...(reasons ? { why: reasons, reasons } : {}), ...(marks ? { marks } : {})
});
/** One money history marked "problem" with these words. */
const read = (why: string, lines: string[] = ['x'], reasons: string[] = ['edited'], item = 'wallet'): Read =>
   withMarks([{ item, mark: 'problem', why }], lines, reasons);
const short = (r: FollowupRead) => [r.worry, r.reasons, r.marks?.map((m) => [m.mark, m.need])];
const same = (r: Read, sent = SENT) => assert(decemberYearIsNoEdit(r, sent) === r, `changed (sent ${sent}): ${JSON.stringify(r)}`);
const cleared = (r: Read, sent = SENT) => assertEquals(short(decemberYearIsNoEdit(r, sent)), ['some', [], [['ok', undefined]]], JSON.stringify(r));
const LABEL_LINE = 'Wallet history: the header says As of Dec 29, 2027, a future date, a sign of editing';

// ── must stay unchanged ──────────────────────────────────────────────────────────────────────────────────

Deno.test('must stay unchanged: an end-of-year date on another paper, or outside the week and the days around it', () => {
   same(withMarks([{ item: 'permit', mark: 'problem', why: 'The validity date of the permit, Dec 31, 2027, looks altered' }], ['Business permit: valid until Dec 31, 2027'], ['edited']), '2027-01-15');
   same(read('Edited: the payslip is dated Dec 28, 2027, a future date', ['x'], ['edited'], 'slip'), '2027-03-15');
   same(read('Edited: As of Dec 28, 2027'), '2027-03-15');
   same(withMarks([{ item: 'coe', mark: 'problem', why: 'The certificate says the contract ends Dec 31, 2027, but they told us they are regular staff' }], ['x'], ['other'], 'some'), '2027-02-10');
   // Dec 27, 2026 is the Sunday the new week starts: on Dec 26 the app still prints 2026.
   same(read('Edited: As of Dec 26, 2027'));
   for (const sent of ['2026-12-29', '2026-12-31', '2027-01-04', '2027-02-10', '2027-04-28', '2027-05-03']) {
      same(read('The business permit (valid until Dec 31, 2027) shows signs of editing', ['x'], ['edited'], 'permit'), sent);
      same(read('The business permit (valid until Dec 31, 2027) shows signs of editing'), sent);
   }
   same(read('Edited: As of Dec 30, 2027'), '2027-04-20');
   // Two days before the label's day, and 22 days after it.
   same(read('Edited: As of Dec 29, 2027'), '2026-12-27');
   same(read('Edited: As of Dec 29, 2027'), '2027-01-20');
   // January 1, 2034 is a Sunday: no day of December 2033 belongs to the new year's week.
   same(read('Edited: As of Dec 31, 2034'), '2033-12-31');
   same(read('Edited: header says As of Mar 29, 2027'));
   same(read('Edited: header says As of Dec 29, 2027'), '2026-06-10');
   same(read('The totals were edited'));
});

Deno.test('must stay unchanged: "edited" that nothing ties to the label', () => {
   same(withMarks(
      [{ item: 'wallet', mark: 'ok' }, { item: 'slip', mark: 'missing', why: 'A sample mockup, not an official payslip', need: 'other_paper' }],
      ['GCash history: Nov 29 to Dec 29, 2027, salary seen on Dec 15', 'Payslip: a sample mockup, the company name and pay date were changed'],
      ['edited']
   ));
   const typed = ['Business permit: valid until Dec 31, 2027', 'Payslip: the net pay looks typed over'];
   same(withMarks([{ item: 'slip', mark: 'ok' }, { item: 'permit', mark: 'ok' }], typed, ['edited']), '2027-02-10');
   same(withMarks(undefined, typed, ['edited']), '2027-02-10');
   // The payslip is accused too: nothing is taken back.
   same(withMarks([{ item: 'wallet', mark: 'problem', why: 'Edited: As of Dec 29, 2027' }, { item: 'slip', mark: 'problem', why: 'Looks photoshopped' }], ['x'], ['edited']));
   same(withMarks([{ item: 'wallet', mark: 'problem', why: 'Edited: As of Dec 29, 2027' }, { item: 'slip', mark: 'problem', why: 'The payslip has the name Pedro Reyes' }], ['x'], ['edited', 'other_name']));
   same(withMarks([{ item: 'wallet', mark: 'problem' }], ['Header says As of Dec 29, 2027'], ['edited']));
   // Not a money history; no word about editing; "edited" is not among the reasons; no reasons; no marks.
   same(read('Edited: As of Dec 29, 2027', ['x'], ['edited'], 'papers_payslips'));
   same(read('As of Dec 29, 2027'));
   same(read('The header shows another year: As of Dec 29, 2027', [LABEL_LINE]));
   same(read('Edited: As of Dec 29, 2027', ['x'], ['other']));
   same(withMarks([{ item: 'wallet', mark: 'problem', why: 'Edited: As of Dec 29, 2027' }], ['x'], undefined));
   same(withMarks(undefined, [LABEL_LINE], ['edited']));
   same(withMarks([], [LABEL_LINE], ['edited']));
});

Deno.test('must stay unchanged: a second sign in the same sentence', () => {
   for (const why of [
      'Edited: As of Dec 29, 2027 and a transaction dated 01/05/2027',
      'Edited: As of Dec 29, 2027 and a row dated Feb 30, 2027',
      'Edited: As of Dec 29, 2027 and rows dated Jan 5-10, 2027',
      'Edited: As of Dec 29, 2027 and a row dated 2/15/27',
      'Edited: As of Dec 29, 2027 and rows of 2028',
      'Edited: As of Dec 29, 2027 and the salary row looks typed over',
      'Edited: As of Dec 29, 2027 and the salary row is in a different typeface',
      'Edited: As of Dec 29, 2027 and the rows are out of order',
      'Edited: As of Dec 29, 2027 and the same transaction appears twice',
      'Edited: As of Dec 29, 2027 and a payment on Mar 3, 2027',
      'Edited: As of Dec 29, 2027 and rows of March 2027',
      'Header says Dec 29, 2027 and the fonts of the amounts are different',
      'Edited: the header shows As of Dec 29, 2027, and the Dec 15 salary row looks typed over',
      'Edited: the header shows As of Dec 29, 2027, and the salary line was tampered with',
      'Edited: the header shows As of Dec 29, 2027. One row looks inserted afterwards.',
      'Edited: the header shows As of Dec 29, 2027, and the area around the salary is pixelated',
      'Edited: the header shows As of Dec 29, 2027. A white box covers part of one row.',
      'Edited: the header shows As of Dec 29, 2027, and this looks like a template from a generator app',
      // Made of words that describe the label, and still another finding.
      'Edited: As of Dec 29, 2027; a screenshot of a screenshot',
      'Edited: As of Dec 29, 2027, and it is the wrong statement',
      'Edited: As of Dec 29, 2027, and the history is from another wallet',
      // A bare year next to the label is a digit too many.
      'The screen says 2027-12-29, the year 2027 is in the future'
   ]) same(read(why));
   same(read('History as of Dec 29, 2027 shows no salary, but they told us they are paid on the 15th', ['x'], ['other']));
   same(read('As of Dec 29, 2027; the account holder is Pedro Reyes, not the borrower', ['x'], ['edited', 'other_name']));
});

Deno.test('must stay unchanged: a second sign in another line', () => {
   for (const line of [
      'Wallet history: the salary row looks photoshopped',
      'Wallet history: looks forged',
      'Wallet history: the logo is not the one of the app',
      'Wallet history: the digits in the salary row overlap',
      'Wallet history: the spacing in the salary row is off',
      'Wallet history: the salary row is misaligned',
      'Wallet history: mismatched fonts in the salary row',
      'Wallet history: the salary row was altered',
      'The Dec 15 deposit row is in a different typeface',
      'The balance looks edited',
      'The payslip lines do not add up',
      // Betting in a line: nothing is taken back, so it stays serious.
      'GCash history: 6 BingoPlus cash-ins in Dec, ₱3,400 total',
      // A denial with an accusation behind it is no denial.
      'Payslip: no signs of editing, but the net pay looks typed over',
      'Payslip: no deductions shown, net pay looks edited'
   ]) same(read('Edited: As of Dec 29, 2027', ['Wallet history: the header says As of Dec 29, 2027', line]));
   same(read('Edited: As of Dec 29, 2027', ['GCash history: the header says As of Dec 29, 2027, a future date', 'GCash history: 6 BingoPlus cash-ins in Dec, ₱3,400 total']));
});

Deno.test('must stay unchanged: plain cases the strict rule does not take (the safe side, listed in the report)', () => {
   for (const line of [
      'Payslip: Dec 1 to 15, net ₱9,500, the numbers add up',
      "Answers: says he is 'not yet' back at work every day",
      'GCash history: one cropped screen, partly covered by chat heads'
   ]) same(read('Edited: As of Dec 29, 2027', [LABEL_LINE, line]));
   for (const why of [
      'Edited: As of Dec 29, 2027 is a future date, so the screenshot looks made up',
      'The as-of date Dec 29, 2027 is one year ahead; the numbers look fine',
      // These must never turn into "missing".
      'Edited: As of Dec 29, 2027; nothing is missing',
      'The header does not show the right year: As of Dec 29, 2027',
      'Edited: As of Dec 29, 2027 and the salary row is missing',
      'Edited: As of Dec 29, 2027 and only shows round amounts',
      // "covers" is on the list of signs (a white box covers a row).
      'Edited: As of Dec 29, 2027 and it only covers Dec 5 to Dec 12'
   ]) same(read(why, [LABEL_LINE], ['edited'], 'papers_history'));
});

// ── must be cleared ──────────────────────────────────────────────────────────────────────────────────────

Deno.test('must be cleared: the label alone, however the date is written and on the days around it', () => {
   const line = 'Wallet history: header says "As of Dec 29, 2027", a future date, a sign of editing';
   for (const why of [
      'Edited: As of Dec 29, 2027',
      'Edited: As of Dec 29 2027',
      'Edited: As of Dec 29,2027',
      'Edited: As of 29 Dec 2027',
      'Edited: As of 2027-12-29',
      'Signs of editing: the date is Dec 29, 2027',
      'As of 29 December 2027 is a future date',
      // A phone one day ahead of the day in Manila.
      'Edited: As of Dec 30, 2027'
   ]) cleared(read(why, [line]));
   cleared(read('Edited: As of Dec 30, 2027'), '2026-12-30');
   cleared(read('Edited: As of Dec 31, 2027'), '2026-12-31');
   for (const sent of ['2026-12-28', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-19']) cleared(read('Edited: As of Dec 29, 2027'), sent);
   // January 1, 2028 is a Saturday: its week starts on Dec 26, 2027.
   cleared(read('Edited: As of Dec 26, 2028'), '2027-12-26');
   for (const item of ['papers_history', 'wallet', 'bank', 'cf_bank']) cleared(read('Edited: As of Dec 29, 2027', ['x'], ['edited'], item));
   assert(followupReadSystem().includes("is the app's own label"));
});

Deno.test('must be cleared: lines that accuse nothing do not matter, whatever dates they carry', () => {
   for (const line of [
      'Bill: electric bill ₱1,850 due 31 Dec 2026, in the name of the borrower',
      'Bill: ₱1,850 due Jan 12, 2027',
      'Payslip: Dec 16 to Dec 31, 2026, net pay ₱9,500',
      'ID: name matches, expires on Mar 14, 2031'
   ]) cleared(read('Edited: As of Dec 29, 2027', [LABEL_LINE, line]));
   // A line that only says there is none does not stop it, but it keeps the worry as it is.
   const denied = decemberYearIsNoEdit(read('Edited: As of Dec 29, 2027', [LABEL_LINE, 'ID: name matches, no signs of editing']), SENT);
   assertEquals(short(denied), ['serious', [], [['ok', undefined]]]);
});

Deno.test('must be cleared: what else the read says decides the worry; the input is never touched', () => {
   const bets = decemberYearIsNoEdit(read('Edited: As of Dec 29, 2027', ['x'], ['edited', 'gambling']), SENT);
   assertEquals(short(bets), ['serious', ['gambling'], [['ok', undefined]]]);
   const bill = decemberYearIsNoEdit(read('Edited: As of Dec 29, 2027', ['x'], ['edited', 'bill_name']), SENT);
   assertEquals(short(bill), ['some', ['bill_name'], [['ok', undefined]]]);
   // Two histories, both only the label; another paper that is fine stays as it is.
   const two = withMarks(
      [{ item: 'wallet', mark: 'problem', why: 'Edited: As of Dec 29, 2027' }, { item: 'bank', mark: 'problem', why: 'The header shows a future date: Dec 30, 2027' }, { item: 'slip', mark: 'ok' }],
      [LABEL_LINE],
      ['edited']
   );
   const before = JSON.stringify(two);
   const out = decemberYearIsNoEdit(two, SENT);
   assertEquals(short(out), ['some', [], [['ok', undefined], ['ok', undefined], ['ok', undefined]]]);
   assertEquals(out.why, []);
   assert(out.lines === two.lines);
   assertEquals(JSON.stringify(two), before);
   // Already "some": the mark and the reason still go.
   const some = decemberYearIsNoEdit({ ...read('Edited: As of Dec 29, 2027'), worry: 'some' }, SENT);
   assertEquals(short(some), ['some', [], [['ok', undefined]]]);
});

// ── missing part ─────────────────────────────────────────────────────────────────────────────────────────

Deno.test('missing part: the real case of December 29, 2026', () => {
   const real = withMarks(
      [{ item: 'papers_history', mark: 'problem', why: 'GCash screenshots show an inconsistent or edited future timestamp of Dec 29, 2027 and miss most of the requested two months.' }],
      ["GCash screenshots show impossible timestamp 'As of Dec 29, 2027' across multiple images."],
      ['edited', 'missing']
   );
   const out = decemberYearIsNoEdit(real, '2026-12-29');
   assertEquals(out.worry, 'some');
   assertEquals(out.reasons, ['missing']);
   assertEquals(out.why, ['missing']);
   assertEquals(out.marks, [{ item: 'papers_history', mark: 'missing', why: real.marks![0].why, need: 'part' }]);
   assert(out.lines === real.lines);
});

Deno.test('missing part: the words say days are missing, or the reasons do and no other mark does', () => {
   const line = 'Wallet history: header says "As of Dec 29, 2027", a future date, a sign of editing';
   const part = read('Edited: header shows As of Dec 29, 2027 and days before Dec 5 are missing', [line, 'Only Dec 5 to Dec 12 is shown'], ['edited', 'missing']);
   assertEquals(short(decemberYearIsNoEdit(part, SENT)), ['some', ['missing'], [['missing', 'part']]]);
   // The words alone say it; "missing" is not among the reasons.
   const words = read('Edited: As of Dec 29, 2027; only Dec 5 to Dec 12 is shown');
   assertEquals(short(decemberYearIsNoEdit(words, SENT)), ['some', [], [['missing', 'part']]]);
   // The missing days are named only in a line: the read's own reason "missing" must not be lost.
   const inLine = read('Edited: the header says As of Dec 29, 2027', [LABEL_LINE, 'Only Dec 5 to Dec 12 is shown'], ['edited', 'missing']);
   assertEquals(short(decemberYearIsNoEdit(inLine, SENT)), ['some', ['missing'], [['missing', 'part']]]);
   // Another paper is the missing one: the history is ok.
   const other = withMarks(
      [{ item: 'wallet', mark: 'problem', why: 'Edited: the header says As of Dec 29, 2027' }, { item: 'slip', mark: 'missing', why: 'Only one payslip', need: 'part' }],
      [LABEL_LINE],
      ['edited', 'missing']
   );
   assertEquals(short(decemberYearIsNoEdit(other, SENT)), ['some', ['missing'], [['ok', undefined], ['missing', 'part']]]);
});
