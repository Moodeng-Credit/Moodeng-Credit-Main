// The same checks for every paper, however it was sent: loan form, proof link, sign-up, Messenger (George, 2026-12-18).
//
//   name    a payslip must show a name. Any name on a paper must be theirs (nameLevel.ts). A name that does not match is
//           read a second time first (secondName.ts). Bills and medical papers may be in another name: the app asks whose.
//   recent  how old the paper is.
//   real    not made with AI, not saved by a photo editor, not a file another account sent.
//   made up a test name, a day still to come, an example address (paperFake.ts): what can't be real on this one paper.
//   loans   every loan a payslip lists, also the ones it could not take from the pay. Shown to the team, never a hold.
//
// `hold` = the checks that failed. It never turns anyone down: with telegram_bot_settings.paper_checks on, the paper waits
// for a person, whose approval settles it (app_private.paper_held). Pure: the admin page reads this file too.
import { isLoanLine } from './deductionType.ts';
import { isName, type NameLevel, nameLevel } from './nameLevel.ts';
import type { NotLooked } from './notLooked.ts';
import { madeUpSigns, manilaDay, type Printed } from './paperFake.ts';

export const PAPER_CHECKS_SWITCH = 'paper_checks';
/** The one "sample" word that is not printed on the paper but stands in its file (samplePaper.ts madeWithChatGpt). */
export const MADE_WITH_CHATGPT = 'Made with ChatGPT';
export const madeWithTool = (words: readonly string[] | undefined): string | null => (words?.[0] === MADE_WITH_CHATGPT ? 'ChatGPT' : null);
export type HoldCode = 'no_name' | 'name_other' | 'name_unsure' | 'business_name' | 'old' | 'edited' | 'reused' | 'sample' | 'made_up';
/** The second read of the name. `second` = the name it saw; unsure = it did not settle it. */
export type NameRead = { first: string; second: string | null; says: 'theirs' | 'other' | 'unsure' };
export type LoanLine = { label: string; amount: number; taken: boolean };
export type PaperChecks = {
   v: 1;
   hold: HoldCode[];
   name: { on: string | null; id: string | null; level: NameLevel | null; read?: NameRead };
   /** Only with 'old': the last day it covers. */
   ends?: string;
   /**
    * What the file itself says ("labelled as AI-made", "saved by Photoshop"). With 'edited' it holds the paper. Without it
    * (an unreadable photo between the pages of a money history, withFileTag) it is only told to the team.
    */
   made_with?: string;
   /** Only with 'sample': what is printed on it (samplePaper.ts). */
   sample?: string[];
   /**
    * Names, dates and addresses that can't be real (paperFake.ts), in the team's words. With 'made_up' they hold the paper. Without
    * it (an unreadable photo between the pages of a money history) they are only told to the team, like the tag above.
    */
   made_up?: string[];
   /**
    * A look at it got no answer (notLooked.ts). Not in `hold`: that waits for a person and tells the borrower so, and this is our failure. But
    * nothing says yes by itself while it is there (app_private.papers_not_looked), and a later look takes it away.
    */
   not_looked?: NotLooked;
   /** Found by that later look, which decides nothing: a person does. */
   late_find?: true;
   /**
    * Balances that do not follow in the text of the PDF itself (printedBreaks.ts), never what our reader may have copied wrong. A link with one is
    * for a person (app_private.link_signs). Not in `hold`: the loan form has its own rule for a history.
    */
   numbers?: string[];
   /** Payslips that list loans: pesos taken from this pay, and due but not taken. */
   loans?: { taken: number; not_taken: number; lines: LoanLine[] };
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const DAY = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The days a paper stays good after the last day on it. Histories have their own rule (a month, up to about now). */
export const GOOD_DAYS: Readonly<Record<string, number>> = {
   payslip: 75,
   gig_earnings: 75,
   seller_payout: 75,
   freelance_earnings: 75,
   remittance: 75,
   other: 75, // a bill, by its due date
   sss_contributions: 150 // an employer posts a month weeks later
};
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v));
/** The last day on the paper, or null when none is printed. Pure. */
export const lastDay = (extracted: unknown): string | null => {
   const x = obj(extracted);
   const due = list(x.fields).filter((f) => f.key === 'due_date').map((f) => f.value);
   return [x.period_end, ...list(x.slips).map((s) => s.period_end), ...due].filter(isDay).sort().pop() ?? null;
};

/** Screens of an app print "10 December" with no year, and the reader has to guess one. */
const APP_SCREENS = new Set(['remittance', 'gig_earnings', 'seller_payout', 'freelance_earnings']);
/** The year was guessed, and one year later is a day just before they sent it: a wrong guess, not an old paper. Pure. */
const yearGuessed = (type: string | null, x: Json, ends: string, sentAt: number, good: number): boolean => {
   if (!APP_SCREENS.has(type ?? '')) return false;
   const printed = [...list(x.transactions), ...list(x.fields)].some((l) => `${str(l.source_text) ?? ''} ${str(l.value) ?? ''}`.includes(ends.slice(0, 4)));
   const next = Date.parse(`${Number(ends.slice(0, 4)) + 1}${ends.slice(4)}`);
   return !printed && next <= sentAt + DAY && sentAt - next <= good * DAY;
};

/** Every loan on a payslip: taken from the pay, and listed as not taken. Pure. */
export const loansOn = (extracted: unknown): PaperChecks['loans'] | null => {
   const p = obj(obj(extracted).payslip);
   const of = (v: unknown, taken: boolean): LoanLine[] =>
      list(v).flatMap((l) => {
         const label = str(l.label);
         return label && typeof l.amount === 'number' && l.amount > 0 && (!taken || isLoanLine(label)) ? [{ label, amount: l.amount, taken }] : [];
      });
   const lines = [...of(list(p.deduction_lines).length ? p.deduction_lines : p.deduction_sections, true), ...of(p.undeducted, false)];
   const sum = (taken: boolean) => round2(lines.reduce((n, l) => n + (l.taken === taken ? l.amount : 0), 0));
   return lines.length ? { taken: sum(true), not_taken: sum(false), lines } : null;
};

const RANK: Record<NameLevel, number> = { same: 0, close: 1, different: 2 };
type Named = { on: string | null; level: NameLevel | null };
/** The name on a paper against their ID. A remittance: they may be the sender or the receiver. Two accounts: the worse. Pure. */
export const paperName = (docType: string | null, extracted: unknown, idName: string | null): Named => {
   const x = obj(extracted);
   const named = (on: string | null): Named => ({ on: isName(on) ? on : null, level: nameLevel(on, idName) });
   const pick = (all: Named[], worst: boolean) =>
      all.filter((n) => n.level).sort((a, b) => (RANK[a.level!] - RANK[b.level!]) * (worst ? -1 : 1))[0] ?? all.find((n) => n.on) ?? { on: null, level: null };
   if (docType === 'remittance') {
      const sides = list(x.fields).filter((f) => /sender|receiver|recipient|beneficiary|remitter/i.test(`${f.key} ${f.label}`));
      return pick([x.holder_name, ...sides.map((f) => f.value)].map((v) => named(str(v))), false);
   }
   return pick([x.holder_name, ...list(x.accounts).map((a) => a.holder_name)].map((v) => named(str(v))), true);
};

const NAME_NEEDED = new Set(['payslip', 'coe', 'salary_notice', 'contract']);
export type ChecksInput = {
   docType: string | null;
   extracted: unknown;
   /** The name on their ID check; null = not checked yet, so no name is compared. */
   idName: string | null;
   sentAt: number;
   /** Not given = what the reader kept on the paper itself (secondName.ts withSecondName). */
   read?: NameRead | null;
   madeWith?: string | null;
   reused?: boolean;
   /** What is printed on it, as the shared reader copied it (samplePaper.ts). Not given = it did not look. */
   printed?: readonly Printed[] | null;
};
/** Nothing on it was read: no name, no date. */
const UNREAD: PaperChecks = { v: 1, hold: [], name: { on: null, id: null, level: null } };
/**
 * A paper our reader could not use still says who made its file (George, 2026-12-29: two receipts drawn by an AI came
 * through without a word, because one receipt is "not a proof of income" and nobody looked at the file after that).
 * `hold` false = only told: a photo between the pages of a money history would hold back the whole history. Pure.
 */
export const withFileTag = (madeWith: string | null | undefined, hold = true): PaperChecks | null =>
   madeWith ? { ...UNREAD, hold: hold ? ['edited'] : [], made_with: madeWith } : null;

/** Adds what can't be real on it. Nothing found = as it was. `hold` false = only told, as with the file's tag. Pure. */
export const withMadeUp = (c: PaperChecks | null, signs: readonly string[], hold = true): PaperChecks | null => {
   if (!signs.length) return c;
   const base: PaperChecks = c ?? UNREAD;
   return { ...base, hold: hold ? [...base.hold.filter((h) => h !== 'made_up'), 'made_up'] : base.hold, made_up: signs.slice(0, 5) };
};

export const paperChecks = (i: ChecksInput): PaperChecks | null => {
   const x = obj(i.extracted);
   const signs = madeUpSigns({ docType: i.docType, extracted: x, printed: i.printed, sentDay: manilaDay(i.sentAt), account: i.idName });
   if (x.readable === false) return withMadeUp(withFileTag(i.madeWith), signs);
   const type = i.docType ?? str(x.doc_type);
   const kept = obj(x.name_read);
   const read = i.read ?? (str(kept.first) && str(kept.says) ? (kept as NameRead) : null);
   // A bill, a prescription: another name on it is normal, and the app asks whose it is.
   const name = type === 'other' ? { on: null, level: null } : paperName(type, x, i.idName);
   const hold: HoldCode[] = [];
   if (type === 'business_permit') {
      if (name.level === 'different' || name.level === 'close') hold.push('business_name');
   } else if (!name.on) {
      if (NAME_NEEDED.has(type ?? '')) hold.push('no_name');
   } else if (name.level === 'different' && read?.says !== 'unsure') hold.push('name_other');
   else if (name.level === 'different' || name.level === 'close') hold.push('name_unsure');
   // One word that is not one of theirs.
   else if (!name.level && i.idName && NAME_NEEDED.has(type ?? '')) hold.push('name_unsure');
   const ends = lastDay(x);
   const good = GOOD_DAYS[type ?? ''];
   const old = ends != null && good != null && i.sentAt - Date.parse(ends) > good * DAY && !yearGuessed(type, x, ends, i.sentAt, good);
   if (old) hold.push('old');
   if (i.madeWith) hold.push('edited');
   if (i.reused) hold.push('reused');
   const loans = type === 'payslip' ? loansOn(x) : null;
   return withMadeUp({
      v: 1,
      hold,
      name: { ...name, id: i.idName, ...(read ? { read } : {}) },
      ...(old ? { ends: ends as string } : {}),
      ...(i.madeWith ? { made_with: i.madeWith } : {}),
      ...(loans ? { loans } : {})
   }, signs);
};

/** The checks of a paper that says itself it is a sample: also when nothing else on it could be read. Pure. */
export const withSample = (c: PaperChecks | null, words: string[]): PaperChecks => {
   const base: PaperChecks = c ?? UNREAD;
   return { ...base, hold: [...base.hold.filter((h) => h !== 'sample'), 'sample'], sample: words.slice(0, 5) };
};

/** Nothing open = without it. Pure. */
export const withNotLooked = (c: PaperChecks | null, open: NotLooked | null): PaperChecks | null => {
   if (!open && !c?.not_looked) return c;
   const { not_looked: _was, ...rest } = c ?? UNREAD;
   return open ? { ...rest, not_looked: open } : rest;
};

/**
 * A later look at a saved paper (after their ID check, a run over old papers) compares the name again but does not open the
 * file. What the file and the print said when it came stays. Pure.
 */
export const keepFound = (now: PaperChecks | null, before: unknown): PaperChecks | null => {
   const was = obj(before);
   const held = (code: HoldCode) => Array.isArray(was.hold) && was.hold.includes(code);
   const words = (v: unknown) => (Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string') : []);
   let out = now;
   const tag = str(was.made_with);
   if (tag && !out?.made_with) {
      const base: PaperChecks = out ?? UNREAD;
      out = { ...base, hold: held('edited') && !base.hold.includes('edited') ? [...base.hold, 'edited'] : base.hold, made_with: tag };
   }
   const signs = words(was.made_up);
   if (signs.length) out = withMadeUp(out, [...new Set([...(out?.made_up ?? []), ...signs])], held('made_up') || !!out?.hold.includes('made_up'));
   const sample = words(was.sample);
   if (sample.length && !out?.sample) {
      const base: PaperChecks = withSample(out, sample);
      // Only told, not held (a history page): that stays too.
      out = held('sample') ? base : { ...base, hold: base.hold.filter((h) => h !== 'sample') };
   }
   const numbers = words(was.numbers);
   if (numbers.length && !out?.numbers) out = { ...(out ?? UNREAD), numbers };
   if (was.not_looked && !out?.not_looked) out = withNotLooked(out, was.not_looked as NotLooked);
   return was.late_find === true ? { ...(out ?? UNREAD), late_find: true } : out;
};

/** The AI stamp in a file's tag, as fileMarkers words it. A maker's own name ("carries a … tag") has its own rule. Pure. */
export const isAiStamp = (madeWith: string | null | undefined): boolean => /labelled as AI-made/i.test(madeWith ?? '');
/** What a stamped paper means and what to do, for the team. Never for the borrower. */
export const AI_STAMP_WORDS = 'the photo file says an AI made or redrew it. A photo enhancer like Remini leaves the same stamp: ask for the original photo';

const cut = (s: string) => (s.length > 60 ? `${s.slice(0, 59).trimEnd()}…` : s);
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** "2025-11-30" → "Nov 30, 2025". */
const dayWords = (d: string) => (isDay(d) ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : d);
/** The names, dates and addresses that can't be real, as one part of a line: no capital, no full stop. Null = none. Pure. */
export const madeUpWords = (c: Pick<PaperChecks, 'made_up'>): string | null =>
   c.made_up?.length ? c.made_up.map((s) => `${s.charAt(0).toLowerCase()}${s.slice(1).replace(/\.$/, '')}`).join('; ') : null;
/** A paper that may not be real at all: red for the team, not only "a person must look". Pure. */
export const looksUnreal = (c: Pick<PaperChecks, 'hold' | 'made_with' | 'made_up'>): boolean => c.hold.includes('sample') || !!c.made_up?.length || isAiStamp(c.made_with);
/** The failed checks, in the team's words. Pure. */
export const holdWords = (c: PaperChecks): string[] =>
   c.hold.map((code) => {
      const on = cut(c.name.on ?? '');
      switch (code) {
         case 'no_name':
            return 'no name on it';
         case 'name_other':
            return `the name on it is ${on}, not ${cut(c.name.id ?? 'theirs')}`;
         case 'name_unsure':
            return c.name.read?.second && c.name.read.second !== on
               ? `the name is hard to read: ${on} or ${cut(c.name.read.second)}`
               : `the name on it is spelled ${on}, their ID says ${cut(c.name.id ?? '')}`;
         case 'business_name':
            return `it is in the name of a business: ${on}`;
         case 'old':
            return `it is old: up to ${dayWords(c.ends ?? '')}`;
         case 'edited':
            return isAiStamp(c.made_with) ? AI_STAMP_WORDS : `the file was changed or made with a tool: ${c.made_with}`;
         case 'reused':
            return 'another account sent the same file';
         case 'sample':
            if (madeWithTool(c.sample)) return `the photo file itself says it was made with ${madeWithTool(c.sample)}`;
            return `it says itself it is a sample or not official: “${cut((c.sample ?? [])[0] ?? '')}”`;
         case 'made_up':
            return madeUpWords(c) ?? 'a name, a date or an address on it can’t be real';
      }
   });
/** "Loans on this payslip: ₱18,088 taken from the pay, ₱12,681 more due but not taken." Pure. */
export const loanWords = (c: Pick<PaperChecks, 'loans'>): string | null =>
   c.loans
      ? `Loans on this payslip: ${[c.loans.taken ? `${peso(c.loans.taken)} taken from the pay` : '', c.loans.not_taken ? `${peso(c.loans.not_taken)}${c.loans.taken ? ' more' : ''} due but not taken` : ''].filter(Boolean).join(', ')}`
      : null;
