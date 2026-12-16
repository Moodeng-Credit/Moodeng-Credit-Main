// Is the name printed on a paper or a bank line the borrower's own? Used by "What doesn't add up" (notAddingUp.ts) and by
// the check of the video answers (videoQuestions.ts). Pure: no I/O.
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const MASK = /[*•●]|x{3,}/;
/** A name's words; a masked one ("NI*** PA****") keeps only the letters before the mask. Pure. */
export const nameWords = (name: string): Array<{ letters: string; masked: boolean }> =>
   plain(name)
      .split(/[\s,.]+/)
      .flatMap((w) => {
         const masked = MASK.test(w);
         const letters = (masked ? w.split(MASK)[0] : w).replace(/[^a-z]/g, '');
         return letters.length > (masked ? 0 : 1) ? [{ letters, masked }] : [];
      });

/** A payroll line often prints the worker's own name next to these: then the name says nothing about the sender. */
const PAY_LINE = /\b(payroll|salary|sahod|sweldo|wages?|pay\s?out|credit memo)\b/i;
/**
 * The borrower's own name on an incoming bank line ("Andres Demo Reyes — Transfer"): two whole words of one of their
 * names, so a spelling slip in a third changes nothing. Never from hidden letters, and never on a line that says payroll.
 * Pure.
 */
export const ownNameOnLine = (line: string, names: readonly (string | null | undefined)[]): boolean => {
   if (PAY_LINE.test(line)) return false;
   const printed = new Set(nameWords(line).flatMap((w) => (!w.masked && w.letters.length > 2 ? [w.letters] : [])));
   return names.some((name) => {
      const own = new Set(nameWords(name ?? '').flatMap((w) => (!w.masked && w.letters.length > 2 ? [w.letters] : [])));
      return [...own].filter((w) => printed.has(w)).length >= 2;
   });
};

const SAYS_EMPLOYER = /\b(employer|compan(?:y|ies)|salary|sahod|sweldo|payroll|wages?|boss|amo|manager|agency|(?:my|from) (?:work|job))\b/i;
const SAYS_OWN =
   /\b(my (?:own|other)|myself|own account|other account|another account|i (?:sent|send|transfer\w*|moved|withdrew|cash\w*)|from my)\b/i;
/** They say an employer sent this money, and not that they moved it themselves. Pure. */
export const saysEmployerSent = (said: string): boolean => SAYS_EMPLOYER.test(said) && !SAYS_OWN.test(said);
