// The fix cards of the papers (George, 2026-12-30: "we need screens for each one of them, and what the explainers of what is
// wrong"). One card per fix code, several variants per card, each with a picture (faultPicture): the one fact
// (what we saw), then the one thing to send. Rules every line keeps:
// - no blame: what the paper shows, never "you sent the wrong one";
// - the paper is named in the title, so two cards on one screen are clear;
// - what we do not know is not said: without `saw` a card says only what the row tells today (code, days, from, window);
// - "send the rest too" only where the server really adds files together (shortHistoryDays);
// - a paper we cannot use (garbled_print) gives no reason, ever.
// English and Filipino. The other languages keep paperFixLine. The cards: @/components/papersGuide/FaultCard.
import { monthAlt, monthPicture, pictureMonth } from '@/lib/monthPicture';
import { type OtherLanguage } from '@/lib/otherLanguages';
import {
   dayMonthOf,
   fewRanges,
   type Paper,
   type PaperCode,
   type PaperSaw,
   type PapersLanguage,
   SAW_APPS,
   type SawApp,
   sawFind,
   type SawWhy,
   type WrongKind,
   wrongKind,
   wrongKindWords
} from '@/lib/papersStep';
import {
   addNowIn,
   type DayRange,
   daysToSend,
   type HistoryWindow,
   isTwoMonths,
   lastMonthTo,
   missingDays,
   MONTH_SPARE,
   rangeWords,
   sameApp,
   TWO_MONTHS_COPY
} from '@/lib/twoMonths';

export type FaultVariant =
   | 'plain'
   // short_history
   | 'dates'
   | 'gap'
   | 'so_far'
   | 'one_screen'
   | 'no_dates'
   | 'accounts'
   | 'middle'
   // old_history
   | 'ends'
   | 'quiet'
   // half_month
   | 'first_half'
   | 'second_half'
   | 'weekly'
   | 'same'
   | 'employers'
   // wrong_paper
   | 'payslip'
   | 'receipt'
   | 'home_screen'
   | WrongKind
   | 'history'
   | 'other_name'
   // cut_off (pages: short_history too)
   | 'top'
   | 'corners'
   | 'pages'
   // unreadable
   | 'blur'
   | 'dark'
   | 'glare'
   | 'small'
   | 'file'
   | 'covered'
   | 'low_res'
   // locked_pdf
   | 'gcash'
   | 'bank'
   | 'tried'
   | 'give_up'
   | 'many'
   // no_money
   | 'out_only'
   | 'small_in'
   | 'empty'
   | 'summary'
   | 'cash'
   // short_earnings
   | 'months'
   | 'one_day'
   | 'orders';

/**
 * What the card's one button does. add = the missing part joins what we have · again = a new one takes its place ·
 * password = open the locked file · message = write to us.
 */
export type FaultAction = 'add' | 'again' | 'password' | 'message';
export type PaperFault = {
   code: PaperCode;
   variant: FaultVariant;
   /** Which picture: the variant, or the paper where one variant speaks of several ("ends": a payslip, earnings). */
   picture: string;
   /** The month's picture instead (@/lib/monthPicture), and what it says to a screen reader. */
   month?: number;
   alt?: string;
   title: string;
   send: string;
   /** What the two sentences are about, one a line: each account with its days. */
   list?: string[];
   action: FaultAction;
};
/**
 * A card's words. Two that are no fault code, in the same card: 'web_pay', a link's own ask (webPayCard), and 'payslips_before',
 * which payslips to send before the first one (@/lib/payslipsBefore).
 */
export type FaultCardWords = Pick<PaperFault, 'picture' | 'month' | 'alt' | 'title' | 'send' | 'list'> & {
   code: PaperCode | 'web_pay' | 'payslips_before';
   variant: string;
};
export type FaultPaper = Pick<Paper, 'id' | 'code' | 'days' | 'kind' | 'from' | 'window' | 'cash' | 'saw' | 'want'> & {
   label?: string;
   hint?: string;
   /** heldMonth: nothing was sent just now, the days we hold are from before. */
   late?: true;
};

/**
 * The cards with a picture of their own, as "<code>-<picture>": the files in public/papers-faults (a test compares the two).
 * Every other card shows its fault's plain picture, <code>.webp.
 */
export const FAULT_PICTURES: ReadonlySet<string> = new Set([
   'short_history-dates',
   'short_history-so_far',
   'short_history-one_screen',
   'short_history-no_dates',
   'old_history-payslip',
   'old_history-earnings',
   'old_history-lands',
   'half_month-second_half',
   'half_month-weekly',
   'half_month-same',
   'wrong_paper-payslip',
   'wrong_paper-receipt',
   'wrong_paper-home_screen',
   'wrong_paper-id_card',
   'wrong_paper-credit_card',
   'wrong_paper-loan_schedule',
   'wrong_paper-chat',
   'wrong_paper-photo',
   'wrong_paper-history',
   'wrong_paper-other_name',
   'wrong_paper-earnings',
   'wrong_paper-lands',
   'wrong_paper-bill',
   'wrong_paper-medical',
   'wrong_paper-electric',
   'wrong_paper-gscore',
   'locked_pdf-gcash',
   'locked_pdf-bank',
   'locked_pdf-tried',
   'locked_pdf-give_up',
   'locked_pdf-many',
   'unreadable-blur',
   'unreadable-dark',
   'unreadable-glare',
   'unreadable-small',
   'unreadable-file',
   'no_money-out_only',
   'no_money-small_in',
   'no_money-empty',
   'no_money-cash',
   'cut_off-top',
   'cut_off-pages',
   'short_earnings-one_day',
   'short_earnings-orders',
   'garbled_print-file',
   'short_history-gap',
   'old_history-ends',
   'half_month-first_half',
   'cut_off-corners',
   'short_earnings-months',
   'payslips_before-ask',
   'payslips_before-twice',
   'payslips_before-have_one',
   'payslips_before-month',
   'payslips_before-week',
   'payslips_before-day',
   'short_history-one_go',
   'short_history-accounts',
   'short_history-middle',
   'short_history-pages',
   'no_money-summary',
   'half_month-employers',
   'unreadable-covered',
   'unreadable-low_res',
   'old_history-lands_plain',
   'wrong_paper-not_payslip'
]);
export const faultPicture = (fault: Pick<FaultCardWords, 'code' | 'picture' | 'month'>): string => {
   if (fault.month) return monthPicture(fault.month);
   const own = `${fault.code}-${fault.picture}`;
   // Which payslips to send has no plain picture: the half-month slipper stands in.
   const plain = fault.code === 'payslips_before' ? 'half_month' : fault.code;
   return `/papers-faults/${FAULT_PICTURES.has(own) ? own : plain}.webp`;
};

/** The row of a link that asks for the GCash PDF, because GCash's screenshots do not name who got a payment (webPayAsk.ts). It
 * says nothing more than that. Pure. */
export const WEB_PAY_ROW = 'web_pay_pdf';
export const webPayCard = (lang: PapersLanguage): FaultCardWords & { button: string } =>
   lang === 'fil'
      ? {
           code: 'web_pay',
           variant: 'plain',
           picture: 'plain',
           title: 'Hindi kita sa ibang bayad kung sino ang nakatanggap', // FIL: native check
           send: 'I-send ang GCash history mo bilang PDF, huling 30 araw.', // FIL: native check
           button: 'I-add ang PDF' // FIL: native check
        }
      : {
           code: 'web_pay',
           variant: 'plain',
           picture: 'plain',
           title: 'Some payments don’t show who got the money',
           send: 'Send your GCash history as a PDF, last 30 days.',
           button: 'Add the PDF'
        };
/** The dates to pick in GCash: the last 30 days, and further back when the link was opened late. Pure. */
export const webPayDays = (from: string | undefined, now = new Date()): { ranges: DayRange[]; today: string } => {
   const month = lastMonthTo(now);
   return { ranges: [isDay(from) && from < month.from ? { from, to: month.to } : month], today: month.to };
};

/** The card's buttons and links. "Add the missing days" and "Open" are words the step already has. */
export const FAULT_COPY = {
   en: {
      again: 'Send it again',
      now: 'Send that history',
      shots: 'Send screenshots instead',
      password: 'Try a password again',
      message: 'Message us on Facebook',
      other: 'Send another document'
   },
   // FIL: native check
   fil: {
      again: 'I-send ulit',
      now: 'I-send ang history na iyon', // FIL: native check
      shots: 'Screenshots na lang ang i-send',
      password: 'Subukan ulit ang password',
      message: 'I-message kami sa Facebook',
      other: 'Mag-send ng ibang document'
   }
} as const satisfies Record<PapersLanguage, unknown>;

/**
 * The words on a fix card's one button, on every door (the loan form, /documents). rest = only some days are missing: they add to what we
 * have. quiet = that same file again would not help: the history of another account. Pure.
 */
export const faultSend = (fault: Pick<PaperFault, 'action' | 'variant'>, lang: PapersLanguage, rest = false): string =>
   fault.action === 'add' || rest
      ? (TWO_MONTHS_COPY[lang] ?? TWO_MONTHS_COPY.en).addRest
      : (FAULT_COPY[lang] ?? FAULT_COPY.en)[fault.variant === 'quiet' ? 'now' : 'again'];

/**
 * The app they sent it from: where the days we hold came from (only those add up), read on the paper, or the one the rule asks for
 * again ("From the same GCash as last time"). A few days are asked all over again: any account will do then. Pure.
 */
export const paperApp = (
   paper: Pick<Paper, 'saw'> & Partial<Pick<FaultPaper, 'code' | 'window' | 'late'>> & { hint?: string }
): SawApp | null => {
   if (paper.code === 'short_history' && paper.window?.app && !isCrumb(paper)) return paper.window.app;
   if (paper.saw?.provider) return paper.saw.provider;
   const same = sameApp(paper.hint ?? '');
   return same === 'GCash' ? 'gcash' : same === 'Maya' ? 'maya' : null;
};

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** Both days, in order, or null. */
const sawDays = (saw: PaperSaw | undefined): DayRange | null =>
   saw && isDay(saw.from) && isDay(saw.to) && saw.from <= saw.to ? { from: saw.from, to: saw.to } : null;

/**
 * The days a history still has to show, oldest first. rest = only the missing ones, what we hold stays: when the server gives
 * the days it counts together (`window`), or says that this file adds up (`saw.adds_up`). Else all of them, in one go. Pure.
 */
export function shortHistoryDays(
   paper: Pick<FaultPaper, 'from' | 'window' | 'saw' | 'late'>,
   now = new Date()
): { ranges: DayRange[]; today: string; rest: boolean } {
   if (paper.from) return daysToSend(paper, now);
   const month = lastMonthTo(now);
   // One month: the days we have of it, from all their files of that account.
   if (paper.window) {
      if (isCrumb(paper)) return { ranges: [{ from: paper.window.from, to: paper.window.to }], today: month.to, rest: true };
      const missing = missingDays(paper.window, MONTH_SPARE);
      return missing.length ? { ranges: missing, today: month.to, rest: true } : { ranges: [month], today: month.to, rest: false };
   }
   const seen = paper.saw?.adds_up === true ? sawDays(paper.saw) : null;
   // Dates outside the last 30 days tell nothing about them: ask for all 30.
   if (seen && seen.to >= month.from && seen.from <= month.to) {
      const missing = missingDays({ ...month, seen: [seen] }, MONTH_SPARE);
      if (missing.length) return { ranges: missing, today: month.to, rest: true };
   }
   return { ranges: [month], today: month.to, rest: false };
}

/** The days we hold inside the days that are asked. */
const daysHeld = (w: HistoryWindow): number =>
   w.seen.reduce((n, r) => {
      const inside = { from: r.from > w.from ? r.from : w.from, to: r.to < w.to ? r.to : w.to };
      return inside.from <= inside.to ? n + spanDays(inside) : n;
   }, 0);
/** Fewer days than this are a crumb: two long holes around it are harder to send than all of it at once. */
const CRUMB = 7;

/**
 * One month asked, the row says plain "missing", and we hold some of its days (asked again, or the fault is older than a day): the
 * same row as right after a send that was too short, so it gets the same card, guide and pictures. Null = today's row: nothing
 * held, nothing left to ask, two months (missingDaysLine has them), or a file that is not read yet. Pure.
 */
export function heldMonth(paper: Paper): (Paper & { code: 'short_history'; late: true }) | null {
   if (paper.id !== 'papers_history' || paper.state !== 'missing' || paper.code || paper.received) return null;
   if (isTwoMonths(paper) || paper.from || !paper.window) return null;
   if (!daysHeld(paper.window) || !missingDays(paper.window, MONTH_SPARE).length) return null;
   return { ...paper, state: 'not_enough', code: 'short_history', late: true };
}
const isCrumb = (paper: Partial<Pick<FaultPaper, 'late' | 'window'>>): boolean =>
   paper.late === true && paper.window !== undefined && daysHeld(paper.window) < CRUMB;

/**
 * How much of a history is here, for the pill over the papers (@/lib/papersPill): days held, days asked, and how many the card asks
 * for (`more`; null when it asks for all of them again, or names many small holes as one stretch). Null = we count nothing: a file that does not add up to others. Pure.
 */
export function heldDays(paper: FaultPaper, now = new Date()): { held: number; asked: number; more: number | null } | null {
   const { ranges, rest } = shortHistoryDays(paper, now);
   const total = ranges.reduce((n, r) => n + spanDays(r), 0);
   if (paper.window) {
      const asked = spanDays(paper.window);
      return { held: daysHeld(paper.window), asked, more: rest && !isCrumb(paper) && fewRanges(ranges) === ranges ? total : null };
   }
   if (rest) {
      const asked = spanDays(lastMonthTo(now));
      return { held: asked - total, asked, more: total };
   }
   // Two months without the days themselves: only how many.
   return paper.from && paper.days ? { held: Math.min(paper.days, total), asked: total, more: null } : null;
}

/**
 * One hole with days we hold on both sides: a quiet account has nothing to send for it, and our rule takes one screenshot that
 * shows the two days around it together. Null = no such hole, or more than one. Pure.
 */
export function quietDays(paper: FaultPaper, lang: PapersLanguage, now = new Date()): string | null {
   if (paper.id !== 'papers_history' || paper.code !== 'short_history' || !paper.window || isCrumb(paper)) return null;
   const { ranges, rest } = shortHistoryDays(paper, now);
   if (!rest || ranges.length !== 1) return null;
   const [hole] = ranges;
   const before = paper.window.seen.map((s) => s.to).filter((day) => day < hole.from);
   const after = paper.window.seen.map((s) => s.from).filter((day) => day > hole.to);
   if (!before.length || !after.length) return null;
   const [a, b] = [before.sort()[before.length - 1], after.sort()[0]].map(dayMonthOf);
   return lang === 'fil'
      ? `Walang transaction noon? I-send ang isang screenshot na magkasama ang ${a} at ${b}.` // FIL: native check
      : `Nothing on those days? Send one screenshot that shows ${a} and ${b} together.`;
}

/** heldMonth in the languages without a card: the line two months have there, "Now add 24 Dec to today." Pure. */
export function heldMonthLine(paper: FaultPaper & { window?: HistoryWindow }, lang: OtherLanguage, now = new Date()): string {
   const { ranges, today } = shortHistoryDays(paper, now);
   const app = paperApp(paper);
   return addNowIn(fewRanges(ranges), today, app && SAW_APPS[app], lang);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const monthName = (index: number) => MONTHS[((index % 12) + 12) % 12];
const dayNo = (day: string) => Number(day.slice(8, 10));
const lastDayOf = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
const shortMonth = (day: string) => dayMonthOf(day).split(' ')[1];
const spanDays = (r: DayRange) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;

const isEarnings = (p: FaultPaper) => p.id === 'papers_payslips' && p.label === 'Proof of what you earn';

/** The paper in a title: "Your payslip is blurry". */
const noun = (p: FaultPaper, fil: boolean): string => {
   switch (p.id) {
      case 'papers_history':
         return 'history';
      case 'papers_payslips':
         return isEarnings(p) ? 'earnings screen' : 'payslip';
      case 'papers_pay_lands':
         return fil ? 'history ng sahod' : 'pay history'; // FIL: native check
      case 'papers_electric':
         return 'electric bill';
      case 'papers_bill':
         return p.kind === 'medical' ? (fil ? 'papel ng ospital' : 'medical paper') : 'bill'; // FIL: native check
      default:
         return 'GScore';
   }
};

type Words = Omit<PaperFault, 'code' | 'picture'>;
const say = (variant: FaultVariant, title: string, send: string, action: FaultAction = 'again'): Words => ({
   variant,
   title,
   send,
   action
});

/** The card for a paper that was read and needs one fix, or null (no fix code). Pure. */
export function paperFault(paper: FaultPaper, lang: PapersLanguage, now = new Date()): PaperFault | null {
   if (!paper.code) return null;
   const fil = lang === 'fil';
   const words = WORDS[paper.code](paper, fil, now);
   const month = askedMonth(paper, words, now);
   return { code: paper.code, picture: pictureOf(paper, words), ...(month ? { month, alt: monthAlt(month, lang) } : {}), ...words };
}

/** Too few days: the month most of the asked days are in, when it has a picture. A gap in the middle keeps its own picture. */
function askedMonth(paper: FaultPaper, { variant, action }: Words, now: Date): number | null {
   // All of it again, in one go: that is the picture, not one month of it.
   if (variant === 'dates' && action === 'again') return null;
   if (paper.id !== 'papers_history' || paper.code !== 'short_history' || (variant !== 'dates' && variant !== 'so_far')) return null;
   return pictureMonth(shortHistoryDays(paper, now).ranges);
}

/** The variant's own picture; where one variant speaks of several papers, the paper's. */
function pictureOf(paper: FaultPaper, { variant, action }: Words): string {
   if (paper.code === 'short_history' && variant === 'dates' && action === 'again') return 'one_go';
   if (paper.code === 'old_history' && variant === 'plain' && paper.id === 'papers_pay_lands') return 'lands_plain';
   const pay = paper.id === 'papers_payslips' ? (isEarnings(paper) ? 'earnings' : 'payslip') : null;
   if (variant === 'ends') return pay ?? (paper.id === 'papers_pay_lands' ? 'lands' : variant);
   if (paper.code !== 'wrong_paper' || variant !== 'plain') return variant;
   switch (paper.id) {
      case 'papers_pay_lands':
         return 'lands';
      case 'papers_bill':
         return paper.kind === 'medical' ? 'medical' : 'bill';
      case 'papers_electric':
         return 'electric';
      case 'papers_gscore':
         return 'gscore';
      default:
         return pay === 'earnings' ? pay : pay ? 'not_payslip' : variant;
   }
}

const WORDS: Record<PaperCode, (p: FaultPaper, fil: boolean, now: Date) => Words> = {
   short_history: shortHistory,
   old_history: oldHistory,
   half_month: halfMonth,
   wrong_paper: wrongPaper,
   cut_off: cutOff,
   unreadable,
   locked_pdf: lockedPdf,
   no_money: noMoney,
   garbled_print: cannotUse,
   short_earnings: shortEarnings
};

// ── 1 ── too few days ───────────────────────────────────────────────────────────────────────────────────────────────
function shortHistory(paper: FaultPaper, fil: boolean, now: Date): Words {
   const { saw } = paper;
   const it = noun(paper, fil);
   const lang = fil ? 'fil' : 'en';
   const { ranges, today, rest } = shortHistoryDays(paper, now);
   const list = fewRanges(ranges)
      .map((r) => rangeWords(r, today, lang))
      .join(fil ? ' at ' : ' and ');
   const app = paperApp(paper);
   const same = app ? (fil ? ` Sa parehong ${SAW_APPS[app]}.` : ` Same ${SAW_APPS[app]}.`) : ''; // FIL: native check
   const add = (fil ? `I-send din ang ${list}.` : `Send ${list} too.`) + same; // FIL: native check
   const soFar = (days: number) =>
      fil
         ? `${days} araw pa lang ang nasa ${it} mo` // FIL: native check
         : `Your ${it} shows ${days} ${days === 1 ? 'day' : 'days'} so far`;

   const find = sawFind(paper);
   if (find === 'accounts') return severalAccounts(paper, fil);
   if (find === 'pages' && saw?.to)
      return say(
         'pages',
         fil ? `Hanggang ${dayMonthOf(saw.to)} lang ang statement mo` : `Your statement stops at ${dayMonthOf(saw.to)}`, // FIL: native check
         saw.as === 'pdf'
            ? fil
               ? 'May kulang na page. I-send ang buong PDF, lahat ng page.' // FIL: native check
               : 'Some pages are missing. Send the whole PDF, every page.'
            : fil
              ? 'May kulang na page. I-send ang lahat ng page.' // FIL: native check
              : 'Some pages are missing. Send every page.'
      );
   if (find === 'middle')
      return say(
         'middle',
         fil ? 'Wala ang itaas ng listahan mo' : 'Your screenshots start in the middle', // FIL: native check
         fil
            ? `Pumunta sa pinakataas ng history mo at kunan ang bawat screen pababa. Kailangan namin ang ${list}.` // FIL: native check
            : `Scroll to the very top of your history, then screenshot down from there. We need ${list}.`,
         rest ? 'add' : 'again'
      );
   if (rest && paper.window) {
      const { seen } = paper.window;
      if (isCrumb(paper))
         return say('so_far', soFar(daysHeld(paper.window)), (fil ? `I-send ang ${list}.` : `Send ${list}.`) + same, 'add'); // FIL: native check
      // Days on both sides of the hole = "missing"; a hole at one end = we simply have not seen that far.
      const middle = ranges.some((r) => seen.some((s) => s.to < r.from) && seen.some((s) => s.from > r.to));
      if (!middle && !paper.from && seen.length === 1) {
         const [has] = seen;
         return say(
            'dates',
            fil
               ? `${dayMonthOf(has.from)}–${dayMonthOf(has.to)} lang ang ${it} mo` // FIL: native check
               : `Your ${it} shows ${dayMonthOf(has.from)} to ${dayMonthOf(has.to)}`,
            add,
            'add'
         );
      }
      // One month: `days` is only the newest file's, the window has them all.
      const held = paper.from ? paper.days : seen.reduce((n, r) => n + spanDays(r), 0);
      if (middle || !held) return say('gap', fil ? `May kulang na araw sa ${it} mo` : `Your ${it} is missing some days`, add, 'add'); // FIL: native check
      return say('so_far', soFar(held), add, 'add');
   }
   if (saw?.shape === 'one_screen')
      return say(
         'one_screen',
         fil ? `Isang screen lang ito ng ${it} mo` : `This is one screen of your ${it}`, // FIL: native check
         fil
            ? 'Mag-scroll pababa at i-screenshot ang bawat screen, o i-send ang PDF.' // FIL: native check
            : 'Scroll down and screenshot every screen, or send the PDF.'
      );
   const all = fil ? 'I-send ang huling 30 araw, o ang buong nakaraang buwan.' : 'Send the last 30 days, or all of last month.';
   const days = sawDays(saw);
   if (days && !paper.from) {
      const title = fil
         ? `${dayMonthOf(days.from)}–${dayMonthOf(days.to)} lang ang ${it} mo` // FIL: native check
         : `Your ${it} shows ${dayMonthOf(days.from)} to ${dayMonthOf(days.to)}`;
      return rest
         ? say('dates', title, add, 'add')
         : say(
              'dates',
              title,
              fil
                 ? 'I-send ang huling 30 araw nang isang bagsakan, o ang buong nakaraang buwan.' // FIL: native check
                 : 'Send the last 30 days in one go, or all of last month.'
           );
   }
   if (paper.from) {
      const since = fil ? `I-send mula ${dayMonthOf(paper.from)} hanggang ngayon.` : `Send it from ${dayMonthOf(paper.from)} to today.`; // FIL: native check
      return paper.days
         ? say('so_far', soFar(paper.days), since)
         : say('no_dates', fil ? `Wala sa ${it} mo ang tamang petsa` : `Your ${it} misses the dates we need`, since); // FIL: native check
   }
   if (paper.days)
      return say(
         'plain',
         fil
            ? `${paper.days} araw lang ang nasa ${it} mo` // FIL: native check
            : `Your ${it} shows ${paper.days} ${paper.days === 1 ? 'day' : 'days'}`,
         all
      );
   return say('plain', fil ? `Kulang ang araw sa ${it} mo` : `Your ${it} is too short`, all); // FIL: native check
}

/** More than this many lines and the card is a list, not an ask: the accounts with the most days stay. */
const ACCOUNTS_SHOWN = 3;
/** "1 to 15 Nov", "28 Nov to 3 Dec". */
export const daysWords = ({ from, to }: DayRange, fil: boolean): string =>
   monthIndex(from) === monthIndex(to)
      ? halfWords(dayNo(from), dayNo(to), from, fil)
      : `${dayMonthOf(from)} ${fil ? 'hanggang' : 'to'} ${dayMonthOf(to)}`;
/** Several accounts in one send: their days never add up. Each by the last four numbers printed on it, else by its place. */
function severalAccounts({ saw, from }: FaultPaper, fil: boolean): Words {
   const each = (saw?.account_days ?? []).map((a, i) => ({ ...a, name: a.last4 ? `•••${a.last4}` : `Account ${i + 1}` }));
   const most = new Set([...each].sort((a, b) => b.days - a.days).slice(0, ACCOUNTS_SHOWN));
   const lines = each.filter((a) => most.has(a)).map((a) => `${a.name}: ${daysWords(a, fil)}`);
   return {
      ...say(
         'accounts',
         fil ? `${saw?.accounts} account ang mga ito` : `These are ${saw?.accounts} accounts`, // FIL: native check
         fil
            ? `${from ? 'Dalawang buwan' : 'Isang buwan'} ng ISANG account ang kailangan. I-send ang kulang ng account na pinakagamit mo.` // FIL: native check
            : `We need ${from ? 'two months' : 'one month'} of ONE of them. Send the rest of the one you use most.`,
         'add'
      ),
      ...(lines.length ? { list: lines } : {})
   };
}

// ── 2 ── too old ────────────────────────────────────────────────────────────────────────────────────────────────────
function oldHistory(paper: FaultPaper, fil: boolean): Words {
   const { from } = paper;
   const to = isDay(paper.saw?.to) ? paper.saw.to : null;
   if (paper.id === 'papers_payslips') {
      const month = to && monthName(monthIndex(to));
      if (isEarnings(paper))
         return say(
            month ? 'ends' : 'plain',
            month
               ? fil
                  ? `Noong ${month} pa ang kita na ito` // FIL: native check
                  : `These earnings are from ${month}`
               : fil
                 ? 'Luma na ang kita na ito' // FIL: native check
                 : 'These earnings are too old',
            fil ? 'I-send ang kita mo ngayong buwan.' : 'Send this month’s earnings.'
         );
      return say(
         month ? 'ends' : 'plain',
         month
            ? fil
               ? `Noong ${month} pa ang payslip na ito` // FIL: native check
               : `This payslip is from ${month}`
            : fil
              ? 'Luma na ang payslip na ito' // FIL: native check
              : 'This payslip is too old',
         fil ? 'I-send ang pinakabagong payslips mo.' : 'Send your latest payslips.'
      );
   }
   const it = noun(paper, fil);
   // Two lists stop on the same old day: a newer one of this account does not exist, so another account is asked for.
   const quiet = paper.id === 'papers_history' && isDay(paper.saw?.quiet_since) ? paper.saw.quiet_since : null;
   if (quiet)
      return say(
         'quiet',
         fil
            ? `Walang bago sa ${it} mo mula ${dayMonthOf(quiet)}` // FIL: native check
            : `Your ${it} shows nothing after ${dayMonthOf(quiet)}`,
         fil
            ? 'I-send ang history ng account na gamit mo.' // FIL: native check
            : 'Send the history of the account you use now.'
      );
   // "Where your pay arrives": it must reach from their payday to today, not the last 30 days.
   if (paper.id === 'papers_pay_lands') {
      const title = to
         ? fil
            ? `Hanggang ${dayMonthOf(to)} lang ang history na ito` // FIL: native check
            : `Your ${it} stops on ${dayMonthOf(to)}`
         : fil
           ? `Kulang ang ${it} mo` // FIL: native check
           : `Your ${it} stops too early`;
      if (!from) return say(to ? 'ends' : 'plain', title, fil ? 'I-send hanggang ngayon.' : 'Send it up to today.'); // FIL: native check
      const since = fil ? `I-send mula ${dayMonthOf(from)} hanggang ngayon` : `Send it from ${dayMonthOf(from)} to today`; // FIL: native check
      return to
         ? say('ends', title, fil ? `${since}, para kita ang sahod mo.` : `${since}, so your pay shows.`) // FIL: native check
         : say('plain', title, `${since}.`);
   }
   const title = to
      ? fil
         ? `Hanggang ${dayMonthOf(to)} lang ang ${it} mo` // FIL: native check
         : `Your ${it} ends on ${dayMonthOf(to)}`
      : fil
        ? `Luma na ang ${it} mo` // FIL: native check
        : `Your ${it} is too old`;
   // Two months are asked: the last 30 days would not be enough.
   const send = from
      ? fil
         ? `I-send mula ${dayMonthOf(from)} hanggang ngayon.` // FIL: native check
         : `Send it from ${dayMonthOf(from)} to today.`
      : to
        ? fil
           ? 'I-send ang huling 30 araw, hanggang ngayon.' // FIL: native check
           : 'Send the last 30 days, up to today.'
        : fil
          ? 'I-send ang huling 30 araw, o ang buong nakaraang buwan.'
          : 'Send the last 30 days, or all of last month.';
   return say(to ? 'ends' : 'plain', title, send);
}

// ── 3 ── half a month ───────────────────────────────────────────────────────────────────────────────────────────────
/** "16 to 31 Dec". */
const halfWords = (a: number, b: number, day: string, fil: boolean) => `${a} ${fil ? 'hanggang' : 'to'} ${b} ${shortMonth(day)}`;
/** The one payslip that would finish the month of the newest employer, or null: none named, or more than one. Pure. */
export const nextSlip = ({ want }: Pick<FaultPaper, 'want'>): DayRange | null => {
   const open = (want ?? []).filter((w) => !w.have);
   return open.length === 1 && want && want.length > 1 ? { from: open[0].from, to: open[0].to } : null;
};
/** Payslips of several employers: their halves never make a month. The row has no names, so the days tell the jobs apart, the newest first. */
function severalEmployers(paper: FaultPaper, fil: boolean): Words {
   const { employers, employer_slips: jobs = [] } = paper.saw ?? {};
   const next = nextSlip(paper);
   // A week or less a payslip: "both" would be the wrong number.
   const weekly = jobs.length > 0 && spanDays(jobs[0]) / jobs[0].n <= 8;
   const need = weekly
      ? fil
         ? 'Lahat ng payslip ng ISANG trabaho ang kailangan.' // FIL: native check
         : 'We need all payslips of ONE job.'
      : fil
        ? 'Dalawang payslip ng ISANG trabaho ang kailangan.' // FIL: native check
        : 'We need both payslips of ONE job.';
   const send = next
      ? fil
         ? `I-send ang ${daysWords(next, fil)} ng trabaho mo ngayon.` // FIL: native check
         : `Send ${daysWords(next, fil)} of the job you have now.`
      : weekly
        ? fil
           ? 'I-send ang iba pang payslip ng trabaho mo ngayon.' // FIL: native check
           : 'Send the other payslips of the job you have now.'
        : fil
          ? 'I-send ang isa pang payslip ng trabaho mo ngayon.' // FIL: native check
          : 'Send the other payslip of the job you have now.';
   const name = (i: number) => (i === 0 ? (fil ? 'Pinakabago' : 'Newest job') : fil ? 'Iba pa' : 'Other job'); // FIL: native check
   return {
      ...say(
         'employers',
         fil ? `Galing sa ${employers} employer ang mga payslip` : `These payslips are from ${employers} employers`, // FIL: native check
         `${need} ${send}`,
         'add'
      ),
      ...(jobs.length ? { list: jobs.slice(0, ACCOUNTS_SHOWN).map((j, i) => `${name(i)}: ${daysWords(j, fil)}`) } : {})
   };
}
function halfMonth(paper: FaultPaper, fil: boolean): Words {
   if (sawFind(paper) === 'employers') return severalEmployers(paper, fil);
   const slips = (paper.saw?.slips ?? []).filter((r) => isDay(r?.from) && isDay(r?.to) && r.from <= r.to);
   const [first] = slips;
   const oneMonth =
      first && slips.every((r) => monthIndex(r.from) === monthIndex(first.from) && monthIndex(r.to) === monthIndex(first.from));
   const month = oneMonth ? monthName(monthIndex(first.from)) : null;
   if (paper.saw?.same)
      return say(
         'same',
         fil ? 'Magkapareho ang dalawang payslip' : 'These two payslips are the same', // FIL: native check
         month
            ? fil
               ? `I-send ang isa pa para sa ${month}.` // FIL: native check
               : `Send the other one for ${month}.`
            : fil
              ? 'I-send ang isa pa.' // FIL: native check
              : 'Send the other one.',
         'add'
      );
   if (oneMonth) {
      const last = lastDayOf(first.from);
      const [a, b] = [dayNo(first.from), dayNo(first.to)];
      const has = fil
         ? `${halfWords(a, b, first.from, fil)} ang payslip na ito`
         : `This payslip is for ${halfWords(a, b, first.from, fil)}`; // FIL: native check
      const ask = (x: number, y: number) =>
         fil ? `I-send din ang ${halfWords(x, y, first.from, fil)}.` : `Send ${halfWords(x, y, first.from, fil)} too.`; // FIL: native check
      if (slips.length === 1 && a <= 2 && b >= 14 && b <= 16) return say('first_half', has, ask(b + 1, last), 'add');
      if (slips.length === 1 && a >= 15 && a <= 17 && b >= last - 1) return say('second_half', has, ask(1, a - 1), 'add');
      if (slips.every((r) => spanDays(r) <= 8)) {
         const n = slips.length;
         return say(
            'weekly',
            fil
               ? `${n} linggo lang ng ${shortMonth(first.from)} ang payslip` // FIL: native check
               : `Your ${n === 1 ? 'payslip covers' : 'payslips cover'} ${n} ${n === 1 ? 'week' : 'weeks'} of ${month}`,
            fil ? 'I-send din ang ibang linggo.' : 'Send the other weeks too.', // FIL: native check
            'add'
         );
      }
   }
   return say(
      'plain',
      fil ? 'Kalahating buwan lang ang payslip' : 'This payslip is half a month', // FIL: native check
      fil ? 'I-send din ang isa pang payslip.' : 'Send the other payslip too.',
      'add'
   );
}

// ── 4 ── not this paper ─────────────────────────────────────────────────────────────────────────────────────────────
function wrongPaper(paper: FaultPaper, fil: boolean): Words {
   const { id, saw } = paper;
   // What it is comes first: "another name is on this payslip" would be wrong of a chat.
   const wrong = wrongKind(paper);
   if (wrong) {
      const { title, line } = wrongKindWords(wrong, paper, fil ? 'fil' : 'en');
      return say(wrong, title, line);
   }
   const own = id === 'papers_history' || id === 'papers_payslips' || id === 'papers_pay_lands';
   if (own && saw?.other_name)
      return say(
         'other_name',
         fil ? `Ibang pangalan ang nasa ${noun(paper, fil)}` : `Another name is on this ${noun(paper, fil)}`, // FIL: native check
         fil ? 'I-send ang nakapangalan sa iyo.' : 'Send the one in your name.' // FIL: native check
      );
   if (id === 'papers_pay_lands')
      return say(
         'plain',
         fil ? 'Wala sa account na ito ang sahod mo' : 'Your pay isn’t on this account', // FIL: native check
         fil ? 'I-send ang account kung saan ito pumapasok.' : 'Send the account it goes into.'
      );
   if (id === 'papers_history') {
      if (saw?.kind === 'payslip')
         return say(
            'payslip',
            fil ? 'Payslip ito' : 'This is a payslip', // FIL: native check
            fil ? 'GCash o bank history mo ang kailangan dito.' : 'Here we need your GCash or bank history.' // FIL: native check
         );
      if (saw?.kind === 'receipt')
         return say(
            'receipt',
            fil ? 'Isang resibo lang ito' : 'This is one receipt', // FIL: native check
            fil ? 'I-send ang listahan ng lahat ng transactions mo.' : 'Send the list of all your transactions.' // FIL: native check
         );
      if (saw?.kind === 'home_screen')
         return say(
            'home_screen',
            fil ? 'Home screen ito ng app' : 'This is the app’s home screen', // FIL: native check
            fil ? 'Buksan ang Transactions at i-send ang listahan.' : 'Open Transactions and send that list.' // FIL: native check
         );
      return say(
         'plain',
         fil ? 'Hindi ito GCash o bank history' : 'This isn’t a GCash or bank history',
         fil ? 'I-send ang GCash o bank history mo.' : 'Send your GCash or bank history.' // FIL: native check
      );
   }
   if (id === 'papers_payslips') {
      if (isEarnings(paper))
         return say(
            'plain',
            fil ? 'Hindi nito pinapakita ang kita mo' : 'This doesn’t show what you earn',
            fil ? 'I-send ang earnings o sales mo.' : 'Send your earnings or sales.'
         );
      if (saw?.kind === 'history') {
         const app = saw.provider ? SAW_APPS[saw.provider] : fil ? 'GCash o bank' : 'GCash or bank';
         return say(
            'history',
            fil ? `${app} history ito` : `This is a ${app} history`, // FIL: native check
            fil
               ? 'Payslip mo ang kailangan dito: ang papel na nagsasabi ng sahod mo.' // FIL: native check
               : 'Here we need your payslip: the paper that says your pay.'
         );
      }
      return say(
         'plain',
         fil ? 'Hindi ito payslip' : 'This isn’t a payslip',
         fil ? 'I-send ang payslips mo, o COE na may sahod mo.' : 'Send your payslips, or a COE with your pay on it.' // FIL: native check
      );
   }
   // The same four sentences as paperFixLine.
   if (id === 'papers_bill' && paper.kind === 'medical')
      return say(
         'plain',
         fil ? 'Hindi ito reseta o hospital bill' : 'This isn’t a prescription or hospital bill',
         fil ? 'I-send iyon.' : 'Send that.'
      );
   if (id === 'papers_electric')
      return say(
         'plain',
         fil ? 'Hindi ito electric bill' : 'This isn’t an electric bill',
         fil ? 'I-send ang electric bill mo.' : 'Send your electric bill.'
      );
   if (id === 'papers_bill') return say('plain', fil ? 'Hindi ito bill' : 'This isn’t a bill', fil ? 'I-send ang bill.' : 'Send the bill.');
   return say(
      'plain',
      fil ? 'Hindi ito ang GScore mo' : 'This isn’t your GScore',
      fil ? 'I-send ang screenshot nito.' : 'Send a screenshot of it.'
   );
}

// ── 5 ── cut off ────────────────────────────────────────────────────────────────────────────────────────────────────
function cutOff(paper: FaultPaper, fil: boolean): Words {
   const it = noun(paper, fil);
   const { cut, pages } = paper.saw ?? {};
   if (pages && pages.missing.length && pages.missing.every((n) => n >= 1 && n <= pages.of)) {
      const { missing, of } = pages;
      const send = fil ? `I-send ang lahat ng ${of} page.` : `Send all ${of} pages.`; // FIL: native check
      if (missing.length > 2)
         return say('pages', fil ? `May kulang na page sa ${it} mo` : `Your ${it} is missing ${missing.length} pages`, send); // FIL: native check
      const list = missing.join(fil ? ' at ' : ' and ');
      return say(
         'pages',
         fil
            ? `Kulang ng page ${list} ang ${it} mo` // FIL: native check
            : `Your ${it} is missing ${missing.length === 1 ? 'page' : 'pages'} ${list}`,
         send
      );
   }
   if (cut === 'top')
      return say(
         'top',
         fil ? `Kulang ang itaas ng ${it} mo` : `The top of your ${it} is missing`, // FIL: native check
         fil ? 'I-send ang buong screen, kita ang mga petsa.' : 'Send the whole screen, with the dates.' // FIL: native check
      );
   if (cut === 'corners')
      return say(
         'corners',
         fil ? `Hindi kasya sa photo ang ${it} mo` : `Your ${it} doesn’t fit in the photo`, // FIL: native check
         fil ? 'Kunan ulit, kita ang apat na sulok.' : 'Take it again with all four corners in.' // FIL: native check
      );
   return say(
      'plain',
      fil ? `Putol ang mga halaga sa ${it} mo` : `The amounts on your ${it} are cut off`, // FIL: native check
      fil ? 'I-send ulit, kita ang halaga. Pwede ang screenshots.' : 'Send it again, amounts showing. Screenshots are fine.' // FIL: native check
   );
}

// ── 6 ── cannot read it ─────────────────────────────────────────────────────────────────────────────────────────────
function unreadable(paper: FaultPaper, fil: boolean): Words {
   const app = paper.id === 'papers_history' || paper.id === 'papers_pay_lands';
   return unreadableWords(paper.saw?.why, noun(paper, fil), app, fil);
}
/** `it` = what the paper is called; `app` = it comes out of an app. Also for a paper nobody named (documentFault). Pure. */
function unreadableWords(why: PaperSaw['why'], it: string, app: boolean, fil: boolean): Words {
   switch (why) {
      case 'covered':
         return say(
            'covered',
            fil ? `May natatakpan sa ${it} mo` : `Part of your ${it} is covered`, // FIL: native check
            fil
               ? 'Kunan ulit nang walang nakatakip sa mga numero: walang daliri, walang silaw.' // FIL: native check
               : 'Take the photo again with nothing over the numbers: no finger, no glare.'
         );
      case 'low_res':
         return say(
            'low_res',
            fil ? 'Masyadong maliit ang picture na ito' : 'This picture is too small to read', // FIL: native check
            fil
               ? 'I-send ang mismong screenshot, hindi kopya mula sa chat o photo ng screen.' // FIL: native check
               : 'Send the screenshot itself, not a copy from a chat or a photo of a screen.'
         );
      case 'blur':
         return say(
            'blur',
            fil ? `Malabo ang ${it} mo` : `Your ${it} is blurry`, // FIL: native check
            fil ? 'Huwag igalaw ang phone at kunan ulit.' : 'Hold the phone still and take it again.' // FIL: native check
         );
      case 'dark':
         return say(
            'dark',
            fil ? `Madilim ang ${it} mo` : `Your ${it} is too dark`, // FIL: native check
            fil ? 'Kunan ito malapit sa bintana o ilaw.' : 'Take it near a window or a light.' // FIL: native check
         );
      case 'glare':
         return say(
            'glare',
            fil ? `May silaw sa ${it} mo` : `There’s a glare on your ${it}`, // FIL: native check
            fil ? 'Mag-screenshot, huwag kunan ng photo ang screen.' : 'Take a screenshot, not a photo of the screen.' // FIL: native check
         );
      case 'small':
         return say(
            'small',
            fil ? `Maliit ang sulat sa ${it} mo` : `The words on your ${it} are too small`, // FIL: native check
            fil ? 'Lumapit pa. Isang page bawat photo.' : 'Come closer. One page a photo.' // FIL: native check
         );
      case 'file':
         return say(
            'file',
            fil ? `Hindi mabuksan ang file ng ${it} mo` : `We can’t open your ${it} file`, // FIL: native check
            app
               ? fil
                  ? 'Mag-send ng screenshots, o ang PDF mula sa app.' // FIL: native check
                  : 'Send screenshots, or the PDF from the app.'
               : fil
                 ? 'Mag-send ng photo o PDF.' // FIL: native check
                 : 'Send a photo or a PDF.'
         );
      default:
         return say(
            'plain',
            fil ? `Hindi namin mabasa ang ${it} mo` : `We can’t read your ${it}`, // FIL: native check
            fil ? 'Mag-send ng mas malinaw.' : 'Send a clearer one.'
         );
   }
}

// ── 7 ── locked PDF ─────────────────────────────────────────────────────────────────────────────────────────────────
function lockedPdf(paper: FaultPaper, fil: boolean): Words {
   const it = noun(paper, fil);
   const { tries = 0, files = 1, provider } = paper.saw ?? {};
   if (tries >= 2)
      return say(
         'give_up',
         fil ? `Ayaw bumukas ng PDF ng ${it} mo?` : `Can’t open your ${it} PDF?`, // FIL: native check
         fil ? 'Screenshots ng bawat page na lang ang i-send.' : 'Send screenshots of every page instead.' // FIL: native check
      );
   if (tries === 1)
      return say(
         'tried',
         fil ? `Hindi nabuksan ang PDF ng ${it} mo` : `That didn’t open your ${it} PDF`, // FIL: native check
         fil ? 'Tingnan kung may space, tapos subukan ulit.' : 'Check for spaces and try once more.', // FIL: native check
         'password'
      );
   if (files > 1)
      return say(
         'many',
         fil ? `Naka-lock ang ${files} PDF ng ${it} mo` : `${files} ${it} PDFs are locked`, // FIL: native check
         fil ? 'Isang password lang, susubukan namin sa lahat.' : 'One password, we try it on all of them.', // FIL: native check
         'password'
      );
   const locked = fil ? `Naka-lock ang PDF ng ${it} mo` : `Your ${it} PDF is locked`; // FIL: native check
   if (provider === 'gcash')
      return say(
         'gcash',
         locked,
         fil ? 'I-type ang GCash number mo para mabuksan.' : 'Type your GCash number to open it.', // FIL: native check
         'password'
      );
   // A payslip never comes from GCash.
   if (provider || paper.id === 'papers_payslips')
      return say(
         'bank',
         locked,
         fil
            ? 'I-type ang password ng file. Kasama ito sa email o text.' // FIL: native check
            : 'Type the file’s password. It came in the same email or text.',
         'password'
      );
   return say(
      'plain',
      locked,
      fil
         ? 'Galing sa GCash? I-type ang GCash number mo. Kung hindi, ang password ng file.'
         : 'From GCash? Type your GCash number. If not, type the file’s password.',
      'password'
   );
}

// ── 8 ── no money coming in ─────────────────────────────────────────────────────────────────────────────────────────
const noListWords = (fil: boolean): Words =>
   say(
      'summary',
      fil ? 'Walang listahan sa page na ito' : 'This page has no list of transactions', // FIL: native check
      fil ? 'I-send ang buong statement, lahat ng page.' : 'Send the whole statement, with every page.' // FIL: native check
   );
function noMoney(paper: FaultPaper, fil: boolean): Words {
   const most = fil ? 'I-send ang account na mas ginagamit mo.' : 'Send the account you use most.';
   // Its days are printed and no row at all: the list is on the other pages. Not an account without money.
   if (sawFind(paper) === 'summary') return noListWords(fil);
   switch (paper.saw?.flow) {
      case 'out_only':
         return say(
            'out_only',
            fil ? 'Puro palabas ang pera sa history mo' : 'Money only goes out on your history', // FIL: native check
            fil ? 'I-send ang account na pinapasukan ng sahod o benta mo.' : 'Send the account your pay or sales go into.' // FIL: native check
         );
      case 'small':
         return say('small_in', fil ? 'Maliit lang ang pasok sa history mo' : 'Only small cash-ins on your history', most); // FIL: native check
      case 'empty':
         return say('empty', fil ? 'Walang galaw ang account na ito' : 'Nothing happened on this account', most); // FIL: native check
   }
   if (paper.cash === 'offer')
      return say(
         'cash',
         fil ? 'Cash ba ang sahod mo?' : 'Paid in cash?',
         fil ? 'I-tap ang “Cash ang sahod ko”.' : 'Tap “I’m paid in cash”.'
      ); // FIL: native check
   return say('plain', fil ? 'Walang pumapasok na pera sa history mo' : 'No money comes in on your history', most); // FIL: native check
}

// ── 9 ── a paper we cannot use: no reason, ever ─────────────────────────────────────────────────────────────────────
function cannotUse(paper: FaultPaper, fil: boolean): Words {
   const it = noun(paper, fil);
   const file = paper.saw?.is_file === true;
   return say(
      file ? 'file' : 'plain',
      fil
         ? `Hindi magamit ang ${file ? 'file' : 'photo'} ng ${it}` // FIL: native check
         : `We can’t use your ${it} ${file ? 'file' : 'photo'}`,
      fil ? 'I-message kami sa Facebook para makapagpatuloy.' : 'Message us on Facebook to continue.', // FIL: native check
      'message'
   );
}

// ── 10 ── too few months of earnings ────────────────────────────────────────────────────────────────────────────────
function shortEarnings(paper: FaultPaper, fil: boolean): Words {
   const { saw } = paper;
   const and = fil ? ' at ' : ' and ';
   if (saw?.kind === 'orders')
      return say(
         'orders',
         fil ? 'Orders ito, hindi kita' : 'These are orders, not earnings', // FIL: native check
         fil ? 'I-send ang payouts o earnings page.' : 'Send the payouts or earnings page.' // FIL: native check
      );
   if (saw?.shape === 'one_day')
      return say(
         'one_day',
         fil ? 'Isang araw lang ng kita ito' : 'This is one day of earnings', // FIL: native check
         fil ? 'I-send ang month view, 2 hanggang 3 buwan.' : 'Send the month view, 2 to 3 months.' // FIL: native check
      );
   const days = sawDays(saw);
   const first = days && monthIndex(days.from);
   const last = days && monthIndex(days.to);
   if (first !== null && last !== null && last - first <= 1) {
      const have = Array.from({ length: last - first + 1 }, (_, i) => monthName(first + i)).join(and);
      const need = Array.from({ length: 3 - (last - first + 1) }, (_, i) => monthName(last - 2 + i)).join(and);
      return say(
         'months',
         fil ? `${have} pa lang ang kita na ito` : `These earnings are for ${have}`, // FIL: native check
         fil ? `I-send din ang ${need}.` : `Send ${need} too.`, // FIL: native check
         'add'
      );
   }
   return say(
      'plain',
      fil ? 'Kailangan ang 2–3 buwan ng kita' : 'We need 2–3 months of payments',
      fil ? 'I-send din ang mas luma.' : 'Send the older ones too.',
      'add'
   );
}

// ── /documents: the same cards, for a paper sent without a row ──────────────────────────────────────────────────────
const NOT_READ: ReadonlySet<string | null> = new Set(['unreadable', 'scanned_pdf', 'unsupported_file']);
/**
 * The check's reason with the server's one word about the paper (`why`): the words of that card, for "your paper". null = the word says
 * no more than the reason does. Pure.
 */
function whyFault(reason: string | null, why: SawWhy | null, lang: PapersLanguage): PaperFault | null {
   const fil = lang === 'fil';
   if (reason === 'no_income' && why === 'no_rows') return { code: 'no_money', picture: 'summary', ...noListWords(fil) };
   if (!NOT_READ.has(reason) || !why || why === 'no_rows') return null;
   // The two file reasons say which file already.
   if (why === 'file') return reason === 'unreadable' ? documentFault('unsupported_file', lang) : null;
   return { code: 'unreadable', picture: why, ...unreadableWords(why, fil ? 'papel' : 'paper', false, fil) }; // FIL: native check
}
/** The same in one line, for the languages without cards (the page translates the English), or null: the reason's own line. Pure. */
export function whyLine(reason: string | null, why: SawWhy | null): string | null {
   const fault = whyFault(reason, why, 'en');
   return fault && `${fault.title}. ${fault.send}`;
}
/** The check's reason (incomeDocs.ts ResendReason) as a card. The page does not know which paper was asked. Pure. */
export function documentFault(reason: string | null, lang: PapersLanguage, why: SawWhy | null = null): PaperFault {
   const known = whyFault(reason, why, lang);
   if (known) return known;
   const fil = lang === 'fil';
   const card = (code: PaperCode, ...words: Parameters<typeof say>): PaperFault => ({ code, picture: words[0], ...say(...words) });
   switch (reason) {
      case 'password_protected':
         return card(
            'locked_pdf',
            'give_up',
            fil ? 'Naka-lock pa rin ang PDF mo' : 'Your PDF is still locked', // FIL: native check
            fil ? 'Screenshots ng bawat page na lang ang i-send.' : 'Send screenshots of every page instead.' // FIL: native check
         );
      case 'scanned_pdf':
         return card(
            'unreadable',
            'file',
            fil ? 'Hindi namin mabasa ang PDF mo' : 'We can’t read your PDF', // FIL: native check
            fil ? 'Screenshots na lang ang i-send.' : 'Send screenshots instead.' // FIL: native check
         );
      case 'unsupported_file':
         return card(
            'unreadable',
            'file',
            fil ? 'Hindi namin mabuksan ang file na ito' : 'We can’t open this file', // FIL: native check
            fil ? 'Mag-send ng screenshot o photo.' : 'Send a screenshot or a photo.' // FIL: native check
         );
      case 'cut_off':
         return card(
            'cut_off',
            'plain',
            fil ? 'Putol ang mga halaga' : 'The amounts are cut off', // FIL: native check
            fil ? 'I-send ulit, kita ang halaga. Pwede ang screenshots.' : 'Send it again, amounts showing. Screenshots are fine.' // FIL: native check
         );
      case 'garbled_print':
         return card(
            'garbled_print',
            'plain',
            fil ? 'Hindi namin magamit ang photo na ito' : 'We can’t use this photo', // FIL: native check
            fil ? 'I-message kami sa Facebook para makapagpatuloy.' : 'Message us on Facebook to continue.', // FIL: native check
            'message'
         );
      case 'not_financial':
         return card(
            'wrong_paper',
            'plain',
            fil ? 'Hindi ito papel tungkol sa pera' : 'This isn’t a money paper', // FIL: native check
            fil ? 'I-send ang payslip mo, o ang GCash o bank history mo.' : 'Send your payslip, or your GCash or bank history.' // FIL: native check
         );
      case 'old_document':
         return card(
            'old_history',
            'plain',
            fil ? 'Lampas 2 buwan na ang papel na ito' : 'This is more than 2 months old', // FIL: native check
            fil ? 'I-send ang pinakabago.' : 'Send your latest one.' // FIL: native check
         );
      case 'short_history':
         return card(
            'short_history',
            'plain',
            fil ? 'Wala pang 2 buwan ang history na ito' : 'This history shows less than 2 months', // FIL: native check
            fil ? 'I-send ang huling 2–3 buwan.' : 'Send your last 2–3 months.' // FIL: native check
         );
      case 'no_income':
         return card(
            'no_money',
            'plain',
            fil ? 'Walang pumapasok na pera rito' : 'We can’t see money coming in', // FIL: native check
            fil ? 'I-send ang history na kita ang perang natatanggap mo.' : 'Send a history that shows the money you receive.' // FIL: native check
         );
      default:
         return card(
            'unreadable',
            'plain',
            fil ? 'Hindi namin ito mabasa' : 'We can’t read this', // FIL: native check
            fil ? 'Kunan ulit sa maliwanag, kita ang apat na sulok.' : 'Take it again in good light, with all four corners in.' // FIL: native check
         );
   }
}
