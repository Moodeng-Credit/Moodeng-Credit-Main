// How close the name on a paper is to the name on their ID (George, 2026-12-18: "it can be a bit dissimilar right").
// The one rule for every paper. Pure, no I/O: the admin page reads this file too.
//
//   same       passes. Their first name and one more of their names, spelled right. Word order, a missing middle name,
//              initials ("LINA S VILLAR"), a hidden name ("LI** VI*****") and "Ma." for Maria are fine. So is a new
//              surname next to two of their names (a married name), and one slip next to three names spelled right
//              ("Corena" for "Corina").
//   close      the same, if a few letters were misread: one in a short word, two in a long one ("LIMA S VELLAR").
//              It never passes by itself (a sister can be one letter away) and nobody is asked about it: the name is
//              read a second time, then a person looks.
//   different  anything else. The first name counts most: a brother shares every other name.
//   null       nothing to compare: no name on one side, or one word that is not theirs.
import { nameWords, onlyTheirName } from './ownName.ts';

export type NameLevel = 'same' | 'close' | 'different';
type Word = { letters: string; masked: boolean };

/** Words a form prints beside the name box: a reader that takes the label for the name says nothing about whose it is. */
const LABEL_WORDS = new Set(
   (
      'name names full first last middle given surname customer client account holder owner member employee payee sender receiver recipient beneficiary ' +
      'signature the of and nama lengkap pelanggan pengirim penerima pangalan apelyido emri mbiemri klientit'
   ).split(' ')
);
/** Is there a name here at all, and not only a form's own label? */
export const isName = (s: string | null | undefined): s is string => {
   const w = nameWords(s ?? '');
   return w.length > 0 && !w.every((x) => LABEL_WORDS.has(x.letters));
};
const PARTICLES = new Set(['de', 'del', 'dela', 'la', 'las', 'los', 'delos', 'delas', 'jr', 'sr', 'ii', 'iii', 'iv', 'mr', 'mrs', 'ms']);
const words = (name: string): Word[] =>
   nameWords(name)
      .map((w) => (w.letters === 'ma' && !w.masked ? { ...w, letters: 'maria' } : w))
      .filter((w) => !PARTICLES.has(w.letters));

/** How many letters apart two words are (one changed, added or left out = 1). */
const lettersApart = (a: string, b: string): number => {
   let row = Array.from({ length: b.length + 1 }, (_, j) => j);
   for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
   }
   return row[b.length];
};
/** Letters that may be wrong in a word of this length. Three letters or fewer: none ("Ana" and "Eva" are two people). */
export const slipsAllowed = (length: number): number => (length < 4 ? 0 : length < 8 ? 1 : 2);

const fits = (paper: Word, own: string, slips: boolean): boolean =>
   paper.masked
      ? own.startsWith(paper.letters)
      : paper.letters === own || (slips && lettersApart(paper.letters, own) <= slipsAllowed(Math.min(paper.letters.length, own.length)));

const agrees = (paper: Word[], own: string[], slips: boolean): 'spelled' | 'slips' | null => {
   // Two of their names run together on the paper ("DELACRUZ", "MARIACRISTINA") are both of them.
   const spread = paper.flatMap((w): Word[] => {
      const i = w.masked ? -1 : own.findIndex((o, n) => n + 1 < own.length && w.letters === o + own[n + 1]);
      return i < 0 ? [w] : [{ letters: own[i], masked: false }, { letters: own[i + 1], masked: false }];
   });
   const left = [...own];
   let theirs = 0;
   let spelled = 0;
   let first = false;
   for (const w of spread) {
      const right = left.findIndex((o) => fits(w, o, false));
      const i = right >= 0 || !slips ? right : left.findIndex((o) => fits(w, o, true));
      if (i < 0) continue;
      theirs++;
      if (right >= 0) spelled++;
      if (left[i] === own[0]) first = true;
      left.splice(i, 1);
   }
   // Without their first name every word must be theirs ("Cristina Reyes" for Maria Cristina Reyes, never their brother).
   if (theirs < Math.min(2, spread.length, own.length) || !(first || theirs === spread.length)) return null;
   return spelled === theirs || (spelled >= 3 && theirs - spelled === 1) ? 'spelled' : 'slips';
};

export const nameLevel = (paper: string | null | undefined, idName: string | null | undefined): NameLevel | null => {
   if (!isName(paper)) return null;
   const p = words(paper);
   const own = words(idName ?? '').map((w) => w.letters);
   if (!p.length || !own.length) return null;
   const fit = agrees(p, own, false) ?? agrees(p, own, true);
   if (fit) return fit === 'spelled' ? 'same' : 'close';
   return p.length < 2 ? null : 'different';
};

/** "Jr", "Sr", "III": the same name in another generation is the father or the son. */
const generations = (name: string | null | undefined): string[] => (name ?? '').toLowerCase().match(/\b(jr|sr|ii|iii|iv)\b/g) ?? [];
/**
 * Theirs beyond doubt. Only for taking back an alarm about a name, never for raising one: the rule above says "same" AND
 * the stricter rule for one person's name on a line agrees (ownName.ts onlyTheirName): their first name and one more of
 * their names, no word that is not theirs, an initial only when it is one of theirs, nothing from hidden letters. And no
 * "Sr" or "III" that their ID does not carry. "Reyes", "C. Santos Reyes" and "Maria Teresa S. Reyes" are a brother's or
 * a sister's too: when in doubt, no. Pure.
 */
export const surelyTheirs = (paper: string | null | undefined, idName: string | null | undefined): boolean =>
   nameLevel(paper, idName) === 'same' && onlyTheirName(paper ?? '', idName) && generations(paper).every((g) => generations(idName).includes(g));
