// Made-up people only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { billNameIsNotSerious, overTheLimit, plainNotes, toFollowupRead, toItemMarks, unseenWhenLeftOut } from './callFollowups.ts';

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

Deno.test('more files than one read takes: the oldest are left out, the answers to our questions last', () => {
   const photos = (n: number, over: Record<string, string> = {}) =>
      Array.from({ length: n }, (_, i) => ({ path: `${over.ask ?? 'p'}/${i}`, mime: 'image/jpeg', ...over }));
   const left = (files: Parameters<typeof overTheLimit>[0], max?: number) => [...overTheLimit(files, max)];
   assertEquals(left(photos(20)), []);
   assertEquals(left(photos(23)), ['p/0', 'p/1', 'p/2']);
   assertEquals(left([...photos(2, { ask: 'q1' }), ...photos(21)]), ['p/0', 'p/1', 'p/2']);
   assertEquals(left(photos(22, { ask: 'q1' })), ['q1/0', 'q1/1']);
   // A kind the AI cannot read takes no place.
   assertEquals(left([...photos(20), ...photos(5, { mime: 'video/mp4' })]), []);
   assertEquals(left(photos(3), 2), ['p/0']);
});

Deno.test('a paper with a file left out is never missing: a person reads that file', () => {
   const marks = [
      { item: 'a', mark: 'missing' as const, need: 'part' as const, why: 'only Dec' },
      { item: 'b', mark: 'ok' as const },
      { item: 'c', mark: 'problem' as const, why: 'x' },
      { item: 'd', mark: 'missing' as const }
   ];
   const [a, ...rest] = unseenWhenLeftOut(marks, new Map([['a', 1], ['b', 2], ['c', 1]])); // prettier-ignore
   assertEquals(a, {
      item: 'a',
      mark: 'unseen',
      why: '1 of its files was not read by the AI (too many or too big for one read). Read it by hand.'
   });
   assertEquals(rest, marks.slice(1));
   assertEquals(
      unseenWhenLeftOut(marks, new Map([['d', 2]]))[3].why,
      '2 of its files were not read by the AI (too many or too big for one read). Read them by hand.'
   );
   assertEquals(unseenWhenLeftOut(marks, new Map()), marks);
});
