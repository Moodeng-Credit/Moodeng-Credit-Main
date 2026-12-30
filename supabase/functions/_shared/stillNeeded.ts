// ONE list of what we still need from a person (public.still_needed_for, worked out by the database from everything
// they already sent, on any link, in the app or in the chat), plus what was asked in the last 24 hours. Every place that
// writes to them about a paper takes the days from here, so nobody asks for what we hold, all name the same days in the
// same words, and nobody asks a fourth time in one day. No list (an older database, an error, a shape we don't know) =
// null, and the caller does what it did before.

import { isWantedNote } from './paperAskWords.ts';

export type DayRange = { from: string; to: string };
export type HistoryAccount = 'gcash' | 'maya' | 'bank';
/** A file that came in and is not read yet. `door`: 'form' | 'documents' | 'messenger_file' | 'messenger'. */
export type ReceivedFile = {
   at: string;
   door: string;
   files: number;
   /** The row it is saved in. */
   ref?: string;
   /** We do not know which paper it is: the paper is still 'missing', and this file may be it. */
   unsure?: boolean;
};
export type NeededPaper = {
   id: string;
   label: string;
   done: boolean;
   /** 'medical' on the prescription or hospital bill: its row has the id of the ordinary bill. */
   kind: string | null;
   /** The loan form's word for it. 'waiting_team' = they sent it or answered about it there, and a person decides. */
   state: string | null;
   /** On the history only: the ONE account whose days count. Days of another account don't fill its gaps. */
   account: HistoryAccount | null;
   have: DayRange[];
   missing: DayRange[];
   /** How many times it was asked in the last 24 hours, by anyone. */
   asked: number;
   /** 'claude' = sent, and our reader has it: nobody of the team has to look. Left out when the database does not say. */
   wait?: string;
   /** With 'not_enough': the one thing to fix ('cut_off', 'short_history', …). */
   code?: string;
   /** The unread file that is this paper, or may be it (`unsure`). */
   received?: ReceivedFile;
};
/** `ref` = the link or the file it was asked on. */
export type NeededAsk = { by: string; paper: string | null; words: string; ref: string | null };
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

/** The fields an older database does not send: only there when they are. A shape we don't know is left out. */
const extrasOf = (p: Record<string, unknown>): Pick<NeededPaper, 'wait' | 'code' | 'received'> => {
   const r = obj(p.received);
   return {
      ...(typeof p.wait === 'string' ? { wait: p.wait } : {}),
      ...(typeof p.code === 'string' ? { code: p.code } : {}),
      ...(r && typeof r.at === 'string' && typeof r.door === 'string'
         ? {
              received: {
                 at: r.at,
                 door: r.door,
                 files: typeof r.files === 'number' ? r.files : 0,
                 ...(typeof r.ref === 'string' ? { ref: r.ref } : {}),
                 ...(r.unsure === true ? { unsure: true } : {})
              }
           }
         : {})
   };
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
      papers.push({
         id: p.id,
         label: p.label,
         done: p.done,
         kind: typeof p.kind === 'string' ? p.kind : null,
         state: typeof p.state === 'string' ? p.state : null,
         account: accountOf(p.account),
         have,
         missing,
         asked: typeof p.asked === 'number' && p.asked > 0 ? p.asked : 0,
         ...extrasOf(p)
      });
   }
   const asks = (Array.isArray(o.asks) ? o.asks : []).flatMap((x): NeededAsk[] => {
      const a = obj(x);
      if (!a || typeof a.words !== 'string' || !a.words.trim()) return [];
      return [{ by: typeof a.by === 'string' ? a.by : 'app', paper: typeof a.paper === 'string' ? a.paper : null, words: a.words.trim(), ref: typeof a.ref === 'string' ? a.ref : null }];
   });
   return { papers, asks };
};

/** The one thing we need of the Supabase client. Not its own type: the web's test reads this file, and its check can't load a URL import. */
type ListClient = { rpc: (fn: string, args: { p_user: string }) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

const WAIT_MS = 3_000;
/** The list for one person (service role). Never throws; null on any problem, or when it takes longer than 3 seconds. */
export const fetchStillNeeded = async (supabase: ListClient, userId: string | null | undefined, waitMs = WAIT_MS): Promise<StillNeeded | null> => {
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
      // Their GCash history as a PDF (webPayAsk.ts).
      case 'web_pay_pdf':
         return HISTORY;
      case 'papers_payslips':
      case 'cf_payslips':
         return 'papers_payslips';
      case 'papers_bill':
         return item.paper_kind === 'medical' || item.kind === 'medical' || item.label === 'The prescription or hospital bill' ? 'papers_bill_medical' : 'papers_bill';
      case 'cf_bills':
         return 'papers_bill';
      case 'papers_electric':
         return 'papers_electric';
      case 'papers_gscore':
      case 'cf_gscore':
         return 'papers_gscore';
      case 'papers_pay_lands':
         return 'papers_pay_lands';
      default:
         return null;
   }
};

const MEDICAL_BILL = 'The prescription or hospital bill';
const isMedical = (p: NeededPaper) => p.kind === 'medical' || p.label === MEDICAL_BILL;
/** The list's row for a paper. The prescription or hospital bill and an ordinary bill share the id 'papers_bill': never one for the other. */
const paperIn = (needed: StillNeeded | null | undefined, paper: string | null): NeededPaper | undefined =>
   !paper
      ? undefined
      : paper === 'papers_bill_medical'
        ? needed?.papers.find((p) => p.id === 'papers_bill' && isMedical(p))
        : needed?.papers.find((p) => p.id === paper && !(paper === 'papers_bill' && isMedical(p)));

/** The one account whose days the list counts. Null = not known, or no list. Pure. */
export const historyAccount = (needed: StillNeeded | null | undefined): HistoryAccount | null => paperIn(needed, HISTORY)?.account ?? null;
/**
 * Does this item of a link ask for that account? "GCash or Maya history" ('wallet') is never asked for a bank's days,
 * nor a bank statement ('bank') for a wallet's; the other history items take any. Pure.
 */
export const itemTakes = (itemId: string, account: HistoryAccount | null): boolean =>
   !account || (itemId === 'wallet' ? account !== 'bank' : itemId === 'web_pay_pdf' ? account === 'gcash' : itemId === 'bank' ? account === 'bank' : true);

/** Asked 3 times or more in the last 24 hours. Pure. */
export const askedTooOften = (needed: StillNeeded | null | undefined, paper: string | null): boolean => (paperIn(needed, paper)?.asked ?? 0) >= ASKED_ENOUGH;
export const notAskedOf = (needed: StillNeeded, paper: string): NotAsked => {
   const p = paperIn(needed, paper);
   return { paper, label: p?.label ?? paper, asked: p?.asked ?? 0 };
};
const NOT_AGAIN = 'Not asked again: ';
/** Our own line for the team below: never given to an AI that writes to them, or it becomes a question again. Pure. */
export const isNotAskedLine = (words: string): boolean => words.startsWith(NOT_AGAIN) || isWantedNote(words);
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
   // More than three stretches: only the first and the last day. "other" = next to the ones we hold.
   const en = dayRanges(p.missing, 'and') ?? `the ${p.have.length ? 'other ' : ''}days between ${from} and ${to}`;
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
 * They sent it or answered about it on the loan form: not missing, a person decides. Or a file came in that is not read
 * yet and is this paper, or may be it: not asked for now, the read says what it is.
 */
const waits = (p: NeededPaper) => p.state === 'waiting_team' || p.state === 'reading' || !!p.received;

/** We hold it, complete, whichever door it came in by. Pure. */
export const weHold = (needed: StillNeeded | null | undefined, paper: string | null): boolean => paperIn(needed, paper)?.done === true;

/** The row itself asks for it now: nothing sent, or what they sent needs one fix. Pure. */
export const rowAsks = (needed: StillNeeded | null | undefined, paper: string | null): boolean => {
   const p = paperIn(needed, paper);
   return !!p && !p.done && !waits(p);
};

/** Not complete, but they sent it or answered about it and a person or our reader has it. Pure. */
export const waitsWithUs = (needed: StillNeeded | null | undefined, paper: string | null): boolean => {
   const p = paperIn(needed, paper);
   return !!p && !p.done && waits(p);
};

/** A file came in for this row on this very link. Pure. */
export const fileHere = (item: { id: string }, files: unknown): boolean =>
   Array.isArray(files) && files.some((f: { item?: string; path?: string } | null) => f?.item === item.id && !!f.path);

/** Still missing, but a file came in that is not read yet and may be it: not asked for now, only until that read. Pure. */
export const mayBeIn = (needed: StillNeeded | null | undefined, paper: string | null): boolean => {
   const p = paperIn(needed, paper);
   return !!p && !p.done && (p.state === null || p.state === 'missing') && !!p.received;
};

/** One month of history or two, by the papers rule's own label for it. Null = no list, or the rule asks this person for no history. Pure. */
export const historyMonths = (needed: StillNeeded | null | undefined): 1 | 2 | null => {
   const p = paperIn(needed, HISTORY);
   return !p ? null : /^two months\b/i.test(p.label) ? 2 : 1;
};

/**
 * The list as the question writer's AI gets it. `withDays` = the days may be named (daysReady in proofQuestions.ts):
 * then it also gets still_missing, without the papers asked too often and without what waits for a person. Without it
 * only complete papers are on file, no day is given and nothing is listed as missing.
 * asked_today: what was asked in the last 24 hours, in its own words, with the paper it was about. The request of THIS
 * link is left out: it is in "asked_for" already, and what they sent for it is what this round is about.
 * do_not_ask: the papers asked for 3 times already. Pure.
 */
export const neededForAi = (needed: StillNeeded, withDays: boolean, linkId: string | null = null) => {
   const asked: Array<{ by: string; words: string; paper?: string }> = [];
   for (const a of needed.asks) {
      if (linkId && a.ref === linkId && a.by !== 'ai') continue;
      const paper = paperIn(needed, a.paper)?.label;
      const said = { by: a.by, words: a.words.slice(0, 300), ...(paper ? { paper } : {}) };
      // The paper too: a message typed in the chat has no words of its own, and can ask for two papers.
      if (!asked.some((x) => x.by === said.by && x.words === said.words && x.paper === said.paper)) asked.push(said);
   }
   const often = needed.papers.filter((p) => !p.done && p.asked >= ASKED_ENOUGH);
   return {
      on_file: needed.papers
         .filter((p) => p.done || (withDays && p.have.length))
         .map((p) => ({ paper: p.label, days: p.done ? 'complete' : joined(p.have, 'and') })),
      // Without the days it is left out: a bare list of papers we lack would only invite a question about a paper that
      // is not on this link.
      ...(withDays
         ? {
              still_missing: needed.papers
                 .filter((p) => !p.done && !waits(p) && p.asked < ASKED_ENOUGH)
                 .map((p) => ({ paper: p.label, days: p.missing.length ? joined(p.missing, 'and') : null }))
           }
         : {}),
      asked_today: asked.slice(0, 12),
      ...(often.length ? { do_not_ask: often.map((p) => p.label) } : {})
   };
};
