// What each paper proves (George 2026-12-07: "a payslip isn't really income proof"). A payslip is the employer's
// paper SAYING what was earned; it does not show the money arriving. A GCash / bank history shows money LANDING, but
// not why. Income is only really proven when a paper that says the pay and a paper where it lands agree.
//
// Two identical copies: src/lib/evidence/docMeaning.ts (client) and supabase/functions/_shared/docMeaning.ts (server).
// src/test/docMeaningSync.test.ts checks they are byte-identical, so this file imports nothing. Pure, no I/O.
// Not wired to any prompt or screen yet.

/** What kind of evidence a paper is. says = someone's word for the pay; lands = money seen arriving; record = an official record. */
export type DocRole = 'says' | 'lands' | 'record' | 'none';

/** The claim ids (claims.ts CLAIM_IDS) a paper can move. */
export type DocClaim =
   | 'job'
   | 'job_start'
   | 'pay'
   | 'pay_lands'
   | 'payday'
   | 'business'
   | 'side_income'
   | 'bills'
   | 'debts'
   | 'betting'
   | 'gaming';

/** Every reader doc type (incomeDocs.ts Extracted doc_type), plus a certificate of employment and a bill. */
export type DocMeaningType =
   | 'payslip'
   | 'coe'
   | 'gig_earnings'
   | 'seller_payout'
   | 'freelance_earnings'
   | 'gcash_history'
   | 'maya_history'
   | 'bank_statement'
   | 'sss_contributions'
   | 'business_permit'
   | 'remittance'
   | 'bill'
   | 'other';

export type DocMeaning = {
   role: DocRole;
   /** Team wording, lower case for the middle of a sentence ("payslip", "GCash history"). */
   label: string;
   shows: string[];
   not_shown: string[];
   claims: DocClaim[];
};

const PLATFORM_SHOWS = ["the platform's count of what was earned"];
const PLATFORM_NOT_SHOWN = ['that the money arrived', 'costs'];
const HISTORY_SHOWS = [
   'money that really arrived',
   'when it arrived',
   'who sent it',
   'spending',
   'lenders',
   'betting',
   'game top-ups',
   'bills'
];
const HISTORY_NOT_SHOWN = ['why money came in (pay, family, a loan) unless the sender matches the employer'];
const HISTORY_CLAIMS: DocClaim[] = ['pay_lands', 'payday', 'side_income', 'bills', 'debts', 'betting', 'gaming'];

export const DOC_MEANING: Record<DocMeaningType, DocMeaning> = {
   payslip: {
      role: 'says',
      label: 'payslip',
      shows: ["the employer's paper", 'pay before and after deductions', 'each deduction', 'the pay period', 'sometimes the hire date'],
      not_shown: ['that the money arrived', 'that the job still exists'],
      claims: ['job', 'job_start', 'pay', 'payday', 'debts']
   },
   coe: {
      role: 'says',
      label: 'certificate of employment',
      shows: ['the employer confirms the job', 'the start date', 'the stated salary'],
      not_shown: ['that pay arrived', 'deductions'],
      claims: ['job', 'job_start', 'pay']
   },
   gig_earnings: {
      role: 'says',
      label: 'rider or driver earnings',
      shows: PLATFORM_SHOWS,
      not_shown: PLATFORM_NOT_SHOWN,
      claims: ['job', 'pay', 'side_income']
   },
   seller_payout: {
      role: 'says',
      label: 'shop payout',
      shows: PLATFORM_SHOWS,
      not_shown: PLATFORM_NOT_SHOWN,
      claims: ['business', 'pay', 'side_income']
   },
   freelance_earnings: {
      role: 'says',
      label: 'freelance earnings',
      shows: PLATFORM_SHOWS,
      not_shown: PLATFORM_NOT_SHOWN,
      claims: ['job', 'pay', 'side_income']
   },
   gcash_history: { role: 'lands', label: 'GCash history', shows: HISTORY_SHOWS, not_shown: HISTORY_NOT_SHOWN, claims: HISTORY_CLAIMS },
   maya_history: { role: 'lands', label: 'Maya history', shows: HISTORY_SHOWS, not_shown: HISTORY_NOT_SHOWN, claims: HISTORY_CLAIMS },
   bank_statement: { role: 'lands', label: 'bank statement', shows: HISTORY_SHOWS, not_shown: HISTORY_NOT_SHOWN, claims: HISTORY_CLAIMS },
   sss_contributions: {
      role: 'record',
      label: 'SSS record',
      shows: ['a government record', 'which employer paid in', 'for how many months'],
      not_shown: ['take-home pay', 'that the job continues after the last month'],
      claims: ['job', 'job_start']
   },
   business_permit: {
      role: 'record',
      label: 'business permit',
      shows: ['the business exists', 'since when'],
      not_shown: ['what it earns'],
      claims: ['business']
   },
   remittance: {
      role: 'lands',
      label: 'remittance',
      shows: ['money from family or abroad'],
      not_shown: ['earned income (it is support, not pay)'],
      claims: ['side_income']
   },
   bill: {
      role: 'record',
      label: 'bill',
      shows: ['a monthly cost', 'who is billed'],
      not_shown: ['income'],
      claims: ['bills']
   },
   other: { role: 'none', label: 'other paper', shows: ['nothing we can count'], not_shown: [], claims: [] }
};

/** The meaning of a type; anything unknown is 'other'. Pure. */
export const docMeaningOf = (type: string): DocMeaning =>
   DOC_MEANING[(Object.prototype.hasOwnProperty.call(DOC_MEANING, type) ? type : 'other') as DocMeaningType];

export type IncomeLevel = 'none' | 'says_only' | 'lands_only' | 'says_and_lands' | 'agrees';
export type IncomeStrength = { level: IncomeLevel; says: string[]; lands: string[]; gap: string | null };
export type IncomeDoc = { type: string; monthly_php?: number | null; employer?: string | null; sender?: string | null };

/** How far apart the said pay and the landed pay may be, as a share of the said pay (exactly 25% still agrees). */
export const AGREE_SHARE = 0.25;

/** ₱18,000. Pure. */
export const pesos = (n: number): string => `₱${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const listOf = (items: string[]) =>
   items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
const labels = (types: string[]) => listOf(types.map((t) => docMeaningOf(t).label));
const amount = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const highest = (docs: IncomeDoc[]) =>
   docs.reduce<number | null>((m, d) => {
      const n = amount(d.monthly_php);
      return n !== null && (m === null || n > m) ? n : m;
   }, null);
const unique = (xs: string[]) => [...new Set(xs)];

const SUFFIX = /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|opc)\b/g;
const nameKey = (s: string) =>
   s
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .replace(SUFFIX, ' ')
      .replace(/\s+/g, ' ')
      .trim();
/** Loose company-name match: one name inside the other once case, punctuation and Inc/Corp/Ltd are dropped. Pure. */
export const sameCompany = (a: string, b: string): boolean => {
   const x = nameKey(a);
   const y = nameKey(b);
   return !!x && !!y && (x.includes(y) || y.includes(x));
};

/**
 * How strong the income evidence is, from the papers read. Levels:
 *  - none: no paper that says the pay and none where money lands.
 *  - says_only / lands_only: only one kind (a remittance alone is lands_only: family support, not pay).
 *  - says_and_lands: both kinds, but the amounts differ by more than 25% of the said pay, or cannot be compared
 *    (a missing or zero monthly amount, or the only money landing is a remittance).
 *  - agrees: both kinds and the monthly amounts within 25% of the said pay.
 * Several papers of one kind: the highest monthly amount of each kind is compared. A remittance is never compared
 * with pay. Employer and sender never change the level; a sender that does not fit the employer is named in the gap.
 * Pure.
 */
export const incomeStrength = (docs: IncomeDoc[]): IncomeStrength => {
   const sayDocs = docs.filter((d) => docMeaningOf(d.type).role === 'says');
   const landDocs = docs.filter((d) => docMeaningOf(d.type).role === 'lands');
   const payLands = landDocs.filter((d) => d.type !== 'remittance');
   const says = unique(sayDocs.map((d) => d.type));
   const lands = unique(landDocs.map((d) => d.type));
   if (!says.length && !lands.length) return { level: 'none', says, lands, gap: 'Nothing yet that says the pay or shows it landing.' };
   if (!lands.length) return { level: 'says_only', says, lands, gap: `${capital(labels(says))} only: not yet seen landing in an account.` };
   if (!says.length) {
      return payLands.length
         ? { level: 'lands_only', says, lands, gap: 'Money lands, but no paper says what it is for.' }
         : { level: 'lands_only', says, lands, gap: 'Remittance only: family support, not pay.' };
   }
   const said = highest(sayDocs);
   if (!payLands.length) {
      const what = said !== null ? `${capital(labels(says))} says ${pesos(said)}` : `${capital(labels(says))} in`;
      return { level: 'says_and_lands', says, lands, gap: `${what}, but only family support is seen landing, not the pay.` };
   }
   const landed = highest(payLands);
   if (said === null || landed === null) {
      return {
         level: 'says_and_lands',
         says,
         lands,
         gap: `${capital(labels(says))} and ${labels(lands)} in, but the amounts can't be compared yet.`
      };
   }
   if (Math.abs(landed - said) > AGREE_SHARE * said) {
      return {
         level: 'says_and_lands',
         says,
         lands,
         gap: `${capital(labels(says))} says ${pesos(said)}, the account shows ${pesos(landed)} landing.`
      };
   }
   const employer = sayDocs.map((d) => d.employer).find((e): e is string => typeof e === 'string' && e.trim().length > 0);
   const senders = payLands.map((d) => d.sender).filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
   const fits = !employer || !senders.length || senders.some((s) => sameCompany(s, employer));
   return {
      level: 'agrees',
      says,
      lands,
      gap: fits ? null : `Amounts agree, but the money comes from ${senders[0]}, not the employer ${employer.trim().replace(/\.+$/, '')}.`
   };
};

/** One team-facing line ("Income: payslip only. Not yet seen landing in an account."). Never "no income proof". Pure. */
export const incomeProofLine = (s: IncomeStrength): string => {
   const says = labels(s.says);
   const lands = labels(s.lands);
   const sentence = (gap: string | null) => (gap ? ` ${capital(gap.replace(/^[^:]*:\s*/, ''))}` : '');
   switch (s.level) {
      case 'none':
         return 'Income: nothing yet that says the pay or shows it landing.';
      case 'says_only':
         return `Income: ${says} only.${sentence(s.gap)}`;
      case 'lands_only':
         return `Income: ${lands} only.${sentence(s.gap)}`;
      case 'says_and_lands':
         return `Income: ${says} and ${lands}. ${s.gap ?? 'The amounts do not match yet.'}`;
      case 'agrees':
         return `Income: ${says} and ${lands} agree.${s.gap ? ` ${s.gap}` : ''}`;
   }
};

/** The one shared definition of "income proof" for every AI reader. Not wired to any prompt yet. */
export const INCOME_DEFINITIONS = `DEFINITIONS (use these words the same way every time)
- Stated income: what the person told us they earn. A claim, nothing more.
- Gross pay: pay before anything is taken out. Net pay (take-home): what is left after deductions. Compare what they said with BOTH, and say which one it is close to: close to either one fits. A half-month payslip is half a month of pay: say so when you put it next to a monthly figure.
- Deductions: tax and government contributions (SSS, PhilHealth, Pag-IBIG) are normal. Loan repayments and cash advances taken from pay are DEBT, and must be named as debt.
- A paper that SAYS the pay (payslip, certificate of employment, platform earnings): the employer's or platform's word for what was earned. It does not show the money arriving.
- A paper where money LANDS (GCash, Maya or bank history): money that really arrived, when and from whom. It does not say why it came unless the sender is the employer.
- Income proof is complete only when: (1) the person states an income, (2) a paper says it, (3) the same money is seen landing, from a sender that fits the job, on the paydays claimed, and (4) the numbers add up: gross minus deductions equals net, and net is close to what lands.
- When a part is missing, say which part ("payslip only, not seen landing"), never just "no income proof" or "income proof looks good".
- Money from family, a loan landing in the account, or the person's own cash put in is NOT pay.`;
