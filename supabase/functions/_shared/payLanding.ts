import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { otherAccounts, ownHistory } from './docAccounts.ts';
import { currencyOf, moneyText } from './foreignPay.ts';
import { savePayRouteCheck } from './payRoute.ts';
import { type Extracted, salaryFlags, slipsOf } from './incomeDocs.ts';
import { dateDoubt, doubtLine } from './historyDates.ts';
import { HISTORY_MAX_LINES, mergeTransactions } from './intakeHistory.ts';
import type { Slip } from './payslipMonth.ts';

// Does the pay land? (Emma's list, 2026-12-15, migration 20261215220000_papers_rule.) EVERY payslip we hold against
// EVERY money history we hold, with the one matcher we already have (incomeDocs.salaryFlags → salaryCheck: the payslip's net pay
// within 2% from 3 days before the period ends to 10 days after). One row per person in public.pay_landings:
//   landed       the pay is in a history (date + where)
//   not_landed   a history covers the payday and the pay is not there. Cash pay is normal here: the papers rule only
//                asks "where your pay arrives". Never "fake", never a minus by itself.
//   no_history / no_payslip
//   unclear      histories, but none covers a payday (or the currencies differ)
// Sources: income_documents.extracted (the Documents page, Messenger, the raise cards) and document_scans.extracted
// (sign-up cards, the statement step, the pre-screening grade, proof links; saved while document_scans is on), plus the
// payslips added up at pre-screening (pre_screenings.payslip_month.slips). The statement step saves one scan row per
// file, with no statement id: rows of the same source and institution whose dates touch are one history (merged with
// mergeTransactions, as the statement step does); a gap between them is never bridged, so a gap never reads as
// "covered". A file with several payslips is split into one per payslip (slipsOf), as salaryCheck expects.
// Writes ONLY public.pay_landings. Never approves, re-grades or messages anyone.
// 2026-12-15 (papers rule gap 3c): the payday is the printed pay date when the payslip has one (else the period end);
// "not landed" only when a history of the account the payslip names (any, when it names none) covers payday through
// payday + 7; a payslip paid to bank A with only bank B histories around payday is "unclear". "Landed" is never
// harder: the 2% match on the period end still counts, the pay date only adds a second chance. A landed pay never
// shows a period end after the landing as its "payday".
// 2026-12-16 (Opus check): the printed pay date is believed only from the period's first day to PAY_DATE_LATE_DAYS after its
// last (believedPayDate, for the reader's own pay_date and for a date in its fields); a misread year fell outside the
// 3 to 60 days pay_lands_from asks for, so that borrower was never asked. A pay date BEFORE the period end never moves the
// payday earlier: "not landed" needs the period end to say so too. "Paid to" is a bank only when the text is a bank's name
// (paidBankOf), not a person or employer whose name contains one.

// 2026-12-15 (papers review): banks by name through one alias table (bankOf). "Another bank" only when BOTH sides are a
// bank we know and they differ: an unknown name, "None" or "Cash" is never another bank (then the history counts as
// theirs). The days a history must cover: coversPayday, the same rule as app_private.pay_history_covers (20261215250000).

/** Each bank or wallet and the names it goes by (lower case, letters and digits only). */
export const BANK_ALIASES: Record<string, readonly string[]> = {
   BPI: ['bpi', 'bankofthephilippineislands', 'bankofthephilislands', 'bpifamily', 'bpidirect'],
   BDO: ['bdo', 'bancodeoro', 'bdounibank', 'bdonetworkbank'],
   Metrobank: ['metrobank', 'metropolitanbank', 'metropolitanbankandtrust', 'mbtc'],
   PNB: ['pnb', 'philippinenationalbank'],
   RCBC: ['rcbc', 'rizalcommercialbanking', 'rizalcommercial', 'diskartech'],
   Landbank: ['landbank', 'lbp', 'landbankofthephilippines'],
   UnionBank: ['unionbank', 'unionbankofthephilippines', 'ubp'],
   'Security Bank': ['securitybank', 'secbank'],
   EastWest: ['eastwest', 'eastwestbank', 'ewb', 'komo'],
   Chinabank: ['chinabank', 'chinabankingcorporation', 'chinabankingcorp', 'cbc'],
   GCash: ['gcash', 'gxi', 'gxchange', 'globefintech', 'gsave'],
   Maya: ['maya', 'paymaya', 'mayabank', 'mayawallet', 'mayasavings']
};
const NO_BANK = new Set(['none', 'na', 'nil', 'null', 'unknown', 'cash', 'notprinted', 'notstated', 'wala']);
const plainName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The bank a name means, or null when unknown, empty, "None", "N/A" or "Cash". Pure. */
export const bankOf = (name: string | null | undefined): string | null => {
   const raw = String(name ?? '').toLowerCase();
   const n = plainName(raw);
   if (n.length < 2 || NO_BANK.has(n)) return null;
   // A short name only as a word of its own ("BPI Savings", "BDO Unibank"); a long one anywhere ("Banco de Oro Inc").
   const words = new Set(raw.split(/[^a-z0-9]+/).filter(Boolean));
   for (const [bank, names] of Object.entries(BANK_ALIASES))
      if (names.some((a) => n === a || words.has(a) || (a.length >= 6 && n.includes(a)))) return bank;
   return null;
};
/** Words that go with a bank's name and name nobody else. */
const BANK_FILLER = new Set(
   `bank banks banking unibank universal commercial savings saving current payroll account accounts acct atm card sa ca no number
   corp corporation inc incorporated co company trust and the of philippines philippine phils phil ph islands network digital
   mobile wallet ewallet e app mynt xchange fintech globe smart by via to thru through transfer deposit credit credited direct online`.split(
      /\s+/
   )
);
/**
 * The bank a payslip's "paid to" names: only when the whole text is one bank or wallet we know, give or take the words that
 * go with it ("BDO Unibank, Inc.", "GCash (Mynt)", "BPI Makati Branch"). "Maya Santos", "Maya's Kitchen" and "CBC Manpower
 * Services" are a person and employers; "BDO / GCash" names two: null, as for a bank we do not know. Pure.
 */
export const paidBankOf = (name: string | null | undefined): string | null => {
   const words = String(name ?? '')
      .toLowerCase()
      .replace(/\b[a-z]+\s+branch\b/g, ' ')
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !/\d/.test(w) && !/^x+$/.test(w));
   const found = new Set<string>();
   for (let i = 0; i < words.length; ) {
      let took = 0;
      for (let n = Math.min(6, words.length - i); n > 0 && !took; n--) {
         const run = words.slice(i, i + n).join('');
         const bank = Object.entries(BANK_ALIASES).find(([, names]) => names.includes(run))?.[0];
         if (bank) {
            found.add(bank);
            took = n;
         }
      }
      if (!took && !BANK_FILLER.has(words[i])) return null;
      i += took || 1;
   }
   return found.size === 1 ? [...found][0] : null;
};
/** Paid into another bank: the payslip names one bank we know, the history is of one we know, and they differ. Pure. */
export const isOtherBank = (paidTo: string | null | undefined, institution: string | null | undefined): boolean => {
   const [a, b] = [paidBankOf(paidTo), bankOf(institution)];
   return !!a && !!b && a !== b;
};

/** How many days after payday a history must reach (salaryCheck's own window). */
export const PAY_COVER_DAYS = 7;
/** A history's last day is its last transaction; many people have none on the day they take the screenshots. */
export const QUIET_DAYS = 3;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const manilaDay = (at: string | number) => new Date(new Date(at).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
/**
 * Does this history cover the payday? It starts by payday and reaches payday + 7, or, when it was sent at least 3 days
 * after payday, its last transaction is at most QUIET_DAYS before payday + 7 or before the day it was SENT, whichever
 * came first. The day it was sent, never today: a history that was enough today is enough tomorrow. Twin of
 * app_private.pay_history_covers; both are tested on payCoverCases.json. Pure.
 */
export const coversPayday = (range: { start: string | null; end: string | null }, payday: string, sent: string): boolean => {
   if (!range.start || !range.end || range.start > payday) return false;
   const full = addDays(payday, PAY_COVER_DAYS);
   if (range.end >= full) return true;
   const from = addDays(sent < full ? sent : full, -QUIET_DAYS);
   return sent >= addDays(payday, QUIET_DAYS) && range.end >= (from > payday ? from : payday);
};

export type LandingStatus = 'landed' | 'not_landed' | 'no_history' | 'no_payslip' | 'unclear';
export type Landing = {
   status: LandingStatus;
   payslip_net: number | null;
   /** What payslip_net is in ("JPY"). A row saved before 2026-12-23 has none: pesos, or not known. */
   currency: string;
   payday: string | null;
   landed_on: string | null;
   landed_in: string | null;
   payslips: number;
   histories: number;
   detail: string;
};
type SalaryDoc = Pick<Extracted, 'doc_type' | 'institution' | 'currency' | 'period_start' | 'period_end' | 'payslip' | 'transactions'> & {
   /** A payslip's printed pay / payout date (its own fields), when the reader copied one. */
   pay_date?: string | null;
   /** A printed pay date too late to be trusted as the payday: the pay found there counts, its absence says nothing. */
   late_pay_date?: string | null;
   /** The bank or wallet a payslip says it pays into, when the reader copied one. */
   paid_to?: string | null;
   /** A history: the day (Manila) its newest page was sent, and the exact time. */
   sent?: string | null;
   sent_at?: string | null;
   /** The one history in a payslip's own send: the pay found in it counts; that it isn't there says nothing. */
   beside_payslip?: boolean;
   /** The send it came in: the same file read twice, or two accounts in one send, is still one send. */
   send?: string | null;
};
/** One history as historiesOf gives it (pages merged). */
export type HistoryDoc = SalaryDoc;
/** One stored read: where it came from (rows of one source + pre-screening + slot can be pages of one history). */
export type StoredRead = { source: string; group: string; extracted: Partial<Extracted> | null; created_at?: string | null; send?: string | null };

const HISTORY_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const ISO = /^\d{4}-\d{2}-\d{2}/;
const DAY = 86_400_000;
/** YYYY-MM-DD when it is a real day ("2026-99-99" and "2026-02-30" are not), else null. */
const realDay = (d: string): string | null => {
   const at = new Date(`${d}T00:00:00Z`);
   return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === d ? d : null;
};
/** A stored date's day. "2026-11-31" (a period end read one day too far) is that month's last day; other unreal days are null. */
const dayOf = (d: string | null | undefined): string | null => {
   if (typeof d !== 'string' || !ISO.test(d)) return null;
   const day = d.slice(0, 10);
   if (realDay(day) || !/-(29|30|31)$/.test(day) || !realDay(`${day.slice(0, 7)}-01`)) return realDay(day);
   return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);
};
const ms = (d: string) => Date.parse(d);
const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A printed date as YYYY-MM-DD: 2026-11-30, 11/30/2026, Nov 30, 2026, 30 Nov 2026. Null when not sure. Pure. */
export const printedDay = (v: string | null | undefined): string | null => {
   const t = String(v ?? '').trim();
   if (ISO.test(t)) return realDay(t.slice(0, 10));
   const iso = (y: number, m: number, d: number) =>
      y > 2000 ? realDay(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`) : null;
   let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
   if (m) return iso(Number(m[3]), Number(m[1]), Number(m[2]));
   m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/.exec(t);
   if (m) return iso(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2]));
   m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.?,? (\d{4})$/.exec(t);
   if (m) return iso(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]));
   return null;
};
const PAY_DATE_FIELD = /\b(pay ?date|pay ?day|payout date|date paid|date credited|credit(ed)? date|payment date|release date)\b/i;
const PAID_TO_FIELD = /\b(bank|paid to|paid via|credit(ed)? to|deposit(ed)? to|payroll account|payout account)\b/i;
const fieldText = (f: { key?: unknown; label?: unknown }) => `${String(f.key ?? '').replace(/_/g, ' ')} ${String(f.label ?? '')}`;
type PrintedRead = (Pick<Extracted, 'fields'> & { payslip?: Extracted['payslip'] }) | null;
/** The read's fields, odd stored ones (null, a string) left out. */
const fieldsOf = (e: PrintedRead) => (Array.isArray(e?.fields) ? e.fields : []).filter((f) => f && typeof f === 'object');
/** Every pay date printed on the payslip: the reader's own pay_date (2026-12-15 on) first, then its fields (older reads). Pure. */
const payDatesOf = (e: PrintedRead): string[] =>
   [e?.payslip?.pay_date, ...fieldsOf(e).map((f) => (PAY_DATE_FIELD.test(fieldText(f)) ? f.value : null))]
      .map((v) => printedDay(typeof v === 'string' ? v : null))
      .filter((d): d is string => !!d);
/** The payslip's first printed pay date, as read. Pure. */
export const payDateOf = (e: PrintedRead): string | null => payDatesOf(e)[0] ?? null;

/** A pay date this many days after the period end is still that period's pay; a later one is a misread or another date. */
export const PAY_DATE_LATE_DAYS = 45;
/** A pay date more than a week ahead of the day the payslip was sent is believed only this close to the period end. */
export const PAY_DATE_AHEAD_DAYS = 15;
/** A payslip is often sent a few days before its payday. */
const PAY_DATE_SOON_DAYS = 7;
/** Two months after the period end: some are paid that late. Only looked at to find the pay, never to say it is missing. */
const PAY_DATE_VERY_LATE_DAYS = 62;
/** With no usable first day, the period is taken as at most this long. */
const PERIOD_DAYS = 31;
/**
 * A printed pay date we believe for this pay period: from its first day to 45 days after its last. Without a usable first
 * day (none, or not before the last) from a month before the period end. A date more than a week after the payslip was sent
 * (`sent`, a Manila day) only up to 15 days after the last day: "5 Jan 2027" on a 16-30 Nov payslip sent in December is a misread,
 * on a 16-31 Dec one it is the payday. Anything else (last year, next year, an issue date): null, and the period end is the
 * payday, as for a payslip that prints none. A year is never repaired. Pure.
 */
export const believedPayDate = (
   date: string | null,
   start: string | null,
   end: string | null,
   sent: string | null = null
): string | null => {
   if (!date || !end || date > addDays(end, PAY_DATE_LATE_DAYS)) return null;
   if (date < (start && start < end ? start : addDays(end, -PERIOD_DAYS))) return null;
   return sent && date > addDays(sent, PAY_DATE_SOON_DAYS) && date > addDays(end, PAY_DATE_AHEAD_DAYS) ? null : date;
};

/** The bank or wallet the payslip pays into: the reader's own paid_to, else its fields (a name, never a number). Pure. */
export const paidToOf = (e: PrintedRead): string | null => {
   const own = typeof e?.payslip?.paid_to === 'string' ? e.payslip.paid_to.trim() : '';
   if (/[a-z]{2}/i.test(own) && !NO_BANK.has(plainName(own))) return own.slice(0, 60);
   for (const f of fieldsOf(e)) {
      // "Payroll account name: Maya Santos" is a person, not the Maya wallet.
      if (!PAID_TO_FIELD.test(fieldText(f)) || /\b(account name|holder)\b/i.test(fieldText(f))) continue;
      // "BDO Savings Account ****1234" → "BDO": the name only, so bankOf can match "BDO Unibank".
      const v = String(f.value ?? '')
         .replace(/[^A-Za-z ]+/g, ' ')
         .replace(/\b(savings|current|payroll|account|acct|no|number|sa|ca|atm|card|via|to)\b/gi, ' ')
         .replace(/\s+/g, ' ')
         .trim();
      // "None", "N/A", "Cash": no account named
      if (/[a-z]{2}/i.test(v) && !NO_BANK.has(plainName(v))) return v.slice(0, 60);
   }
   return null;
};

/** A read that is usable at all. */
const readable = (e: Partial<Extracted> | null): e is Extracted => !!e && e.readable !== false && typeof e.doc_type === 'string';

/** The Manila day a read was sent, or null. */
const sentOf = (r: StoredRead): string | null => (r.created_at && ISO.test(r.created_at) ? manilaDay(r.created_at) : null);

/** Every payslip, one per pay period, newest first; the same period and pay counted once. Pure. */
export const payslipsOf = (reads: StoredRead[], extraSlips: Slip[] = []): SalaryDoc[] => {
   const out: SalaryDoc[] = [];
   const seen = new Set<string>();
   const add = (
      s: Slip,
      base: Pick<Extracted, 'institution' | 'currency' | 'payslip'> | null,
      whole: Extracted['payslip'] | null = null,
      printed: { pay_dates: string[]; paid_to: string | null; sent: string | null } | null = null
   ) => {
      const end = dayOf(s.period_end);
      if (!end || !(Number(s.net_pay) > 0)) return;
      const key = `${end}|${Math.round(Number(s.net_pay))}`;
      if (seen.has(key)) return;
      seen.add(key);
      const start = dayOf(s.period_start);
      const payDate = printed?.pay_dates.map((d) => believedPayDate(d, start, end, printed.sent)).find(Boolean);
      const late = payDate
         ? null
         : printed?.pay_dates.find(
              (d) =>
                 d > addDays(end, PAY_DATE_LATE_DAYS) &&
                 d <= addDays(end, PAY_DATE_VERY_LATE_DAYS) &&
                 (!printed.sent || d <= addDays(printed.sent, PAY_DATE_SOON_DAYS))
           );
      out.push({
         doc_type: 'payslip',
         institution: base?.institution ?? null,
         currency: base?.currency ?? 'PHP',
         period_start: start,
         period_end: end,
         payslip: {
            employer: s.employer ?? base?.payslip?.employer ?? null,
            gross_pay: s.gross_pay ?? null,
            total_deductions: null,
            net_pay: Number(s.net_pay),
            // One payslip in the file: its own numbers, so salaryFlags can see a net that doesn't fit it (a misread).
            ...(whole && Number(whole.net_pay) === Number(s.net_pay) ? whole : {})
         },
         transactions: [],
         // A file's printed pay date and bank belong to its one payslip (several payslips: not known which).
         ...(payDate ? { pay_date: payDate } : {}),
         ...(late ? { late_pay_date: late } : {}),
         ...(printed?.paid_to ? { paid_to: printed.paid_to } : {})
      });
   };
   for (const r of reads) {
      const e = r.extracted;
      if (!readable(e) || e.doc_type !== 'payslip') continue;
      const slips = slipsOf(e);
      const printed = slips.length === 1 ? { pay_dates: payDatesOf(e), paid_to: paidToOf(e), sent: sentOf(r) } : null;
      for (const s of slips) add(s, e, slips.length === 1 ? e.payslip : null, printed);
   }
   for (const s of extraSlips) add(s, null);
   return out.sort((a, b) => String(b.period_end).localeCompare(String(a.period_end)));
};

/** A history's own dates: its printed period, else its first and last row. */
const rangeOf = (e: Extracted): [string, string] | null => {
   const dates = (e.transactions ?? [])
      .map((t) => dayOf(t.date))
      .filter((d): d is string => !!d)
      .sort();
   const from = dayOf(e.period_start) ?? dates[0] ?? null;
   const to = dayOf(e.period_end) ?? dates[dates.length - 1] ?? null;
   return from && to && from <= to ? [from, to] : null;
};

/**
 * The histories: reads of one source + group + institution whose dates touch or overlap are one history (pages of
 * one statement), merged; anything else stays apart. A merge that hits the row cap ends where its rows end. Pure.
 */
export const historiesOf = (reads: StoredRead[]): SalaryDoc[] => {
   const buckets = new Map<string, Array<{ e: Extracted & { beside_payslip?: boolean }; range: [string, string] | null; sent: string | null; at: string | null; send: string | null }>>();
   // A send with two accounts in it (docAccounts.ts): each one is a history of its own.
   const each = reads.flatMap((r) => {
      const others = otherAccounts(r.extracted);
      const own = readable(r.extracted) ? ownHistory(r.extracted) : null;
      const beside = !!own && own !== r.extracted && !others.length;
      return [{ ...r, extracted: own ?? r.extracted, beside }, ...others.map((extracted) => ({ ...r, extracted, beside: false }))];
   });
   for (const r of each) {
      const e = r.extracted;
      if (!readable(e) || !HISTORY_TYPES.has(e.doc_type) || !Array.isArray(e.transactions)) continue;
      const key = `${r.source}|${r.group}|${norm(e.institution)}|${(e.currency ?? 'PHP').toUpperCase()}${r.beside ? '|beside' : ''}`;
      buckets.set(key, [...(buckets.get(key) ?? []), { e: r.beside ? { ...e, beside_payslip: true } : e, range: rangeOf(e), sent: sentOf(r), at: r.created_at ?? null, send: r.send ?? null }]);
   }
   const out: SalaryDoc[] = [];
   for (const list of buckets.values()) {
      const dated = list.filter((x) => x.range).sort((a, b) => a.range![0].localeCompare(b.range![0]));
      // Undated pages stay on their own: they can show a landing, never cover a payday.
      for (const x of list.filter((y) => !y.range)) out.push({ ...x.e, period_start: null, period_end: null, sent: x.sent, sent_at: x.at, send: x.send });
      let run: typeof dated = [];
      const flush = () => {
         if (!run.length) return;
         const first = run[0].e;
         const rows = run.length > 1 ? mergeTransactions(run.map((x) => x.e)) : first.transactions;
         let end = run.reduce((m, x) => (x.range![1] > m ? x.range![1] : m), run[0].range![1]);
         if (run.length > 1 && rows.length >= HISTORY_MAX_LINES) end = dayOf(rows[rows.length - 1]?.date) ?? end;
         const sent = run.reduce<string | null>((m, x) => (x.sent && (!m || x.sent > m) ? x.sent : m), null);
         out.push({ ...first, period_start: run[0].range![0], period_end: end, transactions: rows, sent, sent_at: run.reduce<string | null>((m, x) => (x.at && (!m || Date.parse(x.at) > Date.parse(m)) ? x.at : m), null), send: run[0].send });
         run = [];
      };
      for (const x of dated) {
         const runEnd = run.length ? run.reduce((m, y) => (y.range![1] > m ? y.range![1] : m), run[0].range![1]) : null;
         if (runEnd && ms(x.range![0]) > ms(runEnd) + DAY) flush();
         run.push(x);
      }
      flush();
   }
   return out;
};

/** The day salaryCheck saw the pay land ("…landed on 2026-11-30 in GCash ✅"). Pure. */
export const landedDay = (detail: string) => detail.match(/landed on (\d{4}-\d{2}-\d{2})/)?.[1] ?? null;

/**
 * The payday a history must cover: the printed pay date when it is after the period end, else the period end. A pay date
 * inside the period (paid early, or a printing date) never moves it earlier: a history to the 15th says nothing yet about
 * a 1-15 payslip that prints the 5th. Pure.
 */
const paydayOf = (slip: SalaryDoc | null): string | null =>
   slip?.pay_date && (!slip.period_end || slip.pay_date > slip.period_end) ? slip.pay_date : (slip?.period_end ?? null);

/** Every payslip against every history: landed anywhere wins; else not landed where covered; else unclear. Pure. */
export const payLandingOf = (payslips: SalaryDoc[], all: SalaryDoc[], today = manilaDay(Date.now())): Landing => {
   const newest = payslips[0] ?? null;
   // A payslip and one history in one send was "no history" before accounts were read apart (2026-12-16). It can only help:
   // the pay found there is landed, anything else is as if the history were not there.
   const histories = all.filter((h) => !h.beside_payslip);
   const base = {
      payslip_net: newest?.payslip?.net_pay ?? null,
      currency: currencyOf(newest?.currency),
      payday: paydayOf(newest),
      landed_on: null,
      landed_in: null,
      payslips: payslips.length,
      histories: histories.length
   };
   if (!newest)
      return {
         ...base,
         status: 'no_payslip',
         detail: histories.length ? 'A money history, but no payslip to compare.' : 'No payslip and no money history.'
      };
   let missed: { slip: SalaryDoc; history: SalaryDoc; payday: string } | null = null;
   let otherBank: { slip: SalaryDoc; history: SalaryDoc } | null = null;
   for (const slip of payslips) {
      // The printed pay date, when there is one, is the payday the history must cover (salaryCheck anchors on period_end).
      const atPayDate =
         slip.pay_date && slip.pay_date !== slip.period_end
            ? {
                 ...slip,
                 period_end: slip.pay_date,
                 period_start: slip.period_start && slip.period_start <= slip.pay_date ? slip.period_start : null
              }
            : null;
      for (const history of all) {
         // salaryFlags, so its rules hold here too: a net pay that doesn't fit its own payslip never says "not landed".
         const f = salaryFlags(slip, [history])[0] ?? null;
         const g = atPayDate ? (salaryFlags(atPayDate, [history])[0] ?? null) : f;
         const late = slip.late_pay_date ? (salaryFlags({ ...slip, period_end: slip.late_pay_date }, [history])[0] ?? null) : null;
         const hit = [f, g, late].find((x) => x?.code === 'salary_landed') ?? null;
         if (hit) {
            const net = slip.payslip?.net_pay ?? 0;
            const on = landedDay(hit.detail);
            const where = history.institution ?? 'their history';
            // Never a period end after the landing as "payday": the printed pay date, or only the landing day.
            const payday = slip.pay_date ?? (slip.period_end && (!on || slip.period_end <= on) ? slip.period_end : null);
            return {
               ...base,
               histories: all.length,
               status: 'landed',
               payslip_net: net,
               currency: currencyOf(slip.currency),
               payday,
               landed_on: on,
               landed_in: history.institution ?? null,
               detail: `Payslip net ${moneyText(net, slip.currency)}${payday ? ` (payday ${payday})` : ''} landed${on ? ` on ${on}` : ''} in ${where}.`
            };
         }
         if (history.beside_payslip) continue;
         // Not there: only a history that covers the payday through payday + 7 (g's own rule) and, when the payslip
         // names the account it pays into, a history of that account.
         // A pay date before the period end never decides this: the period end does, as for a payslip that prints none.
         const early = atPayDate && (slip.pay_date as string) < (slip.period_end as string);
         // A page with no date, or a day nobody could settle, may be the payday itself (historyDates.ts).
         if ((early ? f : g)?.code === 'salary_not_landed' && !doubtLine(dateDoubt(history.transactions))) {
            if (isOtherBank(slip.paid_to, history.institution)) otherBank ??= { slip, history };
            else missed ??= { slip, history, payday: paydayOf(slip) as string };
         }
      }
   }
   if (!histories.length)
      return {
         ...base,
         status: 'no_history',
         detail: `Payslip net ${moneyText(base.payslip_net ?? 0, base.currency)} (payday ${base.payday}), but no money history to look in.`
      };
   if (missed) {
      const net = missed.slip.payslip?.net_pay ?? 0;
      return {
         ...base,
         status: 'not_landed',
         payslip_net: net,
         currency: currencyOf(missed.slip.currency),
         payday: missed.payday,
         detail: `Payslip net ${moneyText(net, missed.slip.currency)} (payday ${missed.payday}) is not in ${missed.history.institution ?? 'their history'} around payday. Maybe paid in cash or into another account: ask where it arrives.`
      };
   }
   // The words "The payslip says it is paid to" are read by app_private.pay_lands_from (20261215250000): keep them.
   if (otherBank)
      return {
         ...base,
         status: 'unclear',
         payday: paydayOf(otherBank.slip),
         detail: `The payslip says it is paid to ${otherBank.slip.paid_to}; the history around payday is ${otherBank.history.institution ?? 'another account'}. Ask for their ${otherBank.slip.paid_to} history.`
      };
   // A history covers the payday as far as it goes (coversPayday), and the pay is not in it: not sure, and not asked again.
   // The words "A history covers payday <date> " are read by app_private.pay_lands_from (20261215250000): keep them.
   const covered = base.payday
      ? histories.some((h) =>
           coversPayday({ start: h.period_start ?? null, end: h.period_end ?? null }, base.payday as string, h.sent ?? today)
        )
      : false;
   if (covered)
      return { ...base, status: 'unclear', detail: `A history covers payday ${base.payday} as far as it goes; the pay is not in it yet.` };
   return { ...base, status: 'unclear', detail: 'No history they sent covers a payday on their payslips.' };
};

const SINCE_DAYS = 120;
const DOCS_CAP = 30;
const SCANS_CAP = 80;
type Svc = Pick<SupabaseClient, 'from'>;

/** What we hold for one person (reads only; a source that fails to load counts as empty). */
export const loadPayLandingInputs = async (svc: Svc, userId: string, now = Date.now()) => {
   const since = new Date(now - SINCE_DAYS * DAY).toISOString();
   const types = ['payslip', ...HISTORY_TYPES];
   const [docs, scans, pre] = await Promise.all([
      svc
         .from('income_documents')
         .select('id, extracted, created_at, decision')
         .eq('user_id', userId)
         .eq('status', 'done')
         .in('doc_type', types)
         .gte('created_at', since)
         .order('created_at', { ascending: false })
         .limit(DOCS_CAP),
      svc
         .from('document_scans')
         .select('id, origin, pre_screening_id, slot, extracted, created_at')
         .eq('user_id', userId)
         .in('doc_type', types)
         .gte('created_at', since)
         .order('created_at', { ascending: false })
         .limit(SCANS_CAP),
      svc
         .from('pre_screenings')
         .select('payslip_month')
         .eq('user_id', userId)
         .not('payslip_month', 'is', null)
         .gte('created_at', since)
         .limit(5)
   ]);
   const reads: StoredRead[] = [];
   for (const d of ((docs.error ? [] : docs.data) ?? []) as Array<{
      id: string;
      extracted: Extracted | null;
      decision: string | null;
      created_at: string | null;
   }>) {
      // A send the team declined (fake signs, someone else's) is not compared.
      if (d.decision !== 'declined') reads.push({ source: 'doc', group: d.id, extracted: d.extracted, created_at: d.created_at, send: d.id });
   }
   for (const s of ((scans.error ? [] : scans.data) ?? []) as Array<{
      origin: string;
      pre_screening_id: string | null;
      slot: string | null;
      extracted: Extracted | null;
      created_at: string | null;
   }>) {
      reads.push({
         source: `scan:${s.origin}`,
         group: `${s.pre_screening_id ?? '-'}|${s.slot ?? '-'}`,
         extracted: s.extracted,
         created_at: s.created_at,
         // A scan of an income document is that same send (its slot is the document's id).
         send: s.origin === 'income_doc' ? s.slot : null
      });
   }
   const slips: Slip[] = [];
   for (const p of ((pre.error ? [] : pre.data) ?? []) as Array<{ payslip_month: { agreed?: boolean; slips?: Slip[] } | null }>) {
      if (p.payslip_month?.agreed && Array.isArray(p.payslip_month.slips)) slips.push(...p.payslip_month.slips);
   }
   // A source that did not load, or more sends than we read: a "not there" could be wrong (see refreshPayLanding).
   const failed = [docs, scans, pre].find((r) => r.error)?.error?.message ?? null;
   const capped = (docs.data?.length ?? 0) >= DOCS_CAP || (scans.data?.length ?? 0) >= SCANS_CAP;
   return { reads, slips, failed, capped };
};

/** Work it out for one person; save it unless dry. Never throws. */
export const refreshPayLanding = async (svc: Svc, userId: string, opts: { dry?: boolean; now?: number } = {}) => {
   try {
      // The time BEFORE the papers are loaded: a run that started earlier never saves over one that started later (two
      // sends read at the same time), and a paper that came in while we were loading still counts as not looked at.
      const checkedAt = new Date(opts.now ?? Date.now()).toISOString();
      const { reads, slips, failed, capped } = await loadPayLandingInputs(svc, userId, opts.now);
      // Half the papers is worse than none: the history where the pay landed may be the one that did not load. Keep
      // what is saved and try again on the next read.
      if (failed) {
         console.warn('pay landing: not worked out, a source did not load', failed);
         return null;
      }
      const histories = historiesOf(reads);
      let landing = payLandingOf(payslipsOf(reads, slips), histories, manilaDay(checkedAt));
      // "How do you get paid?" against the same histories. Before the landing is saved: saving it makes the papers rule
      // look again (trigger papers_after_landing), and it must find this answer fresh.
      await savePayRouteCheck(svc, userId, histories, { today: manilaDay(checkedAt), checkedAt, dry: opts.dry });
      // More sends than we read: "not there" may only mean "not in the newest ones". Never ask on that.
      if (capped && landing.status === 'not_landed') {
         landing = { ...landing, status: 'unclear', detail: `${landing.detail} (Only the newest sends were read, so not sure.)` };
      }
      if (!opts.dry) {
         const row = { ...landing, checked_at: checkedAt };
         const changed = await svc.from('pay_landings').update(row).eq('user_id', userId).lte('checked_at', checkedAt).select('user_id');
         // No row yet, or a newer one: insert only when there is none.
         const { error } =
            changed.error || changed.data?.length
               ? changed
               : await svc.from('pay_landings').upsert({ user_id: userId, ...row }, { onConflict: 'user_id', ignoreDuplicates: true });
         if (error) console.warn('pay landing: not saved', error.message);
      }
      return landing;
   } catch (err) {
      console.warn('pay landing failed', err instanceof Error ? err.message : String(err));
      return null;
   }
};

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
/** After a read is finished (kyc-cross-check): in the background, never in the way of the reply. */
export const refreshPayLandingLater = (svc: Svc, userId: string | null | undefined): Promise<unknown> => {
   if (!userId) return Promise.resolve(null);
   const work = refreshPayLanding(svc, userId);
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   return work;
};

/** Every user id in one table, page by page (the API answers at most 1000 rows a call). */
const allUsers = async (
   page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<{ users: string[]; error: string | null }> => {
   const users: string[] = [];
   for (let from = 0; from < 200_000; from += PAGE) {
      const { data, error } = await page(from, from + PAGE - 1);
      if (error) return { users, error: error.message };
      const rows = (data ?? []) as Array<{ user_id: string | null }>;
      for (const r of rows) if (r.user_id) users.push(r.user_id);
      if (rows.length < PAGE) break;
   }
   return { users, error: null };
};
const PAGE = 1000;

/**
 * Everyone with a payslip or a history sent in the last 120 days, in user id order, `limit` people a run (default
 * 300); `after` = the `next` of the run before. Dry (the default) = works it out and returns the counts, writes
 * nothing; dry false = writes pay_landings only. Nothing else, ever.
 */
export const payLandingBackfill = async (svc: Svc, opts: { dry?: boolean; limit?: number; after?: string; now?: number } = {}) => {
   const dry = opts.dry !== false;
   const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? 300)), 2000);
   const since = new Date((opts.now ?? Date.now()) - SINCE_DAYS * DAY).toISOString();
   const types = ['payslip', ...HISTORY_TYPES];
   const [docs, scans] = await Promise.all([
      allUsers((a, b) =>
         svc
            .from('income_documents')
            .select('user_id')
            .eq('status', 'done')
            .in('doc_type', types)
            .gte('created_at', since)
            .order('id')
            .range(a, b)
      ),
      allUsers((a, b) =>
         svc
            .from('document_scans')
            .select('user_id')
            .in('doc_type', types)
            .gte('created_at', since)
            .not('user_id', 'is', null)
            .order('id')
            .range(a, b)
      )
   ]);
   const listError = docs.error ?? scans.error;
   if (listError) return { ok: false, dry, error: `could not list people: ${listError}` };
   const everyone = [...new Set([...docs.users, ...scans.users])].sort();
   const todo = everyone.filter((u) => !opts.after || u > opts.after);
   const batch = todo.slice(0, limit);
   const counts: Record<LandingStatus | 'failed', number> = {
      landed: 0,
      not_landed: 0,
      no_history: 0,
      no_payslip: 0,
      unclear: 0,
      failed: 0
   };
   const notLanded: Array<{ user: string; detail: string }> = [];
   for (const user of batch) {
      const landing = await refreshPayLanding(svc, user, { dry, now: opts.now });
      if (!landing) {
         counts.failed += 1;
         continue;
      }
      counts[landing.status] += 1;
      if (landing.status === 'not_landed' && notLanded.length < 30) notLanded.push({ user, detail: landing.detail });
   }
   const more = todo.length > batch.length;
   return {
      ok: true,
      dry,
      people: everyone.length,
      done: batch.length,
      more,
      next: more ? batch[batch.length - 1] : null,
      counts,
      not_landed: notLanded
   };
};

/**
 * kyc-cross-check, after a read is finished: an income document, a finished statement, a pre-screening grade. Finds
 * whose it is and works their row out again, all in the background: the reply is not changed or slowed. Never throws.
 */
export const refreshPayLandingAfterRead = (
   svc: Svc,
   table: 'income_documents' | 'borrower_statements' | 'pre_screenings',
   id: string
): Promise<unknown> => {
   const work = (async () => {
      try {
         const { data } = await svc.from(table).select('user_id').eq('id', id).maybeSingle();
         const userId = (data as { user_id?: string | null } | null)?.user_id ?? null;
         return userId ? await refreshPayLanding(svc, userId) : null;
      } catch (err) {
         console.warn('pay landing after read failed', err instanceof Error ? err.message : String(err));
         return null;
      }
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   return work;
};
