import { describe, expect, it } from 'vitest';

import {
   type FollowupRead,
   idNameForAi,
   ownNameIsNotAnother,
   type PrintedName,
   toFollowupRead
} from '../../supabase/functions/_shared/callFollowups';
import { nameLevel, surelyTheirs } from '../../supabase/functions/_shared/nameLevel';

// A nickname in the app, papers in the name on their ID (2026-12-29): the reader of a proof link took a person's own
// payslips for somebody else's, called it serious and asked what they are to their own name. The reader is told the
// name on the ID now, and what it still calls another name is held against that name by the name rules we have
// (nameLevel.ts: nameLevel, and surelyTheirs for taking an alarm back) and against what our own copy read on the
// papers. A third name is flagged exactly as before, and so is anything that is not sure: a surname alone, an initial,
// a person the reader left out, a paper our own copy read no name on. Every name here is made up.
const ID = 'Maria Lourdes Santos Reyes';
const ON_PAPER = 'MARIA LOURDES S. REYES';
const LINES = [
   `Payslips: Nov 1-15 and Nov 16-30, net ₱12,400 each, under ${ON_PAPER} instead of applicant Mayang`,
   'Statement: salary lands on the 15th and 30th, fits'
];
type Read = FollowupRead & { why?: string[]; named?: string[] };
const nameWhy = (name: string) => `The payslip is in the name ${name}, not the applicant Mayang.`;
/** What the reader said: another person's name on the payslips, and which name it meant. */
const flagged = (named: string[] | undefined, over: Partial<Read> = {}): Read => ({
   lines: LINES,
   worry: 'serious',
   why: ['other_name'],
   reasons: ['other_name'],
   ...(named ? { named } : {}),
   // As in the real case: the reader gave the reason and the worry, and marked no paper.
   marks: [
      { item: 'slip', mark: 'ok' },
      { item: 'bank', mark: 'ok' }
   ],
   ...over
});
/** What our own copy of the papers read: their name on the payslips, hidden letters on the history. */
const COPY: PrintedName[] = [
   { name: 'REYES, MARIA LOURDES S.', item: 'slip' },
   { name: 'MA*** LO***** R****' },
   { name: null },
   { name: 'Account name' }
];
const back = (read: Read, printed: PrintedName[] = COPY, id: string | null = ID) => ownNameIsNotAnother(read, id, printed);
/** The three things that make the database call a link a problem (app_private.link_mark). */
const alarms = (r: FollowupRead & { why?: string[] }) => ({
   serious: r.worry === 'serious',
   otherName: [...(r.why ?? []), ...(r.reasons ?? [])].includes('other_name'),
   problem: (r.marks ?? []).some((m) => m.mark === 'problem')
});
const NONE = { serious: false, otherName: false, problem: false };
/** Exactly what the reader said, only without the names it listed: they are never saved. */
const asSaid = (read: Read) => {
   const { named: _named, ...rest } = read;
   return rest;
};

describe('a paper in the name on their ID is their own', () => {
   it('a nickname in the app and payslips in the ID name: no other name, no problem mark, no worry', () => {
      const out = back(flagged([ON_PAPER]));
      expect(alarms(out)).toEqual(NONE);
      expect(out.worry).toBe('none');
      expect(out.marks).toEqual([
         { item: 'slip', mark: 'ok' },
         { item: 'bank', mark: 'ok' }
      ]);
      // The team is told why, next to the read.
      expect(out.checks?.some((c) => c.tone === 'good' && !c.red && !c.ask && c.text.includes('is the name on their ID'))).toBe(true);
      expect('named' in out).toBe(false);
   });

   it('the same name in another word order, without the middle name, with their initial or "Ma."', () => {
      for (const name of [
         'REYES, MARIA LOURDES SANTOS',
         'Maria Lourdes Reyes',
         'Maria L. Reyes',
         'Ma. Lourdes S. Reyes',
         'maria lourdes santos reyes',
         'Maria Reyes'
      ]) {
         const out = back(flagged([name]));
         expect([name, alarms(out), out.worry]).toEqual([name, NONE, 'none']);
      }
      // Two papers, both in their name.
      expect(alarms(back(flagged([ON_PAPER, 'Maria Lourdes Reyes'])))).toEqual(NONE);
   });

   it('the reader gave the reason and no "problem": taken back without our own copy too', () => {
      const marks: Read['marks'] = [
         { item: 'slip', mark: 'ok' },
         { item: 'bank', mark: 'ok' }
      ];
      for (const printed of [COPY, []]) {
         const out = back(flagged([ON_PAPER], { marks }), printed);
         expect([alarms(out), out.worry, out.marks]).toEqual([NONE, 'none', marks]);
      }
   });

   it('a third name is flagged exactly as before', () => {
      for (const name of ['Carlo Santos Reyes', 'Jonah Velasco']) {
         const read = flagged([name]);
         for (const printed of [COPY, [], [{ name, item: 'slip' }]]) expect(back(read, printed)).toEqual(asSaid(read));
      }
   });

   it('two names of which one is not theirs: nothing changes', () => {
      const read = flagged([ON_PAPER, 'Carlo Santos Reyes']);
      expect(back(read)).toEqual(asSaid(read));
   });

   it('nobody’s ID on file: nothing changes', () => {
      const read = flagged([ON_PAPER]);
      for (const none of [null, '', '   ']) expect(back(read, COPY, none)).toEqual(asSaid(read));
   });

   it('a name a letter off is not passed by itself: nothing changes', () => {
      for (const name of ['Maria Reyez', 'Marla Reyes']) {
         const read = flagged([name]);
         expect(back(read)).toEqual(asSaid(read));
      }
   });

   it('the reader named no name, or only a form’s label: nothing changes', () => {
      for (const named of [undefined, [], ['Name'], ['Employee name']]) {
         const read = flagged(named);
         expect(back(read)).toEqual(asSaid(read));
      }
   });

   it('a read with no other name in it comes back as it was, also when it lists names', () => {
      const fine: Read = { lines: ['Payslips: whole of November, fits'], worry: 'none', marks: [{ item: 'slip', mark: 'ok' }] };
      expect(back(fine)).toEqual(fine);
      const bill: Read = {
         lines: ['Bill: Meralco, in the name of Jonah Velasco'],
         worry: 'serious',
         why: ['bill_name'],
         reasons: ['bill_name']
      };
      expect(back(bill)).toEqual(bill);
      for (const why of [undefined, [], ['missing'], ['bill_name'], ['other']]) {
         const read = flagged([ON_PAPER], { why, reasons: why });
         expect(back(read)).toEqual(asSaid(read));
      }
   });
});

describe('theirs beyond doubt, or the alarm stays', () => {
   it('their first name and one more of their names, and no word that is not theirs', () => {
      for (const name of [
         ON_PAPER,
         'REYES, MARIA LOURDES SANTOS',
         'Maria Reyes',
         'Ma. Lourdes Reyes',
         'Maria L. Reyes',
         'María Lourdes Reyes'
      ])
         expect([name, surelyTheirs(name, ID)]).toEqual([name, true]);
   });

   it('one word that is not on their ID, and it is not theirs: a title, a note, a number, a letter off, another script', () => {
      for (const name of [
         'Mrs. Maria L. Reyes',
         'Maria Lourdez Santos Reyes',
         'Maria Reyes 2nd',
         'Maria Santos Reyes 3rd',
         'Maria Reyes To',
         'Maria Reyes Maya',
         'Maria S. Reyes (payslips)',
         'Maria Reyes 田中太郎',
         'Maria Reyes Junior'
      ]) {
         expect([name, surelyTheirs(name, ID)]).toEqual([name, false]);
         const read = flagged([name]);
         expect(back(read, [])).toEqual(asSaid(read));
      }
   });

   it('a surname alone, an initial with the surname, their second name, hidden letters, a married name: the one name rule passes them, taking an alarm back does not', () => {
      for (const name of [
         'Reyes',
         'REYES, C.',
         'C. SANTOS REYES',
         'M. SANTOS REYES',
         'Santos Reyes',
         'Lourdes Reyes',
         'Maria',
         'MA*** RE***',
         'MARIALOURDES REYES',
         'Maria Lourdes Reyes Dela Cruz',
         'MARIA LOURDES S REYES OR CARLO S REYES'
      ]) {
         expect([name, nameLevel(name, ID), surelyTheirs(name, ID)]).toEqual([name, 'same', false]);
         const read = flagged([name]);
         expect(back(read)).toEqual(asSaid(read));
      }
   });

   it('another person, nothing to compare, or nobody’s ID: never', () => {
      for (const [name, id] of [
         ['Carlo Santos Reyes', ID],
         ['Jonah Velasco', ID],
         ['Maria Reyes and Carlo Reyes', ID],
         ['', ID],
         [ON_PAPER, ''],
         [ON_PAPER, null],
         // One word on the ID: nothing is sure.
         ['Suharti', 'Suharti']
      ] as const)
         expect([name, id, surelyTheirs(name, id)]).toEqual([name, id, false]);
   });

   it('two people who share their first names are two people', () => {
      // By the one name rule a paper of the one passes for the other; an alarm is not taken back on that.
      const [one, other] = ['Rosa Mia Dantes Villar', 'Rosa Mia Ocampo Luna'];
      expect([nameLevel(other, one), surelyTheirs(other, one)]).toEqual(['same', false]);
      const read = flagged([other]);
      expect(back(read, [], one)).toEqual(asSaid(read));
   });

   it('a father "Sr" and his son "Jr" are two people, on the paper and in our own copy', () => {
      const [son, father] = ['Ramon Jr Dizon Velasco', 'RAMON D. VELASCO SR.'];
      expect([nameLevel(father, son), surelyTheirs(father, son)]).toEqual(['same', false]);
      expect([
         surelyTheirs('Ramon Dizon Velasco III', son),
         surelyTheirs('Ramon Dizon Velasco', son),
         surelyTheirs('RAMON D. VELASCO JR.', son)
      ]).toEqual([false, false, true]);
      // A plain ID name and a paper with "Sr" or "Jr": the other generation.
      expect([
         surelyTheirs('Ramon Dizon Velasco Sr', 'Ramon Dizon Velasco'),
         surelyTheirs('Ramon Dizon Velasco Jr.', 'Ramon Dizon Velasco')
      ]).toEqual([false, false]);
      const read = flagged([father]);
      for (const printed of [[], [{ name: father, item: 'slip' }]]) expect(back(read, printed, son)).toEqual(asSaid(read));
      // The reader names only the son, our own copy read the father on a payslip: nothing is taken back.
      const own = flagged(['RAMON D. VELASCO JR.']);
      expect(back(own, [{ name: father, item: 'slip' }], son)).toEqual(asSaid(own));
      // The son's ID says "Jr" and the paper does not: that can be the father, nothing is taken back.
      const plain = flagged(['Ramon Dizon Velasco']);
      for (const printed of [[], [{ name: 'Ramon Dizon Velasco', item: 'slip' }]]) expect(back(plain, printed, son)).toEqual(asSaid(plain));
   });
});

describe('what our own copy read on the papers', () => {
   it('a name on a payslip or history that is not theirs: the reader left a person out, nothing is taken back', () => {
      for (const other of [
         'Carlo Santos Reyes',
         'Jonah Velasco',
         'Marla Reyes',
         'Carlo',
         'CA*** RE***',
         // Passed by the one name rule, but not sure enough here.
         'Santos Reyes',
         'Maria Lourdes Reyes Dela Cruz'
      ]) {
         const read = flagged([ON_PAPER]);
         for (const where of [{ item: 'bank' }, { item: 'slip' }, {}])
            expect([other, back(read, [...COPY, { name: other, ...where }])]).toEqual([other, asSaid(read)]);
      }
   });

   it('a name our own copy cannot judge is not theirs: another script, letters hidden with x', () => {
      const read = flagged([ON_PAPER]);
      for (const name of ['田中太郎', 'Мария Рейес', 'MARxx REYxx', 'Maria Reyes 2nd'])
         expect([name, back(read, [{ name: ON_PAPER, item: 'slip' }, { name }])]).toEqual([name, asSaid(read)]);
   });

   it('a paper marked "problem": a person looks, whatever its sentence says and whatever our own copy read', () => {
      for (const why of [
         nameWhy(ON_PAPER),
         'The payslips are in a different name than the applicant.',
         'Payslip is in another name and from a different employer than stated.',
         'Payslip name is not theirs; it is his brother’s.',
         'The GCash screenshot is under someone else, Pedro Gomez.',
         'One payslip is his wife’s.',
         'Both 2 payslips are in another name.',
         'It is not the paper we asked for.',
         ''
      ]) {
         const marks: Read['marks'] = [
            { item: 'slip', mark: 'problem', ...(why ? { why } : {}) },
            { item: 'bank', mark: 'ok' }
         ];
         const read = flagged([ON_PAPER], { marks });
         for (const printed of [COPY, [], [{ name: ON_PAPER, item: 'slip' }]])
            expect([why, back(read, printed)]).toEqual([why, asSaid(read)]);
         for (const more of ['edited', 'numbers', 'other', 'gambling', 'missing']) {
            const also = flagged([ON_PAPER], { marks, why: ['other_name', more], reasons: ['other_name', more] });
            expect(back(also)).toEqual(asSaid(also));
         }
      }
   });

   it('a line that doubts who they are by more than the name: nothing is taken back', () => {
      for (const line of [
         'Company ID: name Maria L. Reyes but birth year 1961 and photo of an older man',
         'The selfie does not look like the ID photo',
         'Signature differs from the one on the ID'
      ]) {
         const read = flagged([ON_PAPER], { lines: [LINES[0], line] });
         expect([line, back(read)]).toEqual([line, asSaid(read)]);
      }
   });

   it('the reader names only their name, but a sentence is about a third person on a paper we read no name on: nothing is taken back', () => {
      for (const why of [
         `The ID is in the name Carlo Santos Reyes, not ${ID}.`,
         `The ID is in the name Carlo Santos Reyes, not ${ON_PAPER}.`,
         'Belongs to Carlo Santos Reyes.',
         ''
      ]) {
         const marks: Read['marks'] = [
            { item: 'slip', mark: 'ok' },
            { item: 'id', mark: 'problem', ...(why ? { why } : {}) }
         ];
         const read = flagged([ON_PAPER], { marks });
         expect([why, back(read)]).toEqual([why, asSaid(read)]);
      }
   });

   it('another reason is left: it stays, and no mark is touched', () => {
      for (const more of ['edited', 'numbers', 'other', 'gambling']) {
         const why = ['other_name', more];
         const read = flagged([ON_PAPER], { why, reasons: why });
         const out = back(read);
         expect([more, out.marks, out.reasons]).toEqual([more, read.marks, [more]]);
      }
   });
});

describe('what is left of the worry when the name was their own', () => {
   const left = (why: string[], over: Partial<Read> = {}) => {
      const out = back(flagged([ON_PAPER], { why, reasons: why, ...over }));
      return [out.worry, out.why ?? [], out.reasons ?? []];
   };

   it('another reason is left: serious becomes a worry to check, and the reason stays', () => {
      expect(left(['other_name', 'missing'])).toEqual(['some', ['missing'], ['missing']]);
      expect(left(['numbers', 'other_name', 'other'])).toEqual(['some', ['numbers', 'other'], ['numbers', 'other']]);
      expect(left(['other_name', 'missing'], { worry: 'some' })).toEqual(['some', ['missing'], ['missing']]);
   });

   it('betting or editing is left: it stays serious', () => {
      expect(left(['other_name', 'gambling'])).toEqual(['serious', ['gambling'], ['gambling']]);
      expect(left(['edited', 'other_name'])).toEqual(['serious', ['edited'], ['edited']]);
   });

   it('the name was the only reason: no worry is left, also when it was only "some"', () => {
      expect(left(['other_name'])[0]).toBe('none');
      expect(left(['other_name'], { worry: 'some' })[0]).toBe('none');
   });

   it('a line that speaks of betting or editing keeps the worry, whatever the reasons say', () => {
      for (const line of [
         'Statement: 9 Casino Plus cash-ins in Oct, ₱2,350 total',
         'Payslip: the net pay looks edited, the fonts differ',
         'No gambling seen, but the net pay looks edited.',
         'No gambling. The fonts on the payslip differ.',
         'No bank statement was sent; the payslip looks altered.',
         'No editing signs; 9 Casino Plus cash-ins in Oct.'
      ]) {
         const out = back(flagged([ON_PAPER], { lines: [LINES[0], line] }));
         expect([line, out.worry]).toEqual([line, 'serious']);
         expect([...(out.why ?? []), ...(out.reasons ?? [])]).not.toContain('other_name');
      }
   });

   it('a line that only says there is none is no hint', () => {
      for (const line of [
         'No gambling seen.',
         'No gambling or editing signs seen.',
         'No signs of editing or tampering.',
         'Statement shows no casino or betting transactions.',
         'Without any bets, salary lands on the 15th.'
      ])
         expect([line, back(flagged([ON_PAPER], { lines: [LINES[0], line] })).worry]).toEqual([line, 'none']);
   });

   it('a name that looks like a hint is none, as long as it is written the way the reader listed it', () => {
      const [id, paper] = ['Editha Cruz Santos', 'EDITHA C. SANTOS'];
      const read = (line: string): Read => ({
         lines: [line],
         worry: 'serious',
         why: ['other_name'],
         reasons: ['other_name'],
         named: [paper],
         marks: [{ item: 'slip', mark: 'ok' }]
      });
      const out = back(read(`Payslips: under ${paper} instead of applicant Edz`), [{ name: paper, item: 'slip' }], id);
      expect([out.worry, out.marks]).toEqual(['none', [{ item: 'slip', mark: 'ok' }]]);
      // "No editing, but …": what comes after the comma is a finding of its own.
      for (const line of [
         'No editing, but casino deposits seen',
         'No signs of editing, and gambling transfers found',
         'No payslip, but gambling transfers seen'
      ])
         expect([line, back(flagged([ON_PAPER], { lines: [LINES[0], line] })).worry]).toEqual([line, 'serious']);
      // Written another way the word stays in the line: the worry is kept, to be safe.
      expect(back(read('Payslips: under Editha Santos instead of applicant Edz'), [{ name: paper, item: 'slip' }], id).worry).toBe(
         'serious'
      );
   });

   it('a missing paper stays missing, an unseen one unseen', () => {
      const marks: Read['marks'] = [
         { item: 'slip', mark: 'ok' },
         { item: 'bank', mark: 'missing', why: 'Only the first half of November.', need: 'part' },
         { item: 'bill', mark: 'unseen' }
      ];
      expect(back(flagged([ON_PAPER], { marks })).marks).toEqual(marks);
   });

   it('the lines are the reader’s own words: never changed', () => {
      expect(back(flagged([ON_PAPER])).lines).toEqual(LINES);
   });
});

describe('the names the reader lists', () => {
   it('are taken off its answer, and never when it lists none', () => {
      const raw = { lines: ['x'], worry: 'serious', why: ['other_name'] };
      expect(toFollowupRead({ ...raw, other_names: [` ${ON_PAPER} `, 'Carlo Santos Reyes'] })?.named).toEqual([
         ON_PAPER,
         'Carlo Santos Reyes'
      ]);
      // A list we cannot read whole is no list: an entry that is no text, more than five, or one too long to be a name.
      const broken = [
         [ON_PAPER, { name: 'Pedro Gomez' }],
         [ON_PAPER, ''],
         [ON_PAPER, 7, null],
         Array(6).fill(ON_PAPER),
         [`${ON_PAPER} ${'x'.repeat(80)}`]
      ];
      for (const none of [undefined, [], 'MARIA', [' ', 3], ...broken])
         expect('named' in toFollowupRead({ ...raw, other_names: none })!).toBe(false);
      // Nothing else about the read changes.
      expect(toFollowupRead(raw)).toEqual({ lines: ['x'], worry: 'serious', why: ['other_name'] });
   });
});

describe('what the reader is told', () => {
   it('nobody’s ID on file: nothing at all', () => {
      for (const none of [null, undefined, '', '   ']) expect(idNameForAi(none)).toBe('');
   });

   it('the name on their ID, on one line, as data', () => {
      const told = idNameForAi(`  ${ID}  `);
      expect(told.startsWith(`NAME ON THEIR ID (we checked the ID): "${ID}".`)).toBe(true);
      expect(told.includes('\n')).toBe(false);
      // What makes a name theirs is said the way the name rule has it: the first name and one more.
      expect(told).toContain('their first name and one more of their names');
      expect(told).toContain('"other_names"');
      // A strange value stays inside its quotes, and a long one is cut.
      expect(idNameForAi('A "B"\nC')).toContain('"A \\"B\\"\\nC"');
      expect(idNameForAi('x'.repeat(500)).length).toBeLessThan(1200);
   });
});
