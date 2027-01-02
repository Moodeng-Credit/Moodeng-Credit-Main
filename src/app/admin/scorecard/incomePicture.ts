import { docRef, pageOfAmount, type PaperRef, pathRef } from '@/app/admin/scorecard/paperRef';
import { accountsOf, currencyOf } from '@/lib/docAccounts';
import { pesos } from '@/lib/evidence/docMeaning';
import { isPayLine, parseScanFacts, type ScanRow, typeLabel } from '@/lib/evidence/teamView';

import { deductionType, type DeductionType, isLoanLine } from '../../../../supabase/functions/_shared/deductionType';
import { normalPay, oneTimeLines, type PayLine } from '../../../../supabase/functions/_shared/oneTimePay';
import { reconcilePayslip, slipOf, slipPeriod } from '../../../../supabase/functions/_shared/payslipMath';
import { unseenDays } from '../../../../supabase/functions/_shared/photoGaps';

// The scorecard's income picture (docs/deductions/README.md): what one person's papers say about their pay, read
// across every paper we hold, not one. A payslip's gross pay split by kind of deduction, the pay seen landing in a
// money history, how many days of history we hold, and what is still missing. Team only and display only: no stored
// number, rule, limit or decision reads it. Built from reads the card already makes (income_documents and the
// document_scans facts): no extra database read. Pure: no I/O, no clock, no React.

export { deductionType, type DeductionType };
export type BarKey = DeductionType | 'left';

export const BAR_LABEL: Record<BarKey, string> = {
   government: 'Government and tax',
   loans: 'Loans and advances',
   attendance: 'Late and absent',
   company: 'Company and savings',
   unexplained: 'Not explained',
   left: 'Left for them'
};

/** The bar's order, left to right: what is taken first, what is left last. */
export const BAR_ORDER: readonly BarKey[] = ['government', 'loans', 'attendance', 'company', 'unexplained', 'left'];

/** Money as text: pesos, or a plain number after the code for another currency. Pure. */
export const moneyText = (currency: string, n: number): string =>
   currency === 'PHP' ? pesos(n) : `${currency} ${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const round = (n: number) => Math.round(n * 100) / 100;

/** One payslip read, from either store, in one shape. */
type SlipRead = {
   at: number;
   employer: string | null;
   gross: number | null;
   net: number | null;
   total: number | null;
   period: string | null;
   /** The first day it covers. */
   periodStart: string | null;
   /** Days the payslip covers, when both dates were read and make sense (1 to 62). */
   periodDays: number | null;
   /** Several payslips in one send, added up to one month by the document check. */
   month?: PayslipsMonth;
   lines: Array<{ label: string; amount: number }>;
   /** 13th month and one-time bonuses on it. */
   oneTime: PayLine[];
   from?: PaperRef;
   /** The currency its paper names; absent = none named. */
   currency?: string;
};

/** One month of take-home pay from several payslips; `count` = how many were added up. */
export type PayslipsMonth = { net: number; count: number };

export type BarPart = { key: BarKey; label: string; php: number; share: number; lines: Array<{ label: string; php: number }> };

export type PayslipPicture = {
   employer: string | null;
   period: string | null;
   /** The first day it covers, YYYY-MM-DD; null = not read. */
   periodStart: string | null;
   /** Days the payslip covers; null = not read, or the dates make no sense. Under 20 = a half-month payslip. */
   periodDays: number | null;
   /** The month their payslips add up to; absent = one payslip, or no whole month. */
   month?: PayslipsMonth;
   /** As printed, like the net: the bar and the look for the pay in a history need the printed numbers. */
   gross: number;
   net: number;
   /** Only with a 13th month or a one-time bonus on it: that amount, and the net without it (0 = nothing else on it). */
   oneTime?: { php: number; normalNet: number };
   /** Deductions as a share of gross, 0-1. */
   taken: number;
   /** Each kind with money in it, in BAR_ORDER; shares of gross add up to 1. */
   bar: BarPart[];
   /** 'lines' = the kinds are read; 'total' = one total only, so everything taken is "not explained". */
   detail: 'lines' | 'total';
   /** The loan lines by name ("Coop Loan", "Pag-IBIG Loan"). */
   lenders: string[];
   /** The paper it was read from. */
   from?: PaperRef;
};

/** Payslips added up to one month of pay. Printed numbers: a 13th month or a bonus on them stays in. */
export type PayslipsTotal = {
   /** How many payslips were added up, and the days they cover together. */
   count: number;
   days: number;
   gross: number;
   net: number;
   /** Only with a 13th month or a one-time bonus on them: that amount, and the net of the month without it. */
   oneTime?: { php: number; normalNet: number };
   /** Deductions as a share of gross, 0-1. */
   taken: number;
   /** Same shape and order as one payslip's bar: each kind with money in it, then 'left'. Lines with the same label are added up. */
   bar: BarPart[];
   /** 'lines' only when every payslip in it has its kinds read (or nothing taken from it at all); else 'total'. */
   detail: 'lines' | 'total';
   /** Of these payslips: how many list any kind of deduction, and how many show only a total taken. */
   listed?: { count: number; totalOnly: number };
   /** First and last day covered, YYYY-MM-DD, when read. */
   from: string | null;
   to: string | null;
};

export type PayLanding = { php: number; date: string | null; text: string; paper: string; named: boolean; from?: PaperRef };
/** One payslip's own pay, found to the peso on one line of a money history. */
export type SlipLanded = {
   net: number;
   /** The payslip's last day (or the one date it prints) and the day the money came. */
   period: string;
   date: string;
   /** It came more than a few days before the payslip's own date: both December paydays on the 15th. */
   early: boolean;
   /** The line itself says payroll or salary. */
   named: boolean;
};
export type HistoryWindow = { days: number; paper: string; from?: PaperRef };
export type MissingItem = { key: string; text: string; why: string };

export type IncomePicture = {
   /** The payslip we read best; null = none, or none that adds up. */
   payslip: PayslipPicture | null;
   /** Every payslip that adds up, each one once, newest pay period first. Empty = none. `payslip` is still the one read best. */
   payslips: PayslipPicture[];
   /** The newest payslips that together make one month of pay, back to back and from one employer; null = they make no whole month (see `monthShort`). */
   payslipsMonth: PayslipsTotal | null;
   /** Why there is no month: how many of that month's payslips we hold of how many it needs ("1 of 2"); null = a month is there, or the days are not known. */
   monthShort: { have: number; need: number } | null;
   /** A payslip was sent but no read of it adds up (net above gross, or gross minus deductions is not net). */
   payslipUnreadable: boolean;
   /** Pay seen arriving in a money history. `named` = the line itself says payroll or salary. */
   landing: PayLanding | null;
   /** Each payslip whose own pay is on a line of a history, newest pay period first. Who sent it is not checked. */
   landed?: SlipLanded[];
   /** The longest money history we hold. */
   history: HistoryWindow | null;
   /** The payslip's net pay is the amount seen landing (within 2%). null = cannot compare. */
   agree: boolean | null;
   missing: MissingItem[];
   /** The papers' currency (PHP unless a paper says otherwise). */
   currency: string;
};

/** An income_documents row, as much of it as the picture reads. */
export type PictureDoc = {
   /** The dossier's copy has neither: its files are then found by when it was sent. */
   id?: string;
   files?: unknown;
   created_at: string;
   doc_type: string | null;
   verdict?: string | null;
   extracted?: unknown;
   metrics?: unknown;
   flags?: unknown;
   questions?: unknown;
   answers?: unknown;
   /** In somebody else's name: no payslip and no pay landing is read from it. */
   other_name?: boolean;
};

type PictureStatement = { days_covered?: number | null; source_app?: string | null; files?: Array<{ path: string }> };

export const HISTORY_TYPES = new Set(['bank_statement', 'gcash_history', 'maya_history']);
/** A history under this many days cannot show a pay cycle (15th and 30th). */
export const HISTORY_ENOUGH_DAYS = 30;
/** From this share of gross, deductions with no kinds read are worth a question (docs/deductions/UNEXPLAINED.md). */
export const HEAVY_SHARE = 0.25;

const cleanLines = (raw: unknown): Array<{ label: string; amount: number }> =>
   list(raw)
      .map(obj)
      .map((x) => ({ label: str(x.label) ?? '', amount: num(x.amount) ?? 0 }))
      .filter((x) => x.label && x.amount > 0);

/** A payslip's days: both dates read, in order, and no longer than two months (a longer one is a misread). */
function slipDays(from: string | null, to: string | null): number | null {
   const a = from ? Date.parse(from) : NaN;
   const b = to ? Date.parse(to) : NaN;
   if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
   const days = Math.round((b - a) / 86_400_000) + 1;
   return days <= 62 ? days : null;
}

/** How many payslips like this one make a month; null = the days it covers are not known or make no pay cycle. */
export const slipsPerMonth = (periodDays: number | null): number | null => {
   if (periodDays == null) return null;
   if (periodDays >= 27 && periodDays <= 31) return 1;
   if (periodDays >= 13 && periodDays <= 16) return 2;
   if (periodDays >= 6 && periodDays <= 8) return 52 / 12;
   return null;
};

/** The month a send with several payslips adds up to (metrics.pay_month, payslipMonth.ts). */
function monthFromDoc(doc: PictureDoc): PayslipsMonth | null {
   const m = obj(doc.metrics);
   const net = num(m.net_pay);
   const { status, count } = obj(m.pay_month);
   if (list(obj(doc.extracted).slips).length < 2 || status !== 'full' || net == null || net <= 0) return null;
   // Two 14-day payslips are a month of pay; only a longer stretch is brought back to one (monthOfPayslips).
   const months = num(m.months_covered) ?? 1;
   return { net: round(net / (months > 1.2 ? months : 1)), count: num(count) ?? 1 };
}

/** One payslip on a paper, with the days it covers. */
function readOf(doc: PictureDoc, p: Json, from: string | null, to: string | null): SlipRead {
   const ex = obj(doc.extracted);
   const lines = cleanLines(p.deduction_lines);
   const currency = str(ex.currency);
   // The same sum the document checks use: tax printed under its own heading is part of what was taken.
   const pay = reconcilePayslip({
      employer: str(p.employer),
      gross_pay: num(p.gross_pay),
      net_pay: num(p.net_pay),
      total_deductions: num(p.total_deductions),
      deduction_sections: cleanLines(p.deduction_sections)
   });
   return {
      at: Date.parse(doc.created_at) || 0,
      employer: pay.employer,
      gross: pay.gross_pay,
      net: pay.net_pay,
      total: pay.total_deductions,
      period: to ?? from,
      periodStart: from,
      periodDays: slipDays(from, to),
      lines: lines.length ? lines : cleanLines(p.deduction_sections),
      oneTime: oneTimeLines(cleanLines(p.one_time_pay)),
      from: docRef(doc, pageOfAmount(ex, [pay.net_pay, pay.gross_pay])),
      ...(currency ? { currency } : {})
   };
}

function slipFromDoc(doc: PictureDoc): SlipRead | null {
   const ex = obj(doc.extracted);
   const p = ex.payslip && typeof ex.payslip === 'object' ? obj(ex.payslip) : null;
   if (!p) return null;
   // The days of this one payslip, not of every payslip in the send.
   // One payslip listed: its own dates, not the read's, which can run on to the day it was printed.
   const listed = list(ex.slips).map(obj);
   const only = listed.length === 1 && str(listed[0].period_start) && str(listed[0].period_end) ? listed[0] : null;
   const days = only ?? slipPeriod(ex as Parameters<typeof slipPeriod>[0]);
   const month = monthFromDoc(doc);
   return { ...readOf(doc, p, str(days.period_start), str(days.period_end)), ...(month ? { month } : {}) };
}

type ScanSlip = NonNullable<ReturnType<typeof parseScanFacts>['payslip']>;
const scanSlip = (scan: ScanRow, p: ScanSlip): SlipRead => ({
   at: Date.parse(scan.created_at) || 0,
   employer: p.employer,
   gross: p.gross_pay,
   net: p.net_pay,
   total: p.total_deductions,
   period: p.period_end ?? p.period_start,
   periodStart: p.period_start,
   periodDays: slipDays(p.period_start, p.period_end),
   lines: p.deductions.filter((d) => d.amount > 0).map((d) => ({ label: d.label, amount: d.amount })),
   oneTime: p.one_time_pay,
   from: pathRef(scan.paths)
});
/** The newest payslip of a scan, and every payslip in it: each with its own deductions (reads from 2027-01-02 on). */
const slipFromScan = (scan: ScanRow): SlipRead | null => {
   const p = parseScanFacts(scan.facts).payslip;
   return p ? scanSlip(scan, p) : null;
};
const slipsFromScan = (scan: ScanRow): SlipRead[] => parseScanFacts(scan.facts).payslips.map((p) => scanSlip(scan, p));

/** Gross, net and what was taken, when the read adds up (within ₱1 or 1% of gross); else null. */
function sums(s: SlipRead): { gross: number; net: number; taken: number } | null {
   const gross = s.gross;
   if (gross == null || gross <= 0) return null;
   const slack = Math.max(1, gross * 0.01);
   const net = s.net ?? (s.total != null ? gross - s.total : null);
   if (net == null || net <= 0 || net > gross + slack) return null;
   const taken = s.total ?? gross - net;
   if (Math.abs(gross - taken - net) > slack) return null;
   return { gross, net: Math.min(net, gross), taken: Math.max(0, gross - Math.min(net, gross)) };
}

function pictureOf(s: SlipRead, ok: { gross: number; net: number; taken: number }): PayslipPicture {
   const byKind = new Map<DeductionType, Array<{ label: string; php: number }>>();
   for (const l of s.lines) {
      const kind = isLoanLine(l.label) ? 'loans' : deductionType(l.label);
      if (!kind) continue;
      byKind.set(kind, [...(byKind.get(kind) ?? []), { label: l.label, php: round(l.amount) }]);
   }
   const sumOf = (k: DeductionType) => (byKind.get(k) ?? []).reduce((n, l) => n + l.php, 0);
   let read = [...byKind.keys()].reduce((n, k) => n + sumOf(k), 0);
   const slack = Math.max(1, ok.gross * 0.01);
   // Lines that come to more than was taken (a block read twice) cannot be trusted: show the total only.
   if (read > ok.taken + slack) {
      byKind.clear();
      read = 0;
   }
   const gap = ok.taken - read;
   if (gap > slack) byKind.set('unexplained', [...(byKind.get('unexplained') ?? []), { label: 'No line for it', php: round(gap) }]);
   const named = [...byKind.keys()].some((k) => k !== 'unexplained');
   const part = (key: BarKey, php: number, lines: BarPart['lines']): BarPart => ({
      key,
      label: BAR_LABEL[key],
      php: round(php),
      share: php / ok.gross,
      lines
   });
   const normal = normalPay({ gross_pay: ok.gross, net_pay: ok.net, total_deductions: ok.taken, one_time_pay: s.oneTime });
   const taken = (['government', 'loans', 'attendance', 'company', 'unexplained'] as const)
      .filter((k) => sumOf(k) > 0)
      .map((k) => part(k, sumOf(k), byKind.get(k) ?? []));
   return {
      employer: s.employer,
      period: s.period,
      periodStart: s.periodStart,
      periodDays: s.periodDays,
      ...(s.month ? { month: s.month } : {}),
      gross: ok.gross,
      net: ok.net,
      ...(normal.one_time > 0 ? { oneTime: { php: normal.one_time, normalNet: normal.net ?? 0 } } : {}),
      taken: ok.taken / ok.gross,
      bar: [...taken, part('left', ok.net, [])],
      detail: named ? 'lines' : 'total',
      lenders: (byKind.get('loans') ?? []).map((l) => l.label),
      ...(s.from ? { from: s.from } : {})
   };
}

/** The one payslip to draw: a read that adds up, the kinds read before a total only, then the newest. Pure. */
function bestPayslip(reads: SlipRead[]): { payslip: PayslipPicture | null; unreadable: boolean } {
   const good = reads
      .map((s) => ({ s, ok: sums(s) }))
      .filter((x): x is { s: SlipRead; ok: NonNullable<ReturnType<typeof sums>> } => x.ok !== null)
      .map((x) => ({ at: x.s.at, pic: pictureOf(x.s, x.ok) }))
      .sort((a, b) => Number(b.pic.detail === 'lines') - Number(a.pic.detail === 'lines') || b.at - a.at);
   return { payslip: good[0]?.pic ?? null, unreadable: reads.length > 0 && good.length === 0 };
}

// ── Every payslip, and the month they add up to ─────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const ms = (d: string | null) => (d ? Date.parse(d) : NaN);
/** The same amount to the peso; one that was not read fits any. */
const samePhp = (a: number | null, b: number | null) => a == null || b == null || Math.abs(a - b) <= 1;
const newestPeriod = (a: Pick<SlipRead, 'period'>, b: Pick<SlipRead, 'period'>) => (ms(b.period) || 0) - (ms(a.period) || 0);

/**
 * Every payslip in one send. A send that lists several gives each of them; the one it read in full (the newest, with its
 * deduction lines) takes the place of its own copy in that list, with the days of that copy.
 */
function slipsFromDoc(doc: PictureDoc): SlipRead[] {
   const own = slipFromDoc(doc);
   const raw = list(obj(doc.extracted).slips).map(obj);
   if (raw.length < 2) return own ? [own] : [];
   const listed = raw.map((p) => readOf(doc, p, str(p.period_start), str(p.period_end))).sort(newestPeriod);
   if (!own || !sums(own)) return listed;
   const pay = listed.map((l) => ({ period_start: null, period_end: null, gross_pay: l.gross, net_pay: l.net }));
   const exact = slipOf({ gross_pay: own.gross, net_pay: own.net }, pay);
   // One of the two amounts read differently is still the same payslip.
   const near = pay.findIndex(
      (l) => (l.net_pay != null && samePhp(l.net_pay, own.net)) || (l.gross_pay != null && samePhp(l.gross_pay, own.gross))
   );
   const at = exact ? pay.indexOf(exact) : near;
   if (at >= 0) {
      const { period, periodStart, periodDays, lines, oneTime } = listed[at];
      const whole = {
         ...own,
         period,
         periodStart,
         periodDays,
         lines: own.lines.length ? own.lines : lines,
         oneTime: own.oneTime.length ? own.oneTime : oneTime
      };
      return listed.map((l, i) => (i === at ? whole : l));
   }
   // It is none of them, so it is a misread of one: counted only when the list itself has no numbers to use. The send's
   // dates are those of every payslip in it, not its own.
   return listed.some((l) => sums(l)) ? listed : [{ ...own, periodStart: null, periodDays: null }];
}

/** A scan can have the days of every paper in its send: it takes the days of the paper read with the same pay, when that is
 * the same file, ends on the same day, or lies inside the days the scan has. */
function scanDays(scan: SlipRead, papers: SlipRead[]): SlipRead {
   const same = papers.filter(
      (p) => p.periodDays != null && p.net != null && scan.net != null && samePhp(p.net, scan.net) && samePhp(p.gross, scan.gross)
   );
   const paper =
      same.find((p) => p.period === scan.period) ??
      same.find(
         (p) =>
            scan.periodDays == null ||
            p.from?.paths.some((x) => scan.from?.paths.includes(x)) ||
            (ms(scan.periodStart) <= ms(p.periodStart) && ms(p.period) <= ms(scan.period))
      );
   return paper ? { ...scan, period: paper.period, periodStart: paper.periodStart, periodDays: paper.periodDays } : scan;
}

type Drawn = { read: SlipRead; pic: PayslipPicture };

/** Each payslip that adds up once, newest pay period first: the copy with the kinds read, then the newest read. What that
 * copy did not read (its days, the employer, a bonus) comes from the other one. */
function payslipsOnce(reads: SlipRead[]): Drawn[] {
   const draw = (read: SlipRead): Drawn[] => {
      const ok = sums(read);
      return ok ? [{ read, pic: pictureOf(read, ok) }] : [];
   };
   const kept: Drawn[] = [];
   const best = reads
      .flatMap(draw)
      .sort((a, b) => Number(b.pic.detail === 'lines') - Number(a.pic.detail === 'lines') || b.read.at - a.read.at);
   for (const x of best) {
      const i = kept.findIndex((k) => k.pic.period === x.pic.period && samePhp(k.pic.net, x.pic.net) && samePhp(k.pic.gross, x.pic.gross));
      if (i < 0) {
         kept.push(x);
         continue;
      }
      const had = kept[i].read;
      const days = had.periodDays == null && x.read.periodDays != null ? x.read : had;
      const [whole] = draw({
         ...had,
         employer: had.employer ?? x.read.employer,
         periodStart: days.periodStart,
         periodDays: days.periodDays,
         oneTime: had.oneTime.length ? had.oneTime : x.read.oneTime
      });
      if (whole) kept[i] = whole;
   }
   return kept.sort((a, b) => newestPeriod(a.read, b.read));
}

/** Same idea as sameEmployer in payslipMonth.ts: a name not printed, or part of the other, is the same employer. */
const company = (e: string | null) =>
   (e ?? '')
      .toLowerCase()
      .replace(/\b(inc|corp|corporation|co|company|ltd|opc)\b/g, '')
      .replace(/[^a-z0-9]/g, '');
const sameEmployer = (a: string | null, b: string | null) => {
   const [x, y] = [company(a), company(b)];
   return !x || !y || x.includes(y) || y.includes(x);
};

/** A payslip ends this many days early or late and is still the one right before the next (payMonth in payslipMonth.ts). */
const NEXT_TO_DAYS = 4;
/** Two payslips that print one date each, this far apart, are the two halves of a month (payMonth in payslipMonth.ts). */
const HALF_APART = { min: 12, max: 18 };
const HALF_DAYS = 15;
/** Many payslips print only a pay date: alone it says nothing of the days covered, two of them side by side do. Newest first. Pure. */
function datedHalves(all: Drawn[]): Drawn[] {
   const out = [...all];
   for (let i = 0; i + 1 < out.length; i++) {
      const [a, b] = [out[i].pic, out[i + 1].pic];
      const apart = (ms(a.period) - ms(b.period)) / DAY;
      if (a.periodDays != null || b.periodDays != null || !(apart >= HALF_APART.min && apart <= HALF_APART.max)) continue;
      if (!sameEmployer(a.employer, b.employer)) continue;
      for (const k of [i, i + 1])
         out[k] = { read: { ...out[k].read, periodDays: HALF_DAYS }, pic: { ...out[k].pic, periodDays: HALF_DAYS } };
   }
   return out;
}

/** Pay comes this many days before or after the payslip's date without being early or late (payRoute.ts, payLanding.ts). */
const ON_TIME = { early: 4, late: 10 };
/** December's second payday is often paid with the first one. */
const EARLIEST_DAYS = 20;

/**
 * Each payslip's printed net pay, to the peso, on its own line of a history. The nearest day first, and one line is the pay of one
 * payslip only: with the same pay every payday, the 15th's money is never taken for the 30th's. Early counts only when another
 * payslip has its own line on that day or before: else the line is most likely the payday before, whose payslip we do not hold. Pure.
 */
function slipsLanded(all: Drawn[], docs: PictureDoc[], currency: string): SlipLanded[] {
   const lines = new Map<string, { php: number; date: string; named: boolean }>();
   for (const d of docs)
      for (const a of accountsOf(d)) {
         if (!a.doc_type || !HISTORY_TYPES.has(a.doc_type) || currencyOf(a.extracted) !== currency.toUpperCase()) continue;
         for (const t of list(obj(a.extracted).transactions).map(obj)) {
            const php = num(t.amount);
            const date = str(t.date)?.slice(0, 10);
            if (php == null || php <= 0 || !date || !Number.isFinite(ms(date))) continue;
            const key = `${date}|${php}`;
            lines.set(key, { php, date, named: lines.get(key)?.named || isPayLine(str(t.description) ?? '') });
         }
      }
   const slips = all.filter((x) => x.pic.period && (x.read.currency ?? currency).toUpperCase() === currency.toUpperCase());
   const pairs = slips
      .flatMap((x) =>
         [...lines]
            .map(([key, l]) => ({ x, key, l, days: (ms(l.date) - ms(x.pic.period)) / DAY }))
            .filter((p) => Math.abs(p.l.php - x.pic.net) <= 1)
      )
      .filter((p) => p.days >= -EARLIEST_DAYS && p.days <= ON_TIME.late)
      .sort((a, b) => Math.abs(a.days) - Math.abs(b.days));
   const mine = new Map<Drawn, SlipLanded>();
   const used = new Set<string>();
   for (const { x, key, l, days } of pairs) {
      if (mine.has(x) || used.has(key)) continue;
      const early = days < -ON_TIME.early;
      if (early && ![...mine].some(([o, m]) => ms(o.pic.period) < ms(x.pic.period) && ms(m.date) <= ms(l.date))) continue;
      used.add(key);
      mine.set(x, { net: x.pic.net, period: x.pic.period as string, date: l.date, early, named: l.named });
   }
   return slips.flatMap((x) => mine.get(x) ?? []);
}

/** Nothing taken = nothing to read: a payday with no deductions does not hide the kinds on the other one. */
const kindsRead = (p: PayslipPicture) => p.detail === 'lines' || !p.bar.some((b) => b.key === 'unexplained');

function addUp(slips: PayslipPicture[]): PayslipsTotal {
   const total = (pick: (p: PayslipPicture) => number) => round(slips.reduce((n, p) => n + pick(p), 0));
   const gross = total((p) => p.gross);
   const net = total((p) => p.net);
   const bar = BAR_ORDER.flatMap((key): BarPart[] => {
      const parts = slips.flatMap((p) => p.bar.filter((b) => b.key === key));
      const php = round(parts.reduce((n, b) => n + b.php, 0));
      if (key !== 'left' && php <= 0) return [];
      const lines = new Map<string, { label: string; php: number }>();
      for (const l of parts.flatMap((b) => b.lines)) {
         const name = l.label.toLowerCase().replace(/\s+/g, ' ').trim();
         const had = lines.get(name);
         lines.set(name, { label: had?.label ?? l.label, php: round((had?.php ?? 0) + l.php) });
      }
      return [{ key, label: BAR_LABEL[key], php, share: php / gross, lines: [...lines.values()] }];
   });
   const extra = total((p) => p.oneTime?.php ?? 0);
   const byStart = [...slips].sort((a, b) => ms(a.periodStart) - ms(b.periodStart));
   return {
      count: slips.length,
      days: slips.reduce((n, p) => n + (p.periodDays ?? 0), 0),
      gross,
      net,
      ...(extra > 0 ? { oneTime: { php: extra, normalNet: total((p) => p.oneTime?.normalNet ?? p.net) } } : {}),
      taken: (gross - net) / gross,
      bar,
      detail: slips.every(kindsRead) ? 'lines' : 'total',
      listed: { count: slips.filter((p) => p.detail === 'lines').length, totalOnly: slips.filter((p) => !kindsRead(p)).length },
      from: byStart[0].periodStart,
      to: slips[0].period
   };
}

/**
 * The newest payslips that make one month (one a month, two halves, four weeks), or how many of them we hold. The same
 * rule as payMonth in payslipMonth.ts: back to back and from one employer, so a payday missing in between is no month,
 * and a payslip with only a 13th month or a bonus on it is no payday.
 */
function monthOf(every: Drawn[], currency: string): Pick<IncomePicture, 'payslipsMonth' | 'monthShort'> {
   const inCurrency = (x: Drawn) => (x.read.currency ?? currency).toUpperCase() === currency.toUpperCase();
   const all = every.filter((x) => x.pic.oneTime?.normalNet !== 0);
   const newest = all[0];
   const days = newest?.pic.periodDays ?? null;
   const perMonth = newest && inCurrency(newest) ? slipsPerMonth(days) : null;
   if (perMonth == null || days == null) return { payslipsMonth: null, monthShort: null };
   const need = Math.floor(perMonth);
   const rest = all
      .slice(1)
      .filter((x) => inCurrency(x) && slipsPerMonth(x.pic.periodDays) === perMonth && sameEmployer(x.pic.employer, newest.pic.employer))
      .map((x) => x.pic);
   const daysBefore = (p: PayslipPicture, later: PayslipPicture) => (ms(later.period) - ms(p.period)) / DAY;
   const used = [newest.pic];
   for (const p of rest) {
      if (used.length >= need) break;
      const next = used[used.length - 1];
      if (Math.abs(daysBefore(p, next) - (next.periodDays ?? 0)) <= NEXT_TO_DAYS) used.push(p);
   }
   if (used.length >= need) return { payslipsMonth: addUp(used), monthShort: null };
   // Of this month's paydays, how many we hold: with one missing in the middle, the ones before it count too.
   const paydays = new Set(rest.map((p) => Math.round(daysBefore(p, newest.pic) / days)).filter((n) => n >= 1 && n < need));
   return { payslipsMonth: null, monthShort: { have: Math.min(paydays.size + 1, need - 1), need } };
}

/** First day to last, without the days between two photos that no photo shows (photoGaps.ts). */
const daysBetween = (from: string | null, to: string | null, unseen?: unknown): number | null => {
   const a = from ? Date.parse(from) : NaN;
   const b = to ? Date.parse(to) : NaN;
   if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
   const days = Math.round((b - a) / 86_400_000) + 1 - unseenDays(unseen, from as string, to as string);
   // A misread year gives a window of a year or more from one screenshot: not believed.
   return days < 1 || days > 366 ? null : days;
};

/** The page of the newest deposit of this amount. */
const pageOfDeposit = (extracted: unknown, php: number): unknown =>
   list(obj(extracted).transactions)
      .map(obj)
      .filter((t) => num(t.amount) === php)
      .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0]?.page;

function landingOf(docs: PictureDoc[], scans: ScanRow[], reads: Json, currency: string): PayLanding | null {
   const found: Array<PayLanding & { at: number }> = [];
   for (const d of docs) {
      const at = Date.parse(d.created_at) || 0;
      // Two accounts in one send: the pay can land in either one (the other one only in the same currency).
      for (const a of accountsOf(d)) {
         if (!a.doc_type || !HISTORY_TYPES.has(a.doc_type) || (a !== d && currencyOf(a.extracted) !== currencyOf(d.extracted))) continue;
         for (const t of list(obj(a.extracted).transactions).map(obj)) {
            const php = num(t.amount);
            const text = str(t.description) ?? '';
            if (php != null && php > 0 && isPayLine(text))
               found.push({ php, date: str(t.date), text, paper: typeLabel(a.doc_type), named: true, from: docRef(d, t.page), at });
         }
      }
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type)) continue;
      const paper = typeLabel(d.doc_type);
      const pay = obj(obj(d.metrics).pay);
      const regular = obj(list(obj(d.metrics).regular_deposits)[0]);
      const php = num(pay.amount) ?? num(regular.amount);
      if (php != null && php > 0)
         found.push({
            php,
            date: null,
            text: str(pay.description) ?? str(regular.description) ?? 'A repeating deposit',
            paper,
            named: false,
            from: docRef(d, pageOfDeposit(d.extracted, php)),
            at
         });
   }
   for (const s of scans) {
      const f = parseScanFacts(s.facts);
      // A history's biggest deposits: one that says payroll is named pay, like a line in an income document.
      if (s.doc_type && HISTORY_TYPES.has(s.doc_type) && s.readable !== false)
         for (const t of f.top_in)
            if (t.text && isPayLine(t.text))
               found.push({
                  php: t.php,
                  date: t.date,
                  text: t.text,
                  paper: typeLabel(s.doc_type),
                  named: true,
                  from: pathRef(s.paths),
                  at: Date.parse(s.created_at) || 0
               });
      if (!f.pay_sender) continue;
      const top = f.top_in.find((t) => t.sender === f.pay_sender);
      if (top)
         found.push({
            php: top.php,
            date: top.date,
            text: `From ${f.pay_sender}`,
            paper: typeLabel(s.doc_type),
            named: false,
            from: pathRef(s.paths),
            at: Date.parse(s.created_at) || 0
         });
   }
   // The histories sent at sign-up: the read keeps its biggest deposits.
   for (const slot of ['proof', 'gcash', 'extra']) {
      const r = obj(reads[slot]);
      const type = str(r.doc_type);
      if (r.readable !== true || !type || !HISTORY_TYPES.has(type) || (str(r.currency) ?? currency) !== currency) continue;
      for (const t of list(obj(r.history).largest_in).map(obj)) {
         const php = num(t.php);
         const text = str(t.text);
         if (php != null && php > 0 && isPayLine(text))
            found.push({
               php,
               date: str(t.date),
               text: text as string,
               paper: typeLabel(type),
               named: true,
               from: pathRef([str(r.path)]),
               at: 0
            });
      }
   }
   // A line that says payroll first, then the bigger amount, then the newer paper.
   found.sort((a, b) => Number(b.named) - Number(a.named) || b.php - a.php || b.at - a.at);
   const best = found[0];
   if (!best) return null;
   const { php, date, text, paper, named, from } = best;
   return { php, date, text, paper, named, ...(from ? { from } : {}) };
}

function historyOf(docs: PictureDoc[], statements: PictureStatement[]): HistoryWindow | null {
   const found: HistoryWindow[] = [];
   for (const d of docs) {
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type)) continue;
      const ex = obj(d.extracted);
      const days = daysBetween(str(ex.period_start), str(ex.period_end), ex.unseen);
      if (days != null) found.push({ days, paper: typeLabel(d.doc_type), from: docRef(d) });
   }
   for (const s of statements) {
      if (typeof s.days_covered !== 'number' || s.days_covered <= 0) continue;
      const from = pathRef(s.files?.map((f) => f.path));
      found.push({ days: s.days_covered, paper: '30-day money history', ...(from ? { from } : {}) });
   }
   return found.sort((a, b) => b.days - a.days)[0] ?? null;
}

/** Was a payslip asked for on one of their papers, and did they answer? */
function payslipAsk(docs: PictureDoc[]): 'asked' | 'answered' | null {
   let asked = false;
   for (const d of docs) {
      const ids = list(d.questions)
         .map(obj)
         .filter((q) => /payslip|pay slip/i.test(str(q.team) ?? str(q.en) ?? ''))
         .map((q) => str(q.id));
      if (!ids.length) continue;
      asked = true;
      if (list(d.answers).some((a) => ids.includes(str(obj(a).id)))) return 'answered';
   }
   return asked ? 'asked' : null;
}

export type PictureInput = {
   /** income_documents rows; null = could not load. Ones asked to send again are left out. */
   docs: PictureDoc[] | null;
   /** document_scans rows (evidenceApi.ts loadScans); null = could not load. */
   scans: ScanRow[] | null;
   statements?: PictureStatement[] | null;
   /** The sign-up reads (pre_screenings.intake_reads), for the pay lines in a history sent there. */
   intakeReads?: unknown;
   /** The currency when no paper names one (a payslip known only from scan facts): 'IDR' for Indonesia. Default PHP. */
   currency?: string | null;
};

/** The income picture for one person. null = nothing about income could be loaded. Pure. */
export function buildIncomePicture(input: PictureInput): IncomePicture | null {
   if (input.docs == null && input.scans == null) return null;
   const docs = (input.docs ?? []).filter((d) => d.verdict !== 'resend');
   const scans = input.scans ?? [];
   const currency = docs.map((d) => str(obj(d.extracted).currency)).find(Boolean) ?? input.currency ?? 'PHP';
   const money = (n: number) => moneyText(currency, n);

   // Pay on a paper in somebody else's name is not their pay.
   const theirs = docs.filter((d) => !d.other_name);
   const papers = theirs.map(slipFromDoc).filter((s): s is SlipRead => s !== null);
   // A scan can have one payslip's pay next to the days of every paper in the send: the paper's own read knows which
   // days are whose.
   const scanReads = scans.map(slipFromScan).filter((s): s is SlipRead => s !== null);
   const scanned = scanReads.map((s) => {
      const same = papers.find((p) => p.periodDays != null && s.net != null && p.net != null && Math.abs(p.net - s.net) <= 1);
      return same
         ? {
              ...s,
              period: same.period,
              periodStart: same.periodStart,
              periodDays: same.periodDays,
              ...(same.month ? { month: same.month } : {})
           }
         : s;
   });
   const reads = [...papers, ...scanned];
   const { payslip, unreadable } = bestPayslip(reads);
   // Its own list: the payslips listed one by one never change which one is read best.
   const allPapers = theirs.flatMap(slipsFromDoc);
   const all = datedHalves(
      payslipsOnce([...allPapers, ...[...scanReads, ...scans.flatMap(slipsFromScan)].map((s) => scanDays(s, allPapers))])
   );
   const { payslipsMonth, monthShort } = monthOf(all, currency);
   const landing = landingOf(theirs, scans, obj(input.intakeReads), currency);
   const history = historyOf(docs, input.statements ?? []);
   const agree = payslip && landing ? Math.abs(payslip.net - landing.php) <= Math.max(50, payslip.net * 0.02) || null : null;

   const missing: MissingItem[] = [];
   if (!payslip && !unreadable) {
      const ask = payslipAsk(docs);
      missing.push({
         key: 'payslip',
         text: 'A payslip',
         why:
            ask === 'asked'
               ? 'A question for it was written, no answer yet'
               : ask === 'answered'
                 ? 'Asked, they answered without one'
                 : 'No ask for one on their papers'
      });
   }
   if (unreadable) missing.push({ key: 'payslip_clear', text: 'A payslip we can read', why: 'The one they sent does not add up' });
   if (payslip?.detail === 'total' && payslip.taken > 0.01) {
      missing.push({
         key: 'deduction_lines',
         text: 'What the deductions are for',
         why: `${Math.round(payslip.taken * 100)}% of gross is taken and only the total was read${payslip.taken >= HEAVY_SHARE ? ': worth asking' : ''}`
      });
   } else {
      const gap = payslip?.bar.find((b) => b.key === 'unexplained');
      if (gap)
         missing.push({
            key: 'unexplained',
            text: `What ${money(gap.php)} of deductions is for`,
            why: 'The lines read do not reach the total taken'
         });
   }
   if (!history) missing.push({ key: 'history', text: 'A money history', why: 'No bank or e-wallet history read' });
   else if (history.days < HISTORY_ENOUGH_DAYS) {
      missing.push({
         key: 'history_long',
         text: `A full month of money history`,
         why: `Only ${history.days} day${history.days === 1 ? '' : 's'} shown (${history.paper})`
      });
   }
   if (history && !landing)
      missing.push({ key: 'landing', text: 'Their pay arriving', why: 'No payroll line or repeating deposit in the history' });
   // A deposit we picked that no paper names as pay (a transfer from a person, a repeating cash-in) is a guess, not proof.
   if (landing && !landing.named)
      missing.push({
         key: 'landing_named',
         text: 'Their pay arriving under a pay name',
         why: 'The deposit shown is not named as payroll or salary'
      });

   return {
      payslip,
      payslips: all.map((x) => x.pic),
      payslipsMonth,
      monthShort,
      payslipUnreadable: unreadable,
      landing,
      landed: slipsLanded(all, theirs, currency),
      history,
      agree,
      missing,
      currency
   };
}

// ── The numbers stored for the Users tab's Compare view (public.borrower_scorecards.income) ─────────────────────

/** Numbers only (no names, labels or employers), as of when the card was worked out. Shares are whole percents of gross. */
export type StoredIncome = {
   v: 1;
   /** The papers' currency. Money is only ranked against other PHP rows. */
   currency: string;
   /** Gross and net ON THE PAYSLIP (a half-month or a month: see period_days), not per month. */
   gross: number | null;
   net: number | null;
   /** Left for them, % of gross; null = no payslip that adds up. */
   left: number | null;
   government: number | null;
   loans: number | null;
   attendance: number | null;
   company: number | null;
   unexplained: number | null;
   /** How many loan lines the payslip names. */
   lenders: number;
   /** 'total' = only the total was read: the kinds are null (unknown, never 0) and everything taken is in `unexplained`. */
   detail: 'lines' | 'total' | null;
   /** Days the payslip covers; under 20 = a half-month payslip. null = not read. */
   period_days: number | null;
   landing: number | null;
   landing_named: boolean;
   history_days: number | null;
   /** The keys of what is missing (MissingItem.key). */
   missing: string[];
};

/** The four things about income we can know: a payslip, what its deductions are, the pay landing, a month of history. */
export const INCOME_KNOWN_MAX = 4;

/** The picture as stored numbers. Pure. */
export function incomeNumbers(pic: IncomePicture): StoredIncome {
   const p = pic.payslip;
   const share = (k: DeductionType): number | null => (p ? Math.round((p.bar.find((b) => b.key === k)?.share ?? 0) * 100) : null);
   // Only the total read: what kind each peso is, is not known. null, so nobody ranks as "no loans" on a guess.
   const kind = (k: DeductionType): number | null => (p?.detail === 'lines' ? share(k) : null);
   return {
      v: 1,
      currency: pic.currency,
      gross: p ? Math.round(p.gross) : null,
      net: p ? Math.round(p.net) : null,
      left: p ? Math.round((p.net / p.gross) * 100) : null,
      government: kind('government'),
      loans: kind('loans'),
      attendance: kind('attendance'),
      company: kind('company'),
      unexplained: share('unexplained'),
      lenders: p?.lenders.length ?? 0,
      detail: p?.detail ?? null,
      period_days: p?.periodDays ?? null,
      landing: pic.landing ? Math.round(pic.landing.php) : null,
      landing_named: pic.landing?.named ?? false,
      history_days: pic.history?.days ?? null,
      missing: pic.missing.map((m) => m.key)
   };
}

/** How many of the four income things we know for stored numbers. Pure. */
export function incomeKnown(s: StoredIncome): number {
   return (
      Number(s.gross != null) +
      Number(s.detail === 'lines' && !s.missing.includes('unexplained')) +
      Number(s.landing != null && s.landing_named) +
      Number(s.history_days != null && s.history_days >= HISTORY_ENOUGH_DAYS)
   );
}

/** Stored numbers read back from the database: anything that is not this shape is null (never throws). Pure. */
export function parseStoredIncome(raw: unknown): StoredIncome | null {
   const o = obj(raw);
   if (o.v !== 1) return null;
   const n = (v: unknown) => num(v);
   return {
      v: 1,
      currency: typeof o.currency === 'string' && o.currency ? o.currency : 'PHP',
      gross: n(o.gross),
      net: n(o.net),
      left: n(o.left),
      government: n(o.government),
      loans: n(o.loans),
      attendance: n(o.attendance),
      company: n(o.company),
      unexplained: n(o.unexplained),
      lenders: n(o.lenders) ?? 0,
      detail: o.detail === 'lines' || o.detail === 'total' ? o.detail : null,
      period_days: n(o.period_days),
      landing: n(o.landing),
      landing_named: o.landing_named === true,
      history_days: n(o.history_days),
      missing: list(o.missing).filter((m): m is string => typeof m === 'string')
   };
}

/** Under this many days a payslip is a half-month one: its gross is half a month's, and its deductions can be lopsided. */
export const HALF_MONTH_DAYS = 20;
export const isHalfMonth = (s: StoredIncome): boolean => s.period_days != null && s.period_days < HALF_MONTH_DAYS;
