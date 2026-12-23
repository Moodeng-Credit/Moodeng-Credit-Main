// Is the name printed on a paper or a bank line the borrower's own? Used by "What doesn't add up" (notAddingUp.ts), the pay
// card's check (payRoute.ts) and the check of the video answers (videoQuestions.ts). Pure: no I/O.
import { isJapanesePay } from './foreignPay.ts';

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
const saysPay = (text: string) => PAY_LINE.test(text) || isJapanesePay(text);
/** Words beside a name on a bank line: nobody's name. */
export const LINE_WORDS = new Set(
   'via from to instapay pesonet ref reference no number account acct transfer transferred mobile app online received sent money gcash maya paymaya bank'.split(' ')
);
/** More of them, only around one person's name: a transfer's other words, the banks, pay words and the small words of names. */
const AROUND_NAME = new Set(
   (
      'fund funds credit credited incoming inward deposit payment receive remittance bancnet interbank wallet on at by payroll salary sahod sweldo wage wages payout ' +
      'bpi bdo metrobank pnb rcbc landbank lbp unionbank ubp eastwest chinabank cbc gotyme seabank tonik cimb ' +
      'de del dela la las los jr sr ii iii iv mr mrs ms'
   ).split(' ')
);
const lineWords = (s: string): string[] =>
   plain(s)
      .split(/[^a-z0-9]+/)
      .flatMap((w) => (w ? [w === 'ma' ? 'maria' : w] : []));
/** One letter more, less or other ("Andrs", "Andres"): a reader's or a bank's slip. */
const oneLetterOff = (a: string, b: string): boolean => {
   if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
   let i = 0;
   while (i < a.length && a[i] === b[i]) i++;
   let j = 0;
   while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
   return Math.max(a.length, b.length) - i - j <= 1;
};
/**
 * Does this line name the borrower, and nobody else? Their first name must be on it, and every name on it must be one of
 * theirs, down to an initial: a brother, a sister or a mother shares the middle and last name ("Jo Santos Reyes", "Mrs
 * Santos Reyes" and "Santos Reyes Trading" are not Andres Santos Reyes). One slip of a letter is allowed beside three
 * whole words. Never from hidden letters. When in doubt, no. Pure.
 */
export const onlyTheirName = (line: string, name: string | null | undefined): boolean => {
   if (!name || /[a-z][*•●]|[*•●][a-z]/i.test(line)) return false;
   const own = lineWords(name).filter((w) => w.length > 1 && !AROUND_NAME.has(w));
   const all = lineWords(line);
   const printed = all.filter((w, i) => {
      if (!/^[a-z]+$/.test(w) || /^x+$/.test(w)) return false;
      // Maya is a wallet and a first name: right before one of their names it is somebody called Maya.
      if (own.includes(w) || (w === 'maya' && own.includes(all[i + 1]))) return true;
      return !LINE_WORDS.has(w) && !AROUND_NAME.has(w);
   });
   const whole = new Set(printed.filter((w) => own.includes(w)));
   const rest = [...new Set(printed)].filter((w) => !own.includes(w) && !(w.length === 1 && own.some((o) => o.startsWith(w))));
   const slip = rest.length === 1 && whole.size >= 3 ? own.find((w) => !whole.has(w) && oneLetterOff(w, rest[0])) : undefined;
   return whole.size >= 2 && (!rest.length || slip !== undefined) && (whole.has(own[0]) || slip === own[0]);
};
/**
 * The borrower's own name on an incoming bank line ("Andres Demo Reyes — Transfer"): money they moved themselves. Never on
 * a line that says payroll. The one rule for it: "What doesn't add up", the risk check, the pay card and the video answers
 * all ask here, so they never say two things about one payment. Pure.
 */
export const ownNameOnLine = (line: string, names: readonly (string | null | undefined)[]): boolean =>
   !saysPay(line) && names.some((name) => onlyTheirName(line, name));

/** A Philippine mobile number as its last ten digits ("+63 917 …", "0917…"), or null. */
const mobileKey = (s: string | null | undefined): string | null => /^(?:63|0)?(9\d{9})$/.exec((s ?? '').replace(/\D/g, ''))?.[1] ?? null;
/**
 * "Transfer from 0917… to 0918…" where the number it came FROM is one of the borrower's own: money they moved from another
 * wallet of theirs. GCash's PDF prints only numbers, so there the own-name rule has nothing to read. Never from a hidden
 * number. Pure.
 */
export const fromOwnNumber = (line: string, numbers: readonly (string | null | undefined)[]): boolean => {
   const sender = mobileKey(/\bfrom\s+(\+?\d[\d\s-]{8,14}\d)(?![\d*•●])/i.exec(line)?.[1]);
   return sender !== null && !saysPay(line) && numbers.some((n) => mobileKey(n) === sender);
};

const SAYS_EMPLOYER = /\b(employer|compan(?:y|ies)|salary|sahod|sweldo|payroll|wages?|boss|amo|manager|agency|(?:my|from) (?:work|job))\b/i;
const SAYS_OWN =
   /\b(my (?:own|other)|myself|own account|other account|another account|i (?:sent|send|transfer\w*|moved|withdrew|cash\w*)|from my)\b/i;
/** They say an employer sent this money, and not that they moved it themselves. Pure. */
export const saysEmployerSent = (said: string): boolean => SAYS_EMPLOYER.test(said) && !SAYS_OWN.test(said);
