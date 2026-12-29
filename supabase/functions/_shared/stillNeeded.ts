import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// ONE list of what we still need from a person (public.still_needed_for, worked out by the database from everything
// they already sent, on any link, in the app or in the chat), plus what was asked in the last 24 hours. Every place that
// writes to them about a paper takes the days from here, so nobody asks for what we hold, all name the same days in the
// same words, and nobody asks a fourth time in one day. No list (an older database, an error, a shape we don't know) =
// null, and the caller does what it did before.

export type DayRange = { from: string; to: string };
export type HistoryAccount = 'gcash' | 'maya' | 'bank';
export type NeededPaper = {
   id: string;
   label: string;
   done: boolean;
   /** On the history only: the ONE account whose days count. Days of another account don't fill its gaps. */
   account: HistoryAccount | null;
   have: DayRange[];
   missing: DayRange[];
   /** How many times it was asked in the last 24 hours, by anyone. */
   asked: number;
};
export type NeededAsk = { by: string; paper: string | null; words: string };
export type StillNeeded = { papers: NeededPaper[]; asks: NeededAsk[] };
/** A paper we did not ask for again. */
export type NotAsked = { paper: string; label: string; asked: number };

export const HISTORY = 'papers_history';
/** Asked this often in a day: a person decides, nobody asks again. */
export const ASKED_ENOUGH = 3;

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const accountOf = (v: unknown): HistoryAccount | null => (v === 'gcash' || v === 'maya' || v === 'bank' ? v : null);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v;

/** The ranges, oldest first. Null = one of them can't be read: half of the days would be the wrong ask. */
const rangesOf = (v: unknown): DayRange[] | null => {
   if (v == null) return [];
   if (!Array.isArray(v)) return null;
   const out: DayRange[] = [];
   for (const x of v) {
      const r = obj(x);
      if (!r || !isDay(r.from) || !isDay(r.to) || r.from > r.to) return null;
      out.push({ from: r.from, to: r.to });
   }
   return out.sort((a, b) => a.from.localeCompare(b.from));
};

/** What the database sent. Null = not the shape we know, so nothing of it is used. Pure. */
export const parseStillNeeded = (raw: unknown): StillNeeded | null => {
   const o = obj(raw);
   if (!o || !Array.isArray(o.papers)) return null;
   const papers: NeededPaper[] = [];
   for (const x of o.papers) {
      const p = obj(x);
      const have = p && rangesOf(p.have);
      const missing = p && rangesOf(p.missing);
      if (!p || !have || !missing || typeof p.id !== 'string' || typeof p.label !== 'string' || typeof p.done !== 'boolean') return null;
      papers.push({ id: p.id, label: p.label, done: p.done, account: accountOf(p.account), have, missing, asked: typeof p.asked === 'number' && p.asked > 0 ? p.asked : 0 });
   }
   const asks = (Array.isArray(o.asks) ? o.asks : []).flatMap((x): NeededAsk[] => {
      const a = obj(x);
      if (!a || typeof a.words !== 'string' || !a.words.trim()) return [];
      return [{ by: typeof a.by === 'string' ? a.by : 'app', paper: typeof a.paper === 'string' ? a.paper : null, words: a.words.trim() }];
   });
   return { papers, asks };
};

const WAIT_MS = 3_000;
/** The list for one person (service role). Never throws; null on any problem, or when it takes longer than 3 seconds. */
export const fetchStillNeeded = async (supabase: SupabaseClient, userId: string | null | undefined, waitMs = WAIT_MS): Promise<StillNeeded | null> => {
   if (!userId) return null;
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      const late = new Promise<{ data: null; error: { message: string } }>((ok) => {
         timer = setTimeout(() => ok({ data: null, error: { message: 'took too long' } }), waitMs);
      });
      const { data, error } = await Promise.race([supabase.rpc('still_needed_for', { p_user: userId }), late]);
      if (error) {
         console.warn('still needed: no list', error.message);
         return null;
      }
      return parseStillNeeded(data);
   } catch (err) {
      console.warn('still needed: no list', err instanceof Error ? err.message : err);
      return null;
   } finally {
      clearTimeout(timer);
   }
};

/**
 * Which paper an item of a link stands for, by its id: the twin of app_private.paper_of_item (20261215250000), plus
 * 'bank', which the database and proofBets.ts read as a history too. 'work' (proof of the job) stands for none: it can
 * be a payslip, an ID card or a letter. Pure.
 */
export const paperOf = (item: { id: string; kind?: string | null; paper_kind?: string | null; label?: string | null }): string | null => {
   switch (item.id) {
      case 'papers_history':
      case 'cf_bank':
      case 'wallet':
      case 'bank':
         return HISTORY;
      case 'papers_payslips':
      case 'cf_payslips':
         return 'papers_payslips';
      case 'papers_bill':
         return item.paper_kind === 'medical' || item.kind === 'medical' || item.label === 'The prescription or hospital bill' ? 'papers_bill_medical' : 'papers_bill';
      case 'cf_bills':
         return 'papers_bill';
      case 'papers_gscore':
      case 'cf_gscore':
         return 'papers_gscore';
      case 'papers_pay_lands':
         return 'papers_pay_lands';
      default:
         return null;
   }
};

const paperIn = (needed: StillNeeded | null | undefined, paper: string | null) => (paper ? needed?.papers.find((p) => p.id === paper) : undefined);

/** Asked 3 times or more in the last 24 hours. Pure. */
export const askedTooOften = (needed: StillNeeded | null | undefined, paper: string | null): boolean => (paperIn(needed, paper)?.asked ?? 0) >= ASKED_ENOUGH;
export const notAskedOf = (needed: StillNeeded, paper: string): NotAsked => {
   const p = paperIn(needed, paper);
   return { paper, label: p?.label ?? paper, asked: p?.asked ?? 0 };
};
const NOT_AGAIN = 'Not asked again: ';
/** Our own line for the team below: never given to an AI that writes to them, or it becomes a question again. Pure. */
export const isNotAskedLine = (words: string): boolean => words.startsWith(NOT_AGAIN);
/** For the team, on the read. Pure. */
export const notAskedLine = (n: NotAsked): string => `${NOT_AGAIN}asked ${n.asked} times in the last 24 hours (${n.label}). A person decides.`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
/** The word before the last range: "and" in English, "at" in Taglish. */
type Joining = 'and' | 'at';
const joined = (list: DayRange[], word: Joining): string => {
   const words = list.map((r) => (r.from === r.to ? day(r.from) : `${day(r.from)}–${day(r.to)}`));
   return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${word} ${words[words.length - 1]}`;
};
/** "Nov 28–Dec 16 and Dec 29". Null = none, or more than three: too much to read. Pure. */
export const dayRanges = (list: DayRange[], word: Joining): string | null => (list.length && list.length <= 3 ? joined(list, word) : null);

const ends = (list: DayRange[]) => [day(list[0].from), day(list.reduce((a, r) => (r.to > a ? r.to : a), list[0].to))];

const ACCOUNT_NAME: Record<HistoryAccount, string> = { gcash: 'GCash', maya: 'Maya', bank: 'bank' };

/**
 * The one sentence that asks for the missing days of the history. Fixed words, approved once: do not rephrase.
 * Null = there is nothing to ask for: no list, the history is complete, or no days are named. Pure.
 */
export const historyAsk = (needed: StillNeeded | null | undefined): { en: string; tl: string } | null => {
   const p = paperIn(needed, HISTORY);
   if (!p || p.done || !p.missing.length) return null;
   const [from, to] = ends(p.missing);
   const en = dayRanges(p.missing, 'and') ?? `the days between ${from} and ${to} that are not in what you sent`;
   const tl = dayRanges(p.missing, 'at') ?? `mga araw mula ${from} hanggang ${to} na wala sa pinadala mo`;
   if (!p.have.length)
      return { en: `Please send your GCash or bank history for ${en}.`, tl: `Paki-send po ang GCash o bank history mo para sa ${tl}.` };
   const [first, last] = ends(p.have);
   const haveEn = dayRanges(p.have, 'and') ?? `some days between ${first} and ${last}`;
   const haveTl = dayRanges(p.have, 'at') ?? `ilang araw mula ${first} hanggang ${last}`;
   if (!p.account)
      return {
         en: `We have your history for ${haveEn}. Please send ${en} too.`,
         tl: `Nasa amin na ang history mo para sa ${haveTl}. Paki-send din po ang ${tl}.`
      };
   const account = ACCOUNT_NAME[p.account];
   return {
      en: `We have your ${account} history for ${haveEn}. Please send ${en} too, from the same account.`,
      tl: `Nasa amin na ang ${account} history mo para sa ${haveTl}. Paki-send din po ang ${tl}, galing sa parehong account.`
   };
};

/**
 * The list as the question writer's AI gets it. `withDays` = the days may be named (daysReady in proofQuestions.ts):
 * then it also gets still_missing, without the papers asked too often. Without it only complete papers are on file,
 * no day is given and nothing is listed as missing. Pure.
 */
export const neededForAi = (needed: StillNeeded, withDays: boolean) => ({
   on_file: needed.papers
      .filter((p) => p.done || (withDays && p.have.length))
      .map((p) => ({ paper: p.label, days: p.done ? 'complete' : joined(p.have, 'and') })),
   // Without the days it is left out: a bare list of papers we lack would only invite a question about a paper that
   // is not on this link.
   ...(withDays
      ? {
           still_missing: needed.papers
              .filter((p) => !p.done && !askedTooOften(needed, p.id))
              .map((p) => ({ paper: p.label, days: p.missing.length ? joined(p.missing, 'and') : null }))
        }
      : {}),
   asked_today: needed.asks.slice(0, 12).map((a) => ({ by: a.by, words: a.words.slice(0, 300) }))
});
