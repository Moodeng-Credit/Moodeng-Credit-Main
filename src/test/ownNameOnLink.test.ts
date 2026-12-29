import { describe, expect, it } from 'vitest';

import { type FollowupRead, ownNameIsNotAnother, toFollowupRead } from '../../supabase/functions/_shared/callFollowups';

// A nickname in the app, papers in the name on their ID (2026-12-29): the reader of a proof link took a person's own
// payslips for somebody else's, called it serious and asked what they are to their own name. The reader is told the
// name on the ID now, and what it still calls another name is held against that name by the one name rule
// (nameLevel.ts, whoseName). A third name is flagged exactly as before. Every name here is made up.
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
   marks: [
      { item: 'slip', mark: 'problem', why: nameWhy(named?.[0] ?? ON_PAPER) },
      { item: 'bank', mark: 'ok' }
   ],
   ...over
});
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
      const out = ownNameIsNotAnother(flagged([ON_PAPER]), ID);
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

   it('the same name in another word order, without the middle name, with initials or "Ma."', () => {
      for (const name of [
         'REYES, MARIA LOURDES SANTOS',
         'Maria Lourdes Reyes',
         'Maria L. Reyes',
         'Ma. Lourdes S. Reyes',
         'maria lourdes santos reyes'
      ]) {
         const out = ownNameIsNotAnother(flagged([name]), ID);
         expect([name, alarms(out), out.worry]).toEqual([name, NONE, 'none']);
      }
      // Two papers, both in their name.
      expect(alarms(ownNameIsNotAnother(flagged([ON_PAPER, 'Maria Lourdes Reyes']), ID))).toEqual(NONE);
   });

   it('a third name is flagged exactly as before', () => {
      for (const name of ['Carlo Santos Reyes', 'Jonah Velasco']) {
         const read = flagged([name]);
         expect(ownNameIsNotAnother(read, ID)).toEqual(asSaid(read));
      }
   });

   it('two names of which one is not theirs: nothing changes', () => {
      const read = flagged([ON_PAPER, 'Carlo Santos Reyes']);
      expect(ownNameIsNotAnother(read, ID)).toEqual(asSaid(read));
   });

   it('nobody’s ID on file: nothing changes', () => {
      const read = flagged([ON_PAPER]);
      for (const none of [null, '', '   ']) expect(ownNameIsNotAnother(read, none)).toEqual(asSaid(read));
   });

   it('a name a letter off is not passed by itself: nothing changes', () => {
      for (const name of ['Maria Reyez', 'Marla Reyes']) {
         const read = flagged([name]);
         expect(ownNameIsNotAnother(read, ID)).toEqual(asSaid(read));
      }
   });

   it('the reader named no name, or only a form’s label: nothing changes', () => {
      for (const named of [undefined, [], ['Name'], ['Employee name']]) {
         const read = flagged(named);
         expect(ownNameIsNotAnother(read, ID)).toEqual(asSaid(read));
      }
   });

   it('a read with no other name in it comes back as it was', () => {
      const fine: Read = { lines: ['Payslips: whole of November, fits'], worry: 'none', marks: [{ item: 'slip', mark: 'ok' }] };
      expect(ownNameIsNotAnother(fine, ID)).toEqual(fine);
      const bill: Read = {
         lines: ['Bill: Meralco, in the name of Jonah Velasco'],
         worry: 'serious',
         why: ['bill_name'],
         reasons: ['bill_name']
      };
      expect(ownNameIsNotAnother(bill, ID)).toEqual(bill);
   });
});

describe('what is left of the worry when the name was their own', () => {
   const left = (why: string[], over: Partial<Read> = {}) => {
      const out = ownNameIsNotAnother(flagged([ON_PAPER], { why, reasons: why, ...over }), ID);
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
         'Payslip: the net pay looks edited, the fonts differ'
      ]) {
         const out = ownNameIsNotAnother(flagged([ON_PAPER], { lines: [LINES[0], line] }), ID);
         expect([line, out.worry]).toEqual([line, 'serious']);
         expect([...(out.why ?? []), ...(out.reasons ?? [])]).not.toContain('other_name');
      }
   });

   it('a mark that also speaks of editing, a made-up paper or a contradiction stays a problem', () => {
      for (const why of [
         `The payslip is in the name ${ON_PAPER} and the net pay looks edited: the fonts differ.`,
         `In the name ${ON_PAPER}, and the paper looks fake.`,
         `The name is ${ON_PAPER}; the employer contradicts what they told us.`
      ]) {
         const out = ownNameIsNotAnother(flagged([ON_PAPER], { marks: [{ item: 'slip', mark: 'problem', why }] }), ID);
         expect(out.marks).toEqual([{ item: 'slip', mark: 'problem', why }]);
      }
   });

   it('a missing paper stays missing, an unseen one unseen', () => {
      const marks: Read['marks'] = [
         { item: 'slip', mark: 'problem', why: nameWhy(ON_PAPER) },
         { item: 'bank', mark: 'missing', why: 'Only the first half of November.', need: 'part' },
         { item: 'bill', mark: 'unseen' }
      ];
      expect(ownNameIsNotAnother(flagged([ON_PAPER], { marks }), ID).marks).toEqual([{ item: 'slip', mark: 'ok' }, marks[1], marks[2]]);
   });

   it('the lines are the reader’s own words: never changed', () => {
      expect(ownNameIsNotAnother(flagged([ON_PAPER]), ID).lines).toEqual(LINES);
   });
});

describe('the names the reader lists', () => {
   it('are taken off its answer, and never when it lists none', () => {
      const raw = { lines: ['x'], worry: 'serious', why: ['other_name'] };
      expect(toFollowupRead({ ...raw, other_names: [` ${ON_PAPER} `, '', 7, null, 'Carlo Santos Reyes'] })?.named).toEqual([
         ON_PAPER,
         'Carlo Santos Reyes'
      ]);
      for (const none of [undefined, [], 'MARIA', [' ', 3]]) expect('named' in toFollowupRead({ ...raw, other_names: none })!).toBe(false);
      // Nothing else about the read changes.
      expect(toFollowupRead(raw)).toEqual({ lines: ['x'], worry: 'serious', why: ['other_name'] });
   });
});
