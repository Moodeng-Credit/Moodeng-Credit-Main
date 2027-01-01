// The loan form's papers step (George, 2026-12-15: borrowers "cant finish the request unless they submit all the
// info"). Before a request goes out, public.my_papers(reason) lists the papers this person still needs
// (migration 20261215230000_papers_before_send, switch papers_rule) and where each one stands. This file is the
// pure part: reading the server's answer, whether the request may go out, and the words for each row.
// The step itself: @/views/dashboard/components/PapersStep. The trigger + proof guard stay as the backstop.
import { type BillWhose, parseBillWhose } from '@/lib/billName';
import { dayMonthWords, type OtherLanguage, otherLanguage } from '@/lib/otherLanguages';
import {
   addNowIn,
   type DayRange,
   daysToSend,
   type HistoryWindow,
   isTwoMonths,
   parseHistoryWindow,
   rangeWords,
   sameApp,
   TWO_MONTHS_COPY
} from '@/lib/twoMonths';

export type PaperId = 'papers_history' | 'papers_payslips' | 'papers_bill' | 'papers_electric' | 'papers_gscore' | 'papers_pay_lands';
export const PAPER_IDS: readonly PaperId[] = [
   'papers_history',
   'papers_payslips',
   'papers_bill',
   'papers_electric',
   'papers_gscore',
   'papers_pay_lands'
];

/** missing = nothing sent · reading = a send is being read · not_enough = read, needs one fix · waiting_team = sent, our read failed or took too long · done */
export type PaperState = 'missing' | 'reading' | 'not_enough' | 'waiting_team' | 'done';
const STATES: readonly PaperState[] = ['missing', 'reading', 'not_enough', 'waiting_team', 'done'];

export type PaperCode =
   | 'short_history'
   | 'old_history'
   | 'half_month'
   | 'unreadable'
   | 'cut_off'
   | 'garbled_print'
   | 'wrong_paper'
   | 'locked_pdf'
   | 'no_money'
   | 'short_earnings';
const CODES: readonly PaperCode[] = [
   'short_history',
   'old_history',
   'half_month',
   'unreadable',
   'cut_off',
   'garbled_print',
   'wrong_paper',
   'locked_pdf',
   'no_money',
   'short_earnings'
];

/** One question our AI has about what they sent: typed, a screenshot, or "can you add more?" (a new send, or typed). */
/** optional = it shows, and the request goes out without an answer (the two payslip questions, George 2026-11-20). */
export type PaperQuestion = { id: string; q: string; kind: 'text' | 'file' | 'photo'; optional?: true; items?: QuestionItem[] };
/** One loan or deduction the question is about: its name on the paper, the amount there, and what we want to know. The server's AskItem. */
export type QuestionItem = { label: string; amount: number; want: 'left' | 'what' };
/** The questions still open about the newest send for a paper. total = with the answered ones. */
/** again = they sent this paper again and left the question on the one before open: said once, nothing has to be sent. */
export type PaperAsk = { doc: string; total: number; open: PaperQuestion[]; again?: true };

export type Paper = {
   id: PaperId;
   label: string;
   hint: string;
   state: PaperState;
   code: PaperCode | null;
   /** short_history: how many days the history showed. */
   days: number | null;
   /** locked_pdf: their own send, for the password box. */
   doc: string | null;
   /** papers_bill for a medical reason: the prescription or hospital bill (read with the medical words). */
   kind?: 'medical';
   /** papers_pay_lands: the first day the history must show (their payday), YYYY-MM-DD. */
   from?: string | null;
   /** papers_pay_lands: offer = "I'm paid in cash" may be tapped (an older database never says so) · said = they said it. */
   cash?: 'offer' | 'said';
   /** papers_electric: offer = "I don't have one" may be tapped · said = they told us how they pay for it. */
   none?: 'offer' | 'said';
   /** Questions to answer before the request can go out (migration 20261217160000). */
   ask?: PaperAsk;
   /** Already ticked, but something newer they sent for it is still being read (its questions come after). */
   checking?: boolean;
   /** A bill in another name: who that is to them (migration 20261218020000). */
   whose?: BillWhose;
   /** The days of history we have so far, from every file that counts together: of the two months, or of the last 30 days. */
   window?: HistoryWindow;
   /**
    * not_enough: what we saw on the send with the fault (app_private.paper_saw). An older database does not send it: then the fix
    * card says what `days`, `from` and `window` already tell.
    */
   saw?: PaperSaw;
   /**
    * "Payslips for the whole month": how they are paid, from their own answer, else from a payslip we hold
    * (app_private.payslip_ask). Not there = we do not know: never guess.
    */
   paid?: PayslipPaid;
   /** `paid` is their own tap on this card (save_paid_often), so it can be changed there. */
   paidTap?: true;
   /** Not done: the payslips that make the month, the newest first; `have` = we hold that one. Not there = not sure which. */
   want?: PayslipWant[];
   /** A file for this paper came in by another door (a link, Messenger, Documents) and is not read yet. */
   received?: PaperReceived;
};
/** unsure = the file may be another paper. */
export type PaperReceived = { at: string; files?: number; unsure?: true };
export type PayslipPaid = 'twice' | 'month' | 'week' | 'day';
export type PayslipWant = DayRange & { have?: true };

/**
 * The apps `saw.provider` can name (app_private.bank_id has the same list): the ids of @/lib/statement/howto with the names it
 * gives them, but for MariBank, which is `seabank` there.
 */
export const SAW_APPS = {
   gcash: 'GCash',
   maya: 'Maya',
   bpi: 'BPI',
   bdo: 'BDO',
   unionbank: 'UnionBank',
   landbank: 'Landbank',
   gotyme: 'GoTyme',
   cimb: 'CIMB',
   maribank: 'MariBank',
   metrobank: 'Metrobank',
   securitybank: 'Security Bank'
} as const;
export type SawApp = keyof typeof SAW_APPS;
/** The days one account of a send shows; last4 = the end of its number, when it is printed. */
export type AccountDays = DayRange & { days: number; last4?: string };

/**
 * What we saw on the newest send, for the fix card (@/lib/paperFaults). Fixed values only: never the model's own words, a name
 * or an amount. Every field is optional; without it the card says what the row already tells.
 */
export type PaperSaw = {
   /** The app or bank it comes from (a history, a locked PDF). */
   provider?: SawApp;
   /** A history: how it was sent, by whatever door. One PDF among the files = pdf. */
   as?: 'photos' | 'pdf';
   /** Its photos show the newest end of the list, or start in the middle of it; and the date the screen prints for it (`as_of`: no card says it yet). */
   top?: 'shown' | 'not_shown';
   as_of?: string;
   /** wrong_paper: what it is. `orders`: short_earnings. */
   kind?:
      | 'payslip'
      | 'history'
      | 'receipt'
      | 'home_screen'
      | 'orders'
      | 'id_card'
      | 'credit_card'
      | 'loan_schedule'
      | 'chat'
      | 'photo'
      | 'other';
   /** First and last day on it, YYYY-MM-DD. */
   from?: string;
   to?: string;
   /** old_history: a second list of this account stops on the same old day, so it most likely has nothing newer. That day. */
   quiet_since?: string;
   /** The newest file and the ones before it are counted together, so only the missing days are asked. Two months always are. */
   adds_up?: boolean;
   /** half_month: the days of each payslip we hold for that month. */
   slips?: DayRange[];
   /** half_month: the same payslip twice. */
   same?: true;
   shape?: 'one_screen' | 'one_day';
   /** short_history: `pages` = its last pages are not in the file, and `to` is the last day we have. */
   cut?: 'amounts' | 'top' | 'corners' | 'pages';
   /** short_history: one send with this many accounts of one bank or app, and the days of each. One month of ONE of them is needed. */
   accounts?: number;
   account_days?: AccountDays[];
   /** half_month: the payslips are of this many employers, and the days and number of payslips of each. A month of ONE of them is needed. */
   employers?: number;
   employer_slips?: Array<DayRange & { n: number }>;
   /** cut_off: the page numbers that are not in the file, out of how many. */
   pages?: { missing: number[]; of: number };
   /** no_money: `no_rows` = the page has its dates but no list of transactions. */
   /** unreadable: `covered` = the net pay on a payslip is covered or cut off; `low_res` = the picture is tiny, a copy. */
   why?: 'blur' | 'dark' | 'glare' | 'small' | 'file' | 'no_rows' | 'covered' | 'low_res';
   flow?: 'out_only' | 'small' | 'empty';
   /** Only when the own-name check already says so. */
   other_name?: true;
   /** garbled_print: it is a file, not a photo. */
   is_file?: true;
   /** locked_pdf: how many files are locked, and how many passwords were tried. */
   files?: number;
   tries?: number;
};

/** off: the form is exactly as before (switch off, test account, Indonesia, a pass). park: the proof guard is on. */
/** twoMonths: over this many dollars the history is two months; have = theirs already is (my_papers_for). */
export type MyPapers = { on: false } | { on: true; park: boolean; papers: Paper[]; twoMonths?: { over: number; have: boolean } };

/** The longest note next to a paper (public.save_paper_note keeps the same). */
export const PAPER_NOTE_MAX = 300;
/** my_paper_notes' answer: known papers with words in them, nothing else. Pure. */
export function parsePaperNotes(raw: unknown): Partial<Record<PaperId, string>> {
   const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
   const out: Partial<Record<PaperId, string>> = {};
   for (const id of PAPER_IDS) {
      const note = r[id];
      if (typeof note === 'string' && note.trim()) out[id] = note.trim().slice(0, PAPER_NOTE_MAX);
   }
   return out;
}
/** A note explains a paper, so its box is offered once something was sent (never in place of the paper). Pure. */
export const paperTakesNote = (paper: Pick<Paper, 'state'>): boolean => paper.state !== 'missing';

/** The papers each send goes through: the /documents read (income_documents) or the bill / GScore read. */
export type PaperRoute = { kind: 'document' } | { kind: 'card'; card: 'bill' | 'gscore' };
export const paperRoute = (id: PaperId): PaperRoute =>
   id === 'papers_bill' || id === 'papers_electric'
      ? { kind: 'card', card: 'bill' }
      : id === 'papers_gscore'
        ? { kind: 'card', card: 'gscore' }
        : { kind: 'document' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A server date (YYYY-MM-DD), or null. Pure. */
const dayOf = (v: unknown): string | null => {
   const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
   return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31 ? (v as string) : null;
};
/** "25 Nov" from 2026-11-25, as the server's hint says it (to_char FMDD Mon). Pure. */
export const dayMonthOf = (day: string): string => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** "3 Dec" stays on one line on a narrow card: the space in it does not break. For the screen only. Pure. */
export const keepDates = (text: string): string =>
   text
      .replace(/(\d{1,2}) (?=(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b)/g, '$1\u00a0')
      // "i-send", "mag-add": one word in Filipino, so a line never ends on "I-".
      .replace(/(?<![\p{L}\p{N}])((?:i|mag|nag|na|pag|paki|maka|naka)-)(?=\p{L})/giu, '$1\u2060')
      // "1 to 15 Dec": the first day never stands alone at the end of a line.
      .replace(/(\d{1,2}) (?=(?:to|hanggang) \d)/g, '$1\u00a0');

/** All of them as they should be, or none: then the question is answered in words. Pure. */
export const parseQuestionItems = (raw: unknown): QuestionItem[] | undefined => {
   if (!Array.isArray(raw) || !raw.length || raw.length > 6) return undefined;
   const items = raw.flatMap((x: unknown): QuestionItem[] => {
      const i = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
      const label = typeof i.label === 'string' ? i.label.trim() : '';
      return label && typeof i.amount === 'number' && i.amount > 0 && (i.want === 'left' || i.want === 'what')
         ? [{ label, amount: i.amount, want: i.want }]
         : [];
   });
   return items.length === raw.length ? items : undefined;
};

/** The open questions of one paper, or null when there are none we can show. Pure. */
export const parsePaperAsk = (raw: unknown): PaperAsk | null => {
   const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
   if (!r || typeof r.doc !== 'string' || !r.doc || !Array.isArray(r.open)) return null;
   const open = r.open.flatMap((item): PaperQuestion[] => {
      const q = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      if (typeof q.id !== 'string' || !q.id || typeof q.q !== 'string' || !q.q.trim()) return [];
      const items = parseQuestionItems(q.items);
      return [
         {
            id: q.id,
            q: q.q.trim(),
            kind: q.kind === 'photo' || q.kind === 'file' ? q.kind : 'text',
            ...(q.optional === true ? { optional: true as const } : {}),
            ...(items ? { items } : {})
         }
      ];
   });
   if (!open.length) return null;
   return {
      doc: r.doc,
      total: typeof r.total === 'number' && r.total >= open.length ? Math.round(r.total) : open.length,
      open,
      ...(r.again === true ? { again: true as const } : {})
   };
};

const SAW_KINDS = [
   'payslip',
   'history',
   'receipt',
   'home_screen',
   'orders',
   'id_card',
   'credit_card',
   'loan_schedule',
   'chat',
   'photo',
   'other'
] as const;
const SAW_SHAPES = ['one_screen', 'one_day'] as const;
const SAW_CUTS = ['amounts', 'top', 'corners', 'pages'] as const;
const SENT_AS = ['photos', 'pdf'] as const;
const LIST_TOPS = ['shown', 'not_shown'] as const;
const SAW_WHYS = ['blur', 'dark', 'glare', 'small', 'file', 'no_rows', 'covered', 'low_res'] as const;
/** Why a paper was refused, in one word: `saw.why` on a row, and beside the reason on /documents and a send link (server 20261231210000). */
export type SawWhy = (typeof SAW_WHYS)[number];
/** The server's word, or null: none, an older server, or one we do not know yet. Pure. */
export const sawWhy = (raw: unknown): SawWhy | null => oneOf(SAW_WHYS, raw) ?? null;
const SAW_FLOWS = ['out_only', 'small', 'empty'] as const;
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find((x) => x === v);
const countOf = (v: unknown, max = 50): number | undefined =>
   typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max ? v : undefined;

/** What we saw: the values we know, everything else is dropped. Undefined = nothing to say. Pure. */
export function parsePaperSaw(raw: unknown): PaperSaw | undefined {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
   const r = raw as Record<string, unknown>;
   const [from, to] = [dayOf(r.from), dayOf(r.to)];
   const slips = (Array.isArray(r.slips) ? r.slips : []).map((s: unknown) => {
      const x = s && typeof s === 'object' ? (s as Record<string, unknown>) : {};
      const [a, b] = [dayOf(x.from), dayOf(x.to)];
      return a && b && a <= b ? { from: a, to: b } : null;
   });
   const accounts = countOf(r.accounts, 10);
   const employers = countOf(r.employers, 5);
   const employerSlips = (Array.isArray(r.employer_slips) ? r.employer_slips : []).flatMap((a: unknown) => {
      const x = a && typeof a === 'object' ? (a as Record<string, unknown>) : {};
      const [first, last, n] = [dayOf(x.from), dayOf(x.to), countOf(x.n)];
      return first && last && first <= last && n ? [{ from: first, to: last, n }] : [];
   });
   const accountDays = (Array.isArray(r.account_days) ? r.account_days : []).flatMap((a: unknown): AccountDays[] => {
      const x = a && typeof a === 'object' ? (a as Record<string, unknown>) : {};
      const [first, last, days] = [dayOf(x.from), dayOf(x.to), countOf(x.days, 1100)];
      if (!first || !last || first > last || !days) return [];
      return [{ from: first, to: last, days, ...(typeof x.last4 === 'string' && /^\d{4}$/.test(x.last4) ? { last4: x.last4 } : {}) }];
   });
   const p = r.pages && typeof r.pages === 'object' ? (r.pages as Record<string, unknown>) : {};
   const of = countOf(p.of, 200);
   const missing = (Array.isArray(p.missing) ? p.missing : []).map((n: unknown) => countOf(n, of ?? 0));
   const saw: PaperSaw = {
      provider: oneOf(Object.keys(SAW_APPS) as SawApp[], r.provider),
      kind: oneOf(SAW_KINDS, r.kind),
      ...(from && to && from > to ? {} : { from: from ?? undefined, to: to ?? undefined }),
      quiet_since: dayOf(r.quiet_since) ?? undefined,
      adds_up: r.adds_up === true || undefined,
      // One payslip we can't read the days of = the others alone would be the wrong ask.
      slips: slips.length && slips.length <= 10 && slips.every((s) => s !== null) ? (slips as DayRange[]) : undefined,
      same: r.same === true || undefined,
      shape: oneOf(SAW_SHAPES, r.shape),
      cut: oneOf(SAW_CUTS, r.cut),
      accounts: accounts && accounts > 1 ? accounts : undefined,
      // One account we can't read the days of = the list is not whole: only how many there are.
      employers: employers && employers > 1 ? employers : undefined,
      employer_slips: employers && employers > 1 && employerSlips.length === employers ? employerSlips : undefined,
      account_days: accounts && accounts > 1 && accountDays.length === accounts ? accountDays : undefined,
      pages: of && missing.length && missing.every((n) => n !== undefined) ? { missing: missing as number[], of } : undefined,
      why: oneOf(SAW_WHYS, r.why),
      flow: oneOf(SAW_FLOWS, r.flow),
      other_name: r.other_name === true || undefined,
      is_file: r.is_file === true || undefined,
      as: oneOf(SENT_AS, r.as),
      top: oneOf(LIST_TOPS, r.top),
      as_of: dayOf(r.as_of) ?? undefined,
      files: countOf(r.files),
      tries: countOf(r.tries)
   };
   const known = Object.fromEntries(Object.entries(saw).filter(([, v]) => v !== undefined)) as PaperSaw;
   return Object.keys(known).length ? known : undefined;
}

const PAID = ['twice', 'month', 'week', 'day'] as const;
/** The payslips to send: all of them as they should be, or nothing (one alone would be the wrong ask). Pure. */
export function parsePayslipWant(raw: unknown): PayslipWant[] | undefined {
   if (!Array.isArray(raw) || !raw.length || raw.length > 2) return undefined;
   const want = raw.map((w: unknown): PayslipWant | null => {
      const x = w && typeof w === 'object' ? (w as Record<string, unknown>) : {};
      const [from, to] = [dayOf(x.from), dayOf(x.to)];
      return from && to && from < to ? { from, to, ...(x.have === true ? { have: true as const } : {}) } : null;
   });
   return want.every((w): w is PayslipWant => w !== null) ? want.sort((a, b) => (a.from < b.from ? 1 : -1)) : undefined;
}

/** When it came, how many files, and nothing else of it. A time we cannot read = nothing came. Pure. */
export function parsePaperReceived(raw: unknown): PaperReceived | undefined {
   const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
   const { at } = r;
   const count = countOf(r.files);
   if (typeof at !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}[\d:.+Z-]*$/.test(at) || Number.isNaN(Date.parse(at))) return undefined;
   return {
      at,
      ...(count ? { files: count } : {}),
      ...(r.unsure === true ? { unsure: true as const } : {})
   };
}

/** The server's answer, or null when it can't be read (an error: the request goes out and the backstop checks it). Pure. */
export function parseMyPapers(raw: unknown): MyPapers | null {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const r = raw as Record<string, unknown>;
   if (r.on === false) return { on: false };
   if (r.on !== true || !Array.isArray(r.papers)) return null;
   const papers: Paper[] = [];
   for (const item of r.papers) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      // A paper this app can't send has no row: the backstop asks for it on the link.
      if (!(PAPER_IDS as readonly string[]).includes(p.id as string)) continue;
      const state = (STATES as readonly string[]).includes(p.state as string)
         ? (p.state as PaperState)
         : p.done === true
           ? 'done'
           : 'missing';
      const ask = parsePaperAsk(p.ask);
      const window = p.id === 'papers_history' && state !== 'done' ? parseHistoryWindow(p.window) : null;
      const from = window && oneOf(Object.keys(SAW_APPS) as SawApp[], (p.window as Record<string, unknown>).app);
      const as = window && oneOf(SENT_AS, (p.window as Record<string, unknown>).as);
      const saw = state === 'not_enough' ? parsePaperSaw(p.saw) : undefined;
      const paid = p.id === 'papers_payslips' ? oneOf(PAID, p.paid) : undefined;
      const want = (paid === 'twice' || paid === 'month') && state !== 'done' ? parsePayslipWant(p.want) : undefined;
      const received = parsePaperReceived(p.received);
      const whose = p.id === 'papers_bill' || p.id === 'papers_electric' ? parseBillWhose(p.whose) : null;
      papers.push({
         id: p.id as PaperId,
         label: typeof p.label === 'string' ? p.label : '',
         hint: typeof p.hint === 'string' ? p.hint : '',
         state,
         code: state === 'not_enough' && (CODES as readonly string[]).includes(p.code as string) ? (p.code as PaperCode) : null,
         days: typeof p.days === 'number' && p.days > 0 && p.days < 1000 ? Math.round(p.days) : null,
         doc: typeof p.doc === 'string' && p.doc ? p.doc : null,
         ...(p.id === 'papers_bill' && p.kind === 'medical' ? { kind: 'medical' as const } : {}),
         ...(p.id === 'papers_pay_lands' || (p.id === 'papers_history' && p.from) ? { from: dayOf(p.from) } : {}),
         ...(p.id === 'papers_pay_lands' && (p.cash === 'offer' || p.cash === 'said') ? { cash: p.cash } : {}),
         ...(p.id === 'papers_electric' && (p.none === 'offer' || p.none === 'said') ? { none: p.none } : {}),
         ...(ask ? { ask } : {}),
         ...(whose ? { whose } : {}),
         ...(window ? { window: { ...window, ...(from ? { app: from } : {}), ...(as ? { as } : {}) } } : {}),
         ...(saw ? { saw } : {}),
         ...(paid ? { paid } : {}),
         ...(paid && p.paid_tap === true ? { paidTap: true as const } : {}),
         ...(want ? { want } : {}),
         ...(received ? { received } : {}),
         ...(p.checking === true ? { checking: true } : {})
      });
   }
   const two = r.two_months && typeof r.two_months === 'object' ? (r.two_months as Record<string, unknown>) : null;
   return {
      on: true,
      park: r.park === true,
      papers,
      ...(two && typeof two.over === 'number' && two.over > 0 ? { twoMonths: { over: two.over, have: two.have === true } } : {})
   };
}

/**
 * The two questions on every payslip: one answer, or one skip, is enough for a month (fileAsks.ts answeredBefore). Saved as an answer, so
 * the next payslip does not bring them back. The team reads it as it is.
 */
export const SKIPPED_ANSWER = '[Not the borrower’s words: they skipped this question.]';
export const SKIP_IS_AN_ANSWER: ReadonlySet<string> = new Set(['p1', 'p2']);

/** Its open questions that need an answer before the request can go out. Pure. */
export const paperMustAnswer = (x: Pick<Paper, 'ask'>): boolean => Boolean(x.ask?.open.some((q) => !q.optional));
/** The ones they may leave: with the request sent they count as skipped. Pure. */
export const paperMaySkip = (papers: readonly Paper[]): Array<{ doc: string; id: string }> =>
   papers.flatMap((p) => (p.ask ? p.ask.open.filter((q) => q.optional).map((q) => ({ doc: p.ask!.doc, id: q.id })) : []));

/** A question about it is open, or a newer send is still being read and may bring one. Pure. */
const paperAsks = (x: Pick<Paper, 'ask' | 'checking' | 'whose'>): boolean =>
   paperMustAnswer(x) || x.checking === true || Boolean(x.whose && !x.whose.who);

/** True when the form must stop on the papers step: the rule is on and some paper is not done, or we have a question. Pure. */
export const papersStepNeeded = (p: MyPapers | null | undefined): boolean =>
   Boolean(p && p.on && p.papers.some((x) => x.state !== 'done' || paperAsks(x)));

/**
 * May the request go out now? Every paper done; or every paper not done was SENT and our read failed or took
 * over 3 minutes (waiting_team) while the proof guard is on, so a person looks at it before it reaches the board.
 * With the guard off only "I'm paid in cash" and "no electric bill" go (they have nothing to send); another waiting paper can be sent again.
 * Nothing typed counts: only the server's states. Unknown (null) = yes: the papers check itself failed, and the
 * trigger + proof guard handle it. Our AI's questions about a paper are answered first (George, 2026-12-17). Pure.
 */
export function papersCanSend(p: MyPapers | null | undefined): boolean {
   if (!p || !p.on) return true;
   return p.papers.every((x) => !paperAsks(x) && (x.state === 'done' || (x.state === 'waiting_team' && (p.park || paperOnlySaid(x)))));
}

/** They told us they have nothing to send for it: a person decides, nothing is being read. Pure. */
export const paperOnlySaid = (p: Pick<Paper, 'cash' | 'none'>): boolean => p.cash === 'said' || p.none === 'said';

/** With the proof guard off a send we could not read holds the request back, so they can send it again. */
export const paperHeldBack = (paper: Pick<Paper, 'state' | 'checking' | 'cash' | 'none'>, park: boolean | undefined): boolean =>
   paper.state === 'waiting_team' && !park && !paperOnlySaid(paper);
/** The row has an upload button now (while nothing of it is being sent). */
export const paperTakesUpload = (paper: Pick<Paper, 'state' | 'checking' | 'cash' | 'none'>, park: boolean | undefined): boolean =>
   paper.state !== 'done' &&
   paper.state !== 'reading' &&
   paper.checking !== true &&
   (paper.state !== 'waiting_team' || paperHeldBack(paper, park));

/**
 * The papers we hold from them: done, or sent and with us. Not "I'm paid in cash" or "I don't have one": nothing was
 * sent there. Pure.
 */
export const papersWeHave = (p: MyPapers | null | undefined): Paper[] =>
   p && p.on ? p.papers.filter((x) => x.state === 'done' || (x.state === 'waiting_team' && !paperOnlySaid(x))) : [];

/** "I don't have one" shows on the electric bill row only, while it still needs something. Pure. */
export const paperOffersNone = (p: Pick<Paper, 'id' | 'state' | 'none'>): boolean =>
   p.id === 'papers_electric' && p.none === 'offer' && (p.state === 'missing' || p.state === 'not_enough');
/** Shorter than this says nothing (public.say_no_electric_bill keeps the same). */
export const NO_BILL_MIN = 3;
/** The longest reason with "I can't get this" (public.say_cant_get_paper keeps the same). */
export const PAPER_WHY_MAX = 240;
/** Their "I can't get this" is saved for the team in English ("Can't get this: why"). This is what follows it, null = another note. Pure. */
export const afterCantGet = (note: string): string | null => /^Can't get this(?=: | · |$)([^]*)$/.exec(note)?.[1] ?? null;

/** "I'm paid in cash" shows on the "Where your pay arrives" row only, while it still needs something, and the database takes it. Pure. */
export const paperOffersCash = (p: Pick<Paper, 'id' | 'state' | 'cash'>): boolean =>
   p.id === 'papers_pay_lands' && p.cash === 'offer' && (p.state === 'missing' || p.state === 'not_enough');

/** Keep asking the server while something is being read (or its pay landing is being worked out). Pure. */
export const papersStillReading = (p: MyPapers | null | undefined): boolean =>
   Boolean(p && p.on && p.papers.some((x) => x.state === 'reading' || x.checking === true));

/** Gentle polling: every 4 s for the first minute of reading, then every 10 s. Pure. */
export const papersPollMs = (readingForMs: number): number => (readingForMs < 60_000 ? 4_000 : 10_000);

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type PapersLanguage = 'en' | 'fil';

export const PAPERS_COPY = {
   en: {
      title: 'Before you send',
      subtitle: 'Send these and your request can go out.',
      have: 'We have this',
      reading: 'Reading…',
      waiting: 'Sent. Our team will check it.',
      waitingHold: 'Sent. Our team will check it first.',
      upload: 'Add photo or PDF',
      uploadAgain: 'Send a new one',
      uploading: 'Sending…',
      send: 'Send request',
      sendVerify: 'Verify ID & send request',
      cantGet: 'I can’t get this',
      cantGetWhich: 'Which one can’t you get?',
      cantGetWhy: 'Why can’t you get it?',
      cantGetExample: 'Example: My boss doesn’t give payslips',
      cantGetSend: 'Tell the team',
      // What is true after they told us (src/lib/cantGet.ts). Never "we will write to you": nothing sends that.
      cantGetStill: 'You still need this paper to send your request.',
      cantGetRead: 'Our team can read why you can’t get it.',
      cantGetGuide: 'Here is how to get it, step by step.',
      cantGetGoes: 'Your request can go out without it.',
      cantGetLook: 'Our team looks at it first.',
      cantGetOthers: 'The other papers are still needed.',
      cantGetTold: 'You told us you can’t get it.',
      cantGetChat: 'Tell us there which paper you can’t get. It is still needed here.',
      cashTold: 'You told us you’re paid in cash.',
      cashShot: 'You told us you’re paid in cash. We still need one thing:',
      noBillTold: 'You told us how you pay for electricity.',
      notNeeded: 'Not needed now',
      keptLimit: 'You keep your limit. No papers needed now.',
      cantGetFacebook: 'Message us on Facebook',
      otherTitle: 'Send something else',
      otherHint: {
         papers_payslips: 'For example a service record, a work contract or a COE',
         papers_pay_lands: 'For example a passbook page or a letter from your employer',
         papers_bill: 'For example a receipt, or a photo of what you need to pay',
         papers_gscore: 'For example your limit in another loan app'
      },
      otherWhat: 'What is it?',
      otherExample: 'Example: Employment Service Record',
      otherAdd: 'Add photo or PDF',
      otherCamera: 'Photos don’t open here. Take a photo instead',
      otherSend: 'Send this instead',
      otherSaved: 'Thank you! Our team will look at it.',
      otherNothing: 'I have nothing else to send',
      keepOr: 'Or keep the limit you have',
      keepLine: 'No more documents. Your limit stays the same.',
      keepButton: 'Keep my limit',
      paidCash: 'I’m paid in cash',
      noBill: 'I don’t have one',
      lastBillAsk: 'Last month’s bill is fine too.',
      lastBillAdd: 'Add last month’s bill',
      lastBillNo: 'I don’t have that one either',
      noBillAsk: 'How do you pay for electricity, and how much a month?',
      noBillExample: 'Example: I pay my landlord ₱800',
      noBillSend: 'Send',
      back: 'Change my request',
      tooMany: 'Too many sends today. Try again tomorrow.',
      sendFailed: 'That didn’t send. Try again.',
      tooManyFiles: 'Too many files at once. Send up to 100, then the rest.',
      uploadingOf: (n: number, total: number) => `Sending ${n} of ${total}…`,
      tooBig: 'That file is too big. Send one under 10 MB.',
      password: 'GCash number or password',
      openPdf: 'Open',
      addNote: 'Add a note',
      editNote: 'Change',
      saveNote: 'Save',
      noteLabel: 'A note for our team',
      noteExample: 'Example: My pay was late this month',
      wrongPassword: (left: number) =>
         left > 0 ? `That didn’t open it. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'That didn’t open it. Send screenshots instead.',
      platformPay: 'Paid on Deel or Upwork? Send 2–3 months of payments.',
      answerLabel: 'Your answer',
      answerHint: 'Type your answer',
      answerHintFile: 'Can’t send it? Tell us why',
      answerSend: 'Send answer',
      addScreenshot: 'Add screenshot',
      noScreenshot: 'I don’t have this',
      addFiles: 'Add files'
   },
   // FIL: native check
   fil: {
      title: 'Bago mo i-send',
      subtitle: 'I-send ang mga ito para matuloy ang request mo.',
      have: 'Meron na kami nito',
      reading: 'Chine-check…',
      waiting: 'Na-send na. Titingnan ito ng team namin.',
      waitingHold: 'Na-send na. Titingnan muna ito ng team namin.',
      upload: 'Mag-add ng photo o PDF',
      uploadAgain: 'Mag-send ng bago',
      uploading: 'Sine-send…',
      send: 'I-send ang request',
      sendVerify: 'I-verify ang ID at ipadala',
      cantGet: 'Wala akong ganito',
      cantGetWhich: 'Alin ang hindi mo makuha?',
      cantGetWhy: 'Bakit hindi mo ito makuha?',
      cantGetExample: 'Halimbawa: Hindi nagbibigay ng payslip ang boss ko',
      cantGetSend: 'Sabihin sa team',
      // FIL: native check, these thirteen
      cantGetStill: 'Kailangan mo pa rin ito para ma-send ang request mo.',
      cantGetRead: 'Mababasa ng team namin kung bakit hindi mo ito makuha.',
      cantGetGuide: 'Ito ang paraan para makuha ito, isa-isang hakbang.',
      cantGetGoes: 'Puwedeng matuloy ang request mo kahit wala ito.',
      cantGetLook: 'Titingnan muna ito ng team namin.',
      cantGetOthers: 'Kailangan pa rin ang ibang papers.',
      cantGetTold: 'Sinabi mo na hindi mo ito makuha.',
      cantGetChat: 'Sabihin doon kung aling papel ang hindi mo makuha. Kailangan pa rin ito dito.',
      cashTold: 'Sinabi mo na cash ang sahod mo.',
      cashShot: 'Sinabi mo na cash ang sahod mo. May isa pa kaming kailangan:',
      noBillTold: 'Sinabi mo kung paano mo binabayaran ang kuryente.',
      notNeeded: 'Hindi na kailangan ngayon',
      keptLimit: 'Pareho pa rin ang limit mo. Wala nang kailangang papers ngayon.',
      cantGetFacebook: 'I-message kami sa Facebook',
      // FIL: NEEDS A NATIVE SPEAKER CHECK
      otherTitle: 'Mag-send ng iba',
      otherHint: {
         papers_payslips: 'Halimbawa: service record, kontrata sa trabaho o COE',
         papers_pay_lands: 'Halimbawa: page ng passbook o sulat mula sa employer mo',
         papers_bill: 'Halimbawa: resibo, o photo ng kailangan mong bayaran',
         papers_gscore: 'Halimbawa: ang limit mo sa ibang loan app'
      },
      otherWhat: 'Ano ito?',
      otherExample: 'Halimbawa: Employment Service Record',
      otherAdd: 'Mag-add ng photo o PDF',
      otherCamera: 'Hindi mabuksan ang photos dito. Mag-picture na lang',
      otherSend: 'Ito ang i-send',
      otherSaved: 'Salamat! Titingnan ito ng team namin.',
      otherNothing: 'Wala akong ibang mase-send',
      keepOr: 'O panatilihin ang limit mo ngayon',
      keepLine: 'Wala nang documents. Hindi magbabago ang limit mo.',
      keepButton: 'Panatilihin ang limit ko',
      paidCash: 'Cash ang sahod ko',
      noBill: 'Wala akong electric bill',
      lastBillAsk: 'Okay lang din ang bill noong nakaraang buwan.',
      lastBillAdd: 'I-add ang bill noong nakaraang buwan',
      lastBillNo: 'Wala rin ako niyan',
      noBillAsk: 'Paano mo binabayaran ang kuryente, at magkano kada buwan?',
      noBillExample: 'Halimbawa: ₱800 sa landlord ko',
      noBillSend: 'I-send',
      back: 'Baguhin ang request',
      tooMany: 'Marami ka nang na-send ngayon. Subukan ulit bukas.',
      sendFailed: 'Hindi na-send. Subukan ulit.',
      tooManyFiles: 'Masyadong maraming file. Mag-send ng hanggang 100, tapos ang natitira.',
      uploadingOf: (n: number, total: number) => `Sine-send ang ${n} sa ${total}…`,
      tooBig: 'Masyadong malaki ang file. Mag-send ng mas maliit sa 10 MB.',
      password: 'GCash number o password',
      openPdf: 'Buksan',
      addNote: 'Mag-add ng note',
      editNote: 'Baguhin',
      saveNote: 'I-save',
      noteLabel: 'Note para sa team namin',
      noteExample: 'Halimbawa: Na-late ang sahod ko ngayong buwan',
      wrongPassword: (left: number) =>
         left > 0 ? `Hindi nabuksan. ${left} na subok pa.` : 'Hindi nabuksan. Screenshots na lang ang i-send.',
      platformPay: 'Sa Deel o Upwork ang sahod mo? I-send ang 2–3 buwan ng payments.',
      answerLabel: 'Sagot mo',
      answerHint: 'I-type ang sagot mo',
      answerHintFile: 'Hindi ma-send? Sabihin kung bakit',
      answerSend: 'I-send ang sagot',
      addScreenshot: 'Mag-add ng screenshot',
      noScreenshot: 'Wala ako nito',
      addFiles: 'Mag-add ng files'
   }
} as const;

// The server sends English labels and hints; the Filipino ones by the same words.
// FIL: native check
const FIL_TEXT: Record<string, string> = {
   'One month of GCash or bank history': 'Isang buwan ng GCash o bank history',
   'Two months of GCash or bank history': 'Dalawang buwan ng GCash o bank history',
   'From the same GCash as last time: all of the last 30 days, with the dates showing':
      'Mula sa parehong GCash tulad ng dati: buong huling 30 araw, kita ang mga petsa',
   'From the same Maya as last time: all of the last 30 days, with the dates showing':
      'Mula sa parehong Maya tulad ng dati: buong huling 30 araw, kita ang mga petsa',
   'Screenshots or a PDF of the last 30 days, with the dates showing': 'Screenshots o PDF ng huling 30 araw, kita ang mga petsa',
   'The last 30 days, or last month’s full statement, with the dates showing':
      'Huling 30 araw, o buong statement ng nakaraang buwan, kita ang mga petsa',
   'Payslips for the whole month': 'Payslips ng buong buwan',
   'Paid twice a month? Send both payslips. A COE with your pay also works':
      'Dalawang beses kada buwan ang sahod? I-send ang dalawang payslip. Puwede rin ang COE na may sahod mo',
   'Proof of what you earn': 'Patunay ng kinikita mo',
   'Your earnings or payout screen, or your sales records for the month': 'Screen ng kita o payout mo, o sales records mo ngayong buwan',
   'The bill': 'Ang bill',
   'The prescription or hospital bill': 'Ang reseta o hospital bill',
   'A photo of what this loan will pay for': 'Photo ng babayaran ng loan na ito',
   'A photo of the bill this loan will pay': 'Photo ng bill na babayaran ng loan na ito',
   'Your electric bill': 'Ang electric bill mo',
   'A clearer proof of income': 'Mas malinaw na proof of income',
   'The newest one, whole page. Another name on it is fine': 'Ang pinakabago, buong page. Okay lang kung ibang pangalan ang nakalagay',
   'The newest one, whole page': 'Ang pinakabago, buong page',
   'Your latest payslip': 'Ang pinakabagong payslip mo',
   'Your GScore': 'Ang GScore mo',
   'A screenshot of the GScore screen in your GCash app': 'Screenshot ng GScore sa GCash app mo',
   'Where your pay arrives': 'Kung saan pumapasok ang sahod mo',
   'The history of the account your pay goes into, showing your last payday':
      'History ng account kung saan pumapasok ang sahod mo, kita ang huling sahod',
   'The history of the account your pay goes into, showing your last payday. Paid in cash? Tap “I don’t have this” and tell us':
      'History ng account kung saan pumapasok ang sahod mo, kita ang huling sahod. Cash ang sahod? I-tap ang “Wala ako nito” at sabihin sa amin',
   'Who made the betting payments?': 'Sino ang gumawa ng mga bayad sa betting?',
   'About some payments in your history': 'Tungkol sa ilang bayad sa history mo',
   'Where the money for these payments came from': 'Kung saan galing ang pera para sa mga bayad na ito',
   'Sign your promise': 'Pirmahan ang pangako mo',
   'Read it, then type your full name.': 'Basahin ito, tapos i-type ang buong pangalan mo.',
   'Read and sign your agreement': 'Basahin at pirmahan ang kasunduan mo',
   'Some payments in your history went out to apps and sites. Tell us what they were for, and who uses this account.':
      'May ilang bayad sa history mo na napunta sa mga app at site. Sabihin sa amin kung para saan ang mga iyon, at kung sino ang gumagamit ng account na ito.',
   'Some payments in your history went out to apps and sites. Show us where that money came from: receipts, or your chats with the people who sent it.':
      'May ilang bayad sa history mo na napunta sa mga app at site. Ipakita sa amin kung saan galing ang perang iyon: mga resibo, o chat mo sa mga taong nagpadala.',
   'It is about betting. Read it, then type your full name.': 'Tungkol ito sa betting. Basahin ito, tapos i-type ang buong pangalan mo.',
   'One more thing for our team': 'Isa pang bagay para sa team namin'
};
// "…from 30 Nov to today" carries the payday, so it is matched by its words, not looked up.
// FIL: native check
const PAY_FROM =
   /^The history of the account your pay goes into, from (\d{1,2} [A-Z][a-z]{2}) to today(\. Paid in cash\? Tap “I don’t have this” and tell us)?$/;
// The account they named on the "How do you get paid?" card: "The history of your BPI, from 30 Nov to today".
// FIL: native check
const YOUR_PAY_FROM = /^The history of your (.{2,40}), from (\d{1,2} [A-Z][a-z]{2}) to today$/;
// They tapped "I'm paid in cash" but had named a bank before (app_private.cash_screenshot_ask): "A screenshot of your BDO showing
// your pay for 30 Nov".
// FIL: native check
const PAY_SCREENSHOT = /^A screenshot of your (.{2,40}) showing your pay for (\d{1,2} [A-Z][a-z]{2})$/;
/** The "Where your pay arrives" row asks for that one screenshot now. Pure. */
export const asksPayScreenshot = (hint: string): boolean => PAY_SCREENSHOT.test(hint);
// Over $20 the history is two months. Signed a betting limit: from the same app as last time.
// FIL: native check
const TWO_FROM = /^From (\d{1,2} [A-Z][a-z]{2}) to today, or the last two months’ full statements$/;
const SAME_FROM = /^From the same (GCash|Maya) as last time, from (\d{1,2} [A-Z][a-z]{2}) to today$/;
// The team's own ask, with the day it starts (proofRequests.ts payAccountHint).
// FIL: native check
const PAY_ACCOUNT_FROM = /^GCash, Maya or your bank\. Every day from ([A-Z][a-z]{2} \d{1,2}) to today, with the dates showing\.$/;
// The payslips we hold and the one still missing: the sentence of the payslip's own question (incomeDocs.ts otherHalfQuestion, "p0").
// The papers rule puts the same English sentence on its link row (app_private.payslip_half_words, 20261230064000). The Filipino
// words below are those of otherHalfQuestion: keep the two word for word the same.
// FIL: native check
const HALF_NEED =
   /^We (already )?have your payslips? for (.{3,120}?)(, so please don’t send (?:them|it) again)?\. We still need the one for (.{3,40})\. No payslip for those days\? Just tell us why\.$/;
const HALF_OTHER =
   /^We have your payslips? for (.{3,120})\. If you are paid twice a month, please send the other payslip too, so we can count your full month\.$/;
/** "Dec 1–15, Dec 16–31 and Jan 1–15": the last "and" in Filipino. Pure. */
const filDays = (list: string) => list.replace(/ and (?!.* and )/, ' at ');
// The betting question names the site it saw (betting_business_proof).
// FIL: native check
// Up to four names of up to 40 letters each.
const BETS_SEEN = /^We saw payments to (.{2,170}) in your history\. If they were for your customers, show us/;
// The question before it: who made them (betting_explain_contract).
// FIL: native check
const BETS_WHO = /^We saw payments to (.{2,170}) in your history\. Tell us who made them/;
/** The account that row asks for by name (what they said on the "How do you get paid?" card), or null. Pure. */
export const payAccountAsked = (p: Pick<Paper, 'id' | 'state' | 'hint'>): string | null =>
   p.id === 'papers_pay_lands' && (p.state === 'missing' || p.state === 'not_enough') ? (YOUR_PAY_FROM.exec(p.hint)?.[1] ?? null) : null;
// The hints with a name inside, in the languages the page translates. The page's own list knows them only for GCash, Maya and
// "betting sites", so those (and every other text) go out in English and are swapped there.
const NAMED_TEXT: Record<
   OtherLanguage,
   {
      account: (name: string, from: string) => string;
      screenshot: (name: string, payday: string) => string;
      betsSeen: (names: string) => string;
      betsWho: (names: string) => string;
   }
> = {
   id: {
      account: (name, from) => `Riwayat ${name} kamu, dari ${from} sampai hari ini`,
      screenshot: (name, payday) => `Screenshot ${name} kamu yang menunjukkan gajimu untuk ${payday}`,
      betsSeen: (names) =>
         `Kami melihat pembayaran ke ${names} di riwayatmu. Kalau itu untuk pelangganmu, tunjukkan bahwa mereka yang mengirimimu uangnya: struk GCash atau chat kamu dengan mereka.`,
      betsWho: (names) =>
         `Kami melihat pembayaran ke ${names} di riwayatmu. Beri tahu kami siapa yang melakukannya, dan siapa lagi yang memakai akun ini. Kalau itu kamu, bilang saja.`
   },
   th: {
      account: (name, from) => `ประวัติ ${name} ของคุณ ตั้งแต่ ${from} ถึงวันนี้`,
      screenshot: (name, payday) => `ภาพหน้าจอ ${name} ของคุณที่เห็นเงินเดือนของวันที่ ${payday}`,
      betsSeen: (names) =>
         `เราเห็นการจ่ายเงินให้ ${names} ในประวัติของคุณ ถ้าเป็นการจ่ายแทนลูกค้า แสดงให้เราเห็นว่าลูกค้าส่งเงินให้คุณ: ใบเสร็จ GCash หรือแชทของคุณกับลูกค้า`,
      betsWho: (names) =>
         `เราเห็นการจ่ายเงินให้ ${names} ในประวัติของคุณ บอกเราว่าใครเป็นคนจ่าย และมีใครอีกบ้างที่ใช้บัญชีนี้ ถ้าเป็นคุณเอง ก็บอกเราได้เลย`
   },
   vi: {
      account: (name, from) => `Lịch sử ${name} của bạn, từ ${from} đến hôm nay`,
      screenshot: (name, payday) => `Ảnh chụp màn hình ${name} của bạn cho thấy lương ngày ${payday}`,
      betsSeen: (names) =>
         `Chúng tôi thấy các khoản thanh toán cho ${names} trong lịch sử của bạn. Nếu là trả giúp khách hàng, hãy cho chúng tôi thấy họ đã gửi tiền cho bạn: biên lai GCash hoặc tin nhắn của bạn với họ.`,
      betsWho: (names) =>
         `Chúng tôi thấy các khoản thanh toán cho ${names} trong lịch sử của bạn. Hãy cho chúng tôi biết ai đã thực hiện, và còn ai dùng tài khoản này. Nếu là bạn, cứ nói vậy.`
   }
};
const namedText = (text: string, lang: OtherLanguage): string => {
   const yours = YOUR_PAY_FROM.exec(text);
   if (yours) return NAMED_TEXT[lang].account(yours[1], dayMonthWords(yours[2], lang));
   const shot = PAY_SCREENSHOT.exec(text);
   if (shot) return NAMED_TEXT[lang].screenshot(shot[1], dayMonthWords(shot[2], lang));
   const bets = BETS_SEEN.exec(text) ?? BETS_WHO.exec(text);
   if (!bets || bets[1] === 'betting sites') return text;
   return BETS_SEEN.test(text) ? NAMED_TEXT[lang].betsSeen(bets[1]) : NAMED_TEXT[lang].betsWho(bets[1]);
};
/** `locale` = the page's language: a text with a name inside has its own words in Indonesian, Thai and Vietnamese. Pure. */
export const paperText = (text: string, lang: PapersLanguage, locale?: string | null): string => {
   const other = lang === 'fil' ? null : otherLanguage(locale);
   if (other) return namedText(text, other);
   if (lang !== 'fil') return text;
   const yours = YOUR_PAY_FROM.exec(text);
   if (yours) return `History ng ${yours[1]} mo, mula ${yours[2]} hanggang ngayon`;
   const shot = PAY_SCREENSHOT.exec(text);
   if (shot) return `Screenshot ng ${shot[1]} mo, kita ang sahod mo para sa ${shot[2]}`;
   const from = PAY_FROM.exec(text);
   if (from) {
      const cash = from[2] ? '. Cash ang sahod? I-tap ang “Wala ako nito” at sabihin sa amin' : '';
      return `History ng account kung saan pumapasok ang sahod mo, mula ${from[1]} hanggang ngayon${cash}`;
   }
   const two = TWO_FROM.exec(text);
   if (two) return `Mula ${two[1]} hanggang ngayon, o buong statements ng huling dalawang buwan`;
   const same = SAME_FROM.exec(text);
   if (same) return `Mula sa parehong ${same[1]} tulad ng dati, mula ${same[2]} hanggang ngayon`;
   const bets = BETS_SEEN.exec(text);
   if (bets)
      return `May nakita kaming bayad sa ${bets[1]} sa history mo. Kung para sa mga customer mo iyon, ipakita na sila ang nagpadala ng pera: GCash receipts o chats ninyo.`;
   const who = BETS_WHO.exec(text);
   if (who)
      return `May nakita kaming bayad sa ${who[1]} sa history mo. Sabihin sa amin kung sino ang gumawa ng mga ito, at kung sino pa ang gumagamit ng account na ito. Kung ikaw, sabihin mo lang.`;
   const team = PAY_ACCOUNT_FROM.exec(text);
   if (team) return `GCash, Maya o bank mo. Bawat araw mula ${team[1]} hanggang ngayon, kita ang mga petsa.`;
   const halfNeed = HALF_NEED.exec(text);
   if (halfNeed)
      return `Nasa amin na ang payslip mo para sa ${filDays(halfNeed[2])}${halfNeed[3] ? ', kaya huwag mo nang i-send ulit' : ''}. Kailangan pa namin ang para sa ${halfNeed[4]}. Wala kang payslip sa mga araw na iyon? Sabihin lang sa amin kung bakit.`;
   const halfOther = HALF_OTHER.exec(text);
   if (halfOther)
      return `Nasa amin na ang payslip mo para sa ${filDays(halfOther[1])}. Kung dalawang beses ang sahod mo sa isang buwan, paki-send din ang isa pang payslip para mabilang namin ang buong buwan.`;
   return FIL_TEXT[text] ?? text;
};

/**
 * People with a job are asked for payslips; one paid through Deel or Upwork has none, so the row says what to send
 * instead, until the paper is in. Pure.
 */
export const paperTakesPlatformPay = (p: Pick<Paper, 'id' | 'label' | 'state' | 'code'>): boolean =>
   p.id === 'papers_payslips' &&
   p.label === 'Payslips for the whole month' &&
   (p.state === 'missing' || (p.state === 'not_enough' && p.code === 'wrong_paper'));

/** Many small holes: the whole of it says it better than a list of dates. Pure. */
export const fewRanges = (ranges: DayRange[]): DayRange[] =>
   ranges.length > 2 ? [{ from: ranges[0].from, to: ranges[ranges.length - 1].to }] : ranges;

/** "Now add 23 Oct to 22 Nov.": two months are asked and we have some of them. Null = nothing seen yet. Pure. */
export function missingDaysLine(
   paper: Pick<Paper, 'id' | 'label' | 'hint' | 'from' | 'window'>,
   lang: PapersLanguage,
   locale?: string | null
): string | null {
   if (!isTwoMonths(paper) || !paper.window) return null;
   const { ranges, today, rest } = daysToSend(paper);
   if (!rest) return null;
   const and = lang === 'fil' ? ' at ' : ' and ';
   const list = fewRanges(ranges);
   const other = lang === 'fil' ? null : otherLanguage(locale);
   if (other) return addNowIn(list, today, sameApp(paper.hint), other);
   return TWO_MONTHS_COPY[lang].addNow(list.map((r) => rangeWords(r, today, lang)).join(and), sameApp(paper.hint));
}

/**
 * What we saw on a history that says more than "too few days" or "no money" (server 20261231150000, found with made-up test papers), or
 * null. In this order: several accounts in one send are never a month, whatever their days; then pages that are not in the file; then
 * screenshots that start below the top of the list, while the newest days are among the missing ones. summary = a page without its
 * list. And from the second set (20261231160000): payslips of several employers, never a month together, whatever their days; and two
 * reasons a paper could not be read that ask for something else than "a clearer one". The card (paperFaults) and the one-line fix
 * (paperFixLine) read this same rule. Pure.
 */
export type SawFind = 'accounts' | 'pages' | 'middle' | 'summary' | 'employers' | 'covered' | 'low_res';
export function sawFind(paper: Pick<Paper, 'id' | 'code' | 'saw' | 'window'>): SawFind | null {
   const { id, code, saw, window: held } = paper;
   if (!saw) return null;
   if (code === 'unreadable') return saw.why === 'covered' || saw.why === 'low_res' ? saw.why : null;
   if (code === 'half_month') return id === 'papers_payslips' && saw.employers ? 'employers' : null;
   if (id !== 'papers_history') return null;
   if (code === 'no_money') return saw.why === 'no_rows' ? 'summary' : null;
   if (code !== 'short_history') return null;
   if (saw.accounts) return 'accounts';
   if (saw.cut === 'pages' && saw.to) return 'pages';
   const newest = held?.seen
      .map((r) => r.to)
      .sort()
      .at(-1);
   return saw.top === 'not_shown' && (!held || !newest || newest < held.to) ? 'middle' : null;
}
/** The same in one line, for a row without its card. Whole sentences without numbers: the pages in other languages translate them. */
const SAW_LINE: Record<SawFind, Record<PapersLanguage, string>> = {
   employers: {
      en: 'These payslips are from more than one employer. Send the other one of the job you have now.',
      fil: 'Magkaibang employer ang mga payslip na ito. I-send ang isa pa ng trabaho mo ngayon.' // FIL: native check
   },
   covered: {
      en: 'Part of this is covered. Take the photo again with nothing over the numbers.',
      fil: 'May natatakpan dito. Kunan ulit nang walang takip ang mga numero.' // FIL: native check
   },
   low_res: {
      en: 'This picture is too small to read. Send the screenshot itself, not a copy.',
      fil: 'Masyadong maliit ang picture na ito. I-send ang mismong screenshot, hindi kopya.' // FIL: native check
   },
   accounts: {
      en: 'This is more than one account. Send the rest of the one you use most.',
      fil: 'Higit sa isang account ito. I-send ang kulang ng account na pinakagamit mo.' // FIL: native check
   },
   pages: {
      en: 'Some pages are missing. Send every page.',
      fil: 'May kulang na page. I-send ang lahat ng page.' // FIL: native check
   },
   middle: {
      en: 'Your screenshots start in the middle. Scroll to the top and start there.',
      fil: 'Wala ang itaas ng listahan mo. Pumunta sa pinakataas at doon magsimula.' // FIL: native check
   },
   summary: {
      en: 'This page has no list of transactions. Send every page.',
      fil: 'Walang listahan sa page na ito. I-send ang lahat ng page.' // FIL: native check
   }
};

/**
 * Five things that are never the one we asked for, whatever the row (server 20261231170000; `photo`, no paper at all, 20261231200000): the card says what it is, why it cannot
 * stand in, and what the row asks. null = any other wrong paper, or a row whose own words already fit (a bill, a GScore). Pure.
 */
export type WrongKind = 'id_card' | 'credit_card' | 'loan_schedule' | 'chat' | 'photo';
const WRONG_KINDS: ReadonlySet<string | undefined> = new Set<WrongKind>(['id_card', 'credit_card', 'loan_schedule', 'chat', 'photo']);
const MONEY_ROWS: ReadonlySet<PaperId> = new Set<PaperId>(['papers_history', 'papers_payslips', 'papers_pay_lands']);
export const wrongKind = ({ id, code, saw }: Pick<Paper, 'id' | 'code' | 'saw'>): WrongKind | null =>
   code === 'wrong_paper' && MONEY_ROWS.has(id) && WRONG_KINDS.has(saw?.kind) ? (saw?.kind as WrongKind) : null;
/** What it is. `id_card` is any ID (the server gives a company, school or national ID the same word). FIL: native check */
const WRONG_KIND_IS: Record<WrongKind, Record<PapersLanguage, string>> = {
   id_card: { en: 'This is an ID', fil: 'ID ito' },
   credit_card: { en: 'This is a credit card bill', fil: 'Credit card bill ito' },
   loan_schedule: { en: 'This is a loan schedule', fil: 'Schedule ito ng loan' },
   chat: { en: 'This is a chat', fil: 'Chat ito' },
   // Never who or what is on it, and never as if photos were not allowed: most papers come as a photo.
   photo: { en: 'There’s no paper in this picture', fil: 'Walang papel sa picture na ito' }
};
/** The title, the card's line (why it cannot stand in, then what to send), and only what to send, for a row without its card. Pure. */
export function wrongKindWords(
   kind: WrongKind,
   { id, label }: { id: PaperId; label?: string },
   lang: PapersLanguage
): { title: string; line: string; send: string } {
   const fil = lang === 'fil';
   const earnings = label === 'Proof of what you earn';
   const send =
      id === 'papers_history'
         ? fil
            ? 'I-send ang GCash o bank history mo.' // FIL: native check
            : 'Send your GCash or bank history.'
         : id === 'papers_pay_lands'
           ? fil
              ? 'I-send ang account kung saan pumapasok ang sahod mo.' // FIL: native check
              : 'Send the account your pay goes into.'
           : earnings
             ? fil
                ? 'I-send ang earnings o sales mo.'
                : 'Send your earnings or sales.'
             : fil
               ? 'I-send ang payslips mo.'
               : 'Send your payslips.';
   const money = id === 'papers_history';
   if (kind === 'photo') {
      const payslip = id === 'papers_payslips' && !earnings;
      const take = fil ? 'Kunan ng photo ang payslip mo, o i-send ang file.' : 'Take a photo of your payslip, or send the file.'; // FIL: native check
      return { title: WRONG_KIND_IS.photo[lang], line: payslip ? take : send, send };
   }
   const why = {
      id_card: money
         ? fil
            ? 'Hindi nito pinapakita ang pera mo.' // FIL: native check
            : 'It doesn’t show your money.'
         : earnings
           ? fil
              ? 'Hindi nito pinapakita ang kita mo.' // FIL: native check
              : 'It doesn’t show what you earn.'
           : fil
             ? 'Hindi nito pinapakita ang sahod mo.' // FIL: native check
             : 'It doesn’t show your pay.',
      credit_card: fil
         ? 'Gastos mo ang nandito, hindi ang kita mo.' // FIL: native check
         : 'It shows what you spent, not what you earn.',
      loan_schedule: fil
         ? 'Babayaran mo ang nandito, hindi ang kita mo.' // FIL: native check
         : 'It shows what you owe, not what you earn.',
      chat: money
         ? fil
            ? 'Hindi makikita sa chat ang pera mo.' // FIL: native check
            : 'A chat can’t show your money.'
         : earnings
           ? fil
              ? 'Hindi makikita sa chat ang kita mo.' // FIL: native check
              : 'A chat can’t show what you earn.'
           : fil
             ? 'Hindi makikita sa chat ang sahod mo.' // FIL: native check
             : 'A chat can’t show your pay.'
   }[kind];
   return { title: WRONG_KIND_IS[kind][lang], line: `${why} ${send}`, send };
}

/** The ONE thing to fix, in plain words, for a paper that was read but is not enough. Pure. */
export function paperFixLine(
   paper: Pick<Paper, 'id' | 'code' | 'days' | 'kind' | 'from' | 'window' | 'saw'> & { label?: string; hint?: string },
   lang: PapersLanguage,
   locale?: string | null
): string {
   const fil = lang === 'fil';
   const find = sawFind(paper);
   if (find) return SAW_LINE[find][lang];
   const wrong = wrongKind(paper);
   if (wrong) {
      const { title, send } = wrongKindWords(wrong, paper, lang);
      return `${title}. ${send}`;
   }
   // Sellers and gig workers are asked for "Proof of what you earn", not payslips.
   const earnings = paper.id === 'papers_payslips' && paper.label === 'Proof of what you earn';
   switch (paper.code) {
      case 'short_history':
         // Two months are asked (history_two_months): all the files they sent count together.
         if (paper.id === 'papers_history' && paper.from) {
            const rest = missingDaysLine(
               { id: paper.id, label: paper.label ?? '', hint: paper.hint ?? '', from: paper.from, window: paper.window },
               lang,
               locale
            );
            if (rest) return rest;
            if (!paper.days)
               return fil
                  ? `Wala pa rito ang mga petsang kailangan. I-send mula ${dayMonthOf(paper.from)} hanggang ngayon.` // FIL: native check
                  : `The dates we need aren’t on this. Send it from ${dayMonthOf(paper.from)} to today.`;
            return fil
               ? `${paper.days} araw pa lang ang kita namin. I-send mula ${dayMonthOf(paper.from)} hanggang ngayon.` // FIL: native check
               : `We see ${paper.days} days so far. Send it from ${dayMonthOf(paper.from)} to today.`;
         }
         if (paper.days)
            return fil
               ? `${paper.days} araw lang ito. I-send ang huling 30 araw, o ang buong nakaraang buwan.`
               : `This shows ${paper.days} days. Send the last 30 days, or all of last month.`;
         return fil
            ? 'Kulang ang araw nito. I-send ang huling 30 araw, o ang buong nakaraang buwan.'
            : 'This is too short. Send the last 30 days, or all of last month.';
      case 'old_history':
         if (paper.id === 'papers_payslips')
            return earnings
               ? fil
                  ? 'Luma na ito. I-send ang kita mo ngayong buwan.'
                  : 'This is too old. Send this month’s earnings.'
               : fil
                 ? 'Luma na ito. I-send ang pinakabagong payslips mo.'
                 : 'This is too old. Send your latest payslips.';
         // "Where your pay arrives": it must reach from their payday to today, not the last 30 days.
         if (paper.id === 'papers_pay_lands' && paper.from)
            return fil
               ? `Kulang ito. I-send mula ${dayMonthOf(paper.from)} hanggang ngayon.` // FIL: native check
               : `This stops too early. Send it from ${dayMonthOf(paper.from)} to today.`;
         if (paper.id === 'papers_pay_lands')
            return fil
               ? 'Kulang ito. I-send hanggang ngayon.' // FIL: native check
               : 'This stops too early. Send it up to today.';
         return fil
            ? 'Luma na ito. I-send ang huling 30 araw, o ang buong nakaraang buwan.'
            : 'This is too old. Send the last 30 days, or all of last month.';
      case 'half_month':
         return fil ? 'Kalahati lang ito. I-send din ang isa pang payslip.' : 'This is one half. Send the other payslip too.';
      case 'short_earnings':
         return fil
            ? 'Kailangan namin ng 2–3 buwan ng payments. I-send din ang mas luma.'
            : 'We need 2–3 months of payments. Send the older ones too.';
      case 'locked_pdf':
         return fil
            ? 'Naka-lock ang PDF. Galing sa GCash? I-type ang GCash number mo. Kung hindi, ang password ng file.'
            : 'This PDF is locked. From GCash? Type your GCash number. If not, type the file’s password.';
      case 'no_money':
         return fil
            ? 'Walang pumapasok na pera dito. I-send ang account na mas ginagamit mo.'
            : 'No money comes in here. Send the account you use most.';
      case 'wrong_paper':
         if (paper.id === 'papers_pay_lands')
            return fil
               ? 'Wala rito ang sahod mo. I-send ang account kung saan ito pumapasok.'
               : 'Your pay isn’t on this. Send the account it goes into.';
         if (paper.id === 'papers_history')
            return fil ? 'Hindi ito GCash o bank history. I-send iyon.' : 'This isn’t a GCash or bank history. Send that.';
         if (paper.id === 'papers_payslips' && earnings)
            return fil
               ? 'Hindi nito pinapakita ang kita mo. I-send ang earnings o sales mo.'
               : 'This doesn’t show what you earn. Send your earnings or sales.';
         if (paper.id === 'papers_payslips')
            return fil
               ? 'Hindi ito payslip. I-send ang payslips mo, o COE na may sahod mo.' // FIL: native check
               : 'This isn’t a payslip. Send your payslips, or a COE with your pay on it.';
         if (paper.id === 'papers_bill' && paper.kind === 'medical')
            return fil ? 'Hindi ito reseta o hospital bill. I-send iyon.' : 'This isn’t a prescription or hospital bill. Send that.';
         if (paper.id === 'papers_electric')
            return fil ? 'Hindi ito electric bill. I-send ang electric bill mo.' : 'This isn’t an electric bill. Send your electric bill.';
         if (paper.id === 'papers_bill') return fil ? 'Hindi ito bill. I-send ang bill.' : 'This isn’t a bill. Send the bill.';
         return fil ? 'Hindi ito ang GScore mo. I-send ang screenshot nito.' : 'This isn’t your GScore. Send a screenshot of it.';
      case 'cut_off':
         return fil
            ? 'Putol ang mga halaga. I-send ulit, kita ang halaga. Pwede ang screenshots.' // FIL: native check
            : 'The amounts are cut off. Send it again, amounts showing. Screenshots are fine.';
      case 'garbled_print':
         return fil
            ? 'Hindi namin magamit ang photo na ito. I-message kami sa Facebook para makapagpatuloy.' // FIL: native check
            : 'We can’t use this photo. Message us on Facebook to continue.';
      case 'unreadable':
      default:
         return fil ? 'Hindi namin mabasa. Mag-send ng mas malinaw.' : 'We can’t read this. Send a clearer one.';
   }
}

/** A bill / GScore read reply's reason as a fix code, so the row says the exact thing at once. Pure. */
export const cardReplyCode = (reason: string): PaperCode | null =>
   reason === 'not_bill' || reason === 'not_gscore' ? 'wrong_paper' : reason === 'unreadable' ? 'unreadable' : null;
