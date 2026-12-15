import { sortLine } from '@/app/admin/scorecard/moneyGoes';
import { isPayLine, parseScanFacts, type ScanRow } from '@/lib/evidence/teamView';

import { hireDateOf, isCashIn } from '../../../../supabase/functions/_shared/scanFacts';

// Answer checks (GAPS2 part A, George 2026-12-15): what our papers say about three answers on Emma's list (q5 time in
// the job, q6 side income, q7 rent). Each answered one gets ONE mark, shown under the answer:
//   proven     a paper says it
//   seen       the money history fits it
//   not_seen   (amber) a full month of history is on file and it is not there; or a paper says otherwise
//   said       (grey) only what they said: no paper, and no month of history whose lines we can look at
// "Not seen" is never said without 28+ days of history whose lines we read ourselves, and the words stay neutral: a
// payment we cannot see is not a lie (cash, another account, someone else pays). Side income uses the classification
// the proof-of-income card already stored with each read (income_documents.metrics: not_income, pay), never a second
// one; a read from before that was stored is "said", never amber.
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
type History = { paper: string; from: string; to: string; days: number; lines: Line[]; metrics: Json; holder: string | null };

const HISTORY_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const PAPER: Record<string, string> = { gcash_history: 'GCash history', maya_history: 'Maya history', bank_statement: 'bank statement' };

/**
 * The one money history whose lines we look at: income_documents (the only reads that keep their lines in the card's
 * load), not declined, readable, reaching within 90 days of now, the most days. Null when there is none. Pure.
 */
export function historyToCheck(docs: readonly CheckDoc[] | null | undefined, now: number): History | null {
   let best: (History & { at: number }) | null = null;
   for (const d of docs ?? []) {
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type) || d.decision === 'declined') continue;
      const e = obj(d.extracted);
      if (e.readable === false) continue;
      const lines: Line[] = list(e.transactions)
         .map((raw, i) => {
            const t = obj(raw);
            return { date: dayOf(t.date) ?? '', amount: num(t.amount) ?? NaN, text: str(t.description) ?? str(t.source_text) ?? '', i, t };
         })
         .filter((l) => l.date && Number.isFinite(l.amount));
      if (!lines.length) continue;
      const dates = lines.map((l) => l.date).sort();
      const from = dayOf(e.period_start) ?? dates[0];
      const to = dayOf(e.period_end) ?? dates[dates.length - 1];
      if (to < from || ms(to) < now - HISTORY_RECENT_DAYS * DAY) continue;
      const days = Math.round((ms(to) - ms(from)) / DAY) + 1;
      const at = Date.parse(d.created_at) || 0;
      if (!best || days > best.days || (days === best.days && at > best.at))
         best = { paper: PAPER[d.doc_type], from, to, days, lines, metrics: obj(d.metrics), holder: str(e.holder_name), at };
   }
   if (!best) return null;
   const { at: _at, ...h } = best;
   return h;
}

const enough = (h: History | null): h is History => !!h && h.days >= MONTH_OF_HISTORY_DAYS;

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

// ── 7. Rent ────────────────────────────────────────────────────────────────────────────────────────────────
/** A line that names rent itself (moneyGoes files "rent" under bills, which would hide it). */
const RENT_WORDS = /\b(rent|rental|upa|renta|lease|landlord|landlady|boarding|bedspace|apartment)\b/i;
/** Where rent can go: a person, an account, an unnamed transfer, anything not known as a shop, bill, lender or theirs. */
const RENT_KINDS = new Set(['person', 'account', 'transfer', 'other']);

export type RentInput = {
   rent: { mode?: unknown; amount?: unknown } | null | undefined;
   /** "How do you pay it?" (bills:rent_via): 'bank' | 'cash'. */
   via?: string | null;
   /** The rent receipt or agreement read (bills:rent_paper), when one was sent. */
   paper?: Json | null;
   history: History | null;
   ownName?: string | null;
};

/** The rent mark, or null when they pay no rent (or never said how much). Pure. */
export function rentCheck(input: RentInput): AnswerCheck | null {
   const mode = str(input.rent?.mode);
   const said = num(input.rent?.amount);
   if ((mode !== 'pay' && mode !== 'share') || !said || said <= 0) return null;
   const head = `Rent ${peso(said)}`;
   const paper = input.paper ?? null;
   if (paper && paper.readable === true) {
      const kind = str(paper.kind) === 'agreement' ? 'rental agreement' : 'rent receipt';
      return { mark: 'proven', text: `${head} · Proven: a ${kind} is on file` };
   }
   const h = input.history;
   const cash = input.via === 'cash';
   if (!enough(h)) return { mark: 'said', text: `${head} · ${cash ? 'Says they pay it in cash' : 'Only what they said'}: no month of history to check` };
   const own = new Set(
      [input.ownName, h.holder]
         .filter((n): n is string => !!n)
         .flatMap((n) => n.toLowerCase().split(/[^a-zñ]+/))
         .filter((w) => w.length > 1)
   );
   const near = h.lines
      .filter((l) => l.amount < 0 && Math.abs(-l.amount - said) <= said * RENT_SLACK)
      .map((l) => ({ l, sorted: sortLine(l.text, own) }))
      .filter(({ l, sorted }) => RENT_WORDS.test(l.text) || RENT_KINDS.has(sorted.kind));
   const months = fullMonths(h.from, h.to);
   const fits = months.length ? months.every((m) => near.some(({ l }) => l.date.startsWith(m))) : near.length > 0;
   if (fits && near.length) {
      const last = [...near].sort((a, b) => b.l.date.localeCompare(a.l.date) || b.l.i - a.l.i)[0];
      const several = new Set(near.map(({ l, sorted }) => (RENT_WORDS.test(l.text) ? 'rent' : sorted.key))).size > 1;
      return {
         mark: 'seen',
         text: `${head} · Seen in history: ${several ? 'a payment of about that size' : `${peso(-last.l.amount)} out`} on ${dayText(last.l.date)}`
      };
   }
   // Cash rent leaves no line: not finding it is what they told us, not a mismatch.
   if (cash) return { mark: 'said', text: `${head} · Says they pay it in cash` };
   return { mark: 'not_seen', text: `${head} · Not seen in ${h.days} days of ${h.paper}` };
}

// ── 6. Side income ─────────────────────────────────────────────────────────────────────────────────────────
export type SideInput = {
   side: { has?: unknown; amount?: unknown } | null | undefined;
   history: History | null;
   /** Their work: a job or selling means pay is in the history and must be told apart first. */
   work: string | null;
   /** Net pay on their payslip(s): money in within 2% of one is pay. */
   payslipNets?: readonly number[];
   ownName?: string | null;
};

const refIndex = (ref: unknown): number | null => {
   const m = /^T(\d+)$/.exec(String(ref ?? ''));
   return m ? Number(m[1]) - 1 : null;
};

/** The side income mark, or null when they said none (or no amount). Pure. */
export function sideCheck(input: SideInput): AnswerCheck | null {
   const side = input.side;
   const said = num(side?.amount);
   if (side?.has !== 'yes' || !said || said <= 0) return null;
   const head = `Says ${peso(said)} extra`;
   const h = input.history;
   if (!enough(h)) return { mark: 'said', text: `${head} · only what they said: no month of history to check` };
   const m = h.metrics;
   // The card's own classification: rows that are not income (own accounts, loans, refunds, in and out again, back
   // and forth) and the rows of the pay it found. A read from before it was stored cannot be checked.
   if (!Array.isArray(m.not_income) || num(m.income_in) == null) return { mark: 'said', text: `${head} · only what they said: this history was read before this check` };
   const skip = new Set<number>();
   for (const x of m.not_income) for (const r of list(obj(x).refs)) {
      const i = refIndex(r);
      if (i != null) skip.add(i);
   }
   const pay = obj(m.pay);
   for (const r of list(pay.refs)) {
      const i = refIndex(r);
      if (i != null) skip.add(i);
   }
   const nets = (input.payslipNets ?? []).filter((n) => n > 0);
   const isPay = (l: Line) => isPayLine(l.text) || nets.some((n) => Math.abs(l.amount - n) <= n * 0.02);
   const holders = [input.ownName, h.holder].filter((n): n is string => !!n);
   const money = h.lines.filter((l) => l.amount > 0 && !skip.has(l.i));
   const payKnown = list(pay.refs).length > 0 || money.some(isPay);
   // Pay we cannot find would be counted as extra: say nothing rather than something wrong.
   if ((input.work === 'job' || input.work === 'sell') && !payKnown)
      return { mark: 'said', text: `${head} · only what they said: their pay can't be told apart in this history` };
   const extra = money.filter((l) => !isPay(l) && !isCashIn(l.t, holders)).reduce((s, l) => s + l.amount, 0);
   const monthly = extra / Math.max(1, h.days / 30.4);
   if (monthly >= said * SIDE_SEEN_SHARE) return { mark: 'seen', text: `${head} · Seen in history: about ${peso(monthly)} a month` };
   if (monthly >= said * SIDE_NONE_SHARE) return { mark: 'not_seen', text: `${head}, history shows about ${peso(monthly)}` };
   return { mark: 'not_seen', text: `${head}, not seen in the history` };
}

// ── 5. Time in the job ─────────────────────────────────────────────────────────────────────────────────────
export type JobBand = 'lt4' | '4to12' | 'gt12';
const BAND_WORDS: Record<JobBand, string> = { lt4: 'under 4 months', '4to12': '4 to 12 months', gt12: 'over a year' };
/** Whole months from one day to another. Pure. */
const monthsBetween = (from: string, to: string) =>
   (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) - (Number(to.slice(8, 10)) < Number(from.slice(8, 10)) ? 1 : 0);
const bandOf = (months: number): JobBand => (months < 4 ? 'lt4' : months <= 12 ? '4to12' : 'gt12');
const employerKey = (s: string | null) =>
   (s ?? '')
      .toLowerCase()
      .replace(/\b(inc|corp|corporation|co|company|ltd|opc|incorporated)\b/g, '')
      .replace(/[^a-z0-9]/g, '');

export type JobInput = {
   band: JobBand | null;
   work: string | null;
   docs: readonly CheckDoc[] | null | undefined;
   scans?: readonly ScanRow[] | null;
   /** borrower_evidence job_start:paper: a start date printed on a sign-up paper ({date, doc_type, …}). */
   paperRow?: Json | null;
   now: number;
};

/** A start date printed on a certificate or contract (never a payslip's "date hired"): the newest. Pure. */
function certificateStart(input: JobInput): string | null {
   const found: Array<{ date: string; at: number }> = [];
   const row = input.paperRow ?? null;
   if (row && str(row.doc_type) !== 'payslip') {
      const d = dayOf(row.date);
      if (d) found.push({ date: d, at: Number.MAX_SAFE_INTEGER });
   }
   for (const d of input.docs ?? []) {
      if (d.decision === 'declined' || !d.doc_type || ['payslip', ...HISTORY_TYPES].includes(d.doc_type)) continue;
      const date = hireDateOf(d.extracted as Parameters<typeof hireDateOf>[0]);
      if (date) found.push({ date, at: Date.parse(d.created_at) || 0 });
   }
   return found.sort((a, b) => b.at - a.at)[0]?.date ?? null;
}

/** The time-in-the-job mark, or null when they gave no band or do not work for pay. Pure. */
export function jobCheck(input: JobInput): AnswerCheck | null {
   if (!input.band || (input.work !== 'job' && input.work !== 'sell')) return null;
   const today = new Date(input.now).toISOString().slice(0, 10);
   const says = `Says ${BAND_WORDS[input.band]}`;
   const start = certificateStart(input);
   if (start && start <= today) {
      const fits = bandOf(monthsBetween(start, today)) === input.band;
      return fits
         ? { mark: 'proven', text: `Proven: their certificate says since ${monthText(start)}` }
         : { mark: 'not_seen', text: `${says}, certificate says since ${monthText(start)}` };
   }
   // Pay from the same employer over several months: a floor only, never against a longer answer.
   const byEmployer = new Map<string, { name: string; first: string }>();
   const addSlip = (employer: string | null, end: string | null) => {
      const key = employerKey(employer);
      if (!key || !end || end > today) return;
      const g = byEmployer.get(key);
      if (!g || end < g.first) byEmployer.set(key, { name: employer as string, first: end });
   };
   for (const d of input.docs ?? []) {
      if (d.doc_type !== 'payslip' || d.decision === 'declined') continue;
      const e = obj(d.extracted);
      const slips = list(e.slips).map(obj);
      for (const s of slips.length ? slips : [{ employer: obj(e.payslip).employer, period_end: e.period_end }])
         addSlip(str(s.employer) ?? str(obj(e.payslip).employer), dayOf(s.period_end));
   }
   for (const s of input.scans ?? []) {
      const p = parseScanFacts(s.facts).payslip;
      if (p) addSlip(p.employer, dayOf(p.period_end));
   }
   const oldest = [...byEmployer.values()].sort((a, b) => a.first.localeCompare(b.first))[0] ?? null;
   if (oldest) {
      const n = (Number(today.slice(0, 4)) - Number(oldest.first.slice(0, 4))) * 12 + (Number(today.slice(5, 7)) - Number(oldest.first.slice(5, 7)));
      if (n >= 2) return { mark: 'seen', text: `Pay from the same employer since ${monthText(oldest.first)} (at least ${n} months)` };
   }
   return { mark: 'said', text: `${says}: only what they said` };
}
