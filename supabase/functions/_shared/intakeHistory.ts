// Income questions / interview (spec 3.10, 3.11): what CODE works out from the transaction lines the
// document AI extracted from a history or statement (incomeDocs.readIncomeDoc already returns every row as
// strict JSON: date, signed amount, description, the row's own text). Nothing here asks an AI anything.
//   - the largest single incoming transfers, with their dates (the "₱100,000 for 3 months" case),
//   - the dates covered, the longest silent stretch, whether it stops well before today,
//   - betting: matches against the team's maintained list (telegram_bot_settings.gambling_merchants),
//     total, share of money in, days, names, and the patterns (cash-in then a bet, late night, right after
//     a lending-app disbursement),
//   - repayments to other lenders (telegram_bot_settings.lender_names).
// Stored on pre_screenings.intake_reads[card].history (small: a summary, never the lines themselves).
import type { Extracted, ExtractedTransaction } from './incomeDocs.ts';
import {
   bettingRead,
   type BettingRead,
   GAMBLING_SEED,
   historyGaps,
   LENDER_SEED,
   type NightPays,
   nightPays,
   requestIdLoans,
   type TxLine
} from './intakeInterviewSignals.ts';
import { cameBack } from './cameBack.ts';
import { type UnnamedRun, unnamedRuns } from './unnamedPays.ts';
import { type WebRun, webRuns } from './webPays.ts';

/** Files read for one history (scrolling screenshots or statement pages), and rows kept. Hard caps. */
export const HISTORY_MAX_FILES = 6;
export const HISTORY_CHUNK_FILES = 3;
export const HISTORY_MAX_LINES = 600;

export type HistoryFacts = {
   lines: number;
   from: string | null;
   to: string | null;
   span_days: number;
   active_days: number;
   longest_gap_days: number;
   stops_early: boolean;
   missing: boolean;
   short: boolean;
   /** The three largest single amounts coming in. */
   largest_in: Array<{ php: number; date: string; text: string }>;
   money_in: number;
   bet: BettingRead;
   /** Round unnamed payments between midnight and 6 AM, when it is a habit (team-only question; absent = none). */
   night_pays?: NightPays;
   /** The same round amount to QR codes with no name, 3 times or more a day (unnamedPays.ts). Team only; absent = none. */
   unnamed_pays?: UnnamedRun[];
   /** "Web Pay" with no name, 3 times or more a day (webPays.ts). Team only, never asked; absent = none. */
   web_pays?: WebRun[];
};
export type Lists = { merchants: readonly string[]; lenders: readonly string[] };
export const DEFAULT_LISTS: Lists = { merchants: GAMBLING_SEED, lenders: LENDER_SEED };
/** A settings value as a list of names, or the seed when it is missing or malformed. Pure. */
export const toList = (raw: unknown, seed: readonly string[]): readonly string[] => {
   const list = Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === 'string' && x.trim().length >= 2 && x.length <= 60).map((x) => x.trim())
      : [];
   return list.length ? list.slice(0, 400) : seed;
};

const TIME = /\b([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm)?\b/i;
/** The time a row prints, as HH:MM (24h); null when it prints none. Pure. */
const clock = (text: string): string | null => {
   const m = text.match(TIME);
   if (!m) return null;
   let h = Number(m[1]);
   if (m[3]?.toLowerCase() === 'pm' && h < 12) h += 12;
   if (m[3]?.toLowerCase() === 'am' && h === 12) h = 0;
   return `${String(h).padStart(2, '0')}:${m[2]}`;
};
/** The reader's rows we can use: dated, with an amount. Pure. */
const usableRows = (doc: Pick<Extracted, 'transactions'>): ExtractedTransaction[] =>
   doc.transactions.filter((t) => /^\d{4}-\d{2}-\d{2}/.test(t.date) && Number.isFinite(t.amount) && t.amount !== 0).slice(0, HISTORY_MAX_LINES);
/** The reader's rows as plain lines: amount always positive, direction separate, the time when the row prints one. Pure. */
export const toLines = (doc: Pick<Extracted, 'transactions'>): TxLine[] =>
   usableRows(doc).map((t) => {
      const time = clock(`${t.source_text}`);
      return {
         date: t.date.slice(0, 10),
         time,
         amount: Math.abs(t.amount),
         dir: t.amount > 0 ? ('in' as const) : ('out' as const),
         text: `${t.description} ${t.source_text}`.slice(0, 200)
      };
   });

/** Words around a sender's name that say nothing about who it is. */
const NOT_A_NAME = new Set(
   'received receive money from with reference ref no number transaction transfer transferred sent send by via to instapay pesonet incoming inward credit credited deposit payment paid pay cash in out bank online fund funds account id notprovided not provided the of and'.split(' ')
);
/** The sender's words in a row of money in, without what the app writes around the name. Pure. */
const senderWords = (description: string): string[] =>
   (description.split('|')[0].replace(/\bwith (reference|transaction|ref)\b.*$/i, '').toLowerCase().match(/[\p{L}\d'.*-]+/gu) ?? [])
      .map((w) => w.replace(/[.']/g, ''))
      .filter((w) => /^[\p{L}-]{2,}$/u.test(w) && !NOT_A_NAME.has(w));
/** Transaction numbers a row prints ("TRANSFER-1234567890", "AB123456"). A date or an amount is never one. Pure. */
const txIds = (t: ExtractedTransaction): string[] =>
   (`${t.description ?? ''} ${t.source_text ?? ''}`.match(/\b(?:[a-z]{1,12}-?\d{5,}|\d{9,})\b/gi) ?? []).map((x) => x.toLowerCase());
/**
 * The same money coming in, in two files? The day and the amount already match. The same transaction number says yes and
 * two different ones say no; then two different balances say no; then it is the same sender (two words of the name or
 * more, all of the shorter one in the longer one). Pure.
 */
const sameMoneyIn = (a: ExtractedTransaction, b: ExtractedTransaction): boolean => {
   const [ia, ib] = [txIds(a), txIds(b)];
   if (ia.length && ib.length) return ia.some((x) => ib.includes(x));
   if (a.balance != null && b.balance != null && Math.abs(a.balance - b.balance) > 0.01) return false;
   const [short, long] = [senderWords(a.description), senderWords(b.description)].sort((x, y) => x.length - y.length);
   return short.length >= 2 && short.every((w) => long.includes(w));
};

/**
 * Rows from several reads of the same history (overlapping screenshots): the same row is kept once. Pure.
 * A row that prints its time is the same row when the date, the time and the signed amount match, however the
 * reader worded it (one cash-in read as "1:15 PM Cashin from GoTyme Bank" on one screenshot and
 * "Cashin from GoTyme Bank" on the next was counted twice). Two such rows inside ONE read are two real payments,
 * so a row is kept as many times as the read that shows it most. A row without a time keeps the old rule (same
 * date, amount, wording and balance), so several ₱1,000 payments on one day never collapse into one.
 * MONEY IN (2026-12-27) is also the same row when another file shows it with other words around the sender's name
 * (sameMoneyIn): a statement sent twice counted a whole month's pay double. Only between two files, one row against one,
 * and never money going out: bets of one day look alike and must all stay.
 */
export const mergeTransactions = (docs: Array<Pick<Extracted, 'transactions'>>): Extracted['transactions'] => {
   const seen = new Set<string>();
   const kept = new Map<string, number>();
   const out: Extracted['transactions'] = [];
   // The money in kept so far, by day and amount: from which read, and which read already matched it.
   const ins = new Map<string, Array<{ t: ExtractedTransaction; time: string | null; key: string; from: number; matched: number }>>();
   docs.forEach((d, n) => {
      const here = new Map<string, number>();
      const rows = d.transactions.map((t) => {
         const time = clock(`${t.source_text ?? ''}`) ?? clock(`${t.description ?? ''}`);
         const key = time ? `${t.date.slice(0, 10)}|${time}|${t.amount}` : `${t.date}|${t.amount}|${t.description.toLowerCase().replace(/\s+/g, ' ').trim()}|${t.balance ?? ''}`;
         return { t, time, key };
      });
      const keys = new Set(rows.map((r) => r.key));
      for (const { t, time, key } of rows) {
         const nth = (here.get(key) ?? 0) + 1;
         here.set(key, nth);
         if (time ? nth <= (kept.get(key) ?? 0) : seen.has(key)) continue;
         const day = `${t.date.slice(0, 10)}|${t.amount}`;
         if (t.amount > 0) {
            // Not one this read shows word for word too: that row is its own match.
            const same = ins.get(day)?.find((x) => x.from < n && x.matched !== n && !(time && x.time) && !keys.has(x.key) && sameMoneyIn(x.t, t));
            if (same) {
               same.matched = n;
               continue;
            }
            ins.set(day, [...(ins.get(day) ?? []), { t, time, key, from: n, matched: -1 }]);
         }
         if (time) kept.set(key, nth);
         else seen.add(key);
         out.push(t);
      }
   });
   return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, HISTORY_MAX_LINES);
};

/**
 * Everything the interview needs from one history. `provenMonthly` = their proven income when known (the
 * betting hold compares against it), `today` = YYYY-MM-DD (to see a history that stops early). Pure.
 */
export const historyFacts = (
   doc: Pick<Extracted, 'transactions'>,
   lists: Lists = DEFAULT_LISTS,
   provenMonthly: number | null = null,
   today: string | null = null
): HistoryFacts => {
   const lines = toLines(doc);
   const gaps = historyGaps(lines, today);
   const dates = lines.map((l) => l.date).sort();
   const rows = usableRows(doc);
   // Not money they got: a loan we can prove (requestIdLoans), and their own payment coming back (cameBack).
   const notTheirs = new Set([...requestIdLoans(rows), ...rows.filter(cameBack)]);
   const night = nightPays(lines, lists.merchants);
   const unnamed = unnamedRuns(doc.transactions).slice(0, 6);
   const web = webRuns(doc.transactions).slice(0, 6);
   return {
      lines: lines.length,
      from: dates[0] ?? null,
      to: dates[dates.length - 1] ?? null,
      span_days: gaps.spanDays,
      active_days: gaps.activeDays,
      longest_gap_days: gaps.longestGap,
      stops_early: gaps.stopsEarly,
      missing: gaps.missing,
      short: gaps.short,
      // Nobody is asked who sent them their own payment back.
      largest_in: lines
         .filter((l, i) => l.dir === 'in' && !cameBack(rows[i]))
         .sort((a, b) => b.amount - a.amount)
         .slice(0, 3)
         .map((l) => ({ php: Math.round(l.amount), date: l.date, text: l.text.slice(0, 60) })),
      money_in: Math.round(rows.reduce((n, t) => (t.amount > 0 && !notTheirs.has(t) ? n + t.amount : n), 0)),
      bet: bettingRead(lines, provenMonthly, lists.merchants, lists.lenders),
      ...(night ? { night_pays: night } : {}),
      ...(unnamed.length ? { unnamed_pays: unnamed } : {}),
      ...(web.length ? { web_pays: web } : {})
   };
};

/** Whole months between a document's last date and today (0 = this month). Null when either is unknown. Pure. */
export const ageMonths = (periodEnd: string | null | undefined, today: string): number | null => {
   if (!periodEnd || !/^\d{4}-\d{2}-\d{2}/.test(periodEnd) || !/^\d{4}-\d{2}-\d{2}/.test(today)) return null;
   const d = (Date.parse(`${today.slice(0, 10)}T00:00:00Z`) - Date.parse(`${periodEnd.slice(0, 10)}T00:00:00Z`)) / 86_400_000;
   return Number.isFinite(d) ? Math.max(0, Math.floor(d / 30)) : null;
};
