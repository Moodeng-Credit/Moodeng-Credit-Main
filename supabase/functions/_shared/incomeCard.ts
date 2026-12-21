// The proof-of-income card gives ONE answer (2026-12-15: half a month of pay showed "2+ months ✅" and "Regular
// income ✅" next to "no regular deposit", with "✅ Looks good — approve?" above "income is not fully verified").
// A tick used to mean "no problem found". Now ✅ = the paper shows it, ⚪ = not shown yet, 🟠🔴 = a problem.
// Words and ticks only: the verdict, the score, the risk and auto-approve never read any of this.

type Check = { key: string; label: string; status: 'pass' | 'warn' | 'fail' | 'skip'; notes: string[] };

export type CardEvidence = {
   /** Months of pay or history the paper covers; null = not printed. */
   months: number | null;
   /** Pay seen arriving: the payslip's net pay found in a history, or a regular deposit in this one. */
   paySeenLanding: boolean;
   /** The repayment was really compared with an income figure. */
   affordCompared: boolean;
   /** One half of a month's pay: the other payslip is still to come. */
   halfMonth: boolean;
};

/** 2 months, with the same quarter-month slack the history rule uses. */
const MONTHS_SHOWN = 1.75;

const span = (months: number) => {
   if (months >= 0.95) return `about ${Math.round(months * 10) / 10} month${months >= 1.05 ? 's' : ''}`;
   const weeks = Math.max(1, Math.round(months * 4.3));
   return `about ${weeks} week${weeks === 1 ? '' : 's'}`;
};

/** A tick nothing on the paper backs up becomes "not shown yet", with why. Problems (🟠🔴) stay as they are. Pure. */
export const honestChecks = <T extends Check>(checks: T[], e: CardEvidence): T[] =>
   checks.map((c) => {
      if (c.status !== 'pass') return c;
      const notShown = (why: string): T => ({ ...c, status: 'skip', notes: [why, ...c.notes] });
      if (c.key === 'recent' && (e.months == null || e.months < MONTHS_SHOWN))
         return notShown(e.months == null ? 'Not shown yet: no dates to count' : `Not shown yet: this covers ${span(e.months)}`);
      if (c.key === 'income' && !e.paySeenLanding) return notShown('Not shown yet: no pay seen arriving in a bank or GCash');
      if (c.key === 'afford' && !e.affordCompared) return notShown('Not compared: no loan amount or no income figure');
      return c;
   });

/** What is still needed before the income is proven, in the team's words. Empty = proven. Pure. */
export const missingProof = (e: CardEvidence): string[] => [
   ...(e.halfMonth ? ['the other payslip'] : []),
   ...(e.paySeenLanding ? [] : ['their pay arriving in a bank or GCash']),
   ...(!e.halfMonth && (e.months == null || e.months < MONTHS_SHOWN) ? ['2+ months of history'] : [])
];

/** The card's first line. `line` is what the checks concluded; it may not say "approve" while something is missing. Pure. */
export const oneAnswer = (line: string, o: { looksGood: boolean; decided: boolean; missing: string[] }) => {
   if (!o.missing.length) return line;
   const list = o.missing.join(' + ');
   // Already decided by a rule (a small step approves itself): say what it was decided without.
   if (o.decided) return `${line}\n⚪ Income not proven yet. Missing: ${list}`;
   return o.looksGood ? `⏳ NOT PROVEN YET. Missing: ${list}` : `${line} · Missing: ${list}`;
};

/** The ticks, with the reason next to anything that is not ✅. Pure. */
export const checkLines = (checks: Check[]) =>
   checks
      .map((c) => {
         const icon = c.status === 'pass' ? '✅' : c.status === 'warn' ? '🟠' : c.status === 'skip' ? '⚪' : '🔴';
         return `${icon} ${c.label}${(c.status === 'skip' || (c.status === 'warn' && c.key === 'income')) && c.notes[0] ? `: ${c.notes[0].replace(/^Not /, 'not ')}` : ''}`;
      })
      .join('\n');

// ---- What else they sent (Emma, 2026-12-15: "it never takes expenses into account", "can it show he never gave his
// password?"). Each send was judged alone, so a payslip card said nothing about the bank history we already had.

/** A bank or wallet history, this send's or an earlier one. Amounts in its own currency. */
export type HistoryOnFile = {
   name: string;
   from: string | null;
   to: string | null;
   currency: string;
   moneyIn: number;
   moneyOut: number;
   lowest: number | null;
   accountLast4: string | null;
   deposits: Array<{ amount: number; text: string }>;
};
/** The history step on the loan request (borrower_statements). `unlock`: how its locked PDF was opened. */
export type StatementOnFile = { app: string | null; from: string | null; to: string | null; unlock: string | null; locked: boolean };

const amount = (currency: string, n: number) => `${currency === 'PHP' ? '₱' : `${currency} `}${Math.round(n).toLocaleString('en-US')}`;
const dates = (from: string | null, to: string | null) => (from && to ? ` (${from} to ${to})` : '');
const APP: Record<string, string> = { gcash: 'GCash', maya: 'Maya', bank: 'Bank' };

/** One line per paper already on file, with whether a locked one was opened. Pure. */
export const onFileLines = (histories: HistoryOnFile[], statements: StatementOnFile[]): string[] => [
   ...histories.map(
      (h) =>
         `🏦 ${h.name}${dates(h.from, h.to)}: ${amount(h.currency, h.moneyIn)} in, ${amount(h.currency, h.moneyOut)} out${h.lowest != null ? `, lowest balance ${amount(h.currency, h.lowest)}` : ''}`
   ),
   ...statements.map((s) => {
      const name = APP[s.app ?? ''] ?? s.app ?? 'History';
      if (s.unlock === 'typed') return `🔓 ${name}${dates(s.from, s.to)}: opened with the password they typed. We never save it, so the file still asks you for one.`;
      if (s.unlock === 'standard') return `🔓 ${name}${dates(s.from, s.to)}: opened with the app's standard password. The file still asks you for one.`;
      if (s.unlock === 'failed' || s.locked) return `🔒 ${name}: STILL LOCKED. They have not given a password that opens it.`;
      return `📱 ${name}${dates(s.from, s.to)}: read`;
   })
];

/**
 * Almost nothing stays in the account. Said, never a warning: money passes straight through most wallets (30 of 48
 * histories in Nov-Dec 2026), so it only means the history does not show spare money.
 */
const SPENT_SHARE = 0.95;

/** "Can afford" also looks at money going out. A problem already found is never softened. Pure. */
export const withMoneyOut = <T extends Check>(checks: T[], histories: HistoryOnFile[]): T[] =>
   checks.map((c) => {
      if (c.key !== 'afford' || c.status === 'warn' || c.status === 'fail') return c;
      const seen = histories.filter((h) => h.moneyIn > 0);
      if (!seen.length) return { ...c, status: 'skip', notes: ['Not shown yet: only compared with their pay, no history of money going out', ...c.notes] };
      const tight = seen.find((h) => h.moneyOut >= h.moneyIn * SPENT_SHARE);
      return tight
         ? {
              ...c,
              status: 'skip',
              notes: [`Not shown yet: ${tight.name} shows ${amount(tight.currency, tight.moneyOut)} of ${amount(tight.currency, tight.moneyIn)} going out again`, ...c.notes]
           }
         : c;
   });

export type PayslipOnCard = { employer: string | null; net: number | null; accountLast4: string | null; joined: string | null; currency: string };

const DAY = 86_400_000;
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4);

/**
 * The payslip names the account it pays into, and we have that account's history from a time they already worked
 * there: no deposit from the employer and none near the net pay is worth a question. Not proof of a fake (pay can
 * have gone elsewhere then), so it is a note for the team, never a gate. Null = fine, or can't tell. Pure.
 */
export const payAccountGap = (slip: PayslipOnCard, histories: HistoryOnFile[]): string | null => {
   const joined = slip.joined ? Date.parse(slip.joined) : NaN;
   if (!slip.accountLast4 || !slip.net || !slip.employer || !Number.isFinite(joined)) return null;
   const names = words(slip.employer).filter((w) => !['solutions', 'corporation', 'company', 'services', 'philippines', 'incorporated', 'group'].includes(w));
   const same = histories.filter((h) => h.accountLast4 === slip.accountLast4 && h.currency === slip.currency && h.from && h.to);
   for (const h of same) {
      const from = Date.parse(h.from!);
      // A whole pay cycle, all of it after they were hired (with a month for the first pay to arrive).
      if (Date.parse(h.to!) - from < 27 * DAY || joined + 31 * DAY > from) continue;
      const seen = h.deposits.some((d) => Math.abs(d.amount - slip.net!) <= slip.net! * 0.1 || names.some((n) => words(d.text).includes(n)));
      if (!seen)
         return `Payslip pays into the account ending ${slip.accountLast4}, but that account's ${h.name} history${dates(h.from, h.to)} shows no deposit from ${slip.employer} and none near ${amount(h.currency, slip.net)}. Ask for a screenshot of the deposit.`;
   }
   return null;
};

/** The gap above, shown on the "Regular income" line. Pure. */
export const withPayAccountGap = <T extends Check>(checks: T[], gap: string | null): T[] =>
   gap ? checks.map((c) => (c.key === 'income' && c.status !== 'fail' ? { ...c, status: 'warn', notes: [gap, ...c.notes] } : c)) : checks;
