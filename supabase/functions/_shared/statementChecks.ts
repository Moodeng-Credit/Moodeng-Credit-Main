// TEST ONLY (Admin → Test lab → "Statement photo reader", statementPhotoRead.ts): zero-cost checks on the rows a
// reader returned from statement photos, in plain code, so each candidate reader can be compared on the same paper.
//   balanceSigns  a second copy of the rows with each sign taken from the printed running balance
//   reconcile     do the rows add up to the totals printed on the paper; balance below zero; period covered; order;
//                 running-balance breaks (counted with runChecks' own check, not a copy of it)
// Nothing live uses this file.
import { computeMetrics, type Extracted, type ExtractedTransaction, runChecks } from './incomeDocs.ts';

/** One row as read, plus the reference number and printed time when they could be found. */
export type ReaderRow = {
   date: string;
   time: string | null;
   description: string;
   reference: string | null;
   amount: number;
   balance: number | null;
   page: number;
   source_text: string;
};

/** The totals as printed on the paper (null each when not visible). */
export type Printed = { total_debit: number | null; total_credit: number | null; ending_balance: number | null };

const round2 = (n: number) => Math.round(n * 100) / 100;
const numOrNull = (v: unknown) =>
   typeof v === 'number' && Number.isFinite(v)
      ? v
      : typeof v === 'string' && v.trim() && Number.isFinite(Number(v.replace(/[,₱\s]|PHP/g, '')))
        ? Number(v.replace(/[,₱\s]|PHP/g, ''))
        : null;

/**
 * A reference number from a row's printed text: after "Ref No." when printed so (as fileForensics.gcashRefIssues
 * reads it), else a lone run of 12–14 digits (GCash prints 13; an 11-digit 09… phone number is never taken). Pure.
 */
export const referenceOf = (text: string): string | null => {
   const labelled = text.match(/Ref(?:erence)?\.?\s*(?:No\.?|#|Number)?\s*:?\s*(\d{1,13}(?: \d{1,13}){0,2})(?!\d)/i);
   if (labelled) return labelled[1].replace(/\D/g, '');
   const lone = text.match(/(?<!\d)\d{12,14}(?!\d)/);
   return lone ? lone[0] : null;
};

/** A printed clock time ("06:53 PM", "18:53") as 24-hour HH:MM, or null. Pure. */
export const timeOf = (text: string): string | null => {
   const m = text.match(/(?<!\d)(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?(?![\d])/);
   if (!m) return null;
   let h = Number(m[1]);
   const min = Number(m[2]);
   if (h > 23 || min > 59) return null;
   if (m[3]) {
      const pm = m[3].toLowerCase() === 'pm';
      if (h > 12 || h === 0) return null;
      h = (h % 12) + (pm ? 12 : 0);
   }
   return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

/** A reader's row → ReaderRow. `raw` is the model's own row object (Gemini rows may carry "reference" / "time"). Pure. */
export const toReaderRow = (t: ExtractedTransaction, raw?: Record<string, unknown> | null): ReaderRow => {
   const rawRef = typeof raw?.reference === 'string' || typeof raw?.reference === 'number' ? String(raw.reference).replace(/\D/g, '') : '';
   const rawTime = typeof raw?.time === 'string' ? timeOf(raw.time) : null;
   const dateTime = t.date.length > 10 ? timeOf(t.date.slice(10)) : null;
   return {
      date: t.date.slice(0, 10),
      time: rawTime ?? dateTime ?? timeOf(t.source_text),
      description: t.description,
      reference: rawRef.length >= 6 ? rawRef : referenceOf(t.source_text),
      amount: t.amount,
      balance: t.balance,
      page: t.page,
      source_text: t.source_text
   };
};

/** ReaderRow → the reader's row shape (for runChecks / computeMetrics). Pure. */
export const toTransaction = (r: ReaderRow): ExtractedTransaction => ({
   date: r.date,
   description: r.description,
   amount: r.amount,
   balance: r.balance,
   page: r.page,
   source_text: r.source_text
});

/**
 * Rows read twice (overlapping strips or screenshots) kept once, first one wins, order kept: the same reference
 * number, or the same date, time, amount and balance (for a misread reference). Pure.
 */
export const dedupeRows = (rows: ReaderRow[]): { rows: ReaderRow[]; dropped: number } => {
   const refs = new Set<string>();
   const stamps = new Set<string>();
   const kept: ReaderRow[] = [];
   for (const r of rows) {
      const stamp = r.balance != null ? `${r.date} ${r.time ?? ''}|${round2(r.amount)}|${round2(r.balance)}` : null;
      if ((r.reference && refs.has(r.reference)) || (stamp && stamps.has(stamp))) continue;
      if (r.reference) refs.add(r.reference);
      if (stamp) stamps.add(stamp);
      kept.push(r);
   }
   return { rows: kept, dropped: rows.length - kept.length };
};

const stampOf = (r: ReaderRow) => `${r.date} ${r.time ?? ''}`;

/** Which way the rows run by date (and time when read): oldest first, newest first or mixed, and how many step back. Pure. */
export const dateOrder = (rows: ReaderRow[]): { order: 'oldest_first' | 'newest_first' | 'mixed' | 'unknown'; out_of_order: number } => {
   let up = 0;
   let down = 0;
   for (let i = 1; i < rows.length; i++) {
      const c = stampOf(rows[i]).localeCompare(stampOf(rows[i - 1]));
      if (c > 0) up++;
      else if (c < 0) down++;
   }
   if (!up && !down) return { order: 'unknown', out_of_order: 0 };
   if (!down) return { order: 'oldest_first', out_of_order: 0 };
   if (!up) return { order: 'newest_first', out_of_order: 0 };
   return { order: 'mixed', out_of_order: Math.min(up, down) };
};

const fits = (change: number, amount: number) => Math.abs(Math.abs(change) - Math.abs(amount)) <= 1 && Math.abs(amount) > 0;

/**
 * Which way the running balance runs: oldest first (each balance = the one above + this row's amount) or newest
 * first (each balance = the one below + this row's amount), by how many neighbouring pairs match in size. Pure.
 */
export const balanceDirection = (rows: ReaderRow[]): 'oldest_first' | 'newest_first' | 'unknown' => {
   let forward = 0;
   let backward = 0;
   for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1].balance;
      const b = rows[i].balance;
      if (a == null || b == null) continue;
      if (fits(b - a, rows[i].amount)) forward++;
      if (fits(a - b, rows[i - 1].amount)) backward++;
   }
   if (!forward && !backward) return 'unknown';
   return forward >= backward ? 'oldest_first' : 'newest_first';
};

/**
 * A second copy of the rows where each sign comes from the printed balance: when a row and the row before it in time
 * both have a balance and the change matches the amount in size, the change's sign is the row's sign. Rows that
 * can't be checked keep the reader's sign. Works for oldest-first and newest-first lists. Pure.
 */
export const balanceSigns = (
   rows: ReaderRow[]
): { rows: ReaderRow[]; flipped: number; checked: number; direction: 'oldest_first' | 'newest_first' | 'unknown' } => {
   const direction = balanceDirection(rows);
   let flipped = 0;
   let checked = 0;
   const out = rows.map((r, i) => {
      const before = direction === 'oldest_first' ? rows[i - 1] : direction === 'newest_first' ? rows[i + 1] : undefined;
      if (!before || before.balance == null || r.balance == null) return r;
      const change = round2(r.balance - before.balance);
      if (!fits(change, r.amount)) return r;
      checked++;
      const signed = change > 0 ? Math.abs(r.amount) : -Math.abs(r.amount);
      if (signed === r.amount) return r;
      flipped++;
      return { ...r, amount: signed };
   });
   return { rows: out, flipped, checked, direction };
};

export type Reconcile = {
   rows: number;
   money_in: number;
   money_out: number;
   first_date: string | null;
   last_date: string | null;
   lowest_balance: number | null;
   ending_balance_rows: number | null;
   totals: {
      debit: { printed: number | null; rows: number; ok: boolean | null };
      credit: { printed: number | null; rows: number; ok: boolean | null };
      ending: { printed: number | null; rows: number | null; ok: boolean | null };
   };
   /** yes = every printed total matches the rows within ₱1; no = one doesn't; no_totals = none was read. */
   adds_up: 'yes' | 'no' | 'no_totals';
   below_zero: boolean;
   below_zero_rows: number;
   period: { start: string | null; end: string | null; covered: boolean | null };
   order: ReturnType<typeof dateOrder>;
   /** Neighbouring rows whose balances don't join up (runChecks' running-balance rule, pair by pair). */
   balance_breaks: number;
   /** The edit flags the live checks raise on these rows (what made the team card say "Fraud signs"). */
   edit_flags: Array<{ code: string; severity: string; detail: string }>;
};

const DAY = 86_400_000;
// The first and last rows "cover" the printed period when they fall within this many days of its ends.
const PERIOD_SLACK_DAYS = 3;
const EDIT_CODES = new Set(['balance_math', 'running_balance', 'gcash_ref_repeated', 'gcash_ref_format', 'visual_anomaly']);
const NO_CONTEXT = { pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null };

/** Running-balance breaks, counted by runChecks itself on each neighbouring pair (its flag only names six). Pure. */
export const balanceBreaks = (rows: ReaderRow[]): number => {
   let n = 0;
   for (let i = 1; i < rows.length; i++) {
      if (rows[i - 1].balance == null || rows[i].balance == null) continue;
      const doc = pairDoc([rows[i - 1], rows[i]]);
      if (runChecks(doc, computeMetrics(doc), { ...NO_CONTEXT, now: 0 }).some((f) => f.code === 'running_balance')) n++;
   }
   return n;
};

const pairDoc = (rows: ReaderRow[]): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'other',
   holder_name: null,
   institution: null,
   currency: 'PHP',
   period_start: null,
   period_end: null,
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions: rows.map(toTransaction),
   visual_anomalies: []
});

/** Do the rows add up to what the paper prints, and are they a believable e-wallet history? Pure. */
export const reconcile = (
   rows: ReaderRow[],
   printed: Printed | null,
   doc: Pick<Extracted, 'period_start' | 'period_end'> & Partial<Extracted> = { period_start: null, period_end: null }
): Reconcile => {
   const moneyIn = round2(rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0));
   const moneyOut = round2(rows.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0));
   const balances = rows.map((r) => r.balance).filter((b): b is number => b != null);
   const direction = balanceDirection(rows);
   const dated = rows
      .map((r) => r.date)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
   const withBalance = rows.filter((r) => r.balance != null);
   const lastInTime = direction === 'newest_first' ? withBalance[0] : withBalance[withBalance.length - 1];
   const ending = lastInTime?.balance ?? null;
   const near = (a: number | null, b: number | null) => (a == null || b == null ? null : Math.abs(a - b) <= 1);
   const totals = {
      debit: { printed: printed?.total_debit ?? null, rows: moneyOut, ok: near(printed?.total_debit ?? null, moneyOut) },
      credit: { printed: printed?.total_credit ?? null, rows: moneyIn, ok: near(printed?.total_credit ?? null, moneyIn) },
      ending: { printed: printed?.ending_balance ?? null, rows: ending, ok: near(printed?.ending_balance ?? null, ending) }
   };
   const checks = [totals.debit, totals.credit, totals.ending].filter((t) => t.printed != null);
   const start = doc.period_start && /^\d{4}-\d{2}-\d{2}/.test(doc.period_start) ? doc.period_start.slice(0, 10) : null;
   const end = doc.period_end && /^\d{4}-\d{2}-\d{2}/.test(doc.period_end) ? doc.period_end.slice(0, 10) : null;
   const covered =
      start && end && dated.length
         ? Date.parse(dated[0]) <= Date.parse(start) + PERIOD_SLACK_DAYS * DAY &&
           Date.parse(dated[dated.length - 1]) >= Date.parse(end) - PERIOD_SLACK_DAYS * DAY
         : null;
   const whole: Extracted = { ...pairDoc(rows), ...doc, transactions: rows.map(toTransaction) } as Extracted;
   const editFlags = rows.length
      ? runChecks(whole, computeMetrics(whole), { ...NO_CONTEXT, now: 0 }).filter((f) => EDIT_CODES.has(f.code))
      : [];
   return {
      rows: rows.length,
      money_in: moneyIn,
      money_out: moneyOut,
      first_date: dated[0] ?? null,
      last_date: dated[dated.length - 1] ?? null,
      lowest_balance: balances.length ? Math.min(...balances) : null,
      ending_balance_rows: ending,
      totals,
      adds_up: !checks.length ? 'no_totals' : checks.every((t) => t.ok) ? 'yes' : 'no',
      below_zero: balances.some((b) => b < 0),
      below_zero_rows: balances.filter((b) => b < 0).length,
      period: { start, end, covered },
      order: dateOrder(rows),
      balance_breaks: balanceBreaks(rows),
      edit_flags: editFlags.map((f) => ({ code: f.code, severity: f.severity, detail: f.detail }))
   };
};

/** The model's "printed" block → Printed, or null when nothing in it is a number. Pure. */
export const printedOf = (raw: unknown): Printed | null => {
   if (!raw || typeof raw !== 'object') return null;
   const o = raw as Record<string, unknown>;
   const p = {
      total_debit: numOrNull(o.total_debit),
      total_credit: numOrNull(o.total_credit),
      ending_balance: numOrNull(o.ending_balance)
   };
   return p.total_debit == null && p.total_credit == null && p.ending_balance == null ? null : p;
};

/** Several reads' printed totals → one: each total from the last read that shows it (the totals page comes last). Pure. */
export const mergePrinted = (list: Array<Printed | null>): Printed | null => {
   const pick = (k: keyof Printed) => [...list].reverse().find((p) => p?.[k] != null)?.[k] ?? null;
   const p = { total_debit: pick('total_debit'), total_credit: pick('total_credit'), ending_balance: pick('ending_balance') };
   return p.total_debit == null && p.total_credit == null && p.ending_balance == null ? null : p;
};
