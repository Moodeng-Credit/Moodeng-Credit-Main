import { deductionType, isLoanLine } from '../../../../supabase/functions/_shared/deductionType';

// Short names for payslip deduction lines, for the team to read. A payslip prints "SSS CONTRIBUTION EMPLOYEE SHARE" or
// "HDMF MPL (RPY)"; the card says "SSS" or "Pag-IBIG loan". Display only: what a line counts as is still decided by
// deductionType and isLoanLine, and a short name is given only when it agrees with that. Pure.

const SSS = /\bsss\b|\bsocial\s*security\b/i;
const PAGIBIG = /\bpag[\s-]?ibig\b|\bhdmf\b/i;
const GSIS = /\bgsis\b/i;

/** Which loan it is, when the line says so. */
const loanKind = (s: string): string =>
   /\bcalamity\b/i.test(s)
      ? 'calamity loan'
      : /\bemergency\b/i.test(s)
        ? 'emergency loan'
        : /\bsalary\b|\bsloan\b/i.test(s)
          ? 'salary loan'
          : 'loan';

/** Words that say nothing more than "this is the employee's contribution". */
const FILLER = new Set(
   'contribution contributions contrib cont employee employees ee emp share premium premiums mandatory fund less deduction deductions the of'.split(
      ' '
   )
);
/** A government line: the words that name it, and the words that may come with it. Anything else printed = keep the print. */
const GOV: { name: string; own: RegExp; with?: Set<string> }[] = [
   { name: 'SSS provident fund', own: /^(?:sss|mysss|mpf|wisp|provident)$/, with: new Set(['mpf', 'wisp', 'provident']) },
   { name: 'SSS', own: /^(?:sss|social|security|system)$/ },
   { name: 'PhilHealth', own: /^(?:philhealth|phil|health|phic|medicare|nhip|insurance)$/ },
   { name: 'Pag-IBIG', own: /^(?:pagibig|pag|ibig|hdmf)$/ },
   { name: 'GSIS', own: /^gsis$/ },
   { name: 'Tax', own: /^(?:tax|taxes|withholding|witholding|withheld|wtax|wht|bir|income|current|w|h)$/ }
];

const words = (s: string): string[] =>
   s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);

/** Small words that stay small inside a name. */
const SMALL = new Set('for of and the in to de a'.split(' '));
/** Words that stay in capitals when a line printed in capitals is calmed. */
const KEPT = new Set('sss gsis hdmf phic bir hmo id mp2 mpf wisp ewa ee er'.split(' '));

/** "CASH ADVANCE" → "Cash Advance". A line that is not all capitals stays as printed; so does one word alone ("SSSEE"): it may be a code. */
function calm(label: string): string {
   const s = label.trim();
   if (!/[A-Z]/.test(s) || /[a-z]/.test(s) || !/\s/.test(s)) return s;
   let first = true;
   return s.replace(/[A-Z0-9]+/g, (w) => {
      const low = w.toLowerCase();
      const out = KEPT.has(low) || (w.length <= 2 && !SMALL.has(low)) ? w : SMALL.has(low) && !first ? low : w.charAt(0) + low.slice(1);
      first = false;
      return out;
   });
}

/** The name the team reads for one deduction line. */
export function shortName(label: string): string {
   const s = label.trim();
   if (!s) return s;
   if (isLoanLine(s)) {
      if (SSS.test(s)) return `SSS ${loanKind(s)}`;
      if (PAGIBIG.test(s)) return `Pag-IBIG ${loanKind(s)}`;
      if (GSIS.test(s)) return `GSIS ${loanKind(s)}`;
      return calm(s);
   }
   if (deductionType(s) !== 'government') return calm(s);
   const all = words(s);
   for (const g of GOV) {
      const own = all.filter((w) => g.own.test(w));
      if (!own.length || (g.with && !own.some((w) => g.with?.has(w)))) continue;
      if (all.every((w) => g.own.test(w) || FILLER.has(w))) return g.name;
   }
   return calm(s);
}

/** The names of several lines, each once, in the order printed. */
export function shortNames(labels: string[]): string[] {
   const out: string[] = [];
   for (const l of labels) {
      const name = shortName(l);
      if (name && !out.includes(name)) out.push(name);
   }
   return out;
}

/** True when a short name differs from what is printed, so the printed words are worth showing on hover. */
export const renamed = (labels: string[]): boolean => labels.some((l) => shortName(l) !== l.trim());
