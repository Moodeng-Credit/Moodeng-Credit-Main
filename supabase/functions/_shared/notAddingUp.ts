// "What doesn't add up" (George 2026-12-16: the AI reads each paper, but nothing puts the results side by side and tells
// us): what a borrower said next to what their own papers show, in short lines the team can act on. One file for the box
// on the profile and for the team's post about a loan request, so both say the same thing.
//
// Rules:
// - Code compares; nothing here is an AI's opinion. The one line that is (a video answer the AI found different) says so.
// - A line is a question to ask, never a verdict: it changes no limit, score, hold or decision. The borrower never sees the
//   line. Some carry `borrower`: a plain question in neutral words, asked in the app when they ask for a loan (George
//   2026-12-24, askMore.ts), because lines only the team saw were asked to nobody. A bill in another person's name is
//   normal and only a note.
// - Nothing is guessed: a line needs both sides (what they said, what a paper shows). What could not be loaded is
//   listed as not loaded, never as fine.
// Pure: no I/O, no clock. Odd data gives no line, never an error.
import { bankOf } from './bankNames.ts';
import type { BetSeen } from './betFind.ts';
import { cameBack } from './cameBack.ts';
import { deductionType, isLoanLine } from './deductionType.ts';
import { matchLender } from './intakeInterviewSignals.ts';
import { loansIn, OWN_POCKET } from './loanIn.ts';
import { nameLevel } from './nameLevel.ts';
import { nameWords, ownNameOnLine, saysEmployerSent } from './ownName.ts';
import { moneyText, typedMoney } from './foreignPay.ts';
import { monthOfPayslips, payLandedOf } from './payLanded.ts';
import { takenOff, trueLines } from './payslipLines.ts';
import { unseenDays } from './photoGaps.ts';
import { sameBank } from './proofChecks.ts';
import { saidPay } from './saidPay.ts';
import { mostRuns, savedRuns, UNNAMED_ASK, UNNAMED_PAYS, unnamedAsk, type UnnamedRun, unnamedRuns, unnamedText } from './unnamedPays.ts';
import { mostWebRuns, savedWebRuns, WEB_PAYS, type WebRun, webRuns, webRunsWords } from './webPays.ts';
import { whosePaperAnswer } from './whosePaper.ts';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null);
const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/[\s,;:.]+\S*$/, '')}…`);
/** Their words, or a label as printed, in quotes; a full stop at the end stays outside. */
const quoted = (s: string, max: number) => `“${cut(s, max).replace(/[\s.]+$/, '')}”`;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

const DAY = 86_400_000;
const MONTH = 30.44 * DAY;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The day in Manila, "16 Dec" (with the year when it is not this one). */
const dayText = (at: number, now: number) => {
   const d = new Date(at + 8 * 3_600_000);
   const year = d.getUTCFullYear() === new Date(now + 8 * 3_600_000).getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`;
   return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`;
};
/** A printed day, YYYY-MM-DD, as a time; null when it is no real date. */
const printedDay = (v: unknown): number | null => {
   const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(v) : null;
   if (!m) return null;
   const at = Date.parse(`${m[0]}T00:00:00Z`);
   return Number.isFinite(at) && new Date(at).getUTCDate() === Number(m[3]) ? at : null;
};
const time = (v: unknown): number | null => {
   const t = typeof v === 'string' ? Date.parse(v) : NaN;
   return Number.isFinite(t) ? t : null;
};

// ── what goes in ───────────────────────────────────────────────────────────────────────────────────────────
/** `null` on any part = it could not be loaded; an empty list = loaded, nothing there. */
export type DoubtInput = {
   now: number;
   /** users.market: 'ID' = Indonesia, where no amount is in pesos. */
   market?: string | null;
   /** The name on their approved ID check. */
   idName: string | null;
   /** borrower_evidence rows. */
   evidence: ReadonlyArray<{ key: string; value: unknown }> | null;
   /** income_documents rows. */
   docs: ReadonlyArray<{
      doc_type: string | null;
      created_at: string;
      decision?: string | null;
      files?: unknown;
      extracted?: unknown;
      /** The checks every paper gets (paperChecks.ts): the loans found on a payslip are kept here. */
      doc_checks?: unknown;
      /** What the app asked them about it, and what they said (whosePaper.ts). */
      questions?: unknown;
      answers?: unknown;
   }> | null;
   /** document_scans rows (facts, never the full copy). */
   scans: ReadonlyArray<{
      doc_type: string | null;
      created_at: string;
      origin?: string | null;
      paths?: readonly string[] | null;
      facts?: unknown;
   }> | null;
   /** "Your money now": the newest answers on the loan form, and the sign-up answers; `undefined` = never answered. */
   loanForm: { at: string | null; answers: unknown } | null | undefined;
   signUp: { at: string | null; answers: unknown } | null | undefined;
   /** users.monthly_income: the band they tapped on their profile, or the one we placed them in (saidPay.ts tells which). */
   monthlyIncome?: unknown;
   /** users.pay_answers ("Your pay"): pay before and after deductions, a month. */
   payAnswers?: unknown;
   /** users.pay_route ("How do you get paid?"): the amount each payday and who sends it. */
   payRoute?: unknown;
   /** pay_landings: the payslip's own pay, looked for in their histories. */
   landing?: unknown;
   /** pre_screenings.payslip_month, their payslips added up, and when they sent them. */
   payslipMonth?: { at: string | null; month: unknown } | null;
   /** call_screenings, newest first. */
   calls: ReadonlyArray<{ call_starts_at?: string | null; created_at: string; answers?: unknown; notes?: string | null }> | null;
   /** borrower_ai_reads: only the sentence it found, never its own band. */
   jobQuote?: { quote: string | null; from: string | null } | null;
   /** When they did their pre-screening. */
   prescreenAt?: string | null;
   /** The newest set of surprise video questions; `undefined` = never asked. */
   video:
      | {
           decision?: string | null;
           answers: ReadonlyArray<{ n: number; kind?: string | null; paper?: string | null; path?: string | null; read?: unknown }>;
        }
      | null
      | undefined;
   /** What they wrote next to their bill on the loan form. */
   billNote?: string | null;
   /** Betting in anything they sent (betFind.ts betsSeen). */
   bets?: readonly BetSeen[] | null;
};

// ── what comes out ─────────────────────────────────────────────────────────────────────────────────────────
export type DoubtTopic = 'gambling' | 'unnamed' | 'name' | 'pay' | 'payslip' | 'debts' | 'help' | 'job' | 'video' | 'rent' | 'bill';
export const DOUBT_LABEL: Record<DoubtTopic, string> = {
   gambling: 'Gambling',
   unnamed: 'Payments with no name',
   name: 'Name',
   pay: 'Pay',
   payslip: 'Payslip',
   debts: 'Debts',
   help: 'Other money',
   job: 'Time at work',
   video: 'Video answer',
   rent: 'Rent',
   bill: 'Bill'
};
/** What was compared, as the quiet line under the box names it. */
export const COMPARED_LABEL: Record<DoubtTopic, string> = {
   gambling: 'gambling in what they sent',
   unnamed: 'payments with no name',
   name: 'the names on their papers',
   pay: 'pay',
   payslip: 'payslip deductions',
   debts: 'debts',
   help: 'other money when pay is low',
   job: 'time at work',
   video: 'video answers',
   rent: 'rent',
   bill: 'the name on the bill'
};
/** 'files' = the list of everything they sent, when we cannot say which picture it is. */
export type DoubtFile = { kind: 'paper' | 'clip' | 'files'; path: string; origin: string | null; label: string };
export type Doubt = {
   key: string;
   topic: DoubtTopic;
   label: string;
   /** What they said and what the paper shows. */
   text: string;
   /** What to ask, or what to look at. */
   ask: string;
   /** The same thing asked of them, in the app: no accusing, nothing about what they said before. */
   borrower?: { en: string; local: string; kind?: 'text' | 'photo' };
   file: DoubtFile | null;
   /** The comparison itself is an AI's read (video answers only). */
   ai?: boolean;
   /** The other side alone ("the call note (30 Nov) says “…”"), for a row that already says what they told us. */
   other?: string;
};
const ALL_FILES: DoubtFile = { kind: 'files', path: '', origin: null, label: 'See their files' };
/** The one picture a line came from. Several in one send: which of them is not known, so never a guess. */
const theFile = (paths: readonly unknown[], origin: string | null, label: string): DoubtFile => {
   const path = paths.length === 1 ? str(paths[0]) : null;
   return path ? { kind: 'paper', path, origin, label } : ALL_FILES;
};
export type Doubts = {
   lines: Doubt[];
   /** Compared, and nothing stood out. */
   clear: DoubtTopic[];
   /** Could not be loaded, so not compared. */
   unread: DoubtTopic[];
};
type Found = { lines: Doubt[]; state: 'done' | 'nothing' | 'unread' };
const nothing: Found = { lines: [], state: 'nothing' };
const unread: Found = { lines: [], state: 'unread' };
const done = (...lines: Array<Doubt | null>): Found => ({ lines: lines.filter((l): l is Doubt => !!l), state: 'done' });

// ── what the host wrote on the call ────────────────────────────────────────────────────────────────────────
const sentences = (notes: string | null | undefined): string[] =>
   (notes ?? '')
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
/** The newest call and its day. */
const lastCall = (input: DoubtInput) => {
   const call = (input.calls ?? [])[0];
   const at = call ? (time(call.call_starts_at) ?? time(call.created_at)) : null;
   return call && at != null ? { call, at, day: dayText(at, input.now) } : null;
};
/** "The call note (30 Nov) says “…”", for the first sentence that fits (only the part that does, when it stands on its own). */
const callNote = (input: DoubtInput, fits: (sentence: string) => boolean): string | null => {
   const last = lastCall(input);
   const found = last ? sentences(last.call.notes).find(fits) : undefined;
   if (!last || !found) return null;
   const part = found
      .split(/[,;]\s+(?:(?:while|and|but)\s+)?/)
      .map((x) => x.trim())
      .find((x) => x.length >= 30 && fits(x));
   return `the call note (${last.day}) says ${quoted(part ?? found, 150)}`;
};
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ── names ──────────────────────────────────────────────────────────────────────────────────────────────────
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Spelled as theirs (nameLevel.ts), or nothing to compare. A hidden name ("JU** CR**") counts when its letters fit. */
export const couldBeTheirs = (paper: string, own: string): boolean =>
   nameLevel(paper, own) === 'same' || !nameWords(paper).length || !nameWords(own).length;
const lastName = (name: string) =>
   nameWords(name)
      .filter((w) => !['jr', 'sr', 'ii', 'iii', 'iv'].includes(w.letters))
      .pop()?.letters ?? '';

/**
 * Whose name is on a paper, against the name on their ID: theirs, another person's, or null when it cannot be told (no name
 * on one side, one word, a form's own label, a business permit, which carries the business's name). Pure.
 */
export const whoseName = (holder: string | null, type: string | null, idName: string | null): 'theirs' | 'other' | null => {
   if (!holder || !idName || type === 'business_permit') return null;
   // A name a letter or two away may be our own misreading: nobody is asked about it, a person looks (paperChecks.ts).
   const level = nameLevel(holder, idName);
   return level === 'same' ? 'theirs' : level === 'different' ? 'other' : null;
};
/**
 * A paper in somebody else's name: the pay on it is not their pay, wherever we add pay up (George, 2026-12-17). One the
 * team approved still counts: a person looked at it and said yes. Pure.
 */
export const othersPaper = (
   d: { doc_type?: string | null; decision?: string | null; extracted?: unknown } | null | undefined,
   idName: string | null
): boolean => {
   const x = obj(d?.extracted);
   return d?.decision !== 'approved' && whoseName(str(x.holder_name), str(d?.doc_type) ?? str(x.doc_type), idName) === 'other';
};
/**
 * The other person's name on a paper (or on one of the accounts in it), as printed; null = none. What the app asks about
 * (whosePaper.ts). Pure.
 */
export const otherNameOn = (
   d: { doc_type?: string | null; extracted?: unknown } | null | undefined,
   idName: string | null
): string | null => {
   const main = obj(d?.extracted);
   // Read twice, and the two reads do not agree: a person looks at the paper, the borrower is not asked (secondName.ts).
   const unsure = obj(main.name_read).says === 'unsure';
   for (const account of [{ ...main, doc_type: d?.doc_type ?? main.doc_type }, ...list(main.accounts).map(obj)] as Json[]) {
      const holder = str(account.holder_name);
      if (unsure && holder === str(main.holder_name)) continue;
      if (whoseName(holder, str(account.doc_type), idName) === 'other') return holder;
   }
   return null;
};
/**
 * The same for one read of a photo (document_scans). The team's yes on the paper it belongs to counts here too, and a photo
 * whose own read has no name goes with its paper. Pure.
 */
export const othersScan = (
   s: { doc_type?: string | null; paths?: readonly string[] | null; facts?: unknown },
   docs: ReadonlyArray<{ doc_type?: string | null; decision?: string | null; files?: unknown; extracted?: unknown }> | null | undefined,
   idName: string | null
): boolean => {
   const paper = (docs ?? []).find((d) => list(d.files).some((f) => (s.paths ?? []).includes(str(obj(f).path) ?? '')));
   if (paper?.decision === 'approved') return false;
   return whoseName(str(obj(s.facts).holder_name), str(s.doc_type), idName) === 'other' || othersPaper(paper, idName);
};

// ── 0. whose papers they are ───────────────────────────────────────────────────────────────────────────────
const PAPER_WORD: Record<string, string> = {
   payslip: 'payslip',
   bank_statement: 'bank statement',
   gcash_history: 'GCash history',
   maya_history: 'Maya history',
   remittance: 'remittance paper',
   gig_earnings: 'earnings paper',
   seller_payout: 'earnings paper',
   freelance_earnings: 'earnings paper',
   sss_contributions: 'SSS record'
};
/**
 * A proof of income with somebody else's name on it (a payslip in another person's name was flagged on the
 * paper itself, and no box, post or screen about the loan request said so). One line for each other name, the newest
 * paper first. What whoseName cannot tell is not compared.
 */
function names(input: DoubtInput): Found {
   if (!input.docs) return unread;
   const own = input.idName;
   if (!own) return nothing;
   let compared = false;
   const seen = new Set<string>();
   const lines: Doubt[] = [];
   const newestFirst = [...input.docs].sort((a, b) => (time(b.created_at) ?? 0) - (time(a.created_at) ?? 0));
   for (const d of newestFirst) {
      const main = obj(d.extracted);
      if (d.decision === 'declined' || main.readable === false) continue;
      for (const account of [{ ...main, doc_type: d.doc_type ?? main.doc_type }, ...list(main.accounts).map(obj)] as Json[]) {
         const holder = str(account.holder_name);
         const type = str(account.doc_type) ?? '';
         const whose = whoseName(holder, type, own);
         if (!holder || !whose) continue;
         compared = true;
         const key = nameWords(holder)
            .map((w) => w.letters)
            .sort()
            .join(' ');
         if (whose === 'theirs' || seen.has(key)) continue;
         seen.add(key);
         const at = time(d.created_at);
         const family = lastName(holder) && lastName(holder) === lastName(own) ? ' Same last name as theirs.' : '';
         const slip = type === 'payslip';
         const ends = slip ? printedDay(account.period_end ?? main.period_end) : null;
         const old = ends != null && input.now - ends > SLIP_DAYS * DAY ? ` It is also old: up to ${dayText(ends, input.now)}.` : '';
         // Asked in the app (whosePaper.ts): one question for each paper, about the first other name on it.
         const { asked, said } = otherNameOn(d, own) === holder ? whosePaperAnswer(d) : { asked: false, said: null };
         const approved = d.decision === 'approved';
         const notCounted = slip && !approved ? 'Its pay is not counted. ' : '';
         lines.push({
            key: lines.length ? `paper_name_${lines.length + 1}` : 'paper_name',
            topic: 'name',
            label: DOUBT_LABEL.name,
            text: `The ${PAPER_WORD[type] ?? 'proof of income'} they sent${at == null ? '' : ` on ${dayText(at, input.now)}`} is in the name of ${cut(holder, 60)}. Their ID says ${cut(own, 60)}.${family}${old}${said ? ` They say: “${cut(said, 200)}”` : ''}`,
            ask: said
               ? approved
                  ? 'The paper is approved.'
                  : `${notCounted}${slip ? 'If their answer explains it, approve the paper and its pay counts.' : 'See if their answer explains it.'}`
               : `${notCounted}${asked ? 'The app asked them whose it is and why they sent it. No answer yet.' : 'Ask whose it is and why they sent it.'}`,
            file: theFile(
               list(d.files).map((f) => obj(f).path),
               null,
               'Open the paper'
            )
         });
      }
   }
   return compared ? done(...lines) : nothing;
}
/** A payslip in somebody else's name is among the lines: no row may then call the payslip covered. Pure. */
export const payslipNotTheirs = (doubts: Doubts | null | undefined): boolean =>
   !!doubts?.lines.some((l) => l.topic === 'name' && l.text.startsWith(`The ${PAPER_WORD.payslip} `));

// ── 1. the bill ────────────────────────────────────────────────────────────────────────────────────────────
/** What a biller sells, and the words a call note has for it. */
const UTILITY: ReadonlyArray<[RegExp, RegExp]> = [
   [/converge|pldt|globe|smart|sky\s?cable|internet|fib(?:er|re)|broadband/i, /\b(wi-?fi|internet)\b/i],
   [/electric|meralco|power|light/i, /\b(electric\w*|kuryente|light bill)\b/i],
   [/water|maynilad/i, /\bwater\b/i]
];
const PAID_FOR = /\b(paid by|covered by|shouldered|provided by|free|included)\b/i;
const RELATIVE =
   /\b(siblings?|brothers?|sisters?|kuya|ate|kapatid|parents?|mother|mom|mama|nanay|father|dad|papa|tatay|family|husband|wife|asawa|partner|relatives?|aunt|uncle|tita|tito|cousins?)\b/i;
const CHIPS_IN = /\b(help\w*|pays?|paid|paying|shares?|sharing|shoulder\w*|splits?|covers?|in charge|takes? care)\b/i;

/** Who the name on a bill is to them, in their own answer (loan form, 20261218020000). 'me' and anything unknown: null. */
const BILL_WHO: Record<string, string> = {
   parent: 'their parent',
   spouse: 'their husband or wife',
   sibling: 'their brother or sister',
   child: 'their child',
   landlord: 'their landlord'
};
const saidWho = (whose: Record<string, unknown>): string | null => {
   const words = str(whose.words);
   return BILL_WHO[str(whose.who) ?? ''] ?? (whose.who === 'other' && words ? quoted(words, 80) : null);
};

/** The electric bill (or the one bill sent), then the bill this loan will pay when both were sent. */
function bill(input: DoubtInput): Found {
   if (!input.evidence) return unread;
   const found = ['bills:bill', 'bills:loan_bill'].map((key) => oneBill(input, obj(input.evidence?.find((r) => r.key === key)?.value)));
   const lines = found.flatMap((f) => f.lines);
   // Two bills under one name: said once.
   // Two that differ: each its own key, as for two papers in other names.
   const once = lines
      .filter((l, i) => lines.findIndex((x) => x.text === l.text) === i)
      .map((l, i, all) => (all.findIndex((x) => x.key === l.key) === i ? l : { ...l, key: `${l.key}_2` }));
   return once.length || found.some((f) => f.state === 'done') ? done(...once) : nothing;
}

function oneBill(input: DoubtInput, v: Record<string, unknown>): Found {
   if (v.readable === false) return nothing;
   const path = str(v.path);
   const file: DoubtFile | null = path ? { kind: 'paper', path, origin: null, label: 'Open the bill' } : null;
   const lines: Doubt[] = [];
   const biller = str(v.biller);
   const words = biller ? UTILITY.find(([sells]) => sells.test(biller))?.[1] : undefined;
   // "Siblings also help with the wifi": whose name is on it, and who pays it, are then both explained.
   const relative = words ? callNote(input, (s) => words.test(s) && RELATIVE.test(s) && CHIPS_IN.test(s)) : null;
   // One word ("House", "Residential") is the kind of account, or half a name: not somebody else.
   const name = str(v.name);
   const theirs = !!name && !!input.idName && couldBeTheirs(name, input.idName);
   const compared = theirs || (!!name && !!input.idName && nameWords(name).length > 1);
   const whose = obj(v.whose);
   const who = saidWho(whose);
   const said = name ?? str(whose.name);
   if (!theirs && who && said) {
      lines.push({
         key: 'bill_name',
         topic: 'bill',
         label: DOUBT_LABEL.bill,
         text: `It is in the name of ${cut(said, 60)}. They said that is ${who}.`,
         ask: 'This is normal.',
         file
      });
   } else if (compared && !theirs) {
      const family = lastName(name) && lastName(name) === lastName(input.idName as string) ? ' Same last name as theirs.' : '';
      const note = str(input.billNote);
      lines.push({
         key: 'bill_name',
         topic: 'bill',
         label: DOUBT_LABEL.bill,
         text: `It is in the name of ${cut(name, 60)}, not theirs.${family}${whose.who === 'me' ? ' They said it is their own name.' : ''}${note ? ` They wrote: ${quoted(note, 120)}.` : relative ? ` ${upper(relative)}.` : ''}`,
         ask:
            whose.who === 'me'
               ? 'Check it against their ID.'
               : note
                 ? 'Check that this explains it.'
                 : relative
                   ? 'Ask if that is who it is.'
                   : 'Ask who that is to them.',
         file
      });
   }
   const paidFor = words && !relative ? callNote(input, (s) => words.test(s) && PAID_FOR.test(s)) : null;
   if (biller && paidFor)
      lines.push({
         key: 'bill_paid_for',
         topic: 'bill',
         label: DOUBT_LABEL.bill,
         text: `They sent a bill from ${cut(biller, 50)}, but ${paidFor}.`,
         ask: 'Ask who pays it.',
         file
      });
   return compared || lines.length ? done(...lines) : nothing;
}

// ── 2. the payslip ─────────────────────────────────────────────────────────────────────────────────────────
/** A payslip older than this says little about the pay today. */
const SLIP_DAYS = 120;
/** A deduction nobody can name is worth a question from here: pesos, and share of the pay before deductions. */
export const UNEXPLAINED_PHP = 300;
export const UNEXPLAINED_SHARE = 0.05;

type Slip = {
   at: number;
   gross: number | null;
   taken: number | null;
   lines: Array<{ label: string; php: number; kind: string }>;
   /** Only its loans are known (paperChecks.ts), not every line: nothing can be said about the other deductions. */
   loansOnly?: boolean;
   /** `at` is the day printed on it, not the day it was sent: two such days are two payslips. */
   printed?: boolean;
   /** Which read it comes from: the same payslip is usually here twice, once from each. */
   from?: 'scan' | 'paper';
   file: DoubtFile | null;
};
const slipOf = (p: Json, rawLines: unknown, at: number, file: DoubtFile | null): Slip => {
   const gross = num(p.gross_pay);
   const net = num(p.net_pay);
   const taken = num(p.total_deductions) ?? (gross != null && net != null && gross >= net ? gross - net : null);
   // Subtotals are no lines. Lines that come to more than was taken: without the one that is too many, and none at all when
   // no single line explains it (two payslips, or one block read twice).
   const printed = list(rawLines)
      .map(obj)
      .flatMap((l) => {
         const label = str(l.label);
         const amount = num(l.amount);
         return label && amount != null && amount > 0 ? [{ label, amount }] : [];
      });
   const lines = (trueLines(printed, takenOff({ gross, net, total: num(p.total_deductions) })) ?? []).flatMap(({ label, amount }) => {
      const kind = deductionType(label);
      return kind ? [{ label, php: amount, kind }] : [];
   });
   return { at, gross, taken, lines, file };
};

const inPesos = (x: Json): boolean => /^php$/i.test(str(x.currency) ?? 'PHP');

/** Every payslip of theirs we hold, newest first (never one in somebody else's name). Pesos only: a photo's read does not
 * say its currency, so one paper in other money leaves the photos out too. */
function slipsOf(input: DoubtInput): Slip[] {
   const out: Slip[] = [];
   const pesos = input.market !== 'ID' && (input.docs ?? []).every((d) => inPesos(obj(d.extracted)));
   for (const s of pesos ? (input.scans ?? []) : []) {
      const p = obj(obj(s.facts).payslip);
      if (!Object.keys(p).length || othersScan(s, input.docs, input.idName)) continue;
      out.push({
         ...slipOf(
            p,
            p.deductions,
            printedDay(p.period_end) ?? time(s.created_at) ?? 0,
            theFile(s.paths ?? [], s.origin ?? null, 'Open the payslip')
         ),
         printed: printedDay(p.period_end) != null,
         from: 'scan'
      });
   }
   for (const d of input.docs ?? []) {
      const x = obj(d.extracted);
      const p = obj(x.payslip);
      if (!Object.keys(p).length || x.readable === false || d.decision === 'declined' || !inPesos(x) || othersPaper(d, input.idName))
         continue;
      const lines = list(p.deduction_lines).length ? p.deduction_lines : p.deduction_sections;
      const slip = slipOf(
         p,
         lines,
         printedDay(x.period_end) ?? time(d.created_at) ?? 0,
         theFile(
            list(d.files).map((f) => obj(f).path),
            null,
            'Open the payslip'
         )
      );
      // The paper's own check already found the loans, line by line, even where this read kept only subtotals.
      const loans = slip.lines.length
         ? []
         : list(obj(obj(d.doc_checks).loans).lines)
              .map(obj)
              .flatMap((l) => {
                 const label = str(l.label);
                 const php = num(l.amount);
                 return label && php != null && php > 0 && l.taken !== false ? [{ label, php, kind: 'loans' }] : [];
              });
      out.push({
         ...slip,
         ...(loans.length ? { lines: loans, loansOnly: true } : {}),
         printed: printedDay(x.period_end) != null,
         from: 'paper'
      });
   }
   return out.filter((s) => input.now - s.at <= SLIP_DAYS * DAY).sort((a, b) => b.at - a.at);
}

const videoOn = (input: DoubtInput, kind: string) => {
   const a = input.video?.answers.find((x) => x.kind === kind);
   const read = obj(a?.read);
   const said = str(read.english);
   return a && said && read.answers !== false ? { said, paper: str(a.paper) ?? '' } : null;
};
const GENERIC = new Set([
   'other',
   'others',
   'company',
   'deduction',
   'deductions',
   'payment',
   'payments',
   'liability',
   'liabilities',
   'employee',
   'charge',
   'charges',
   'misc',
   'miscellaneous'
]);
/** "₱905 for “SSS Loan”, ₱462 for “Coop Loan” and ₱436 for “Demo Loan”": the first four, and how many more. */
const linesText = (lines: Slip['lines'], to: string, and: string, more: string): string => {
   const parts = lines.slice(0, 4).map((l) => `${peso(l.php)} ${to} ${quoted(l.label, 40)}`);
   if (lines.length > 4) parts.push(`${lines.length - 4} ${more}`);
   return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${and} ${parts[parts.length - 1]}` : parts[0];
};
/** A bank or lender whose line does not say loan: they are asked what it is for (deductionType.ts isLoanLine). */
const isLender = (l: Slip['lines'][number]) => l.kind !== 'loans' && isLoanLine(l.label);
/** They named this line themselves ("the coop", "my uniform"). */
const namedIt = (label: string, said: string) => {
   const heard = plain(said);
   return plain(label)
      .split(/[^a-z]+/)
      .some((w) => w.length > 3 && !GENERIC.has(w) && heard.includes(w.slice(0, 6)));
};

/** What the host wrote about money taken from their pay ("rent is deducted from the salary"): it may explain the line. */
const takenNote = (input: DoubtInput) =>
   callNote(input, (s) => /\b(deduct\w*|kaltas)\b/i.test(s) && !/\b(after|before|net of|less) (the )?deduct/i.test(s));

function payslip(input: DoubtInput): Found {
   if (!input.docs || !input.scans) return unread;
   const told = takenNote(input);
   const slips = slipsOf(input);
   const heard = videoOn(input, 'slip_deductions');
   const best = slips.find((s) => s.lines.length && !s.loansOnly);
   if (best) {
      const floor = Math.max(UNEXPLAINED_PHP, (best.gross ?? 0) * UNEXPLAINED_SHARE);
      const coop = list(obj(input.payAnswers).loans).includes('coop');
      const [odd, ...others] = best.lines
         .filter(
            (l) =>
               ((l.kind === 'unexplained' && l.php >= floor) || (isLender(l) && l.php >= UNEXPLAINED_PHP)) &&
               !(heard && namedIt(l.label, heard.said)) &&
               !(coop && /\bco-?op/i.test(l.label))
         )
         .sort((a, b) => b.php - a.php);
      if (!odd) return done();
      // The biggest one, and every bank or lender next to it: each may be a loan (2026-12-24: four banks, one was asked about).
      const all = [odd, ...others.filter(isLender)];
      const part =
         all.length > 1
            ? `${best.taken ? `of the ${peso(best.taken)} taken off, ` : 'the payslip takes '}${linesText(all, best.taken ? 'is' : 'for', 'and', 'more')}`
            : `${peso(odd.php)}${best.taken ? ` of the ${peso(best.taken)} taken off` : ''} is ${quoted(odd.label, 60)}`;
      return done({
         key: 'payslip_unexplained',
         topic: 'payslip',
         label: DOUBT_LABEL.payslip,
         text: `${heard ? `On video they said ${quoted(heard.said, 110)}, but ${part}.` : `${upper(part)}.`}${told ? ` ${upper(told)}.` : ''}`,
         ask: told ? 'Ask if that is it.' : all.length > 1 ? 'Ask what they are.' : 'Ask what it is.',
         // A note from the call may explain it already: that one is the team's to look at.
         ...(told
            ? {}
            : {
                 borrower:
                    all.length > 1
                       ? {
                            en: `Your payslip shows money taken for ${all.length} things: ${linesText(all, 'for', 'and', 'more')}. What are they for? If they are loans, how much is left on each?`,
                            // FIL: native check
                            local: `May kaltas sa payslip mo: ${linesText(all, 'para sa', 'at', 'pa')}. Para saan ang mga ito? Kung utang, magkano pa ang natitira sa bawat isa?`
                         }
                       : {
                            en: `Your payslip shows ${peso(odd.php)} taken for ${quoted(odd.label, 40)}. What is it for? If it is a loan, how much is left?`,
                            // FIL: native check
                            local: `May kaltas na ${peso(odd.php)} sa payslip mo para sa ${quoted(odd.label, 40)}. Para saan ito? Kung utang, magkano pa ang natitira?`
                         }
              }),
         file: best.file
      });
   }
   // They explained the deductions, but only the total was read: their answer has not been checked against anything.
   const total = heard ? /(₱[\d,]+) taken off/.exec(heard.paper)?.[1] : null;
   if (heard && total)
      return done({
         key: 'payslip_total_only',
         topic: 'payslip',
         label: DOUBT_LABEL.payslip,
         text: `On video they said ${quoted(heard.said, 110)}. Not checked: only the total taken off (${total}) was read, not the lines.${told ? ` ${upper(told)}.` : ''}`,
         ask: 'Compare it with the lines on the payslip.',
         file: slips[0]?.file ?? ALL_FILES
      });
   return nothing;
}

// ── 3. "no debts" ──────────────────────────────────────────────────────────────────────────────────────────
/** Payments older than this say nothing about what they owe now. */
const PAID_DAYS = 90;
const LOAN_WORDS = /\b(loans?|lending|lender|financ(?:e|ing)|pay\s?later|amorti[sz]ation)\b/i;
const NOT_A_LOAN = /\b(insur\w*|life|revers\w*|refund\w*|returned|failed|cancel\w*|void\w*|moodeng|pdax|usdc)\b/i;
/** Also a bank: money sent there is their own account, unless the line says loan. */
const ALSO_A_BANK = /^tonik$/i;
/** Also a first name: "Transfer to Tala Santos" is a person. */
const ALSO_A_NAME = /^(tala|vidalia)$/i;
const FILLER =
   /\b(payment|pay|paid|to|via|from|for|the|bills?|transfer(?:red)?|sent|send|gcash|maya|money|auto|repayments?|repay|with|app|ph|inc|corp\w*|qr\w*|instapay)\b/gi;
const cleanRow = (s: string) =>
   s
      .replace(/\b(?:with\s+)?ref(?:erence)?\b.*$/i, '')
      .replace(/\b[A-Z]{0,3}\d{6,}\b/g, '')
      .replace(/\s*[—–-]+\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();

/** The lender an outgoing line names, its own words when only a loan word shows it, or null. Pure. */
export const lenderOn = (text: string): { key: string; name: string; known: boolean } | null => {
   const t = cleanRow(text);
   if (!t || NOT_A_LOAN.test(t)) return null;
   const says = LOAN_WORDS.test(t);
   const known = matchLender(t);
   if (known && !(ALSO_A_BANK.test(known) && !says)) {
      const rest = t
         .replace(new RegExp(known, 'i'), ' ')
         .replace(FILLER, ' ')
         .replace(/[^\p{L}]+/gu, ' ')
         .trim();
      if (!(ALSO_A_NAME.test(known) && !says && rest)) return { key: plain(known).replace(/[^a-z0-9]/g, ''), name: known, known: true };
   }
   if (!says) return null;
   const key = plain(t)
      .replace(FILLER, ' ')
      .replace(/[^a-z0-9]/g, '');
   return key ? { key, name: cut(t.replace(/\s*[—–]\s*/g, ' '), 40), known: false } : null;
};

const HISTORY = new Set(['bank_statement', 'gcash_history', 'maya_history']);
/** Their own peso histories, one account at a time. Somebody else's history says nothing about them. */
function ownHistories(
   input: Pick<DoubtInput, 'docs' | 'idName'>
): Array<{ files: Json[]; rows: Json[]; bank: string | null; unseen: unknown }> {
   return (input.docs ?? []).flatMap((d) => {
      const main = obj(d.extracted);
      if (d.decision === 'declined' || main.readable === false) return [];
      return ([{ ...main, doc_type: d.doc_type ?? main.doc_type }, ...list(main.accounts).map(obj)] as Json[]).flatMap((account) => {
         const holder = str(account.holder_name) ?? str(main.holder_name);
         if (!HISTORY.has(String(account.doc_type ?? '')) || !inPesos(account)) return [];
         if (holder && input.idName && !couldBeTheirs(holder, input.idName)) return [];
         // A wallet's own history often prints no name.
         const bank =
            str(account.institution) ??
            (account.doc_type === 'gcash_history' ? 'GCash' : account.doc_type === 'maya_history' ? 'Maya' : null);
         return [{ files: list(d.files).map(obj), rows: list(account.transactions).map(obj), bank, unseen: account.unseen }];
      });
   });
}
/** Every line of those histories, with the picture it is on. */
function historyRows(
   input: Pick<DoubtInput, 'docs' | 'idName'>
): Array<{ text: string; amount: number; at: number; file: DoubtFile | null }> {
   const out: ReturnType<typeof historyRows> = [];
   for (const { files, rows } of ownHistories(input)) {
      for (const row of rows) {
         const amount = num(row.amount);
         const at = printedDay(row.date);
         if (amount == null || at == null) continue;
         // One photo a page. A PDF among them has pages of its own, so then the page does not say which file.
         const page = num(row.page);
         const photos = files.every((f) => !/\.pdf$/i.test(str(f.path) ?? ''));
         const paths = files.length > 1 && photos && page && files[page - 1] ? [files[page - 1].path] : files.map((f) => f.path);
         out.push({
            text: str(row.description) ?? str(row.source_text) ?? '',
            amount,
            at,
            file: theFile(paths, null, 'Open the history')
         });
      }
   }
   return out;
}
type Paid = { name: string; known: boolean; php: number; at: number; file: DoubtFile | null };
const sumPaid = (g: Paid[]): number => g.reduce((n, p) => n + p.php, 0);

/** What left their own accounts for a lender lately, the same payment on two papers counted once. */
function paidLenders(input: DoubtInput): { seen: boolean; groups: Paid[][] } {
   const by = new Map<string, Map<string, Paid>>();
   let seen = false;
   for (const { text, amount, at, file } of historyRows(input)) {
      if (amount >= 0 || at > input.now || input.now - at > PAID_DAYS * DAY) continue;
      seen = true;
      const lender = lenderOn(text);
      if (!lender) continue;
      const group = by.get(lender.key) ?? new Map<string, Paid>();
      const once = `${at}|${Math.round(-amount)}`;
      if (!group.has(once)) group.set(once, { name: lender.name, known: lender.known, php: -amount, at, file });
      by.set(lender.key, group);
   }
   const groups = [...by.values()].map((g) => [...g.values()].sort((a, b) => a.at - b.at));
   return { seen, groups: groups.sort((a, b) => sumPaid(b) - sumPaid(a)) };
}

const paidText = (g: Paid[], now: number): string => {
   const name = g[0].known ? g[0].name : `“${g[0].name}”`;
   const days = g.map((p) => dayText(p.at, now));
   const same = g.every((p) => Math.abs(p.php - g[0].php) < 1);
   if (g.length === 1) return `${name} took ${peso(g[0].php)} on ${days[0]}`;
   if (g.length === 2 && same) return `${name} took ${peso(g[0].php)} on ${days[0]} and again on ${days[1]}`;
   return `${name} took ${peso(g.reduce((n, p) => n + p.php, 0))} in ${g.length} payments (${days[0]} to ${days[days.length - 1]})`;
};
const OWES: Record<string, string> = {
   app: 'a lending app',
   bank: 'a bank or motorcycle loan',
   p56: '5-6 or a private lender',
   family: 'family or friends',
   store: 'a store or employer'
};

/** On how many of their payslips the same loan is taken, for the same amount. Each read counted apart, so one payslip read
 *  twice is still one. */
const slipsWith = (slips: Slip[], loan: Slip['lines'][number]): number =>
   Math.max(
      ...(['scan', 'paper'] as const).map(
         (from) =>
            new Set(
               slips
                  .filter(
                     (s) =>
                        s.printed && s.from === from && s.lines.some((l) => plain(l.label) === plain(loan.label) && Math.abs(l.php - loan.php) <= 1)
                  )
                  .map((s) => Math.floor(s.at / DAY))
            ).size
      )
   );
/** The loans on the payslip, biggest first, asked plainly: how much is left. */
const slipLoanAsk = (loans: Slip['lines'], times: number) => {
   const [top] = loans;
   if (loans.length > 1)
      return {
         en: `Your payslip shows money taken for ${loans.length} loans: ${linesText(loans, 'for', 'and', 'more')}. How much is left on each, and when is the last payment?`,
         // FIL: native check
         local: `May kaltas sa payslip mo para sa ${loans.length} utang: ${linesText(loans, 'para sa', 'at', 'pa')}. Magkano pa ang natitira sa bawat isa, at kailan ang huling bayad?`
      };
   const name = quoted(top.label, 40);
   return {
      en: `${times > 1 ? `${times} of your payslips each show` : 'Your payslip shows'} ${peso(top.php)} taken for ${name}. How much is left to pay, and when is the last payment?`,
      // FIL: native check
      local: `May kaltas na ${peso(top.php)} sa ${times > 1 ? `${times} payslip` : 'payslip'} mo para sa ${name}. Magkano pa ang natitira, at kailan ang huling bayad?`
   };
};
/** The id of a line's question: `d_<key>`, or with the round in front when it came after an answer (askMore.ts nextRound). */
const isOurs = (id: unknown, key: string) => typeof id === 'string' && id.replace(/^r\d+_(?=d_)/, '') === `d_${key}`;
/** What they answered in the app when asked about a line of ours (askMore.ts), in their own words. */
const answerTo = (input: DoubtInput, key: string): string | null => {
   for (const d of input.docs ?? []) {
      const said = str(
         list(d.answers)
            .map(obj)
            .find((a) => isOurs(a.id, key))?.a
      );
      if (said && !/^(photo:|\[Not the borrower)/i.test(said)) return said;
   }
   return null;
};
/**
 * Was this line's question put to them, on any paper, and what came back: `said` in their own words, `reply` for the team
 * (a screenshot counts as an answer). Whatever was asked once is not asked again, so these lines then drop `borrower`.
 */
const askedOf = (input: DoubtInput, key: string): { asked: boolean; said: string | null; reply: string | null } => {
   const said = answerTo(input, key);
   const on = (what: 'questions' | 'answers') => (input.docs ?? []).flatMap((d) => list(d[what]).map(obj)).filter((x) => isOurs(x.id, key));
   const photo = !said && on('answers').some((a) => /^photo:/i.test(str(a.a) ?? ''));
   return {
      asked: said != null || photo || on('questions').length > 0,
      said,
      reply: said ? `they said ${quoted(said, 150)}` : photo ? 'they sent a screenshot' : null
   };
};
const NO_ANSWER_YET = 'The app asked them. No answer yet.';
const ONE_TIME = /\b(one|1|single)[- ]?time\b|\b(only|just) once\b|\bonce (only|lang)\b|\bisang (beses|bayad)\b|\bminsan lang\b/i;

/** The month looked at: the days up to the newest payment to a lender, so an older history is judged on its own month. */
const DEBT_MONTH_DAYS = 30;
/** Said ₱3,000, paid ₱5,900: rounding, one late month or two paydays. Twice as much and this much more is not. */
const DEBT_MORE_TIMES = 2;
const DEBT_MORE_PHP = 2000;

/**
 * They said they owe, and how much a month: what left their accounts for lenders in one month, when it is far more.
 * Without an amount there is nothing to compare.
 */
function owesMore(input: DoubtInput, said: number | null): Found {
   if (said == null || said <= 0 || !input.docs) return nothing;
   const { seen, groups } = paidLenders(input);
   if (!seen) return nothing;
   const last = Math.max(...groups.flat().map((p) => p.at));
   const month = groups
      .map((g) => g.filter((p) => last - p.at < DEBT_MONTH_DAYS * DAY))
      .filter((g) => g.length)
      .sort((a, b) => sumPaid(b) - sumPaid(a));
   const paid = month.reduce((n, g) => n + sumPaid(g), 0);
   if (paid < said * DEBT_MORE_TIMES || paid - said < DEBT_MORE_PHP) return done();
   const [first, second] = month;
   const others = month.length - 2;
   const { asked, reply } = askedOf(input, 'debts_more');
   return done({
      key: 'debts_more',
      topic: 'debts',
      label: DOUBT_LABEL.debts,
      text: `They said they pay ${peso(said)} a month on loans, but ${peso(paid)} went to lenders in one month: ${paidText(first, input.now)}${
         second ? `, and ${paidText(second, input.now)}` : ''
      }${others > 0 ? `, and ${others} more` : ''}.${reply ? ` Asked in the app, ${reply}.` : ''}`,
      ask: reply ? 'See if that explains it.' : asked ? NO_ANSWER_YET : 'Ask which loans these are, and how much is left on each.',
      ...(asked
         ? {}
         : {
              borrower: {
                 en: `Your history shows ${peso(paid)} paid to loans in one month, the most to ${first[0].name}. Which loans are these, and how much is left on each?`,
                 // FIL: native check
                 local: `Makikita sa history mo na ${peso(paid)} ang naibayad sa mga utang sa loob ng isang buwan, pinakamalaki sa ${first[0].name}. Anong mga utang ito, at magkano pa ang natitira sa bawat isa?`
              }
           }),
      file: first[first.length - 1].file
   });
}

function debts(input: DoubtInput): Found {
   if (input.loanForm === null || input.signUp === null) return unread;
   const now = obj(obj(input.loanForm?.answers).debts);
   const then = obj(obj(input.signUp?.answers).debts);
   const newest = now.has ? now : then;
   if (!newest.has) return nothing;
   // They told us about a debt: a payment is no surprise, only much more than the amount they gave (2026-12-27).
   if (newest.has !== 'no') return owesMore(input, num(now.monthly) ?? num(then.monthly));
   if (!input.docs) return unread;
   const lines: Doubt[] = [];
   const { seen, groups } = paidLenders(input);
   if (groups.length) {
      const [first, second] = groups;
      lines.push({
         key: 'debts_paid',
         topic: 'debts',
         label: DOUBT_LABEL.debts,
         text: `They say they owe nobody, but ${paidText(first, input.now)}${second ? `, and ${paidText(second, input.now)}` : ''}.`,
         ask: first[0].known ? 'Ask if it is paid off.' : 'Ask if it is a loan, and how much is left.',
         ...(first[0].known
            ? {
                 borrower: {
                    en: `Your history shows a payment to ${first[0].name} on ${dayText(first[first.length - 1].at, input.now)}. How much is left to pay, or is it paid off?`,
                    // FIL: native check
                    local: `May bayad ka sa ${first[0].name} noong ${dayText(first[first.length - 1].at, input.now)}. Magkano pa ang natitira, o bayad na ba lahat?`
                 }
              }
            : {}),
         file: first[first.length - 1].file
      });
   }
   const slips = slipsOf(input);
   const slip = slips.find((s) => s.lines.length);
   const loans = (slip?.lines ?? []).filter((l) => l.kind === 'loans').sort((a, b) => b.php - a.php);
   const told = list(obj(input.payAnswers).loans).length > 0 || /\bloans?\b/i.test(videoOn(input, 'slip_deductions')?.said ?? '');
   const top = loans[0];
   const times = top ? slipsWith(slips, top) : 0;
   const said = top ? answerTo(input, 'debts_payslip') : null;
   if (slip && top && !told && said && times > 1 && ONE_TIME.test(said))
      // Their answer against their own payslips (2026-12-24: "a one time deduction", and two payslips take it).
      lines.push({
         key: 'debts_answer',
         topic: 'debts',
         label: DOUBT_LABEL.debts,
         text: `Asked about ${quoted(top.label, 40)}, they said ${quoted(said, 110)}. But ${times} payslips each take ${peso(top.php)} for it.`,
         ask: 'Ask for a screenshot of what is left.',
         borrower: {
            en: `Thank you. More than one payslip you sent takes money for ${quoted(top.label, 40)}. Please send a screenshot from that lender: the balance now, or that it is fully paid.`,
            // FIL: native check
            local: `Salamat. Higit sa isang payslip mo ang may kaltas para sa ${quoted(top.label, 40)}. Paki-send ang screenshot mula sa lender: ang balance ngayon, o na bayad na lahat.`,
            kind: 'photo'
         },
         file: slip.file
      });
   else if (slip && top && !told)
      lines.push({
         key: 'debts_payslip',
         topic: 'debts',
         label: DOUBT_LABEL.debts,
         text: `They say they owe nobody, but the payslip takes ${linesText(loans, 'for', 'and', 'more')}.${said ? ` Asked in the app, they said ${quoted(said, 110)}.` : ''}`,
         ask: said ? 'See if that fits the payslips.' : 'Ask how many months are left.',
         ...(said ? {} : { borrower: slipLoanAsk(loans, times) }),
         file: slip.file
      });
   if (!lines.length && now.has === 'no' && then.has === 'yes') {
      const who = list(then.who)
         .map((w) => OWES[String(w)])
         .filter(Boolean)
         .join(' and ');
      const month = num(then.monthly);
      lines.push({
         key: 'debts_changed',
         topic: 'debts',
         label: DOUBT_LABEL.debts,
         text: `They say they owe nobody now. At sign-up they owed ${who || 'someone'}${month ? `, ${peso(month)} a month` : ''}.`,
         ask: 'Ask if it is paid off.',
         file: null
      });
   }
   // A payslip whose deductions nobody could read is not "no loan": said as not checked, never as clear (2026-12-24).
   if (!lines.length && !slip && slips.some((s) => (s.taken ?? 0) > 0)) return unread;
   // A bank or lender is still being asked about (payslip above): their "no debts" is not called clear next to it.
   if (!lines.length && slip?.lines.some((l) => isLender(l) && l.php >= UNEXPLAINED_PHP)) return nothing;
   return lines.length || seen || slip ? done(...lines) : nothing;
}

// ── 3b. other money when pay is low ────────────────────────────────────────────────────────────────────────
/** Take-home pay a month under this is low: the first two tiers of the income ladder (incomeLadder.ts). */
export const LOW_PAY_PHP = 14_000;
/** Paydays in a month, from the pay card. How often is not known: one pay that landed is then no month. */
const PAYDAYS: Record<string, number> = { once: 1, twice: 2, weekly: 52 / 12 };
/** Take-home pay a month that their papers show; null = not proven. */
const provenMonth = (input: DoubtInput): { php: number; from: string } | null => {
   const month = monthOfPayslips(input.payslipMonth?.month, input.payslipMonth?.at, input.now);
   if (month) return { php: month.net, from: 'payslips' };
   const route = obj(input.payRoute);
   const times = route.who === 'employer' ? PAYDAYS[String(route.when)] : undefined;
   const one = payLandedOf(input.landing)?.php;
   return times && one != null ? { php: one * times, from: 'the pay seen landing' } : null;
};
/** RELATIVE, and more words people use for who helps them pay. */
const HELPER = new RegExp(`${RELATIVE.source}|\\b(pamilya|magulang|anak|boyfriend|girlfriend|fianc[eé]e?|jowa|live-?in)\\b`, 'i');
const SIDE_WORDS =
   /\b(side ?-?line|side (income|job|hustle|gig)|raket|extra (income|work)|online (selling|seller|shop)|(sari-?sari|small) store|nagbebenta|tinda(han)?)\b/i;
const SIDE_FROM: Record<string, string> = {
   sell: 'selling things',
   ride: 'delivery or rides',
   family: 'money from family',
   other: 'something else'
};
const SAYS_NO = /\b(no|not|none|never|without|nobody|no ?one|cannot|wala\w*|hindi)\b|n['’]t\b/i;
/** Do they name this, and not say there is none? "My partner has no job" and "wala akong sideline" name nobody and nothing. */
const mentions = (said: string | null, what: RegExp): boolean =>
   (said ?? '')
      .split(/[.,;!?\n]+|\b(?:but|pero|because|since|kasi|dahil|so|kaya)\b/i)
      .some((part) => what.test(part) && !SAYS_NO.test(part));
const ONLY_ME = /\b(only me|just me|me only|ako lang|mag-?isa|(?:only|just) my (?:pay|salary|job)|sahod ko lang)\b/i;
const NOT_SURE = /\b(not (so |very )?sure|don['’]?t know|hindi (ko |pa |po )*(alam|sigurado|sure))\b/i;
/** "Only me", "none", "he has no job": nobody helps. An amount, a person, or "not sure how much" is an answer. */
const saysNobody = (said: string): boolean =>
   !mentions(said, HELPER) && (ONLY_ME.test(said) || (SAYS_NO.test(said) && !NOT_SURE.test(said) && !/[1-9]/.test(said)));

/**
 * Low pay, or they said others will repay: what other money there is (2026-12-27). It is asked, and shown to the team as
 * what they said. It is never their own pay: nothing here goes into a limit, a tier or a yes, and the AI that can approve a
 * paper does not hear it (askMore.ts aboutHelp). "You told us" only for what they picked on a form; a relative or a side job
 * that only comes up in a video or a typed answer is asked in neutral words.
 */
function otherMoney(input: DoubtInput): Found {
   if ([input.loanForm, input.signUp, input.video, input.docs, input.landing, input.payslipMonth].includes(null)) return unread;
   const form = obj(input.loanForm?.answers);
   const then = obj(input.signUp?.answers);
   // No tiers in Indonesia; and sign-up already asked who sends the money, how often and when.
   if (input.market === 'ID' || form.work === 'family' || then.work === 'family') return nothing;
   const proven = provenMonth(input);
   // Not proven yet: low when they told us so themselves (their own words, never the band we placed them in).
   const said = proven ? null : saidPay(input.monthlyIncome, input.signUp?.answers);
   const low = proven ? proven.php < LOW_PAY_PHP : said?.hi != null && said.hi <= LOW_PAY_PHP;
   // Papers of good pay, and then none came: what they named to pay with is all there is now.
   const stopped = payStopped(input).line != null;
   const payback = str(form.payback) ?? str(then.payback);
   const side = obj(form.side).has ? obj(form.side) : obj(then.side);
   // Pay that is only not proven yet is no reason to ask about every side job: only about what they pay us back with.
   const picked = { help: payback === 'family', side: payback === 'side' || ((low || stopped) && side.has === 'yes') };
   if (!low && !stopped && (proven || (!picked.help && !picked.side))) return nothing;
   const heard = low || stopped ? (videoOn(input, 'payback')?.said ?? null) : null;
   const any = askedOf(input, 'help_any');
   const inAny = { help: mentions(any.said, HELPER), side: mentions(any.said, SIDE_WORDS) };
   const inVideo = { help: mentions(heard, HELPER), side: mentions(heard, SIDE_WORDS) };
   const head = stopped
      ? `Their last pay we saw came on ${dayText(printedDay(payLandedOf(input.landing)?.on) ?? input.now, input.now)}.`
      : proven
        ? `Proven pay ${peso(proven.php)} a month (${proven.from}).`
        : low
          ? `They said they earn ${said?.label} a month, not proven yet.`
          : 'Pay not proven yet.';
   const came = (what: string, x: 'help' | 'side'): string =>
      inVideo[x] ? `On video they mentioned ${what}: ${quoted(heard ?? '', 110)}.` : `Asked about other money, ${any.reply}.`;
   const lines: Doubt[] = [];
   const add = (key: string, q: { asked: boolean }, text: string, ask: string, borrower?: { en: string; local: string }) =>
      lines.push({
         key,
         topic: 'help',
         label: DOUBT_LABEL.help,
         text,
         ask,
         // Two at a time: a request asks three things in all.
         ...(borrower && !q.asked && lines.filter((l) => l.borrower).length < 2 ? { borrower } : {}),
         file: null
      });

   if (picked.help || inVideo.help || inAny.help) {
      const who = askedOf(input, 'help_partner');
      const nobody = who.said != null && saysNobody(who.said);
      add(
         'help_partner',
         who,
         `${head} ${picked.help ? 'They picked “family will help” for paying it back.' : came('a partner or family', 'help')}${who.reply ? ` Asked how much that person earns and how often, ${who.reply}.` : ''}`,
         nobody
            ? 'It reads as no help. You decide.'
            : who.reply
              ? 'Said only: not their own pay, not counted. You decide.'
              : who.asked
                ? NO_ANSWER_YET
                : 'Ask how much that person brings home and how often.',
         picked.help
            ? {
                 en: 'You told us a partner or family member will help you pay. About how much do they earn, and how often are they paid: daily, weekly or monthly?',
                 // FIL: native check
                 local: 'Sinabi mo na tutulong sa pagbabayad ang partner o kapamilya mo. Mga magkano ang kinikita nila, at gaano kadalas sila sumasahod: araw-araw, lingguhan o buwanan?'
              }
            : {
                 en: 'Will a partner or family member help you pay this loan? If yes, about how much do they earn, and how often are they paid?',
                 // FIL: native check
                 local: 'May partner o kapamilya ba na tutulong sa iyong magbayad ng loan na ito? Kung oo, mga magkano ang kinikita nila, at gaano kadalas sila sumasahod?'
              }
      );
      if (who.reply && !nobody) {
         const agree = askedOf(input, 'help_agree');
         add(
            'help_agree',
            agree,
            agree.reply
               ? `Asked if that person knows about the loan and is OK with helping, ${agree.reply}.`
               : 'Not known yet if that person knows about the loan.',
            `${agree.asked && !agree.reply ? `${NO_ANSWER_YET} ` : ''}We never contact them. They owe nothing.`,
            {
               en: 'Do they know about this loan, and are they OK with helping?',
               // FIL: native check
               local: 'Alam ba nila ang loan na ito, at OK lang ba sa kanilang tumulong?'
            }
         );
      }
   }
   if (picked.side || inVideo.side || inAny.side) {
      const asked = askedOf(input, 'help_side');
      const php = num(side.amount);
      const from = list(side.from)
         .map((f) => SIDE_FROM[String(f)])
         .filter(Boolean)
         .join(', ');
      // Money their family sends is no side job, and they did not call it one.
      const sent = side.has === 'yes' && list(side.from).length > 0 && list(side.from).every((f) => f === 'family');
      const told = sent
         ? `They say their family sends them ${php ? `${peso(php)} a month` : 'money'}.`
         : side.has === 'yes'
           ? `They say they have side income${php ? ` of ${peso(php)} a month` : ''}${from ? ` (${from})` : ''}.`
           : picked.side
             ? 'They picked “side income” for paying it back.'
             : came('side income', 'side');
      add(
         'help_side',
         asked,
         `${head} ${told}${asked.reply ? ` Asked when it last came in, ${asked.reply}.` : ''}`,
         asked.said && saysNobody(asked.said)
            ? 'It reads as no side income.'
            : asked.reply
              ? 'Look for it in their histories. Said only until you see it.'
              : asked.asked
                ? NO_ANSWER_YET
                : 'Ask when it last came in, and into which account.',
         picked.side && sent
            ? {
                 en: php
                    ? `You told us your family sends you about ${peso(php)} a month. When did it last come in, and into which GCash, Maya or bank?`
                    : 'You told us your family sends you money. About how much a month, and when did it last come in?',
                 // FIL: native check
                 local: php
                    ? `Sinabi mo na pinapadalhan ka ng pamilya mo ng mga ${peso(php)} kada buwan. Kailan ito huling pumasok, at saang GCash, Maya o bangko?`
                    : 'Sinabi mo na pinapadalhan ka ng pamilya mo. Mga magkano kada buwan, at kailan huling pumasok?'
              }
            : picked.side && php
            ? {
                 en: `You told us about side income of about ${peso(php)} a month. When did it last come in, and into which GCash, Maya or bank?`,
                 // FIL: native check
                 local: `Sinabi mo na may sideline ka na mga ${peso(php)} kada buwan. Kailan ito huling pumasok, at saang GCash, Maya o bangko?`
              }
            : picked.side
              ? {
                   en: 'You told us about side income. What is it, about how much a month, and when did it last come in?',
                   // FIL: native check
                   local: 'Sinabi mo na may sideline ka. Ano ito, mga magkano kada buwan, at kailan huling pumasok?'
                }
              : inAny.side
                ? {
                     // They just told us what it is: only what is still missing.
                     en: 'If you have side income that will help you pay, when did it last come in, and into which GCash, Maya or bank?',
                     // FIL: native check
                     local: 'Kung may sideline ka na makakatulong sa pagbabayad, kailan ito huling pumasok, at saang GCash, Maya o bangko?'
                  }
                : {
                     en: 'Do you have side income that will help you pay? If yes, what is it, about how much a month, and when did it last come in?',
                     // FIL: native check
                     local: 'May sideline ka ba na makakatulong sa pagbabayad? Kung oo, ano ito, mga magkano kada buwan, at kailan ito huling pumasok?'
                  }
      );
   }
   // Nothing named at all: asked once, openly. Who told us on a form that there is no side income is not asked again.
   // Not when the pay stopped: where it went is the question then.
   if (!lines.length && low) {
      if (!any.asked && side.has === 'no') add('help_none', any, `${head} They said they have no side income.`, 'Nothing to ask.');
      else
         add(
            'help_any',
            any,
            `${head} ${any.reply ? `Asked about other money, ${any.reply}.` : 'Nobody asked about other money.'}`,
            any.said && saysNobody(any.said)
               ? 'No other money, they say.'
               : any.reply
                 ? 'Said only: not counted.'
                 : any.asked
                   ? NO_ANSWER_YET
                   : 'Ask if a side job, a partner or family helps.',
            {
               en: 'Does any other money come in besides your pay, like a side job or help from a partner or family? Tell us where it comes from and about how much a month. If there is none, type “only me”.',
               // FIL: native check
               local: 'May iba ka pa bang pinagkukunan ng pera bukod sa sahod mo, tulad ng sideline o tulong ng partner o pamilya? Sabihin kung saan galing at mga magkano kada buwan. Kung wala, i-type ang “ako lang”.'
            }
         );
   }
   return lines.length ? done(...lines) : nothing;
}

// ── 4. how long in the job ─────────────────────────────────────────────────────────────────────────────────
type Range = { min: number; max: number };
const BAND: Record<string, Range & { words: string }> = {
   lt4: { min: 0, max: 4, words: 'under 4 months' },
   '4to12': { min: 4, max: 12, words: '4 to 12 months' },
   gt12: { min: 12, max: Infinity, words: 'over a year' }
};
/** Rounding and memory: this many months either way is no difference. */
const JOB_SLACK = 2;
const WORDS: Record<string, number> = {
   a: 1,
   an: 1,
   one: 1,
   two: 2,
   three: 3,
   four: 4,
   five: 5,
   six: 6,
   seven: 7,
   eight: 8,
   nine: 9,
   ten: 10,
   eleven: 11,
   twelve: 12
};
const N = '(\\d+(?:\\.\\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const SPAN = new RegExp(
   `(almost|nearly|about|around|more than|over)?\\s*\\b${N}(?:\\s*(?:-|to|or)\\s*${N})?(\\s+and\\s+(?:a\\s+)?half)?\\s*\\+?\\s*(months?|mos?|years?|yrs?)\\b(\\s+and\\s+(?:a\\s+)?half)?`,
   'gi'
);
const SINCE =
   /\b(?:since|hired|started|joined|from)\b[^.]{0,20}?\b(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?)?(20\d{2})\b/gi;
const AGE = /\b\d+\s*-?\s*(?:years?|yrs?)\s*-?\s*old\b|\b\d+\s*y\/?o\b/gi;

/**
 * The months a sentence gives for a job on the day it was said, widest reading first ("for 4 months" = 4 to 5, "almost 2
 * years" = 18 to 24, "since June 2026"). More than one time in it: the widest span, so nothing is called different by
 * mistake. Null when it gives none. Pure.
 */
export function monthsSaid(sentence: string, at: number): Range | null {
   const t = sentence.replace(AGE, ' ');
   const found: Range[] = [];
   for (const m of t.matchAll(SINCE)) {
      const year = Number(m[2]);
      const month = m[1] ? MONTHS.findIndex((x) => x.toLowerCase() === m[1].toLowerCase()) : null;
      const first = Date.UTC(year, month ?? 0, 1);
      const last = month == null ? Date.UTC(year, 11, 31) : Date.UTC(year, month + 1, 0);
      if (first <= at) found.push({ min: Math.max(0, (at - last) / MONTH), max: (at - first) / MONTH });
   }
   for (const m of t.replace(SINCE, ' ').matchAll(SPAN)) {
      const a = WORDS[m[2].toLowerCase()] ?? Number(m[2]);
      const b = m[3] ? (WORDS[m[3].toLowerCase()] ?? Number(m[3])) : a;
      const half = m[4] || m[6] ? 0.5 : 0;
      const years = /^y/i.test(m[5]);
      const unit = years ? 12 : 1;
      const lo = (a + half) * unit;
      const hi = (b + half) * unit;
      const word = (m[1] ?? '').toLowerCase();
      if (word === 'almost' || word === 'nearly') found.push({ min: lo - (years ? 6 : 1), max: hi });
      else if (word === 'more than' || word === 'over') found.push({ min: lo, max: Infinity });
      else if (word) found.push({ min: lo * 0.75, max: hi * 1.25 });
      // "2 years" is said for anything up to the third; with a half it is meant.
      else found.push({ min: lo, max: hi + (years && !half ? 11 : 1) });
   }
   if (!found.length) return null;
   return { min: Math.min(...found.map((r) => r.min)), max: Math.max(...found.map((r) => r.max)) };
}

const ABOUT_WORK = /\b(work(?:s|ing|ed)?|job|employ\w*|compan\w*|hired|agent|teach\w*|nurse|driver|guard|selling|sells|business)\b/i;
const NOT_THIS_JOB =
   /\b(loans?|borrow\w*|rent\w*|liv(?:e|es|ing)|married|together|contract|remaining|due|previous\w*|former\w*|before|used to|last job|ex|resign\w*|project|account)\b/i;
/** Any day after every date a note can name: only whether the sentence gives a time is asked here. */
const FAR = Date.UTC(2100, 0, 1);
/** The sentence of a call note that says how long they have worked there, or null. Pure. */
export const jobSentence = (notes: string | null | undefined): string | null =>
   sentences(notes).find((s) => s.length < 200 && ABOUT_WORK.test(s) && !NOT_THIS_JOB.test(s) && monthsSaid(s, FAR) != null) ?? null;

type Told = { at: number; range: Range; text: string; file: DoubtFile | null };

/** The start date printed on their newest payslip that has one. */
function hiredOn(input: DoubtInput): Told | null {
   const slip = (input.scans ?? [])
      .flatMap((s) => {
         const day = printedDay(obj(obj(s.facts).payslip).hire_date);
         return day != null && day <= input.now ? [{ s, day }] : [];
      })
      .sort((a, b) => b.s.created_at.localeCompare(a.s.created_at))[0];
   if (!slip) return null;
   const months = (input.now - slip.day) / MONTH;
   return {
      at: input.now,
      range: { min: months, max: months },
      text: `the payslip says they were hired on ${dayText(slip.day, input.now)}`,
      file: theFile(slip.s.paths ?? [], slip.s.origin ?? null, 'Open the payslip')
   };
}

/** Every time they, or the host's note, said how long they have worked there, newest first. */
function jobTimes(input: DoubtInput): Told[] {
   const out: Told[] = [];
   const answer = (where: string, a: DoubtInput['loanForm']) => {
      const band = BAND[String(obj(a?.answers).jobstart ?? '')];
      const at = time(a?.at);
      if (band && at != null)
         out.push({ at, range: band, text: `${where} (${dayText(at, input.now)}) they said ${band.words}`, file: null });
   };
   answer('on the loan form', input.loanForm);
   answer('at sign-up', input.signUp);
   const quote = str(input.jobQuote?.quote);
   const fromCall = /call/i.test(input.jobQuote?.from ?? '');
   const last = lastCall(input);
   if (last) {
      const tap = BAND[String(obj(last.call.answers).jobTime ?? '')];
      const said = jobSentence(last.call.notes) ?? (quote && fromCall && (last.call.notes ?? '').includes(quote) ? quote : null);
      const range = said ? monthsSaid(said, last.at) : null;
      if (tap) out.push({ at: last.at, range: tap, text: `on the call (${last.day}) they said ${tap.words}`, file: null });
      else if (said && range) out.push({ at: last.at, range, text: `the call note (${last.day}) says ${quoted(said, 130)}`, file: null });
   }
   const preAt = time(input.prescreenAt);
   const range = quote && !fromCall && preAt != null ? monthsSaid(quote, preAt) : null;
   if (quote && range && preAt != null)
      out.push({ at: preAt, range, text: `in pre-screening (${dayText(preAt, input.now)}) they said ${quoted(quote, 130)}`, file: null });
   return out.sort((a, b) => b.at - a.at);
}

/** Both cannot be true, with the time between them counted in. */
const jobDiffers = (a: Told, b: Told): boolean => {
   const passed = (a.at - b.at) / MONTH;
   return b.range.max + passed + JOB_SLACK < a.range.min || b.range.min + passed - JOB_SLACK > a.range.max;
};

function job(input: DoubtInput): Found {
   if (input.loanForm === null || input.signUp === null || !input.calls || !input.scans) return unread;
   const told = jobTimes(input);
   const paper = hiredOn(input);
   // A printed date first; then what they said last, against what they said before.
   const pairs: Array<[Told, Told]> = [
      ...(paper ? told.map((t): [Told, Told] => [t, paper]) : []),
      ...told.flatMap((a, i) => told.slice(i + 1).map((b): [Told, Told] => [a, b]))
   ];
   if (!pairs.length) return nothing;
   const off = pairs.find(([a, b]) => jobDiffers(a, b));
   if (!off) return done();
   return done({
      key: 'job_time',
      topic: 'job',
      label: DOUBT_LABEL.job,
      text: `${upper(off[0].text)}, but ${off[1].text}.`,
      ask: off[1] === paper ? 'Ask what they did before that date.' : 'Ask for the start date.',
      file: off[1].file,
      other: off[1].text
   });
}

// ── 5. rent ────────────────────────────────────────────────────────────────────────────────────────────────
function rent(input: DoubtInput): Found {
   if (input.loanForm === null || input.signUp === null || !input.calls) return unread;
   const form = obj(obj(input.loanForm?.answers).rent);
   const first = obj(obj(input.signUp?.answers).rent);
   const answer = form.mode ? form : first;
   if (answer.mode !== 'none') return nothing;
   const note = callNote(
      input,
      (s) =>
         /\brent(?:s|ed|ing|al)?\b/i.test(s) &&
         /\d/.test(s) &&
         !/\b(no rent|free|not rent\w*|doesn.?t|don.?t|previous\w*|before)\b/i.test(s)
   );
   if (!note) return nothing;
   return done({
      key: 'rent_note',
      topic: 'rent',
      label: DOUBT_LABEL.rent,
      text: `They say they pay no rent, but ${note}.`,
      ask: 'Ask if they still rent, and how it is paid.',
      file: null
   });
}

// ── 6. the video answers ───────────────────────────────────────────────────────────────────────────────────
function video(input: DoubtInput): Found {
   if (input.video === null) return unread;
   const read = (input.video?.answers ?? []).filter((a) => Object.keys(obj(a.read)).length);
   if (!read.some((a) => ['fits', 'differs'].includes(String(obj(a.read).fit)))) return nothing;
   // A person watched the clips and said the answers fit: that settles it.
   if (input.video?.decision === 'ok') return done();
   return done(
      ...read
         .filter((a) => obj(a.read).fit === 'differs')
         .map((a): Doubt | null => {
            const why = str(obj(a.read).why);
            if (!why) return null;
            return {
               key: `video_${a.n}`,
               topic: 'video',
               label: `${DOUBT_LABEL.video} ${a.n}`,
               text: cut(why, 200),
               ask: 'Watch it, then ask again.',
               file: a.path ? { kind: 'clip', path: a.path, origin: null, label: 'Watch the clip' } : null,
               ai: true
            };
         })
   );
}

// ── 7. the pay itself ──────────────────────────────────────────────────────────────────────────────────────
/** What they typed and what the payslips say are the same pay within this: a share of the payslip's, and pesos. */
const PAY_SHARE = 0.25;
const PAY_SLACK_PHP = 1000;
const payFar = (said: number, paper: number) => Math.abs(said - paper) > Math.max(PAY_SLACK_PHP, paper * PAY_SHARE);

/**
 * What they said they earn when they signed up, next to a month of their payslips. A band is only off when it is far from
 * the pay before AND after deductions: nobody asked them which one they meant. Pure.
 */
function signUpPay(input: DoubtInput, month: { gross: number; net: number } | null) {
   if (!month || input.signUp === null) return null;
   const said = saidPay(input.monthlyIncome, input.signUp?.answers);
   if (!said) return null;
   return {
      words: `${said.from === 'sign_up' ? 'At sign-up they said' : 'On their profile they picked'} ${said.label} a month`,
      more: said.lo > month.gross && payFar(said.lo, month.gross),
      less: said.hi != null && said.hi < month.net && payFar(said.hi, month.net)
   };
}

/** The amounts they typed, next to their payslips. Each part only when the payslips can answer it. */
function payAmounts(input: DoubtInput): { compared: boolean; line: Doubt | null } {
   const route = obj(input.payRoute);
   const told = obj(input.payAnswers);
   const times = route.who === 'employer' ? { once: 1, twice: 2 }[String(route.when)] : undefined;
   const typed = times ? num(route.amount) : null;
   const kept = num(told.net);
   const month = input.market === 'ID' ? null : monthOfPayslips(input.payslipMonth?.month, input.payslipMonth?.at, input.now);
   const monthNet = month?.net ?? null;
   // In pesos: they type pesos, and the payslip can be in yen.
   const one = payLandedOf(input.landing)?.php ?? null;
   // One payslip can be for half a month: more than it, twice a month, is too much whichever it is; less says nothing.
   const paper = times && monthNet != null ? monthNet / times : times === 2 && one != null && typed != null && typed > one ? one : null;
   const shown = paper != null && one != null && !payFar(one, paper) ? one : paper;
   const eachOff = typed != null && paper != null && payFar(typed, paper);
   const monthOff = kept != null && monthNet != null && payFar(kept, monthNet);
   const first = signUpPay(input, month);
   const compared = (typed != null && paper != null) || (kept != null && monthNet != null) || first != null;
   // Saying less than the payslips show is no worry by itself; next to another amount that is off, it is one more story.
   const firstOff = first != null && (first.more || (first.less && (eachOff || monthOff)));
   if (!eachOff && !monthOff && !firstOff) return { compared, line: null };
   const parts = [
      eachOff ? `They typed ${typedMoney({ amount: typed, typed: route.typed, currency: route.currency })} each payday, but the payslip shows ${peso(shown as number)}.` : null,
      monthOff ? `They said ${typedMoney({ amount: kept, typed: obj(told.typed).net, currency: told.currency })} a month is left after deductions, but the payslips add up to ${peso(monthNet)}.` : null,
      firstOff ? `${first.words}${monthOff ? '' : `, but the payslips add up to ${peso(monthNet as number)} after deductions`}.` : null
   ].filter(Boolean);
   const gross = num(told.gross) ?? month?.gross ?? null;
   const whole = eachOff && times === 2 && gross != null && Math.abs(typed - gross) <= gross * 0.05;
   return {
      compared,
      line: {
         key: 'pay_amount',
         topic: 'pay',
         label: DOUBT_LABEL.pay,
         text: parts.join(' '),
         ask: `${eachOff || monthOff ? 'Ask how much arrives each payday.' : 'Ask how much they really take home in a month.'}${whole ? ` ${typedMoney({ amount: typed, typed: route.typed, currency: route.currency })} looks like their whole month before deductions.` : ''}`,
         ...(eachOff || monthOff
            ? {
                 borrower: {
                    en: 'How much of your pay arrives each payday, after everything is taken off? If it changes, tell us the lowest and the highest.',
                    // FIL: native check
                    local: 'Magkano ang dumarating na sahod mo kada payday, pagkatapos ng lahat ng kaltas? Kung nagbabago, sabihin ang pinakamababa at pinakamataas.'
                 }
              }
            : {}),
         file: slipsOf(input)[0]?.file ?? ALL_FILES
      }
   };
}

type LandedInput = Pick<DoubtInput, 'docs' | 'idName' | 'landing'>;
/** The lines in their histories that are the payslip's landed pay: that day and that money. */
const landedRows = (input: LandedInput): ReturnType<typeof historyRows> => {
   const landed = payLandedOf(input.landing);
   const day = landed ? printedDay(landed.on) : null;
   if (!landed || day == null || !input.idName) return [];
   return historyRows(input).filter((r) => r.at === day && r.amount > 0 && Math.abs(r.amount - landed.net) <= landed.net * 0.02);
};
/**
 * Did the landed pay come in under the borrower's own name? No when it can't be told: no ID name, no such line, or the same
 * amount under another name too (which one is the pay is not known). Whoever words the landing asks this. Pure.
 */
export const landedFromSelf = (input: LandedInput): boolean => {
   const rows = landedRows(input);
   return rows.length > 0 && rows.every((r) => ownNameOnLine(r.text, [input.idName]));
};

/** The pay that landed came in under their own name: it was moved from another account, which we have not seen. */
function payFromSelf(input: DoubtInput): { compared: boolean; line: Doubt | null } {
   const rows = landedRows(input);
   const day = rows[0]?.at;
   if (day == null || input.now - day > PAID_DAYS * DAY) return { compared: false, line: null };
   if (!landedFromSelf(input)) return { compared: true, line: null };
   const [row] = rows;
   const money = `${moneyText(row.amount, payLandedOf(input.landing)?.currency)} on ${dayText(day, input.now)}`;
   const name = quoted(row.text.replace(/\s*[—–-]*\s*\btransfer(?:red)?\s*$/i, ''), 60);
   const heard = videoOn(input, 'money_in');
   const said = heard && heard.paper.includes(peso(row.amount)) && saysEmployerSent(heard.said) ? heard.said : null;
   const landed = payLandedOf(input.landing);
   const whole = landed != null && Math.abs(landed.net - row.amount) < 1;
   const { asked, reply } = askedOf(input, 'pay_from_self');
   return {
      compared: true,
      line: {
         key: 'pay_from_self',
         topic: 'pay',
         label: DOUBT_LABEL.pay,
         text: `${
            said
               ? `On video they said ${quoted(said, 110)}, but the ${money} came in under their own name, ${name}.`
               : `The ${money} is ${whole ? 'the payslip’s take-home to the peso' : `about the payslip’s take-home, ${moneyText(landed?.net ?? 0, landed?.currency)}`}, so the pay did land. It came in under their own name, ${name}: moved from an account we have not seen, often a payroll bank.`
         }${reply ? ` Asked in the app, ${reply}.` : ''}`,
         ask: reply
            ? 'Ask for that account’s history.'
            : asked
              ? NO_ANSWER_YET
              : 'Ask which account the pay goes into first, and for its history.',
         ...(asked
            ? {}
            : {
                 borrower: {
                    en: `Your pay of ${money} came in from an account in your own name. Where does your employer send your pay first: which bank or app?`,
                    // FIL: native check
                    local: `Ang sahod mo na ${moneyText(row.amount, landed?.currency)} noong ${dayText(day, input.now)} ay galing sa account na nakapangalan sa iyo. Saan unang pinapadala ng employer mo ang sahod: anong bangko o app?`
                 }
              }),
         file: row.file
      }
   };
}

/** Pay moves with overtime and absences: money in of at least this share of the pay that landed counts as "pay came". */
export const PAY_AGAIN_SHARE = 0.5;
/** Pay can come this many days before the day it is due or after it, and the history has to run this far past it. */
const PAY_BEFORE = 5;
const PAY_AFTER = 10;
const PAY_COVER = 7;
const MONTH_NAMES = 'January February March April May June July August September October November December'.split(' ');
/** The same day, `n` months later; the last day of that month when it is shorter. */
const monthsOn = (at: number, n: number): number => {
   const d = new Date(at);
   const [y, m] = [d.getUTCFullYear(), d.getUTCMonth() + n];
   return Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()));
};
/** Two names for one bank or wallet ("Rizal Commercial Banking" and RCBC), as proofChecks.paydayChecks compares them. */
const oneBank = (a: string | null, b: string | null): boolean => sameBank(a, b) || (bankOf(a) != null && bankOf(a) === bankOf(b));

/**
 * The payslip's pay landed once, and a month later there is none (2026-12-27: one matched payday closed the question for good).
 * Only said when the history of the account it landed in runs right over that day, and no pay-sized money came into any
 * account of theirs. A loan, a refund, or money they moved themselves is not pay, except when it is the payslip's own
 * amount (payFromSelf above). When in doubt, nothing.
 */
function payStopped(input: DoubtInput): { compared: boolean; line: Doubt | null } {
   const none = { compared: false, line: null };
   const landed = payLandedOf(input.landing);
   const first = landed?.currency === 'PHP' ? printedDay(landed.on) : null;
   const bank = str(obj(input.landing).landed_in);
   if (!landed || first == null || !bank) return none;
   const accounts = ownHistories(input).map((h) => {
      const rows = h.rows.flatMap((r) => {
         const amount = num(r.amount);
         return amount == null
            ? []
            : [
                 {
                    amount,
                    at: printedDay(r.date),
                    sure: r.date_unsure !== true,
                    description: str(r.description) ?? str(r.source_text) ?? '',
                    source_text: str(r.source_text) ?? ''
                 }
              ];
      });
      const loans = loansIn(rows);
      const days = rows.map((r) => r.at).filter((at): at is number => at != null);
      return {
         ...h,
         from: Math.min(...days),
         to: Math.max(...days),
         // Big enough to be the pay; `moved` = they moved it themselves, and it is not the payslip's own amount.
         paid: rows
            .filter((r) => r.amount >= landed.net * PAY_AGAIN_SHARE && !loans.has(r) && !cameBack(r))
            .map((r) => ({
               ...r,
               moved:
                  (OWN_POCKET.test(r.description) || ownNameOnLine(r.description, [input.idName])) &&
                  Math.abs(r.amount - landed.net) > landed.net * 0.02
            }))
      };
   });
   let compared = false;
   for (const n of [1, 2, 3]) {
      const due = monthsOn(first, n);
      const [start, end] = [due - PAY_BEFORE * DAY, due + PAY_AFTER * DAY];
      if (end > input.now) break;
      if (input.now - due > PAID_DAYS * DAY) continue;
      const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);
      // One history over the whole stretch, or papers of that account that overlap: a hole between two papers is no cover.
      const cover = due + PAY_COVER * DAY;
      const papers = accounts
         .filter((a) => oneBank(a.bank, bank) && Number.isFinite(a.from) && unseenDays(a.unseen, isoDay(start), isoDay(cover)) === 0)
         .sort((a, b) => a.from - b.from);
      let seen: { from: number; to: number; files: Json[] } | null = null;
      for (const p of papers) {
         if (seen && seen.from <= start && seen.to >= cover) break;
         seen =
            seen && p.from <= seen.to ? { from: seen.from, to: Math.max(seen.to, p.to), files: p.to > seen.to ? p.files : seen.files } : p;
      }
      if (!seen || seen.from > start || seen.to < cover) break;
      compared = true;
      // Money with no day, or a day that is not sure, may be the pay we look for.
      const near = accounts.flatMap((a) => a.paid).filter((r) => r.at == null || !r.sure || (r.at >= start && r.at <= end));
      if (near.some((r) => !r.moved)) continue;
      const moved = near.find((r) => r.at != null);
      const { asked, reply } = askedOf(input, 'pay_stopped');
      const month = MONTH_NAMES[new Date(due).getUTCMonth()];
      return {
         compared,
         line: {
            key: 'pay_stopped',
            topic: 'pay',
            label: DOUBT_LABEL.pay,
            text: `Their pay of ${peso(landed.net)} landed on ${dayText(first, input.now)}. Their ${cut(bank, 40)} history covers ${dayText(due, input.now)} (it runs to ${dayText(seen.to, input.now)}) and no pay like it is there, or in their other histories.${
               moved?.at != null ? ` ${peso(moved.amount)} on ${dayText(moved.at, input.now)} came from an account of their own.` : ''
            }${reply ? ` Asked in the app, ${reply}.` : ''}`,
            ask: reply
               ? 'Check it: ask for that payslip, or the account it went to.'
               : asked
                 ? NO_ANSWER_YET
                 : `Ask where the ${month} pay went, or if the job changed.`,
            ...(asked
               ? {}
               : {
                    borrower: {
                       en: `Your pay came in on ${dayText(first, input.now)}. Which account did your ${month} pay go to?`,
                       // FIL: native check
                       local: `Pumasok ang sahod mo noong ${dayText(first, input.now)}. Saang account pumasok ang sahod mo para sa ${month}?`
                    }
                 }),
            file: theFile(
               seen.files.map((f) => f.path),
               null,
               'Open the history'
            )
         }
      };
   }
   return { compared, line: null };
}

function pay(input: DoubtInput): Found {
   const typed =
      num(obj(input.payRoute).amount) != null ||
      num(obj(input.payAnswers).net) != null ||
      saidPay(input.monthlyIncome, input.signUp?.answers) != null;
   if (input.landing === null || (typed && input.payslipMonth === null) || !input.docs) return unread;
   const parts = [payAmounts(input), payFromSelf(input), payStopped(input)];
   return parts.some((p) => p.compared) ? done(...parts.map((p) => p.line)) : nothing;
}

// ── all of it ──────────────────────────────────────────────────────────────────────────────────────────────
// ── 0. gambling ────────────────────────────────────────────────────────────────────────────────────────────
/** Betting in anything they sent, first of all lines (George, 2026-12-22: "put the notifications under what doesn't add up"). */
function gambling(input: DoubtInput): Found {
   if (input.bets === null) return unread;
   if (!input.bets) return nothing;
   return done(
      ...input.bets.slice(0, 3).map(
         (b, i): Doubt => ({
            key: `gambling_${i + 1}`,
            topic: 'gambling',
            label: b.unsure ? 'May be gambling' : DOUBT_LABEL.gambling,
            text: `${b.text}.`,
            ask: b.unsure ? 'Open it and look.' : b.big ? '₱1,000 or more: ask who it was for first, then you decide.' : 'Under ₱1,000 that we can see, so you decide.',
            file: b.paths.length ? theFile(b.paths, b.origin, 'See the paper') : null
         })
      )
   );
}

// ── 0b. payments with no name ─────────────────────────────────────────────────────────────────────────────────────
/**
 * The same round amount to a QR code again and again, and the paper does not say to whom (unnamedPays.ts). The betting check
 * reads names, so it can say nothing about these. A question, never "gambling": a shop owner paying a supplier looks the same.
 * "Web Pay" with no name again and again on one day (webPays.ts) is a line of its own here, for the team only.
 */
function unnamed(input: DoubtInput): Found {
   const lately = (r: UnnamedRun | WebRun) => {
      const at = printedDay(r.d);
      return at != null && at <= input.now && input.now - at <= PAID_DAYS * DAY;
   };
   const own = ownHistories(input);
   const scans = input.market === 'ID' ? [] : (input.scans ?? []);
   const papers = [
      ...own.map((h) => ({
         runs: unnamedRuns(h.rows).filter(lately),
         web: webRuns(h.rows).filter(lately),
         file: theFile(h.files.map((f) => f.path), null, 'Open the history')
      })),
      ...scans.map((s) => ({
         runs: savedRuns(obj(s.facts).unnamed_pays).filter(lately),
         web: savedWebRuns(obj(s.facts).web_pays).filter(lately),
         file: theFile(s.paths ?? [], s.origin ?? null, 'Open the history')
      }))
   ];
   const runs = mostRuns(papers.map((p) => p.runs));
   const web = mostWebRuns(papers.map((p) => p.web));
   if (!runs.length && !web.length) return !input.docs || !input.scans ? unread : own.length || scans.some((s) => HISTORY.has(s.doc_type ?? '')) ? done() : nothing;
   // No `borrower`: nothing about it is asked in the app. What they said about QR payments is not about these.
   const webLine: Doubt | null = web.length
      ? {
           key: WEB_PAYS,
           topic: 'unnamed',
           label: DOUBT_LABEL.unnamed,
           text: `“Web Pay” payments with no name, again and again on one day: ${webRunsWords(web)}. Online betting sites are often paid this way.`,
           ask: 'Ask for the screen of one of these payments: it names who got the money.',
           file: papers.find((p) => p.web.some((r) => r.d === web[0].d && r.n === web[0].n && r.php === web[0].php))?.file ?? ALL_FILES
        }
      : null;
   if (!runs.length) return done(webLine);
   const [top] = runs;
   const said = answerTo(input, UNNAMED_PAYS);
   const qrLine: Doubt = {
      key: UNNAMED_PAYS,
      topic: 'unnamed',
      label: DOUBT_LABEL.unnamed,
      text: `${unnamedText(runs)}${said ? ` We asked, and they said ${quoted(said, 150)}.` : ''}`,
      ask: said ? 'Does that fit? Ask for a receipt if not.' : UNNAMED_ASK,
      ...(said ? {} : { borrower: unnamedAsk(runs) }),
      file: papers.find((p) => p.runs.some((r) => r.d === top.d && r.php === top.php && r.n === top.n))?.file ?? ALL_FILES
   };
   return done(qrLine, webLine);
}

const CHECKS: ReadonlyArray<[DoubtTopic, (input: DoubtInput) => Found]> = [
   ['gambling', gambling],
   ['unnamed', unnamed],
   ['name', names],
   ['pay', pay],
   ['payslip', payslip],
   ['debts', debts],
   ['help', otherMoney],
   ['job', job],
   ['video', video],
   ['rent', rent],
   ['bill', bill]
];

const NOTES = new Set(['payslip_total_only', 'bill_name', 'bill_name_2']);

/** Everything that doesn't add up for one person, most useful first. A surprise in one check never costs the others. Pure. */
export function notAddingUp(input: DoubtInput): Doubts {
   const out: Doubts = { lines: [], clear: [], unread: [] };
   for (const [topic, check] of CHECKS) {
      let found: Found;
      try {
         found = check(input);
      } catch {
         found = unread;
      }
      out.lines.push(...found.lines);
      if (found.state === 'unread') out.unread.push(topic);
      else if (found.state === 'done' && !found.lines.length) out.clear.push(topic);
   }
   // Not a difference, only something nobody could check or a plain note: after the real ones.
   const last = (l: Doubt) => (NOTES.has(l.key) || l.topic === 'help' ? 1 : 0);
   out.lines.sort((a, b) => last(a) - last(b));
   // The same deductions seen twice: the payslip line already says it.
   if (out.lines.some((l) => l.topic === 'payslip')) {
      const slip = input.video?.answers.find((a) => a.kind === 'slip_deductions')?.n;
      out.lines = out.lines.filter((l) => l.key !== `video_${slip}`);
   }
   return out;
}

/** The lines as the team's post carries them. Nothing found = no lines at all. Pure. */
export const DOUBTS_HEADING = '🔎 What doesn’t add up';
export const DOUBTS_IN_POST = 5;
export const doubtPostLines = (d: Doubts): string[] => {
   if (!d.lines.length) return [];
   const more = d.lines.length - DOUBTS_IN_POST;
   return [
      [
         DOUBTS_HEADING,
         ...d.lines.slice(0, DOUBTS_IN_POST).map((l) => `• ${l.label}: ${cut(l.text, 240)}${l.ai ? ' (AI)' : ''} ${l.ask}`),
         ...(more > 0 ? [`• ${more} more on their profile.`] : [])
      ].join('\n')
   ];
};
