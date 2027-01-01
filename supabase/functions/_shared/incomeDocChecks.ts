import { LOAN_IN, loansIn, OWN_POCKET } from './loanIn.ts';
import { type BalanceBreak, BALANCE_SLACK, balanceBreakRefs, balancePlaces, type BalancePlaces, breaksLine, dayIn, GCASH_LIST_GAPS, gcashGapsLine, moneyIn, onGcashList, placesWithText } from './balanceOrder.ts';
import type { BetSize } from './betSize.ts';
import { isJapanesePay, PER_USD } from './foreignPay.ts';
import { ENHANCER_NOTE, fileMarkers, gcashRefIssues, type ImageInfo, isAiSize } from './fileForensics.ts';
import { nameLevel } from './nameLevel.ts';
import type { NameRead } from './paperChecks.ts';
import type { LeftOut } from './unreadPhotos.ts';
import { namesMatch } from './proofGaps.ts';
import { UNNAMED_ASK, UNNAMED_PAYS, unnamedRuns, unnamedText } from './unnamedPays.ts';
import { webMaybeDetail, webRuns } from './webPays.ts';
import { OTHER_PAYSLIP_FLAG, type SumOff, sumOffLine } from './payslipSum.ts';
import type { PayMonth, Slip } from './payslipMonth.ts';
import { normalPay } from './oneTimePay.ts';
import { cameBack } from './cameBack.ts';
import { type Payslip, payslipAddsUp, reconcilePayslip } from './payslipMath.ts';
import type { PayPaper } from './incomeDocPapers.ts';
import { GAMBLING_HOLD_FLAGS, GAMBLING_MAYBE_FLAG } from './incomeDocPhotos.ts';
import { NOT_LOOKED } from './notLooked.ts';
import { walletLines, walletNotable, walletParty, type WalletRead, walletRead } from './businessWallet.ts';
import { moneyReason, type MoneyReason, moneyReasonLine, oddMoney } from './moneyReason.ts';
import { type AccountRead, accountLabel, accountsLine, allRows, otherAccounts, type PageAccount } from './docAccountRows.ts';
import type { DateMark } from './historyDates.ts';
import type { Range } from './statementCoverage.ts';

// The maths on a paper that was already read: the numbers of a payslip or a money history, the flags, the score.
// Nothing here reads a file or asks an AI; it works on what the reader wrote down (Extracted).
// Kept apart from incomeDocs.ts on purpose: this file imports nothing of the paper checks with running code.
// Functions that only show a saved result again (admin-fund-loan, loan-weekly-digest, through savedDocMath.ts)
// take the maths from here and stay small. Do NOT import incomeDocs.ts, docAccounts.ts or any other file of the
// paper checks here with running code: src/test/functionSize.test.ts fails then.

/** What the borrower types as their income is in one of these, so only these are held against it. */
const STATED_IN = new Set(['PHP', 'IDR', 'THB']);

export type Nullable<T> = T | null;

export type ExtractedField = { key: string; label: string; value: string; page: number; source_text: string };
export type ExtractedTransaction = {
   date: string;
   description: string;
   amount: number;
   balance: Nullable<number>;
   page: number;
   source_text: string;
   /** Only when true: the day is not printed where the reader took it from (historyDates.ts). Never say it as a fact. */
   date_unsure?: DateMark;
   /** Only while reading: no date line above this row on its picture (markDates takes it off). Never saved. */
   no_line?: true;
};
export type Extracted = {
   readable: boolean;
   unreadable_reason: Nullable<string>;
   doc_type: 'gcash_history' | 'maya_history' | 'bank_statement' | 'payslip' | 'remittance' | 'business_permit' | 'gig_earnings' | 'seller_payout' | 'freelance_earnings' | 'sss_contributions' | 'other';
   holder_name: Nullable<string>;
   institution: Nullable<string>;
   /**
    * The bank a photo looks like, when no page prints its name (`institution` is null then). Only keeps the pages of two
    * banks apart: never said to anyone, and never the bank we ask for. Absent = printed, or an older read.
    */
   institution_guess?: string;
   currency: Nullable<string>;
   period_start: Nullable<string>;
   period_end: Nullable<string>;
   opening_balance: Nullable<number>;
   closing_balance: Nullable<number>;
   payslip: Nullable<Payslip>;
   fields: ExtractedField[];
   transactions: ExtractedTransaction[];
   visual_anomalies: string[];
   /**
    * Government ID numbers printed on a payslip / SSS record (SSS, PhilHealth, Pag-IBIG, TIN). Only ever
    * held in memory: hashed into income_documents.id_hashes (idKeys) and emptied before anything is saved.
    */
   id_numbers?: Array<{ type: string; value: string }>;
   /** Every separate payslip on the pages (payslipMonth.ts adds them up to a month). Absent on older reads. */
   slips?: Slip[];
   /** Payslips of this send whose own numbers don't add up, the same in two reads (payslipSum.ts). Absent = none. */
   sums_off?: SumOff[];
   /** A payslip that did not add up, and the second read of it gave no answer (incomeDocs.ts extract): no automatic yes. Absent = no. */
   sums_unsure?: true;
   /** Other bank or wallet accounts in the same send (docAccounts.ts). Absent with one account. */
   accounts?: AccountRead[];
   /** A payslip with a history in the same send: the history's own name and dates (the rows above are its rows). */
   history_in?: Pick<Extracted, 'doc_type' | 'institution' | 'institution_guess' | 'currency' | 'period_start' | 'period_end'>;
   /** The stretches between two photos that no photo shows (photoGaps.ts): not days of history. Absent = none. */
   unseen?: Range[];
   /** Screenshots of a history: is the newest end of the list in them, and the date the screen prints for it (listTop.ts). Recorded only. Absent = not told, or a PDF. */
   list_top?: 'shown' | 'not_shown';
   as_of?: string;
   /** Only next to `accounts`: the rows above were read from photos. */
   from_photos?: boolean;
   /** Only while reading: which account each photo page shows. Never saved. */
   page_accounts?: PageAccount[];
   /** The name was read a second time (secondName.ts): what the first read said, and what came of it. */
   name_read?: NameRead;
   /** The model that read the photos, when it was not the usual reader (photoReader.ts). Absent = READER_MODEL. */
   read_by?: string;
   /** Only when true: a money list with its amount / balance columns cut off (moneyCutOff). Refused only with the switch on (cutOffRefused). */
   money_cut_off?: true;
   /** Same-looking rows first taken for copies and put back, because the balance proves they are real (rowsPutBack.ts). Absent = none. */
   rows_put_back?: number;
   /** Pages past the most we read of a PDF of screenshots (picturePdf.ts). Absent = all were read. */
   pages_not_read?: number;
   /** Rows our reader lost or copied wrong, put right from the text inside the PDF (rowsFromText.ts). Absent = none. */
   rows_from_text?: number;
   /** Pictures of this send were read by the backup reader although Claude is the reader (backupRead in notLooked.ts). Absent = no. */
   backup_read?: true;
   /** The daily interest that was left out of the list (dropInterestTable): the closing balance may have it in it. Absent = none. */
   interest_apart?: number;
   /** Rows that came twice in this send (screenshots that overlap, or a PDF and screenshots of the same days) and were counted once (rowsOnce.ts). Absent = none. */
   rows_twice?: number;
   /** A photo of a payslip whose net pay is covered, cut off, folded or in glare (hiddenPay.ts). Its net_pay is then null. Absent = it shows. */
   net_pay_hidden?: true;
   /** The reader gave a net pay and copied no printed words for it. It stays as read, nobody is asked: only a line for the team. */
   net_pay_no_words?: true;
   /** Refused as unreadable, and the picture itself is tiny (hiddenPay.ts tinyPhoto): a copy, not the screenshot. Absent = no. */
   low_res?: true;
   /** The page of a photo nobody could read (unreadPhotos.ts): the whole send is refused for it. Absent = none. */
   photo_unread?: number;
   /** Clear photos in the send that were not counted (not proof, or only part of a paper): said to the team. Absent = none. */
   left_out?: LeftOut[];
};

export type Flag = {
   code: string;
   severity: 'red' | 'orange' | 'info';
   detail: string;
   /** Only on the 'gambling' flag: how much was bet (betSize.ts). Pesos only; another currency counts as not read. */
   bet?: BetSize;
};

export type Metrics = {
   months_covered: number;
   transaction_count: number;
   total_in: number;
   total_out: number;
   monthly_in: number;
   monthly_out: number;
   average_balance: Nullable<number>;
   lowest_balance: Nullable<number>;
   regular_deposits: Array<{ amount: number; months: number; description: string; refs: string[]; payday: Nullable<number> }>;
   /**
    * The regular deposit that looks like their pay (monthly = per month, so a 15th/30th salary counts twice),
    * or null when none does. Absent on rows saved before 2026-12-01 (see monthlyIncome).
    */
   pay?: Nullable<{ monthly: number; amount: number; description: string; refs: string[]; payday: Nullable<number> }>;
   largest_in: Nullable<{ amount: number; share: number; ref: string }>;
   net_pay: Nullable<number>;
   /** Payslips: pay before deductions. Absent on rows saved before 2026-12-03 (backfilled by migration). */
   gross_pay?: Nullable<number>;
   /** 13th month and bonuses on the payslip, left out of net_pay and gross_pay here (oneTimePay.ts). Absent = none. */
   one_time_pay?: number;
   /**
    * Money in per month after taking out what is plainly not income (notIncomeRows): what stands in for income
    * when there is no payslip and no pay deposit. Null = the read can't be trusted, so no figure at all. Absent
    * on rows saved before 2026-12-12 (those keep monthly_in). SQL: app_private.income_doc_monthly_php.
    */
   income_in?: Nullable<number>;
   /** The money in that was not counted as income, by kind (2026-12-12). */
   not_income?: NotIncome[];
   /** How the wallet is used: a business wallet, money passing through (businessWallet.ts, 2026-12-13). */
   wallet?: Nullable<WalletRead>;
   /** Payslips: how many were added up to the month, and whether they cover one (payslipMonth.ts). */
   /**
    * `ask` = "We have your payslip for …, we still need the one for …" when the list asks for it instead of question p0: the links
    * say it in these words (app_private.payslip_half_words).
    */
   pay_month?: { status: PayMonth['status']; count: number; ask?: string };
   /**
    * Pay papers found among the unused pages of a history send (incomeDocPapers.ts, 2026-12-14). Only on the SAVED row:
    * never on the metrics the score, checks, verdict, risk or AI opinion read, and no SQL limit reads it. Absent when none.
    */
   pay_papers?: PayPaper[];
};

/** Their open request or loan, in USD. */
export type LoanContext = { amount: number; total_repayment: number; due_date: Nullable<string> };

export const round2 = (n: number) => Math.round(n * 100) / 100;
const monthKey = (date: string) => (/^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : null);
const dayOf = (date: string) => (/^\d{4}-\d{2}-\d{2}/.test(date) ? Number(date.slice(8, 10)) : null);
const median = (xs: number[]) => {
   if (!xs.length) return null;
   const s = [...xs].sort((a, b) => a - b);
   return s[Math.floor(s.length / 2)];
};

/** The shortest part of a month a document's money is spread over when made monthly (half a month). */
export const MIN_MONTH_SHARE = 0.5;

// When a regular deposit stands in for income (2026-12-01). A 29-day GCash history can
// touch two calendar months, so a small transfer seen twice was "regular" and became a store owner's
// income, against many times more coming in. Pay has to show up ~a month apart (25+ days: Jan 31 →
// Feb 28, or a Friday payday moving a few days) AND be a real part of the money in, unless it says salary/payroll.
const PAY_MIN_SPAN_DAYS = 25;
const PAY_MIN_SHARE_OF_IN = 0.25;
// A deposit that says payroll/salary needs a smaller share, but still a real one (2026-12-03): a small transfer
// read as "payroll" on a statement with far more coming in (most of it on their paydays) became the whole income and put
// a good earner on tier 1. Under a tenth of the money in, a payroll line is not the income: money in counts instead.
const PAYROLL_MIN_SHARE_OF_IN = 0.1;
// Pay lands at most about weekly; dozens of similar store sales in a month are sales, not a salary.
const PAY_MAX_PER_MONTH = 5;
const PAYROLL_WORD = /\b(payroll|salary|sahod|gaji)\b/i;
export const isPayroll = (text: string) => PAYROLL_WORD.test(text) || isJapanesePay(text);
/** A money-in line that itself says payroll or salary, and is not a salary loan or advance. Pure. */
export const saysPay = (text: string): boolean => isPayroll(text) && !LOAN_IN.test(text) && !/\badvance\b/i.test(text);

// ---- Money in that is not income (George 2026-12-12: turnover is not income) ----------------------
// With no payslip and no pay deposit, ALL money in stood in for income: a wallet that a lot of money passed through in
// four weeks (most of it sent on to a bank the same day) read as all income, and the opinion called a
// loan a tiny share of it. Only what can be told from the rows is taken out; the rest stays, and is
// named "money in, no pay pattern" for the team and the opinion (incomeBasis).
export const NO_INCOME_LEFT = 'no_income_left';
export type NotIncome = { kind: 'own_account' | 'loan' | 'reversal' | 'in_and_out' | 'back_and_forth'; total: number; refs: string[] };
const ACCOUNT_ENDING = /(?:from|to)\s+(.{2,60}?)\s+(?:with\s+)?account ending in\s+(\d{3,6})/i;
const accountKey = (description: string) => {
   const m = description.match(ACCOUNT_ENDING);
   if (m) return `${m[1].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${m[2]}`;
   return description.match(OWN_POCKET)?.[1].toLowerCase() ?? null;
};
/** Under this an equal amount in and out on the same day is everyday spending, not money passing through. */
const IN_AND_OUT_MIN = 1000;
/**
 * The money-in rows that are not income, by kind: a reversal or refund; a loan paid out to them; money that
 * went round with an account of their own (the same bank account or savings pocket both sends money here and
 * receives it from here: only what came BACK is taken out, so a salary moved over from their bank still
 * counts, 2026-12-03); and money that left again for the same amount (give or take a fee) the same or the
 * next day; and money that went back and forth with the same wallet number (2026-12-13: most of a busy month
 * came from GCash numbers the holder also sent money to — per number, only what was not sent back stays).
 * No peso of a row is taken out twice. Pure.
 */
export const notIncomeRows = (tx: ExtractedTransaction[]): NotIncome[] => {
   // Per own account: how much this statement sent there, still to be set against what came from it.
   const sentTo = new Map<string, number>();
   // Per wallet number: the same, for "Transfer from 09… to 09…" rows.
   const sentToNumber = new Map<string, number>();
   for (const t of tx) {
      if (!(t.amount < 0)) continue;
      const key = accountKey(t.description);
      if (key) sentTo.set(key, (sentTo.get(key) ?? 0) - t.amount);
      const number = key ? null : walletParty(t);
      if (number) sentToNumber.set(number, (sentToNumber.get(number) ?? 0) - t.amount);
   }
   // Money in from each own account / wallet number: a payment out to one that also pays in is set against ITS
   // money in above, so it can't also be the "out again" half of someone else's deposit (one payment out, one use).
   const paysIn = new Set<string>();
   for (const t of tx) {
      if (!(t.amount > 0)) continue;
      const key = accountKey(t.description) ?? walletParty(t);
      if (key) paysIn.add(key);
   }
   const debits = tx
      .map((t, i) => ({ i, amount: -t.amount, day: Date.parse(t.date.slice(0, 10)), key: t.amount < 0 ? (accountKey(t.description) ?? walletParty(t)) : null }))
      .filter((d) => d.amount > 0 && Number.isFinite(d.day) && !(d.key && paysIn.has(d.key)));
   const used = new Set<number>();
   const loans = loansIn(tx);
   const out = new Map<NotIncome['kind'], NotIncome>();
   const add = (kind: NotIncome['kind'], amount: number, ref: string) => {
      const row = out.get(kind) ?? { kind, total: 0, refs: [] };
      row.total = round2(row.total + amount);
      row.refs.push(ref);
      out.set(kind, row);
   };
   tx.forEach((t, i) => {
      if (!(t.amount > 0)) return;
      const ref = `T${i + 1}`;
      if (cameBack(t)) return add('reversal', t.amount, ref);
      if (loans.has(t)) return add('loan', t.amount, ref);
      const key = accountKey(t.description);
      let back = key ? Math.min(t.amount, sentTo.get(key) ?? 0) : 0;
      if (key && back > 0) {
         sentTo.set(key, (sentTo.get(key) as number) - back);
         add('own_account', back, ref);
         if (back >= t.amount) return;
      }
      const number = key ? null : walletParty(t);
      const round = number ? Math.min(t.amount, sentToNumber.get(number) ?? 0) : 0;
      if (number && round > 0) {
         sentToNumber.set(number, (sentToNumber.get(number) as number) - round);
         add('back_and_forth', round, ref);
         back += round;
         if (back >= t.amount) return;
      }
      // A deposit that says payroll/salary is pay even when it is cashed out the same day.
      if (t.amount < IN_AND_OUT_MIN || isPayroll(t.description)) return;
      const day = Date.parse(t.date.slice(0, 10));
      const slack = Math.max(30, t.amount * 0.005);
      const pair = debits.find((d) => !used.has(d.i) && d.day >= day && d.day - day <= 86_400_000 && d.amount >= t.amount - 1 && d.amount <= t.amount + slack);
      if (pair) {
         used.add(pair.i);
         // Only the part not already taken out above (no peso twice).
         add('in_and_out', round2(t.amount - back), ref);
      }
   });
   return [...out.values()];
};
/**
 * The rows that can never be pay: a loan paid out to them, or their own payment coming back (2026-12-27: the same loan
 * taken twice, a month apart, was "Not counted as income" and "Looks like pay" on one paper). Same two kinds as
 * payRoute.moneyIn. The other kinds stay in: pay cashed out the same day is still pay (tried on saved papers), and money
 * from their own account or a number they also pay is often only partly taken out. Pure.
 */
const NEVER_PAY: ReadonlySet<NotIncome['kind']> = new Set(['loan', 'reversal']);
export const neverPayRefs = (notIncome: readonly NotIncome[]): Set<string> =>
   new Set(notIncome.filter((x) => NEVER_PAY.has(x.kind)).flatMap((x) => x.refs));

// Pay that says payroll but is not the same amount every time (2026-12-28): half a month with days off next to a full one was
// "no regular pay". Amounts within 10% are how pay WITHOUT a name is found; a line that says payroll needs the dates only.
const PAYROLL_TOO_SOON_DAYS = 10;
const PAYROLL_HALF_MONTH_DAYS = 20;
const PAYROLL_MAX_GAP_DAYS = 45;
const payrollRows = (credits: ReadonlyArray<ExtractedTransaction & { ref: string }>, monthlyIn: number): NonNullable<Metrics['pay']> | null => {
   const at = (t: ExtractedTransaction) => Date.parse(t.date.slice(0, 10)) / 86_400_000;
   const rows = credits.filter((t) => t.amount >= 100 && saysPay(t.description) && Number.isFinite(at(t))).sort((a, b) => at(a) - at(b));
   // Paid twice a month or once: a payroll line days after the last one is the 13th month, a bonus or a correction. Paid
   // every week has such gaps all the time, and stays with the rule above.
   const paydays: typeof rows = [];
   for (const t of rows) if (!paydays.length || at(t) - at(paydays[paydays.length - 1]) >= PAYROLL_TOO_SOON_DAYS) paydays.push(t);
   if (paydays.length < 2 || rows.length - paydays.length > 1) return null;
   const gaps = paydays.slice(1).map((t, i) => at(t) - at(paydays[i]));
   const amounts = paydays.map((t) => t.amount);
   if (Math.max(...gaps) > PAYROLL_MAX_GAP_DAYS || Math.max(...amounts) > 2 * Math.min(...amounts)) return null;
   const amount = round2(amounts.reduce((s, a) => s + a, 0) / amounts.length);
   // Never more than all the money that came in.
   const monthly = Math.min(monthlyIn, round2(median(gaps)! <= PAYROLL_HALF_MONTH_DAYS ? amount * 2 : amount));
   if (monthly < monthlyIn * PAYROLL_MIN_SHARE_OF_IN) return null;
   return { monthly, amount, description: paydays[0].description, refs: paydays.map((t) => t.ref), payday: median(paydays.map((t) => dayOf(t.date)).filter((d): d is number => !!d)) };
};

/** Money in/out, balances and regular deposits (with their usual day of the month), from the rows. Pure. */
export const computeMetrics = (doc: Extracted): Metrics => {
   const tx = doc.transactions;
   const months = new Set(tx.map((t) => monthKey(t.date)).filter(Boolean));
   const spanMonths = (() => {
      if (doc.period_start && doc.period_end) {
         // Inclusive: Nov 1–15 is 15 days (exclusive read ~8% high and could cross a ladder line). One date
         // only (start == end, e.g. a payslip's pay date) is no period at all: fall through to one month.
         const span = (Date.parse(doc.period_end) - Date.parse(doc.period_start)) / 86_400_000;
         if (Number.isFinite(span) && span > 0) return Math.max(0.25, (span + 1) / 30.4);
      }
      return Math.max(1, months.size);
   })();
   const credits = tx.map((t, i) => ({ ...t, ref: `T${i + 1}` })).filter((t) => t.amount > 0);
   const totalIn = credits.reduce((s, t) => s + t.amount, 0);
   const totalOut = tx.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
   const balances = tx.map((t) => t.balance).filter((b): b is number => typeof b === 'number');
   const notIncome = notIncomeRows(tx);
   const neverPay = neverPayRefs(notIncome);

   // Regular deposits: credits within 10% of each other landing in 2+ different months. Never a loan or a payment back.
   const groups: Array<{ amount: number; months: Set<string>; description: string; refs: string[]; days: number[]; times: number[] }> = [];
   for (const c of credits) {
      const m = monthKey(c.date);
      if (!m || c.amount < 100 || neverPay.has(c.ref)) continue;
      const day = dayOf(c.date);
      const time = Date.parse(c.date.slice(0, 10));
      const g = groups.find((x) => Math.abs(x.amount - c.amount) <= x.amount * 0.1);
      if (g) {
         g.months.add(m);
         g.refs.push(c.ref);
         if (day) g.days.push(day);
         if (Number.isFinite(time)) g.times.push(time);
      } else groups.push({ amount: c.amount, months: new Set([m]), description: c.description, refs: [c.ref], days: day ? [day] : [], times: Number.isFinite(time) ? [time] : [] });
   }
   const regular = groups
      .filter((g) => g.months.size >= 2)
      .map((g) => ({ amount: round2(g.amount), months: g.months.size, description: g.description, refs: g.refs, payday: median(g.days) }))
      .sort((a, b) => b.amount * b.months - a.amount * a.months)
      .slice(0, 5);

   // Pay: from the rows' own dates (period dates can be missing, and then a 29-day history counts as 2 months).
   const monthlyIn = round2(totalIn / Math.max(MIN_MONTH_SHARE, spanMonths));
   const pay =
      groups
         .filter((g) => g.months.size >= 2 && g.refs.length / g.months.size <= PAY_MAX_PER_MONTH)
         .map((g) => ({
            monthly: round2((g.amount * g.refs.length) / g.months.size),
            amount: round2(g.amount),
            description: g.description,
            refs: g.refs,
            payday: median(g.days),
            spanDays: g.times.length ? (Math.max(...g.times) - Math.min(...g.times)) / 86_400_000 : 0
         }))
         .filter((g) => g.spanDays >= PAY_MIN_SPAN_DAYS && g.monthly >= monthlyIn * (isPayroll(g.description) ? PAYROLL_MIN_SHARE_OF_IN : PAY_MIN_SHARE_OF_IN))
         .sort((a, b) => b.monthly - a.monthly)
         .map(({ spanDays: _span, ...g }) => g)[0] ?? null;

   const payroll = pay ? null : payrollRows(credits.filter((c) => !neverPay.has(c.ref)), monthlyIn);

   // A month of pay, so without the 13th month and one-time bonuses. The payslip itself keeps its printed numbers.
   const slip = doc.payslip ? normalPay(doc.payslip) : null;
   const largest = credits.reduce<(typeof credits)[number] | null>((best, t) => (!best || t.amount > best.amount ? t : best), null);
   const incomeIn = round2(Math.max(0, totalIn - notIncome.reduce((s, x) => s + x.total, 0)) / Math.max(MIN_MONTH_SHARE, spanMonths));

   return {
      months_covered: round2(spanMonths),
      transaction_count: tx.length,
      total_in: round2(totalIn),
      total_out: round2(totalOut),
      // Per month: a shorter document is scaled up to a month, but never more than 2x (two weeks):
      // a 2-week remittance of ₱15k was read as ₱15k/month against a ₱20k salary and declined
      // (2026-11-30); a few days of deposits must not be blown up into a big monthly income either.
      monthly_in: monthlyIn,
      income_in: incomeIn,
      not_income: notIncome,
      wallet: walletRead(tx, !!(pay ?? payroll)),
      monthly_out: round2(totalOut / Math.max(MIN_MONTH_SHARE, spanMonths)),
      average_balance: balances.length ? round2(balances.reduce((s, b) => s + b, 0) / balances.length) : null,
      lowest_balance: balances.length ? Math.min(...balances) : null,
      regular_deposits: regular,
      pay: pay ?? payroll,
      largest_in: largest && totalIn > 0 ? { amount: largest.amount, share: round2(largest.amount / totalIn), ref: largest.ref } : null,
      net_pay: slip?.net ?? null,
      gross_pay: slip?.gross ?? null,
      ...(slip?.one_time ? { one_time_pay: slip.one_time } : {})
   };
};

/**
 * What the name on a paper says next to their ID (nameLevel.ts): somebody else's (red), a letter or two away, or two reads
 * that do not agree (orange: a person looks, nobody is asked), or put right by the second read (secondName.ts). Pure.
 */
export const nameFlags = (doc: { doc_type?: string | null; holder_name?: string | null; name_read?: NameRead }, kycName: string | null | undefined): Flag[] => {
   const read = doc.name_read;
   if (read?.says === 'theirs') {
      return [{ code: 'name_read_again', severity: 'info', detail: `First read as “${read.first}”. Read again: it says “${read.second}”, their own name.` }];
   }
   const level = nameLevel(doc.holder_name, kycName);
   if (doc.doc_type === 'business_permit' ? level === 'close' || level === 'different' : level === 'different' && read?.says !== 'unsure') {
      return [nameMismatchFlag(doc.doc_type, doc.holder_name, kycName)];
   }
   if (level !== 'close' && level !== 'different') return [];
   const again = read?.second && read.second !== doc.holder_name ? ` A second read says “${read.second}”.` : read ? ' A second read did not settle it.' : '';
   return [{ code: 'name_unsure', severity: 'orange', detail: `The name on it reads “${doc.holder_name}”, their ID says “${kycName}”.${again} Look at the paper.` }];
};
/**
 * A business permit is in the BUSINESS's name ("Sample Lifestyle Corporation"), which can never match
 * a person's ID, so "someone else's document" (red, score capped at 30) was wrong by construction (2026-12-12).
 * What it really leaves open is whether the business is theirs: the team's question, not a fake sign.
 */
export const BUSINESS_NAME_FLAG = 'business_name_only';
export const nameMismatchFlag = (
   docType: string | null | undefined,
   holder: string | null | undefined,
   kycName: string | null | undefined,
   after = ''
): Flag =>
   docType === 'business_permit'
      ? {
           code: BUSINESS_NAME_FLAG,
           severity: 'orange',
           detail: `The permit is in the business's name “${holder}”. Nothing on it shows that ${kycName} owns it or works there${after}.`
        }
      : after
        ? {
             code: 'name_mismatch_after_id',
             severity: 'red',
             detail: `Name on document “${holder}” doesn't match their ID name “${kycName}”${after}.`
          }
        : { code: 'name_mismatch', severity: 'red', detail: `Name on document "${holder}" doesn't match the ID name "${kycName}".` };

/** The last 10 digits of a phone number ("+63 927…", "0927…" and "927…" are one number), or null. */
export const phoneKey = (phone: string | null | undefined) => {
   const digits = String(phone ?? '').replace(/\D/g, '');
   return digits.length >= 10 ? digits.slice(-10) : null;
};
/**
 * The mobile number a GCash / Maya history belongs to: the one number that is in (nearly) every
 * "Transfer from 09… to 09…" row, on one side or the other. Null when there are too few such rows to tell. Pure.
 */
export const statementNumber = (tx: Array<{ description: string }>): string | null => {
   const counts = new Map<string, number>();
   let rows = 0;
   for (const t of tx) {
      const m = t.description.match(/Transfer from\s+(\+?\d[\d ]{9,13})\s+to\s+(\+?\d[\d ]{9,13})/i);
      if (!m) continue;
      const a = phoneKey(m[1]);
      const b = phoneKey(m[2]);
      if (!a || !b) continue;
      rows++;
      for (const k of new Set([a, b])) counts.set(k, (counts.get(k) ?? 0) + 1);
   }
   if (rows < 3) return null;
   const [best, n] = [...counts.entries()].sort((x, y) => y[1] - x[1])[0];
   return n >= rows * 0.9 ? best : null;
};
export const sameFileFlag = (others: number): Flag => ({
   code: 'same_file_other_account',
   severity: 'red',
   detail: `The exact same file was sent by ${others} other account(s).`
});

/** pictures = screenshots or photos put into one PDF (picturePdf.ts): no page of it has any written text. */
export type PdfInfo = { encrypted: boolean; producer: string | null; creator: string | null; created: string | null; modified: string | null; pictures?: true };
// Apps that change what a picture SHOWS. A PDF of pictures made by one of these keeps its mark, as a loose picture saved by one does (fileForensics EDITORS).
// The others in EDITOR_RE (iLovePDF, Word, Google Docs…) only put the pictures into one file.

const EDITOR_RE = /photoshop|canva|illustrator|gimp|ilovepdf|smallpdf|sejda|pdfescape|pdf-?xchange|foxit phantom|word|wps|libreoffice|google docs|inkscape|affinity|pixelmator|picsart/i;
const PICTURE_EDITOR_RE = /photoshop|canva|illustrator|gimp|inkscape|affinity|pixelmator|picsart|snapseed|lightroom|meitu/i;

export type FileFacts = { name: string; image: ImageInfo | null; markers: ReturnType<typeof fileMarkers> };

// ---- Steps (credit ladder) --------------------------------------------------------------------
// The more someone asks for, the more we need. Same rules as src/lib/incomeDocSteps.ts (the loan
// form); the list lives in telegram_bot_settings.income_doc_tiers.
export type IncomeDocStep = {
   min: number;
   months: number;
   fresh: boolean;
   autoApprove: boolean;
   maxShare: number | null;
   balance: boolean;
   liveCall: boolean;
};

export type CheckContext = {
   /** The step for the amount they’re asking (null: no amount known or below the lowest step — a short history is only a note). */
   step?: IncomeDocStep | null;
   pdfs: PdfInfo[];
   /** Per file: image size and hidden tags (fileForensics.ts). */
   files?: FileFacts[];
   /** Other accounts' documents sharing this history's rows: share of our rows they also have. */
   rowMatches?: Array<{ user_id: string; share: number }>;
   duplicateOf: Array<{ user_id: string }>;
   /** How many other accounts sent a document with one of the same government ID numbers (id_hashes). */
   idMatches?: number;
   /** Their own other recent sends (a payslip checks their histories, a history checks their payslips). */
   otherDocs?: Array<Pick<Extracted, 'doc_type' | 'institution' | 'currency' | 'period_start' | 'period_end' | 'payslip' | 'transactions'>>;
   kycName: string | null;
   statedMonthlyIncome: number | null;
   loan: LoanContext | null;
   now?: number;
   /** Every file is a photo or screenshot (no PDF text): the rows are the reader's reading, digit by digit. */
   photoRead?: boolean;
   /** What is printed inside the PDFs of this send (no AI in it), only when a balance does not follow. */
   pdfText?: string;
   /** The phone numbers on their account (WhatsApp, Viber), to tie a GCash history with no name on it to them. */
   phones?: Array<string | null | undefined>;
};

/**
 * What the document shows coming in per month, in its own currency: net pay, else the regular deposit that
 * looks like pay (metrics.pay), else money in less what is plainly not income (metrics.income_in). Rows saved before `pay` existed keep the old rule (the
 * first regular deposit). Pure.
 */
export const monthlyIncome = (metrics: Metrics) => {
   if (metrics.net_pay != null) return metrics.net_pay;
   if (metrics.pay === undefined) return metrics.regular_deposits[0]?.amount || metrics.monthly_in;
   // No pay deposit: money in, less what is plainly not income (rows saved before 2026-12-12: all money in).
   return metrics.pay?.monthly || (metrics.income_in !== undefined ? (metrics.income_in ?? 0) : metrics.monthly_in);
};

/** A payslip's take-home pay without the 13th month and one-time bonuses; null = no payslip, or nothing else on it. Pure. */
const slipPay = (doc: Pick<Extracted, 'payslip'>): number | null => (doc.payslip ? normalPay(doc.payslip).net : null);

/**
 * Regular pay is shown: a payslip's net pay, or the deposit that looks like pay (metrics.pay: about a month
 * apart, a real share of the money in). Until 2026-12-12 ANY amount seen in two calendar months counted
 * (regular_deposits), so small top-ups from the borrower's own bank made a seller's statement read
 * "Regular income ✅" and earned the 20 points. Rows saved before `pay` existed keep the old rule. Pure.
 */
export const hasRegularPay = (doc: Pick<Extracted, 'payslip'>, metrics: Metrics) =>
   !!slipPay(doc) || (metrics.pay === undefined ? metrics.regular_deposits.length > 0 : !!metrics.pay);

/** monthlyIncome in USD. */
export const monthlyIncomeUsd = (doc: Extracted, metrics: Metrics) => {
   const rate = PER_USD[(doc.currency ?? 'PHP').toUpperCase()];
   if (!rate) return null;
   const monthly = monthlyIncome(metrics);
   return monthly > 0 ? round2(monthly / rate) : null;
};

// ---- Cross-checks across their own sends and other accounts --------------------------------------

export const HISTORY_TYPES = new Set<Extracted['doc_type']>(['gcash_history', 'maya_history', 'bank_statement']);

export type SalaryDoc = NonNullable<CheckContext['otherDocs']>[number];
const dayMs = (date: string | null) => (date && /^\d{4}-\d{2}-\d{2}/.test(date) ? Date.parse(date.slice(0, 10)) : NaN);

/**
 * Did the payslip's net pay land in a wallet or bank history around payday (3 days before the period
 * ends to 10 days after, within 2%)? Some employers pay inside the period (a Nov 1–30 payslip paid on Nov 10):
 * a deposit from the period's start on counts too, but only for the same amount to the peso, so an ordinary
 * transfer of about that size doesn't pass as pay. "Not landed" is only said when the history covers the days
 * around the period's end. Pure.
 */
export const salaryCheck = (payslip: SalaryDoc, history: SalaryDoc): Flag | null => {
   const net = payslip.payslip?.net_pay;
   const end = dayMs(payslip.period_end);
   if (!net || net <= 0 || !Number.isFinite(end)) return null;
   if (payslip.currency && history.currency && payslip.currency.toUpperCase() !== history.currency.toUpperCase()) return null;
   const from = end - 3 * 86_400_000;
   const to = end + 10 * 86_400_000;
   const start = dayMs(payslip.period_start);
   // At most a month back: one file can hold several months' payslips.
   const early = Number.isFinite(start) && start <= end ? Math.max(start, end - 31 * 86_400_000) : from;
   const covers = dayMs(history.period_start) <= from + 3 * 86_400_000 && dayMs(history.period_end) >= end + 7 * 86_400_000;
   const hit = history.transactions.find((t) => {
      const d = dayMs(t.date);
      if (!(t.amount > 0) || !(d <= to)) return false;
      const off = Math.abs(t.amount - net);
      return (d >= from && off <= Math.max(net * 0.02, 1)) || (d >= early && off <= 1);
   });
   const where = history.institution ?? 'their history';
   if (hit) return { code: 'salary_landed', severity: 'info', detail: `Payslip net pay ${net} landed on ${hit.date} in ${where} ✅` };
   if (!covers) return null;
   return {
      code: 'salary_not_landed',
      severity: 'orange',
      detail: `Payslip net pay ${net} (period ending ${payslip.period_end}) doesn't show up in ${where} around payday — paid in cash, or the payslip isn't theirs.`
   };
};

/** The salary check between this send and their other recent sends, whichever way round. Pure. */
export const salaryFlags = (doc: SalaryDoc, others: SalaryDoc[]): Flag[] => {
   const pairs: Array<[SalaryDoc, SalaryDoc]> =
      doc.doc_type === 'payslip'
         ? others.filter((o) => HISTORY_TYPES.has(o.doc_type)).map((h) => [doc, h])
         : HISTORY_TYPES.has(doc.doc_type)
           ? others.filter((o) => o.doc_type === 'payslip').map((p) => [p, doc])
           : [];
   // A net pay that doesn't fit its own payslip is a misread or a wrong payslip: not finding it in the bank says nothing
   // (2026-12-15: a net read as twice the gross was "not landed" on two good statements). Finding it still counts.
   const trusted = (p: SalaryDoc) => payslipAddsUp(p.payslip && reconcilePayslip(p.payslip)) !== false;
   const found = pairs
      .map(([p, h]) => ({ p, f: salaryCheck(p, h) }))
      .flatMap(({ p, f }) => (f && (f.code === 'salary_landed' || trusted(p)) ? [f] : []));
   // One landing anywhere is enough; otherwise report each history that should have shown it.
   const landed = found.find((f) => f.code === 'salary_landed');
   return landed ? [landed] : found.slice(0, 2);
};

/** Rule checks: edits, identity, and ability to repay. Pure. */
// ---- Running balance: balanceOrder.ts, passed on here so every old import keeps working ----------------
export { BALANCE_SLACK, balanceBreakRefs, balancePlaces };
// ---- Can the read be trusted? (2026-12-12) ----------------------------------------------------------
// Until now every running-balance break meant "edited": red, score capped at 30, "Fraud signs". Measured on the
// 41 statements sent so far: 33 were photos, and 10 of those 33 were red for balances; the worst eight were all
// Messenger photos, where the reader drops digits, flips signs and skips rows (the 2026-12-07 test: 58 breaks on a
// made-up statement that adds up). A photo read that doesn't add up says OUR READ is wrong, not that the borrower
// changed anything — so it is named that, carries no score and no AI opinion (the numbers can't be judged), and
// goes to a person. A PDF's text is exact, so there a break still counts against the document.
export const READ_UNRELIABLE = 'read_unreliable';
/** More unexplained breaks than this and a photo read is not trusted (a PDF turns red). */
export const MAX_SLIPS = 2;

type Balanced = Pick<Extracted, 'transactions' | 'opening_balance' | 'closing_balance' | 'interest_apart'>;
/** By how much the closing balance is more than the opening one with all rows. Null = the paper does not say, or it can't be asked. Pure. */
export const closeGap = (doc: Balanced, places: Pick<BalancePlaces, 'causes' | 'still'>): number | null => {
   const tx = doc.transactions;
   // Two accounts in one list have no opening and closing balance together.
   if (doc.opening_balance == null || doc.closing_balance == null || !tx.length || places.causes.two_lists) return null;
   // When the opening and closing balances are just the first and last rows' (a long history read in
   // batches), this sum is the running-balance check counted twice, so it's skipped.
   const [first, last] = [tx[0], tx[tx.length - 1]];
   if (first.balance != null && last.balance != null && doc.opening_balance === round2(first.balance - first.amount) && doc.closing_balance === last.balance) return null;
   const gap = round2(doc.closing_balance - doc.opening_balance - tx.reduce((s, t, i) => (places.still.includes(i) ? s : s + t.amount), 0));
   // The bank's daily interest is paid too, and is not in the list.
   return doc.interest_apart && Math.abs(gap - doc.interest_apart) <= BALANCE_SLACK ? 0 : gap;
};
/** Does the file print a row (a line with a day) of this amount more often than our list has it? Then our reader lost it. Pure. */
export const rowOnlyInText = (tx: ExtractedTransaction[], amount: number, text: string): boolean => {
   const cents = (n: number) => Math.round(Math.abs(n) * 100);
   const lines = text.split('\n').filter((l) => dayIn(l) && moneyIn(l).some((m) => cents(Number(m)) === cents(amount)));
   return lines.length > tx.filter((t) => cents(t.amount) === cents(amount)).length;
};

/**
 * Do this account's rows follow from its own balances? On a photo a break is our misread, never an edit sign. `text` = what is printed inside the PDF:
 * a row it has and our list has not, or a number we copied wrong, is our failure too, and said as that. Pure.
 */
export const balanceFlags = (doc: Balanced, photoRead: boolean, text = ''): Flag[] => {
   const flags: Flag[] = [];
   const tx = doc.transactions;
   const { rows, places, checked } = placesWithText(tx, photoRead ? '' : text);
   const gap = closeGap(doc, places);
   const expectedClose = gap === null ? null : (doc.closing_balance as number) - gap;
   const mathOff = gap !== null && Math.abs(gap) > BALANCE_SLACK;
   const breaks = places.breaks.map((b) => b.at);
   const breakList = `${breaks.slice(0, 6).join(', ')}${breaks.length > 6 ? '…' : ''}`;
   if (photoRead) {
      // A photo: what doesn't add up is our read (see "Can the read be trusted?"), never an edit sign.
      const withBalance = tx.filter((t) => t.balance != null).length;
      if (breaks.length > MAX_SLIPS) {
         flags.push({
            code: READ_UNRELIABLE,
            severity: 'orange',
            detail: `Our read of these photos can't be trusted: ${breaks.length} of ${withBalance} rows don't follow from the row before (${breakList}). That is how a misread looks (dropped digits, skipped rows), not an edit. No score or AI opinion was made from it: open the files, or ask for the PDF.`
         });
      } else if (breaks.length) {
         flags.push({ code: 'read_slips', severity: 'orange', detail: `${breaks.length === 1 ? 'One row doesn’t' : `${breaks.length} rows don’t`} follow from the row before (${breakList}): most likely a misread digit in a photo.` });
      }
      if (mathOff && breaks.length <= MAX_SLIPS) {
         flags.push({
            code: 'rows_incomplete',
            severity: 'orange',
            detail: `Opening ${doc.opening_balance} + the rows read = ${round2(expectedClose as number)}, but the closing balance says ${doc.closing_balance}: the photos don't show every row (or a row was misread), so money in and out are not the whole picture.`
         });
      }
   } else {
      const printed: BalanceBreak[] = checked ? checked.filter((b) => b.text === 'printed') : places.breaks;
      // What GCash's own list does not print is no sign of a change, and it is in the closing balance too.
      const gcash = onGcashList(rows, printed, text);
      const real = printed.filter((b) => !gcash.includes(b));
      const gcashGap = gcash.length > 0 && Math.abs((gap ?? 0) - places.breaks.reduce((n, b) => n + b.missing, 0)) <= BALANCE_SLACK;
      if (gcash.length > MAX_SLIPS) flags.push({ code: GCASH_LIST_GAPS, severity: 'orange', detail: gcashGapsLine(gcash) });
      const ours = checked ? checked.filter((b) => b.text !== 'printed') : [];
      if (ours.length) {
         const lost = ours.reduce((n, b) => n + (b.rows ?? 0), 0);
         flags.push({
            code: 'rows_incomplete',
            severity: 'orange',
            detail: `Our reader’s mistake, not the paper’s: ${[lost ? `${lost} row${lost === 1 ? '' : 's'} of this PDF ${lost === 1 ? 'is' : 'are'} not in our list` : '', ours.some((b) => b.text === 'misread') ? 'a number was copied wrong' : ''].filter(Boolean).join(', and ')} (${ours.slice(0, 6).map((b) => b.at).join(', ')}${ours.length > 6 ? '…' : ''}). Money in and out are not the whole picture: open the PDF.`
         });
      }
      // With rows of ours missing the sum can't fit either.
      if (mathOff && !ours.length && text && rowOnlyInText(tx, gap as number, text)) {
         flags.push({ code: 'rows_incomplete', severity: 'orange', detail: `Our reader’s mistake, not the paper’s: a row of ${Math.abs(gap as number)} is in this PDF and not in our list. Money in and out are not the whole picture: open the PDF.` });
      } else if (mathOff && !ours.length && !gcashGap) {
         flags.push({
            code: 'balance_math',
            severity: 'red',
            detail: `Opening ${doc.opening_balance} + rows = ${round2(expectedClose as number)}, but closing balance says ${doc.closing_balance}.`
         });
      }
      if (real.length) {
         flags.push({
            code: 'running_balance',
            severity: real.length > MAX_SLIPS ? 'red' : 'orange',
            detail: `${breaksLine(real)} (${real.slice(0, 6).map((b) => b.at).join(', ')}${real.length > 6 ? '…' : ''})`
         });
      }
   }
   return flags;
};

/** The same file, rows or ID number on somebody else's account. Also for the later look when our database gave no answer (lateLooks.ts). Pure. */
export const reusedFlags = (doc: Extracted, ctx: Pick<CheckContext, 'duplicateOf' | 'rowMatches' | 'idMatches'>): Flag[] => {
   const flags: Flag[] = [];
   if (ctx.duplicateOf.length) flags.push(sameFileFlag(ctx.duplicateOf.length));
   const copied = (ctx.rowMatches ?? []).filter((m) => m.share >= 0.6);
   if (copied.length && allRows(doc).length >= 5) {
      flags.push({
         code: 'same_rows_other_account',
         severity: 'red',
         detail: `${Math.round(Math.max(...copied.map((m) => m.share)) * 100)}% of these transactions also appear in a document from ${copied.length} other account(s) — likely the same history or a reused template.`
      });
   }
   if (ctx.idMatches) {
      flags.push({
         code: 'same_id_other_account',
         severity: 'red',
         detail: `The same SSS / PhilHealth / Pag-IBIG / TIN number is on a document from ${ctx.idMatches} other account(s) — a shared payslip template or one person on several accounts.`
      });
   }
   return flags;
};

export const runChecks = (doc: Extracted, metrics: Metrics, ctx: CheckContext): Flag[] => {
   const flags: Flag[] = [];
   const tx = doc.transactions;
   const now = ctx.now ?? Date.now();
   const rate = PER_USD[(doc.currency ?? 'PHP').toUpperCase()] ?? null;

   // --- Edits -------------------------------------------------------------------------------------
   flags.push(...reusedFlags(doc, ctx).filter((f) => f.code === 'same_file_other_account'));
   flags.push(...balanceFlags(doc, ctx.photoRead === true, ctx.pdfText));
   if (doc.rows_put_back)
      flags.push({
         code: 'rows_put_back',
         severity: 'info',
         detail: `${doc.rows_put_back} row${doc.rows_put_back === 1 ? '' : 's'} that looked like a copy from another photo ${doc.rows_put_back === 1 ? 'is' : 'are'} counted, because the closing balance does not fit without ${doc.rows_put_back === 1 ? 'it' : 'them'}. More money may have gone out than we count.`
      });
   const p = doc.payslip;
   if (p?.gross_pay != null && p.total_deductions != null && p.net_pay != null && Math.abs(p.gross_pay - p.total_deductions - p.net_pay) > 1) {
      flags.push({
         code: 'payslip_math',
         severity: 'red',
         detail: `Gross ${p.gross_pay} − deductions ${p.total_deductions} = ${round2(p.gross_pay - p.total_deductions)}, but net pay says ${p.net_pay}${p.rechecked ? ' (read twice, same result)' : ''}.`
      });
   }
   // An older payslip of the same send: a person looks, and the borrower is asked why (payslipSum.ts).
   const older = (doc.sums_off ?? []).filter((o) => !(p?.net_pay != null && Math.abs(o.net - p.net_pay) <= 1 && Math.abs(o.gross - (p.gross_pay ?? 0)) <= 1));
   if (older.length) flags.push({ code: OTHER_PAYSLIP_FLAG, severity: 'orange', detail: older.map((o) => sumOffLine(o, doc.currency)).join(' ') });
   for (const pdf of ctx.pdfs) {
      const tool = [pdf.producer, pdf.creator].filter(Boolean).join(' / ');
      // People turn screenshots into one PDF, and we asked for a PDF ourselves (George, 2026-12-31): the wrapping says nothing. Every page
      // is checked as the picture it is (`files`), so an edited or AI-made picture inside is still found.
      const wrapped = pdf.pictures === true && !PICTURE_EDITOR_RE.test(tool);
      if (tool && EDITOR_RE.test(tool)) {
         if (wrapped) flags.push({ code: 'made_in_editor', severity: 'info', detail: `Screenshots or photos put into one PDF with ${tool}: normal. Each page is checked as a picture.` });
         else flags.push({ code: 'made_in_editor', severity: 'orange', detail: `PDF was made with ${tool}, not exported by a bank or e-wallet.` });
      }
      // Phone scans (iPhone "Scan Document", Android/scanner apps) are re-saved whenever they're renamed
      // or shared, so a later change date means nothing there; it matters for a bank's own export.
      const phoneScan = /\b(iOS|iPadOS|Android|CamScanner|Adobe Scan|Genius Scan|Microsoft Lens|Scanner)\b/i.test(tool);
      if (pdf.created && pdf.modified && pdf.created.slice(2, 16) !== pdf.modified.slice(2, 16)) {
         flags.push({
            code: 'edited_after_creation',
            severity: phoneScan || wrapped ? 'info' : 'orange',
            detail: phoneScan
               ? `Phone scan re-saved after it was made (${tool}) — normal for scans.`
               : wrapped
                 ? 'Pictures put into one PDF, and saved again later: normal.'
                 : `PDF was changed after it was made (${pdf.created} → ${pdf.modified}).`
         });
      }
   }
   if (doc.pages_not_read)
      flags.push({ code: 'pages_not_read', severity: 'orange', detail: `${doc.pages_not_read} page${doc.pages_not_read === 1 ? '' : 's'} at the end of a long PDF of screenshots ${doc.pages_not_read === 1 ? 'was' : 'were'} not read. Only the days on the pages before count; the borrower is asked for the rest by date.` });
   for (const note of doc.visual_anomalies) flags.push({ code: 'visual_anomaly', severity: 'orange', detail: note });

   // --- Fakes, read from the file itself (no AI) ----------------------------------------------------
   for (const f of ctx.files ?? []) {
      if (f.markers.aiLabel) flags.push({ code: 'ai_label', severity: 'red', detail: `${f.name} is ${f.markers.aiLabel}. ${ENHANCER_NOTE}.` });
      if (f.markers.generator) flags.push({ code: 'ai_generator', severity: 'red', detail: `${f.name} carries a ${f.markers.generator} tag — made with an AI image tool.` });
      if (f.markers.editor) flags.push({ code: 'edited_image', severity: 'orange', detail: `${f.name} was saved by ${f.markers.editor}, not straight from the phone.` });
      if (isAiSize(f.image)) {
         flags.push({
            code: 'ai_image_size',
            severity: 'orange',
            detail: `${f.name} is ${f.image!.width}×${f.image!.height}, a standard AI-image size — no phone screenshot is that size.`
         });
      }
   }
   flags.push(...reusedFlags(doc, ctx).filter((f) => f.code === 'same_rows_other_account'));
   for (const a of [doc, ...otherAccounts(doc)].filter((x) => x.doc_type === 'gcash_history')) {
      const refs = gcashRefIssues(a.transactions);
      if (refs.repeated.length) {
         flags.push({ code: 'gcash_ref_repeated', severity: 'red', detail: `GCash reference number repeats on different rows (${refs.repeated.slice(0, 2).join(', ')}) — real ones never do.` });
      }
      if (refs.wrongLength.length) {
         flags.push({
            code: 'gcash_ref_format',
            severity: 'orange',
            detail: `${refs.wrongLength.length} of ${refs.found} GCash reference numbers aren't 13 digits (e.g. ${refs.wrongLength[0]}).`
         });
      }
   }

   flags.push(...reusedFlags(doc, ctx).filter((f) => f.code === 'same_id_other_account'));
   flags.push(...salaryFlags(doc, ctx.otherDocs ?? []));

   // --- Identity ----------------------------------------------------------------------------------
   // No ID check yet (proof of income comes before Didit): say so, instead of a ✅ for a name nothing
   // was compared with. recheckIncomeNamesAfterId compares it once Didit has their name.
   if (!ctx.kycName?.trim() && doc.holder_name?.trim()) {
      flags.push({ code: 'name_not_checked', severity: 'info', detail: 'No ID check yet — the name is compared automatically when they finish Didit.' });
   }
   // Nothing printed to compare: say so, instead of a ✅ "Name matches ID" for a comparison that never ran
   // (a GCash export carries a phone number, not a name).
   const ownNumber = statementNumber(tx);
   const numberIsTheirs = !!ownNumber && (ctx.phones ?? []).some((ph) => phoneKey(ph) === phoneKey(ownNumber));
   if (numberIsTheirs) {
      flags.push({ code: 'number_matches_account', severity: 'info', detail: `The number this history belongs to (…${ownNumber!.slice(-4)}) is a phone number on their account.` });
   } else if (ctx.kycName?.trim() && !doc.holder_name?.trim()) {
      flags.push({ code: 'name_not_on_document', severity: 'info', detail: 'No name is printed on this document, so nothing was compared with their ID.' });
   } else if (ctx.kycName?.trim() && nameLevel(doc.holder_name, ctx.kycName) === null) {
      // One word that is not theirs (a nickname they gave the account?), or only a form's own label: no ✅ for that either.
      flags.push({ code: 'name_not_on_document', severity: 'info', detail: `The only name on it is “${doc.holder_name!.trim()}”, so it could not be compared with their ID.` });
   }
   flags.push(...nameFlags(doc, ctx.kycName));

   // --- Ability to repay --------------------------------------------------------------------------
   const detectedMonthly = monthlyIncome(metrics);
   const incomeUsd = monthlyIncomeUsd(doc, metrics);
   // People often say their gross salary: a stated figure near the payslip's gross pay fits.
   const grossPay = p ? normalPay(p).gross : null;
   const grossFits = grossPay != null && grossPay > 0 && ctx.statedMonthlyIncome != null && ctx.statedMonthlyIncome <= grossPay * 1.15;
   if (ctx.statedMonthlyIncome && STATED_IN.has((doc.currency ?? 'PHP').toUpperCase()) && detectedMonthly > 0 && ctx.statedMonthlyIncome > detectedMonthly * 2 && !grossFits) {
      flags.push({
         code: 'income_below_stated',
         severity: 'orange',
         detail: `Said ${ctx.statedMonthlyIncome}/month in their bio; this document shows about ${round2(detectedMonthly)}.`
      });
   }
   // A business or pass-through wallet: said out loud, never a reason by itself (info: no points, no hold).
   if (walletNotable(metrics.wallet)) {
      flags.push({ code: 'business_wallet', severity: 'info', detail: walletLines(metrics.wallet, doc.currency && doc.currency.toUpperCase() !== 'PHP' ? `${doc.currency} ` : '₱').map((l) => l.replace(/^\S+\s/, '')).join(' ') });
   }
   const money = oddMoneyReason(doc, metrics);
   // The same round amount to QR codes with no name on them: a question for the team and for them, no points and no hold.
   const pesoHistory = (doc.currency ?? 'PHP').toUpperCase() === 'PHP' && countsForGambling(doc);
   const unnamed = pesoHistory ? unnamedRuns(doc.transactions) : [];
   if (unnamed.length) flags.push({ code: UNNAMED_PAYS, severity: 'info', detail: `${unnamedText(unnamed)} ${UNNAMED_ASK}` });
   // "Web Pay" with no name, three times or more on one day or in one week (webPays.ts): may be betting, so a person looks. No points off.
   const web = pesoHistory ? webRuns(doc.transactions) : [];
   if (web.length) flags.push({ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: webMaybeDetail(web) });
   if (money) flags.push({ code: 'money_pattern', severity: 'info', detail: `${moneyReasonLine(money)}${money.ask ? ` Ask: ${money.ask}` : ''}` });
   // Money came in, but none of it counts as income (it all went round with their own accounts, was a loan, or
   // left again the same day): until 2026-12-12 "no income figure" meant no affordability flag at all, so a
   // statement of pure pass-through passed "Can afford the repayment" and earned its points.
   if (!p?.net_pay && metrics.pay === null && metrics.total_in > 0 && metrics.income_in !== undefined && !(detectedMonthly > 0)) {
      flags.push({
         code: NO_INCOME_LEFT,
         severity: 'orange',
         detail: 'Money came in, but none of it counts as income: it went round with their own accounts, was a loan or a reversal, or left again for the same amount within a day.'
      });
   }
   // The step sets how much of their monthly income the repayment may take (no step: 30%).
   const maxShare = ctx.step ? ctx.step.maxShare : 0.3;
   if (ctx.loan && incomeUsd && maxShare != null) {
      const share = ctx.loan.total_repayment / incomeUsd;
      if (share > maxShare) {
         flags.push({
            code: 'repayment_vs_income',
            severity: share > Math.max(0.5, maxShare + 0.2) ? 'red' : 'orange',
            detail: `Repayment $${ctx.loan.total_repayment} is ${Math.round(share * 100)}% of ~$${incomeUsd} coming in a month (aim: under ${Math.round(maxShare * 100)}%).`
         });
      }
   }
   // No step = no amount asked yet (pre-screening, Messenger photos) or below the lowest step: a first
   // loan, so a short history is a note for the team, never a resend. A good 4-week statement
   // was once bounced as "not enough history for the amount you're asking"
   // when the borrower hadn't asked for anything.
   const monthsNeeded = ctx.step ? ctx.step.months : 2;
   // Two accounts in one send: the one that goes back furthest, and the one that is newest, count (the main account is
   // only the one with the most income).
   const others = otherAccounts(doc);
   const months = Math.max(metrics.months_covered, ...others.map((a) => computeMetrics(a).months_covered));
   const newestEnd = [doc.period_end, ...others.map((a) => a.period_end)].filter((d): d is string => !!d).sort().pop() ?? null;
   if (!tx.length && !p?.net_pay && doc.doc_type !== 'business_permit' && doc.doc_type !== 'sss_contributions') {
      flags.push({ code: 'no_income_rows', severity: 'orange', detail: 'No transactions or pay figures could be read.' });
   } else if (tx.length && monthsNeeded > 0 && months < monthsNeeded - 0.25) {
      const weeks = Math.round(months * 4.3);
      flags.push({
         code: 'short_history',
         severity: ctx.step ? 'orange' : 'info',
         detail: ctx.step ? `Only ~${weeks} weeks of history — this loan needs ${monthsNeeded}+ months.` : `Only ~${weeks} weeks of history — fine for now; $60+ loans need 2 months.`
      });
   }
   if (tx.length && !hasRegularPay(doc, metrics)) {
      flags.push({
         code: 'no_regular_income',
         severity: 'orange',
         detail: 'No deposit that looks like regular pay (about the same amount, about a month apart, a real share of the money in).'
      });
   }
   if (ctx.loan && rate && metrics.average_balance != null) {
      const avgUsd = metrics.average_balance / rate;
      if (avgUsd < ctx.loan.total_repayment) {
         flags.push({
            code: 'balance_below_repayment',
            // From the $100 step the balance has to cover it; below that it's just a note.
            severity: ctx.step?.balance ? 'orange' : 'info',
            detail: `Average balance ~$${round2(avgUsd)} is below the $${ctx.loan.total_repayment} repayment — repayment depends on the next deposit.`
         });
      }
   }
   if (ctx.step?.liveCall) {
      flags.push({ code: 'live_call', severity: 'info', detail: `$${ctx.step.min}+ step: ask them to open GCash and scroll their history live on the call.` });
   }
   const payday = (metrics.pay === undefined ? metrics.regular_deposits[0]?.payday : metrics.pay?.payday) ?? null;
   if (payday && ctx.loan?.due_date) {
      const dueDay = dayOf(ctx.loan.due_date);
      // Days from payday to the due date, wrapping the month. Due 0–5 days after payday is ideal.
      const gap = dueDay ? (dueDay - payday + 31) % 31 : null;
      if (gap != null && gap > 5) {
         flags.push({
            code: 'due_far_from_payday',
            severity: 'info',
            detail: `Usually paid around the ${payday}th; loan is due on the ${dueDay}th (${gap} days later). A due date of the ${Math.min(28, payday + 1)}th fits better.`
         });
      }
   }
   if (metrics.largest_in && metrics.largest_in.share > 0.6 && metrics.transaction_count > 3) {
      flags.push({
         code: 'one_big_deposit',
         severity: 'info',
         detail: `${Math.round(metrics.largest_in.share * 100)}% of money in is one deposit [${metrics.largest_in.ref}] — could be a loan or a top-up, not income.`
      });
   }
   if (newestEnd) {
      const ageDays = (now - Date.parse(newestEnd)) / 86_400_000;
      if (Number.isFinite(ageDays) && ageDays > 75) {
         flags.push({ code: 'old_document', severity: 'orange', detail: `Period ends ${newestEnd}, ${Math.round(ageDays)} days ago.` });
      }
   }

   return flags;
};

/**
 * 0–100: how well this document supports repaying. Rule-based starting weights, following Kita's
 * published ranking (regular income on statements > cash flow & balances > payslip > ID). Re-weight
 * once ~30 loans above $60 have come due and we can compare scores with what actually happened.
 */
export type ScorePart = { label: string; points: number };
/** The score, as the list of things that made it (so the card can say why). Pure. */
/** Papers where someone other than the borrower states what they earn (docMeaning.ts role "says"). */
const SAYS_TYPES: ReadonlySet<string> = new Set(['payslip', 'gig_earnings', 'seller_payout', 'freelance_earnings']);
/** Flags that only say a part of the proof is missing. The part earns no points; taking points off as well would count it twice. */
export const MISSING_PART = new Set(['no_regular_income', 'no_income_rows', NO_INCOME_LEFT]);
/**
 * The score, since 2026-12-12 built from George's four-part definition of income proof (2026-12-07): a paper
 * that SAYS the pay, money seen LANDING, the two AGREEING, and the numbers adding up. Points are earned for
 * each part that is shown; nothing is given for free.
 *
 * Before, every document started at 50 (the pass mark for a loan request) and got +15 whenever there was no
 * "repayment too big" flag, even with no income to compare it with. So a payslip with no pay figure read
 * scored 65, a clean payslip alone always scored 85 (the mark that counts as evidence for a higher limit)
 * while a history where pay is seen landing started lower, and the same flag raised five times took off 50.
 *
 * The marks other code compares with keep their meaning: 50 opens a loan request (income_doc_min_score),
 * 60 passes onboarding by itself (journey_income_check, riskVerdict), 85 counts toward a higher limit
 * (limit_ai_evidence). What reaches them now:
 *  - a clean payslip alone: 60 (says only: enough to go on, not evidence for a higher limit);
 *  - a payslip whose net pay is seen landing in their history: 85+ (whichever of the two is sent second gets
 *    the points: the first was scored before the other existed);
 *  - a history with regular pay: 70, +5 for each full month shown up to 3 (85 at three months);
 *  - a history with money in but nothing regular: 50 to 60 (as before);
 *  - a permit or a paper with no pay figure: under 50.
 * The sizes are not fitted to repayments: on 2026-12-12, among borrowers with a scored document, no loan had
 * been paid late (one was due that day and still unpaid), so there is nothing to fit them to.
 * FLAG_ONLY flags still never move it. Pure.
 */
export const scoreParts = (doc: Extracted, metrics: Metrics, all: Flag[]): { parts: ScorePart[]; cap: number | null; score: number } => {
   const flags = gating(all);
   const has = (code: string) => flags.find((f) => f.code === code);
   const history = HISTORY_TYPES.has(doc.doc_type);
   const income = monthlyIncome(metrics);
   const parts: ScorePart[] = [{ label: 'a money paper we could read', points: 20 }];
   // 1. A paper that says the pay.
   const says = !!slipPay(doc) || (SAYS_TYPES.has(doc.doc_type) && income > 0);
   if (says) parts.push({ label: doc.payslip?.net_pay ? 'a payslip says the pay' : 'the platform says the earnings', points: 30 });
   else if (doc.doc_type === 'business_permit') parts.push({ label: 'a record of the business (says no income)', points: 20 });
   // 2. Money seen landing: judged from the deposits alone (a payslip sent in the same send says, it does not land).
   const lands = history && (metrics.pay === undefined ? metrics.regular_deposits.length > 0 : !!metrics.pay);
   const moneyIn = metrics.income_in !== undefined ? (metrics.income_in ?? 0) : metrics.monthly_in;
   if (lands) parts.push({ label: 'regular pay lands', points: 35 });
   else if ((history || doc.doc_type === 'remittance') && moneyIn > 0 && metrics.transaction_count > 0) parts.push({ label: 'money comes in, nothing regular', points: 20 });
   // 3. The two agree: this payslip's net pay is in their history, or this history holds their payslip's net pay.
   if (all.some((f) => f.code === 'salary_landed')) parts.push({ label: 'the payslip’s pay is seen landing', points: 25 });
   // How long it shows. A permit's validity period is not history.
   const months = doc.doc_type === 'business_permit' || !(says || history) ? 0 : Math.min(3, Math.floor(metrics.months_covered + 0.05));
   if (months >= 1) parts.push({ label: months >= 3 ? '3+ months shown' : `${months} month${months > 1 ? 's' : ''} shown`, points: months * 5 });
   // 4. The numbers add up against the loan: only when there is an income figure to hold the repayment against.
   const afford = has('repayment_vs_income');
   if (afford?.severity === 'red') parts.push({ label: 'the repayment is too big for the income shown', points: -15 });
   else if (!afford && income > 0 && !has(NO_INCOME_LEFT)) parts.push({ label: 'no repayment too big for the income shown', points: 10 });
   if (!has('balance_below_repayment') && metrics.average_balance != null) parts.push({ label: 'the balance covers the repayment', points: 5 });
   // Signs that something is wrong. Each kind counts once; an orange raised more than once (five odd-looking
   // spots in one picture) takes 5 more, not 10 each.
   const kinds = new Map<string, { severity: Flag['severity']; times: number }>();
   for (const f of flags) {
      if (f.code === 'repayment_vs_income' || MISSING_PART.has(f.code) || GAMBLING_HOLD_FLAGS.has(f.code) || NOT_LOOKED.has(f.code) || f.code === GCASH_LIST_GAPS || (f.severity !== 'red' && f.severity !== 'orange')) continue;
      const k = kinds.get(f.code);
      if (k) {
         k.times++;
         if (f.severity === 'red') k.severity = 'red';
      } else kinds.set(f.code, { severity: f.severity, times: 1 });
   }
   for (const [code, k] of kinds) {
      const name = code.replace(/_/g, ' ');
      if (k.severity === 'red') parts.push({ label: `🔴 ${name}`, points: -35 });
      else parts.push({ label: `🟠 ${name}${k.times > 1 ? ` ×${k.times}` : ''}`, points: k.times > 1 ? -15 : -10 });
   }
   // An edited file or someone else's document can't be outweighed by good-looking numbers in it.
   const cap = flags.some((f) => f.severity === 'red' && f.code !== 'repayment_vs_income') ? 30 : null;
   const sum = parts.reduce((s, x) => s + x.points, 0);
   return { parts, cap, score: Math.max(0, Math.min(100, cap == null ? sum : Math.min(sum, cap))) };
};
export const scoreOf = (doc: Extracted, metrics: Metrics, all: Flag[]) => scoreParts(doc, metrics, all).score;

export const money = (n: number | null | undefined, currency: string) => (n == null ? '—' : `${currency} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`);

/**
 * Flags the team sees but that never hold the borrower (George 2026-11-20: "dont block them just give us
 * a flag"). They show on the named checks and in the posts, but don't change risk, score or verdict —
 * those decide whether onboarding goes on by itself (journey_income_check) or auto-approves. Pure.
 */
export const FLAG_ONLY = new Set(['payslip_sent_before_period_end', 'salary_not_landed', 'same_id_other_account', 'name_mismatch_after_id', 'story_mismatch']);
export const gating = (flags: Flag[]) => flags.filter((f) => !FLAG_ONLY.has(f.code));

export const riskOf = (all: Flag[]): 'green' | 'orange' | 'red' => {
   const flags = gating(all);
   return flags.some((f) => f.severity === 'red') ? 'red' : flags.some((f) => f.severity === 'orange') ? 'orange' : 'green';
};
/**
 * The other accounts in one send (docAccounts.ts): each one's own balances and the name on it, and one line that says
 * how many there are. A misread photo of a second account is an orange note: the main account's figures still stand. Pure.
 */
export const otherAccountFlags = (doc: Extracted, kycName: string | null, pdfText = ''): Flag[] => {
   const line = accountsLine(doc);
   if (!line) return [];
   return [
      { code: 'several_accounts', severity: 'info', detail: line },
      ...otherAccounts(doc).flatMap((a) => {
         const from = accountLabel(a);
         const balances = balanceFlags(a, a.from_photos, pdfText).map((f) => ({ ...f, ...(f.code === READ_UNRELIABLE ? { code: 'read_slips' } : {}), detail: `${from}: ${f.detail}` }));
         if (namesMatch(a.holder_name, kycName)) return balances;
         const name = nameMismatchFlag(a.doc_type, a.holder_name, kycName);
         return [...balances, { ...name, detail: `${from}: ${name.detail}` }];
      })
   ];
};
const EARNINGS_TYPES = new Set<Extracted['doc_type']>(['gig_earnings', 'seller_payout', 'freelance_earnings', 'remittance', 'other']);
/** A list of what they earned or were sent, no account history: one kind of paper, and not one row of money going out. Pure. */
export const onlyMoneyIn = (doc: Extracted | null): boolean =>
   !!doc && EARNINGS_TYPES.has(doc.doc_type) && !doc.accounts?.length && !doc.left_out?.length && allRows(doc).every((t) => t.amount >= 0);
/** Is this send a money history, so its photos are checked for betting too? A payslip alone is not. Pure. */
export const countsForGambling = (doc: Extracted | null): boolean =>
   !!doc && (HISTORY_TYPES.has(doc.doc_type) || (Array.isArray(doc.transactions) && allRows(doc).length > 0));

/**
 * A statement's daily interest table read as transactions (2026-12-13: a bank statement's "Interest (gross …,
 * withholding tax …)" lines from a table after the list, each carrying that day's balance, on a statement whose
 * transaction list prints no balance at all; they double-counted the interest and gave a made-up "running balance
 * doesn't add up"). The mark of the table: the ONLY rows with a balance are 3+ interest rows under one peso, while
 * the real rows have none. A wallet that posts daily interest as real rows (Maya) prints a balance on every row, so
 * it is left alone. Pure.
 */
export const dropInterestTable = (doc: Extracted): Extracted => {
   const withBalance = doc.transactions.filter((t) => t.balance != null);
   if (withBalance.length < 3 || withBalance.length === doc.transactions.length) return doc;
   const isTableLine = (t: ExtractedTransaction) => /^\s*(net |gross |daily )?interest\b/i.test(t.description) && Math.abs(t.amount) < 1;
   if (!withBalance.every(isTableLine)) return doc;
   return { ...doc, transactions: doc.transactions.filter((t) => t.balance == null), interest_apart: round2(withBalance.reduce((s, t) => s + t.amount, 0)) };
};

/** The most likely reason for money that is out of the ordinary, from the rows of one history in pesos. Pure. */
export const oddMoneyReason = (doc: Extracted, m: Metrics): MoneyReason | null =>
   doc.doc_type !== 'payslip' && (doc.currency ?? 'PHP').toUpperCase() === 'PHP' && oddMoney(m.monthly_in, m.wallet)
      ? moneyReason(doc.transactions, { php: notIncomeRows(doc.transactions).find((n) => n.kind === 'own_account')?.total, holder: doc.holder_name })
      : null;
