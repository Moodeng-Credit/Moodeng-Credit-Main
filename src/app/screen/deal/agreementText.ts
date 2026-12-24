// The agreement they sign before the income questions and papers. PLAIN TEXT, and the same words live in the
// database (a test keeps the two equal): groups are separated by one blank line, the first line of a group is its
// heading, every following line is one point. No bullet characters, no apostrophes (the text goes into SQL).
// Never: a promise to delete, how a limit grows, "approved". A bill in another name is normal, and some checks are
// automatic, so the words must not say "everything is mine" or "a person decides".

// FIL: native check
export const AGREEMENT_TEXT: Record<'en' | 'fil', string> = {
   en: [
      'What I will send',
      'My answers about my pay and my bills',
      'Proof of income: payslips, or anything that shows what I earn',
      'A full month (30 days) of my GCash, Maya or bank history',
      'One recent bill, like electricity. Another name on it is okay',
      '',
      'My promise',
      'The payslips and history I send are my own',
      'Everything I send is real, complete and not edited',
      'I answer honestly',
      'Moodeng may check all of it',
      '',
      'What Moodeng does',
      'Uses it only to check my loan and keep my account safe',
      'Never sells it',
      'Closes my account if I send a fake paper',
      '',
      'The loan',
      'First loans are usually $15 with a 10% fee, so $16.50 to pay back',
      'Signing is not a loan yet. Moodeng checks everything first, then decides'
   ].join('\n'),
   fil: [
      'Ang ipapadala ko',
      'Mga sagot ko tungkol sa sweldo at mga bayarin ko',
      'Proof of income: payslip, o kahit anong nagpapakita ng kinikita ko',
      'Isang buong buwan (30 araw) ng GCash, Maya o bank history ko',
      'Isang bagong bill, tulad ng kuryente. Okay lang kung ibang pangalan ang nakasulat',
      '',
      'Ang pangako ko',
      'Sa akin ang payslip at history na ipapadala ko',
      'Totoo, kumpleto at hindi in-edit ang lahat ng ipapadala ko',
      'Tapat akong sasagot',
      'Puwedeng i-check ng Moodeng ang lahat ng ito',
      '',
      'Ang gagawin ng Moodeng',
      'Gagamitin lang ito para i-check ang loan ko at panatilihing ligtas ang account ko',
      'Hindi ito ibebenta kailanman',
      'Isasara ang account ko kapag nagpadala ako ng pekeng papel',
      '',
      'Ang loan',
      'Kadalasan $15 ang unang loan na may 10% fee, kaya $16.50 ang babayaran',
      'Hindi pa ito loan kapag pumirma ako. Iche-check muna ng Moodeng ang lahat bago magdesisyon'
   ].join('\n')
};

export type AgreementGroup = { heading: string; points: string[] };

/** The plain text as groups: blank lines split groups, the first line is the heading, the rest are points. */
export const parseAgreement = (text: string): AgreementGroup[] =>
   text
      .replace(/\r\n?/g, '\n')
      .split(/\n[ \t]*\n/)
      .map((group) =>
         group
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
      )
      .filter((lines) => lines.length > 0)
      .map(([heading, ...points]) => ({ heading, points }));
