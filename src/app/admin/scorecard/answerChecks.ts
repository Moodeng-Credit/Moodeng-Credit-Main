import { sortLine } from '@/app/admin/scorecard/moneyGoes';
import { type PayPaper, payPapersOf } from '@/lib/evidence/payPapers';
import { isPayLine, parseScanFacts, type ScanRow } from '@/lib/evidence/teamView';

import { sameName } from '../../../../supabase/functions/_shared/proofGaps';
import { hireDateOf, isCashIn } from '../../../../supabase/functions/_shared/scanFacts';

// Answer checks (George 2026-12-15): what the papers on file say about three answers on Emma's list (5 time in the
// job, 6 side income, 7 rent). Each answered one gets ONE mark, shown under the answer:
//   proven     a paper says it
//   seen       the money history fits it
//   not_seen   (amber) 28+ days of history are on file and it is not there; or a paper says otherwise
//   said       (grey) only what they said: no paper, and no history whose lines can settle it
// "Not seen" is never said without 28+ days of history whose lines we read ourselves, and the words stay neutral: a
// payment we cannot see is not a lie (cash, another account, someone else pays). When in doubt: grey, never amber.
// Side income uses the classification the proof-of-income card already stored with each read (income_documents.metrics:
// not_income, pay), never a second one; a read from before that was stored is grey.
//
// Only income_documents keep their lines in the scorecard's load. A history sent at sign-up alone (document_scans: facts,
// no lines) cannot be looked through here, so it gives grey.
//
// Team only, display only: nothing here blocks, holds, rejects, grades, scores or changes a limit, and no status,
// count or stored number reads it. Pure: no I/O, no clock (`now` is passed in).

export type AnswerMark = 'proven' | 'seen' | 'not_seen' | 'said';
export type AnswerCheck = { mark: AnswerMark; text: string };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const peso = (n: number) => `₱${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
/** '2026-12-02' → '2 Dec'. */
const dayText = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** '2026-08-…' → 'Aug 2026'. */
const monthText = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const ms = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const dayOf = (v: unknown): string | null => {
   const s = str(v);
   return s && ISO.test(s) && Number.isFinite(ms(s)) ? s.slice(0, 10) : null;
};

/** "Not seen" needs at least this many days of one history whose lines we read. */
export const MONTH_OF_HISTORY_DAYS = 28;
/** Only a history that reaches this close to today counts. */
export const HISTORY_RECENT_DAYS = 90;
/** Rent: money out within this share of the amount they said. */
export const RENT_SLACK = 0.1;
/** Side income: seen at this share of what they said, a month. */
export const SIDE_SEEN_SHARE = 0.6;
/** Side income under this share of what they said counts as none seen. */
export const SIDE_NONE_SHARE = 0.01;

export type CheckDoc = {
   created_at: string;
   doc_type: string | null;
   decision?: string | null;
   verdict?: string | null;
   extracted?: unknown;
   metrics?: unknown;
};

type Line = { date: string; amount: number; text: string; i: number; t: Json };
export type History = {
   paper: string;
   /** The days the lines we read cover (not the printed period when lines are missing at either end). */
   from: string;
   to: string;
   days: number;
   lines: Line[];
   metrics: Json;
   holder: string | null;
   /** When it was sent (ms). */
   at: number;
};

const HISTORY_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const PAPER: Record<string, string> = { gcash_history: 'GCash history', maya_history: 'Maya history', bank_statement: 'bank statement' };
/** A printed start or end within this many days of the nearest line is believed (quiet days at the edge). */
const EDGE_DAYS = 7;
/** A hole between two lines longer than this is counted as days we did not see (a page that was not read). */
const HOLE_DAYS = 14;

/** "Today" for the team: the Bangkok day. */
const bangkokDay = (now: number) => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * Every money history whose lines we can look at: income_documents, not declined, readable, in pesos, reaching within
 * 90 days of today. One per paper and bank (the one covering the most days), so two sends of the same month are never
 * added together. Longest first. Pure.
 */
export function historiesToCheck(docs: readonly CheckDoc[] | null | undefined, now: number): History[] {
   const today = ms(bangkokDay(now));
   const best = new Map<string, History>();
   for (const d of docs ?? []) {
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type) || d.decision === 'declined') continue;
      const e = obj(d.extracted);
      if (e.readable === false || (str(e.currency) ?? 'PHP').toUpperCase() !== 'PHP') continue;
      const lines: Line[] = list(e.transactions)
         .map((raw, i) => {
            const t = obj(raw);
            const text = str(t.description) ?? str(t.source_text) ?? '';
            return { date: dayOf(t.date) ?? '', amount: num(t.amount) ?? NaN, text, i, t };
         })
         .filter((l) => l.date && Number.isFinite(l.amount));
      if (!lines.length) continue;
      const dates = [...new Set(lines.map((l) => l.date))].sort();
      const first = dates[0];
      const last = dates[dates.length - 1];
      const start = dayOf(e.period_start);
      const end = dayOf(e.period_end);
      const from = start && start < first && ms(first) - ms(start) <= EDGE_DAYS * DAY ? start : first;
      const to = end && end > last && ms(end) - ms(last) <= EDGE_DAYS * DAY ? end : last;
      if (ms(to) < today - HISTORY_RECENT_DAYS * DAY) continue;
      const holes = dates.slice(1).reduce((s, x, i) => s + Math.max(0, Math.round((ms(x) - ms(dates[i])) / DAY) - HOLE_DAYS), 0);
      const days = Math.round((ms(to) - ms(from)) / DAY) + 1 - holes;
      const at = Date.parse(d.created_at) || 0;
      const key = `${d.doc_type}:${d.doc_type === 'bank_statement' ? (str(e.institution) ?? '').toLowerCase() : ''}`;
      const b = best.get(key);
      if (!b || days > b.days || (days === b.days && at > b.at))
         best.set(key, { paper: PAPER[d.doc_type], from, to, days, lines, metrics: obj(d.metrics), holder: str(e.holder_name), at });
   }
   return [...best.values()].sort((a, b) => b.days - a.days || b.at - a.at);
}

const longEnough = (hs: readonly History[]) => hs.filter((h) => h.days >= MONTH_OF_HISTORY_DAYS);
const papersText = (hs: readonly History[]) => [...new Set(hs.map((h) => h.paper))].join(' and ');

/** The calendar months a history covers from the 1st to the last day, as 'YYYY-MM'. Pure. */
export function fullMonths(from: string, to: string): string[] {
   const out: string[] = [];
   let y = Number(from.slice(0, 4));
   let m = Number(from.slice(5, 7));
   if (from.slice(8, 10) !== '01') m += 1;
   for (;;) {
      if (m > 12) {
         y += 1;
         m = 1;
      }
      const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      if (last > to) break;
      out.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
   }
   return out;
}

/** 'T12' → 11, the row it names (incomeDocs.ts writes T{row + 1} over extracted.transactions). */
const refIndex = (ref: unknown): number | null => {
   const m = /^T(\d+)$/.exec(String(ref ?? ''));
   return m ? Number(m[1]) - 1 : null;
};
const ownWords = (names: ReadonlyArray<string | null | undefined>) =>
   new Set(
      names
         .filter((n): n is string => !!n)
         .flatMap((n) => n.toLowerCase().split(/[^a-zñ]+/))
         .filter((w) => w.length > 1)
   );

// ── 7. Rent ────────────────────────────────────────────────────────────────────────────────────────────────
/** A line that names rent itself (moneyGoes files "rent" under bills, which would hide it). */
const RENT_WORDS = /\b(rent|rental|upa|renta|lease|landlord|landlady|boarding|bedspace|apartment)\b/i;
/** Where rent can go: a person, an account, an unnamed transfer, anything not known as a shop, bill, lender or theirs. */
const RENT_KINDS = new Set(['person', 'account', 'transfer', 'other']);

/** A rent paper older than this says what the rent was then: shown, never "proven". */
export const RENT_PAPER_DAYS = 120;

export type RentInput = {
   rent: { mode?: unknown; amount?: unknown } | null | undefined;
   /** "How do you pay it?" (borrower_evidence bills:rent_via): 'bank' | 'cash'. */
   via?: string | null;
   /** The rent receipt or agreement read (borrower_evidence bills:rent_paper), when one was sent. */
   paper?: Json | null;
   histories: readonly History[];
   ownName?: string | null;
   now: number;
};

/** The rent mark, or null when they pay no rent (or never said how much). Pure. */
export function rentCheck(input: RentInput): AnswerCheck | null {
   const mode = str(input.rent?.mode);
   const said = num(input.rent?.amount);
   if ((mode !== 'pay' && mode !== 'share') || !said || said <= 0) return null;
   const head = `Rent ${peso(said)}`;
   const paper = input.paper ?? null;
   /** A paper on file that is no proof (another name, old, no amount): said as such, unless the history shows the rent. */
   let note: string | null = null;
   if (paper && paper.readable === true) {
      const name = str(paper.kind) === 'agreement' ? 'rental agreement' : 'rent receipt';
      const printed = num(paper.amount) || null;
      const day = dayOf(paper.dated_on);
      const facts = `(${str(paper.name) ?? 'no name'}, ${day ? `${dayText(day)} ${day.slice(0, 4)}` : 'no date'})`;
      const another = sameName(str(paper.name), input.ownName) === false;
      const old = day != null && input.now - ms(day) > RENT_PAPER_DAYS * DAY;
      if (another || old || !printed)
         note = `${old ? 'An old' : 'A'} ${name}${printed ? '' : ' with no amount'} is on file${another ? ', in another name' : ''} ${facts}`;
      // A paper for less than they said says otherwise. One for more does not (two months at once, or they share it).
      else if (printed < said * (1 - RENT_SLACK))
         return { mark: 'not_seen', text: `Says rent ${peso(said)}, ${name} says ${peso(printed)} ${facts}` };
      else {
         const other = printed > said * (1 + RENT_SLACK) ? ` for ${peso(printed)}` : '';
         return { mark: 'proven', text: `${head} · Proven: a ${name}${other} is on file ${facts}` };
      }
   }
   const cash = input.via === 'cash';
   /** Payments out of about that size that could be rent, in one history. */
   const nearIn = (h: History) => {
      const own = ownWords([input.ownName, h.holder]);
      return h.lines
         .filter((l) => l.amount < 0 && Math.abs(-l.amount - said) <= said * RENT_SLACK)
         .map((l) => ({ l, sorted: sortLine(l.text, own) }))
         .filter(({ l, sorted }) => RENT_WORDS.test(l.text) || RENT_KINDS.has(sorted.kind));
   };
   const all = input.histories.map((h) => ({ h, near: nearIn(h) }));
   for (const { h, near } of all) {
      if (!near.length || h.days < MONTH_OF_HISTORY_DAYS) continue;
      const months = fullMonths(h.from, h.to);
      if (!months.every((m) => near.some(({ l }) => l.date.startsWith(m)))) continue;
      const last = [...near].sort((a, b) => b.l.date.localeCompare(a.l.date) || b.l.i - a.l.i)[0];
      const several = new Set(near.map(({ l, sorted }) => (RENT_WORDS.test(l.text) ? 'rent' : sorted.key))).size > 1;
      return {
         mark: 'seen',
         text: `${head} · Seen in history: ${several ? 'a payment of about that size' : `${peso(-last.l.amount)} out`} on ${dayText(last.l.date)}`
      };
   }
   if (note) return { mark: 'said', text: `${head} · ${note}` };
   // Cash rent leaves no line: not finding it is what they told us, not a mismatch.
   if (cash) return { mark: 'said', text: `${head} · Only what they said: paid in cash` };
   // Something of that size is there, but not every month (or in under a month of history): neither seen nor "not seen".
   const some = all.flatMap(({ near }) => near).sort((a, b) => b.l.date.localeCompare(a.l.date))[0];
   if (some) return { mark: 'said', text: `${head} · Only what they said, but a payment of about that size on ${dayText(some.l.date)}` };
   const long = longEnough(input.histories);
   if (!long.length) return { mark: 'said', text: `${head} · Only what they said` };
   return { mark: 'not_seen', text: `${head} · Not seen in ${long[0].days} days of ${papersText(long)}` };
}

// ── 6. Side income ─────────────────────────────────────────────────────────────────────────────────────────
export type SideInput = {
   side: { has?: unknown; amount?: unknown } | null | undefined;
   histories: readonly History[];
   /** Their work. Anything but "no work" means their main money is in the history and must be told apart first. */
   work: string | null;
   /** Net pay on their payslip(s): money in within 2% of one is pay. */
   payslipNets?: readonly number[];
   ownName?: string | null;
};

/** Net pay on the payslips on file, each one once (several slips on one send too). Pure. */
export function payslipNets(docs: readonly CheckDoc[] | null | undefined): number[] {
   const out = new Set<number>();
   for (const d of docs ?? []) {
      if (d.doc_type !== 'payslip' || d.decision === 'declined') continue;
      const e = obj(d.extracted);
      for (const n of [num(obj(e.payslip).net_pay), ...list(e.slips).map((x) => num(obj(x).net_pay))]) if (n && n > 0) out.add(n);
   }
   return [...out];
}

/**
 * What one history shows besides their main money, a month; null when that can't be told. Two figures, because
 * not_income.total can be LESS than its rows (of money that came from an own account, only what had been sent there is
 * taken out): `low` leaves those rows out whole, `high` takes only the total off. "Seen" needs the low one, amber the
 * high one; in between we can't tell. Pure.
 */
function extraIn(h: History, input: SideInput): { low: number; high: number } | null {
   const m = h.metrics;
   // The card's own classification. income_in null = the card itself could not trust the read.
   if (!Array.isArray(m.not_income) || num(m.income_in) == null) return null;
   const byIndex = new Map(h.lines.map((l) => [l.i, l]));
   const holders = [input.ownName, h.holder].filter((n): n is string => !!n);
   const nets = (input.payslipNets ?? []).filter((n) => n > 0);
   const payRefs = new Set(list(obj(m.pay).refs).map(refIndex));
   const money = h.lines.filter((l) => l.amount > 0);
   const isPay = (l: Line) => payRefs.has(l.i) || isPayLine(l.text) || nets.some((n) => Math.abs(l.amount - n) <= n * 0.02);
   const counted = money.filter((l) => !isPay(l) && !isCashIn(l.t, holders));
   // Pay we cannot find would be counted as extra: no figure rather than a wrong one.
   if (input.work !== 'none' && !money.some(isPay)) return null;
   const left = new Set(counted.map((l) => l.i));
   let rowsOut = 0;
   let totalOut = 0;
   for (const x of m.not_income.map(obj)) {
      const rows = list(x.refs)
         .map(refIndex)
         .filter((i): i is number => i != null && left.has(i))
         .reduce((sum, i) => sum + (byIndex.get(i)?.amount ?? 0), 0);
      rowsOut += rows;
      totalOut += Math.min(rows, num(x.total) ?? rows);
   }
   const extra = counted.reduce((sum, l) => sum + l.amount, 0);
   const months = Math.max(1, h.days / 30.4);
   return { low: Math.max(0, extra - rowsOut) / months, high: Math.max(0, extra - totalOut) / months };
}

/** The side income mark, or null when they said none (or no amount). Pure. */
export function sideCheck(input: SideInput): AnswerCheck | null {
   const side = input.side;
   const said = num(side?.amount);
   if (side?.has !== 'yes' || !said || said <= 0) return null;
   const head = `Says ${peso(said)} extra`;
   const long = longEnough(input.histories);
   if (!long.length) return { mark: 'said', text: `${head} · Only what they said` };
   const found = long.map((h) => extraIn(h, input));
   // Different papers (a wallet and a bank) are added up; money moved between their own accounts is already out.
   const low = found.reduce((sum, n) => sum + (n?.low ?? 0), 0);
   const high = found.reduce((sum, n) => sum + (n?.high ?? 0), 0);
   if (low >= said * SIDE_SEEN_SHARE) return { mark: 'seen', text: `${head} · Seen in history: about ${peso(low)} a month` };
   // A paper we could not split, or money from an own account that may or may not be extra: no guess.
   if (found.some((n) => n == null) || high >= said * SIDE_SEEN_SHARE)
      return { mark: 'said', text: `${head} · Only what they said: can’t tell which money in is extra` };
   if (high >= said * SIDE_NONE_SHARE) return { mark: 'not_seen', text: `${head}, history shows about ${peso(high)}` };
   return { mark: 'not_seen', text: `${head}, not seen in the history` };
}

// ── 5. Time in the job ─────────────────────────────────────────────────────────────────────────────────────
export type JobBand = 'lt4' | '4to12' | 'gt12';
const BAND_WORDS: Record<JobBand, string> = { lt4: 'under 4 months', '4to12': '4 to 12 months', gt12: 'over a year' };
/** The fewest months each answer means. */
const BAND_FLOOR: Record<JobBand, number> = { lt4: 0, '4to12': 4, gt12: 12 };
/** People round: a start date this many months short of the answer still fits it. */
const BAND_SLACK = 1;
/** The fewest months between the first and the last pay of one employer that say anything. */
export const SAME_EMPLOYER_MONTHS = 2;
/** Whole months from one day to another. Pure. */
const monthsBetween = (from: string, to: string) =>
   (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
   (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) -
   (Number(to.slice(8, 10)) < Number(from.slice(8, 10)) ? 1 : 0);
const employerKey = (s: string | null) =>
   (s ?? '')
      .toLowerCase()
      .replace(/\b(inc|corp|corporation|co|company|ltd|opc|incorporated)\b/g, '')
      .replace(/[^a-z0-9]/g, '');

export type JobInput = {
   band: JobBand | null;
   work: string | null;
   /** When they answered (an ISO time): the start date is held against the answer on THAT day. Null = today. */
   answeredAt?: string | null;
   docs: readonly CheckDoc[] | null | undefined;
   scans?: readonly ScanRow[] | null;
   /** borrower_evidence job_start:paper: a start date printed on a sign-up paper ({date, doc_type, …}). */
   paperRow?: Json | null;
   now: number;
};

const START_PAPER: Partial<Record<PayPaper['kind'], string>> = { coe: 'COE', contract: 'contract' };

/**
 * A start date printed on a certificate of employment or a contract, the newest send first. The income reader has no
 * type of its own for those: a Documents send is one when the paper reader saved it as such (metrics.pay_papers, the
 * name matching) and the send is nothing else (doc_type other). Its own "effective on" is the day a SALARY starts,
 * never read as the job's start. A sign-up paper: the date the server kept, unless it came off a typed paper (a payslip's
 * "date hired", an SSS record). Pure.
 */
function printedStart(input: JobInput): { date: string; paper: string } | null {
   const found: Array<{ date: string; paper: string; at: number }> = [];
   for (const d of input.docs ?? []) {
      if (d.decision === 'declined' || d.doc_type !== 'other') continue;
      const paper = payPapersOf(d.metrics).find((p) => p.name_matches && START_PAPER[p.kind]);
      const date = paper ? hireDateOf(d.extracted as Parameters<typeof hireDateOf>[0]) : null;
      if (paper && date) found.push({ date, paper: START_PAPER[paper.kind] as string, at: Date.parse(d.created_at) || 0 });
   }
   const newest = found.sort((a, b) => b.at - a.at)[0];
   if (newest) return newest;
   const row = input.paperRow ?? null;
   const date = row && str(row.doc_type) === 'other' ? dayOf(row.date) : null;
   return date ? { date, paper: 'their paper' } : null;
}

/** The time-in-the-job mark, or null when they gave no band or do not work for pay. Pure. */
export function jobCheck(input: JobInput): AnswerCheck | null {
   if (!input.band || (input.work != null && input.work !== 'job' && input.work !== 'sell')) return null;
   const today = bangkokDay(input.now);
   const says = `Says ${BAND_WORDS[input.band]}`;
   const start = printedStart(input);
   if (start && start.date <= today) {
      const at = input.answeredAt ? Date.parse(input.answeredAt) : NaN;
      const answered = Number.isFinite(at) ? bangkokDay(at) : today;
      const since = `${start.paper} says since ${monthText(start.date)}`;
      return monthsBetween(start.date, answered) >= BAND_FLOOR[input.band] - BAND_SLACK
         ? { mark: 'proven', text: `Proven: ${since}` }
         : { mark: 'not_seen', text: `${says}, ${since}` };
   }
   // Pay from the same employer over several months: a floor only, never against a longer answer.
   const byEmployer = new Map<string, { first: string; last: string }>();
   const addSlip = (employer: string | null, end: string | null) => {
      const key = employerKey(employer);
      if (!key || !end || end > today) return;
      const g = byEmployer.get(key) ?? { first: end, last: end };
      byEmployer.set(key, { first: end < g.first ? end : g.first, last: end > g.last ? end : g.last });
   };
   for (const d of input.docs ?? []) {
      if (d.doc_type !== 'payslip' || d.decision === 'declined') continue;
      const e = obj(d.extracted);
      const one = str(obj(e.payslip).employer);
      const slips = list(e.slips).map(obj);
      if (slips.length) for (const s of slips) addSlip(str(s.employer) ?? one, dayOf(s.period_end));
      else addSlip(one, dayOf(e.period_end));
   }
   for (const s of input.scans ?? []) {
      const p = s.doc_type === 'payslip' ? parseScanFacts(s.facts).payslip : null;
      if (p) addSlip(p.employer, dayOf(p.period_end));
   }
   const longest = [...byEmployer.values()].map((g) => ({ first: g.first, n: wholeMonths(g.first, g.last) })).sort((a, b) => b.n - a.n)[0];
   if (longest && longest.n >= SAME_EMPLOYER_MONTHS)
      return { mark: 'seen', text: `Pay from the same employer since ${monthText(longest.first)} (at least ${longest.n} months)` };
   return { mark: 'said', text: `${says} · Only what they said` };
}

/** Whole months from the first pay to the last, a short month counted whole (15 Aug to 15 Dec = 4, 31 Oct to 30 Nov = 1). */
const wholeMonths = (first: string, last: string) => Math.floor(((ms(last) - ms(first)) / DAY + 2) / 30.4);
