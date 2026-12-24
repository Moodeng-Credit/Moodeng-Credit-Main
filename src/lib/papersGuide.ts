// "What to send" guide (George, 2026-12-20: people send one half-month payslip, or one GCash receipt, and mix up
// "a paper that SAYS the pay" with "a history where the money LANDS"). Pictures shown BEFORE the upload, so the
// first send is the right one. Two papers, two jobs: the payslip says your pay, the GCash or bank history shows it
// land; we need both, each for the whole month. Same meaning as INCOME_DEFINITIONS in @/lib/evidence/docMeaning.
// This file is the pure part: which paper gets which guide, which picture goes with which fix code, the words.
// Never changes the server's labels, hints, states or codes (@/lib/papersStep keeps those).
// The pictures: @/components/papersGuide. Sample data only (Juan Dela Cruz, ₱9,300), the same for everyone.
import type { Paper, PaperCode, PaperId, PapersLanguage } from '@/lib/papersStep';
import { STATEMENT_STRINGS } from '@/lib/statement/strings';
import { TWO_MONTHS_LABEL } from '@/lib/twoMonths';

/** history = GCash or bank history · payslips = a job's payslips · earnings = a seller's / rider's earnings · lands = where the pay arrives */
export type GuideKey = 'history' | 'payslips' | 'earnings' | 'lands';

/** The labels my_papers sends for papers_payslips (the same two paperFixLine and paperTakesPlatformPay compare). */
const PAYSLIPS_LABEL = 'Payslips for the whole month';
const EARNINGS_LABEL = 'Proof of what you earn';

/** The guide for one paper row, or null (bills, GScore, an unknown label: their hints already work). Pure. */
export function guideFor(paper: Pick<Paper, 'id' | 'label'>): GuideKey | null {
   switch (paper.id) {
      case 'papers_history':
         return 'history';
      case 'papers_payslips':
         return paper.label === PAYSLIPS_LABEL ? 'payslips' : paper.label === EARNINGS_LABEL ? 'earnings' : null;
      case 'papers_pay_lands':
         return 'lands';
      default:
         return null;
   }
}

// ── pictures ────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Picture slots. Each is a photo at /papers-guide/<slot>.webp once it is in GUIDE_PHOTOS, a drawing until then.
 * The ✓ / ✗ badge and the caption are never in the photo (two languages).
 */
export type GuideSlot =
   | 'says-pay'
   | 'lands'
   | 'payslip-halves'
   | 'payslip-one-half'
   | 'payslip-old'
   | 'payslip-other-name'
   | 'history-list'
   | 'history-one-receipt'
   | 'history-balance-only'
   | 'history-one-screen'
   | 'history-no-pay'
   | 'same-account'
   | 'other-account'
   | 'earnings-month'
   | 'earnings-one-day'
   | 'earnings-orders';

/**
 * The slots that have a real photo in public/papers-guide/: borrowers' own screens with every name, number, ID and
 * company covered (statement columns pixelated), payslips cut to the header and retyped to the sample names
 * (Juan Dela Cruz, Maria Santos) with no pay lines, no metadata.
 * The other slots stay drawings: the pair card and the account pictures need the same ₱9,300 on both sides.
 * history-list is made up, not a borrower's: the real statement was grey lines on a phone, this one has dates and
 * amounts big enough to read (George, 2026-12-24). It names no length: one-month, two-month and 2 to 3 month asks all
 * show it. The old history-scroll.webp stays in public/ for pages opened before.
 */
export const GUIDE_PHOTOS: ReadonlySet<string> = new Set<GuideSlot>([
   'payslip-halves',
   'payslip-one-half',
   'payslip-old',
   'payslip-other-name',
   'history-list',
   'history-one-screen',
   'history-one-receipt',
   'history-balance-only',
   'earnings-month',
   'earnings-one-day'
]);

/** The photo's address, or null: draw it. Pure. */
export const guidePhotoSrc = (slot: GuideSlot, photos: ReadonlySet<string> = GUIDE_PHOTOS): string | null =>
   photos.has(slot) ? `/papers-guide/${slot}.webp` : null;

/** One picture with what it says under it. ok = ✓ (send this) or ✗ (not this). */
export type GuideShot = { slot: GuideSlot; ok: boolean; caption: string };

/** These fixes have no guide picture and no sheet: the fix line (and the password box) says it all. */
const NO_GUIDE_CODES: readonly PaperCode[] = ['unreadable', 'cut_off', 'garbled_print', 'locked_pdf', 'short_earnings'];
export const codeTakesGuide = (code: PaperCode | null): boolean => !code || !NO_GUIDE_CODES.includes(code);

/** The row's state as the guide sees it: missing, or not_enough with the fix code the row shows. */
export type GuideRow = Pick<Paper, 'id' | 'label' | 'state'> & { code: PaperCode | null };

/**
 * The ✓ / ✗ strip under a row's hint, or null. Only on the history and payslips rows, while nothing was sent
 * (missing) or what was sent needs a fix (not_enough): then the picture follows the fix code. Pure.
 */
export function stripFor(row: GuideRow, lang: PapersLanguage): GuideShot[] | null {
   const guide = guideFor(row);
   if (!guide || guide === 'lands') return null;
   if (row.state !== 'missing' && row.state !== 'not_enough') return null;
   const code = row.state === 'not_enough' ? row.code : null;
   if (!codeTakesGuide(code)) return null;
   const w = guideWords(lang);
   if (guide === 'history') {
      if (row.label === TWO_MONTHS_LABEL && code !== 'no_money') return firstShots('history', lang);
      if (code === 'short_history')
         return [
            { slot: 'history-list', ok: true, caption: w.sheet.history.ok },
            { slot: 'history-one-screen', ok: false, caption: w.sheet.history.no[2] }
         ];
      // Too old: the right one is the last 30 days ("one screen" would not be the mistake).
      if (code === 'old_history') return [{ slot: 'history-list', ok: true, caption: w.sheet.history.ok }];
      // The account they sent has no money coming in: the pair card's right half.
      if (code === 'no_money') return [{ slot: 'lands', ok: true, caption: w.pair.landsJob }];
      return firstShots('history', lang);
   }
   if (guide === 'payslips') {
      if (code === 'old_history')
         return [
            { slot: 'says-pay', ok: true, caption: w.strip.thisMonth },
            { slot: 'payslip-old', ok: false, caption: w.sheet.payslips.no[1] }
         ];
      // A history or a job offer sent as the payslip: what a payslip is.
      if (code === 'wrong_paper') return [{ slot: 'says-pay', ok: true, caption: w.strip.isPayslip }];
      return firstShots('payslips', lang);
   }
   return firstShots('earnings', lang);
}

/** A paper's first ✓ / ✗ pair, before anything was sent (the same on every screen that asks for it). Pure. */
export function firstShots(guide: Exclude<GuideKey, 'lands'>, lang: PapersLanguage): GuideShot[] {
   const w = guideWords(lang);
   if (guide === 'history')
      return [
         { slot: 'history-list', ok: true, caption: w.strip.historyOk },
         { slot: 'history-one-receipt', ok: false, caption: w.strip.historyNo }
      ];
   if (guide === 'payslips')
      return [
         { slot: 'payslip-halves', ok: true, caption: w.strip.payslipsOk },
         { slot: 'payslip-one-half', ok: false, caption: w.strip.payslipsNo }
      ];
   return [
      { slot: 'earnings-month', ok: true, caption: w.strip.earningsOk },
      { slot: 'earnings-one-day', ok: false, caption: w.strip.earningsNo }
   ];
}

/**
 * Sign-up's proof card: the payslips pair only for a job paid on the 15th and the 30th (payday 'd1530'), where both
 * halves are the ask. None for a monthly / weekly / changing payday (the pair would say "not only one" to someone
 * with one payslip), none for selling (its card takes one screenshot of money received) and none for family help
 * (a remittance receipt is right there). Pure.
 */
export const signupProofGuide = (work: 'job' | 'sell' | 'family', payday: string | null | undefined): 'payslips' | null =>
   work === 'job' && payday === 'd1530' ? 'payslips' : null;

/** A /proof ask's pictures, and what a tap on them does: the example sheet, or (sheet false) straight to the picker. */
export type AskGuide = {
   guide: Exclude<GuideKey, 'lands'>;
   sheet: boolean;
   /** Over $20: the two-month sheet (TwoMonthsBody). */ twoMonths?: true;
};

/**
 * A /proof link's file ask, by its id, never by words (hand-written asks want "your latest payslip", receipts…):
 * - the papers rule's own rows (papers_history = one month, papers_payslips = the whole month), as on the loan form;
 * - Emma's call-sheet payslips (cf_payslips: "every payslip from your last full month") = the payslips pair + sheet;
 * - the GCash / bank history asks for 2–3 months (preset wallet, call-sheet cf_bank): "the whole list ✓ / not one
 *   receipt ✗", but no sheet, its "Send the whole month" would say the wrong length (George 2026-12-20: 16 of the
 *   last 25 /proof uploads were the wallet ask).
 * Remittance (a receipt is right), proof of work, bills, "where your pay arrives": none. Pure.
 */
export function guideForAsk(item: { id: string; label: string }): AskGuide | null {
   const guide = guideFor({ id: item.id as Paper['id'], label: item.label });
   if (guide && guide !== 'lands') return { guide, sheet: true, ...(item.label === TWO_MONTHS_LABEL ? { twoMonths: true as const } : {}) };
   if (item.id === 'cf_payslips') return { guide: 'payslips', sheet: true };
   if (item.id === 'wallet' || item.id === 'cf_bank') return { guide: 'history', sheet: false };
   return null;
}

/** The example sheet for a guide: title, one helper line, one big ✓, up to three ✗. Its one button is the row's upload. */
export type GuideSheetSpec = { guide: GuideKey; title: string; helper: string; ok: GuideShot; no: GuideShot[] };

const SHEET_SLOTS: Record<GuideKey, { ok: GuideSlot; no: GuideSlot[] }> = {
   history: { ok: 'history-list', no: ['history-one-receipt', 'history-balance-only', 'history-one-screen'] },
   payslips: { ok: 'payslip-halves', no: ['payslip-one-half', 'payslip-old', 'payslip-other-name'] },
   earnings: { ok: 'earnings-month', no: ['earnings-one-day', 'earnings-orders'] },
   lands: { ok: 'same-account', no: ['other-account', 'history-no-pay'] }
};

/** The sheet's words and pictures. Pure. */
export function sheetFor(guide: GuideKey, lang: PapersLanguage): GuideSheetSpec {
   const words = guideWords(lang).sheet[guide];
   const slots = SHEET_SLOTS[guide];
   return {
      guide,
      title: words.title,
      helper: words.helper,
      ok: { slot: slots.ok, ok: true, caption: words.ok },
      no: slots.no.map((slot, i) => ({ slot, ok: false, caption: words.no[i] }))
   };
}

/**
 * Does this upload tap open the example sheet first? The first tap on a missing paper (once per paper), and every
 * "Send a new one" after a fix (they got it wrong once), except the fixes with no picture. Never on a paper
 * that is being read, waits for the team or is done. Pure.
 */
export function sheetOnUpload(row: GuideRow, seen: boolean): 'upload' | 'fix' | null {
   if (!guideFor(row)) return null;
   if (row.state === 'missing') return seen ? null : 'upload';
   if (row.state === 'not_enough') return codeTakesGuide(row.code) ? 'fix' : null;
   return null;
}

/** The "Says vs lands" pair card: which payslip kind on the left, which foot line. */
export type PairCard = { left: 'payslip' | 'earnings'; sameAccount: boolean };

/**
 * Shown while the list holds both the history and the payslips (or earnings) and one of them is not done.
 * No payslips row (family, student, nothing): no pair card. Pure.
 */
export function pairCardFor(papers: ReadonlyArray<Pick<Paper, 'id' | 'label' | 'state'>>): PairCard | null {
   const history = papers.find((p) => p.id === 'papers_history');
   const pay = papers.find((p) => p.id === 'papers_payslips');
   if (!history || !pay) return null;
   const left = guideFor(pay);
   if (left !== 'payslips' && left !== 'earnings') return null;
   if (history.state === 'done' && pay.state === 'done') return null;
   return { left: left === 'earnings' ? 'earnings' : 'payslip', sameAccount: papers.some((p) => p.id === 'papers_pay_lands') };
}

/**
 * /send/<token>: what the page shows above "Choose photos or files", from the paper the link was made for.
 * guide = that paper's guide inline · pair = papers_payslips (the link has no label, so a job and a seller look the
 * same: the pair card fits both) · chooser = we don't know (a Messenger bot link) · null = nothing new (bills, GScore). Pure.
 */
export type SendGuide = { kind: 'guide'; guide: 'history' | 'lands' } | { kind: 'pair' } | { kind: 'chooser' } | null;
export function sendPageGuide(paper: string | null): SendGuide {
   if (paper === null || paper === '') return { kind: 'chooser' };
   if (paper === 'papers_history') return { kind: 'guide', guide: 'history' };
   if (paper === 'papers_pay_lands') return { kind: 'guide', guide: 'lands' };
   if (paper === 'papers_payslips') return { kind: 'pair' };
   return null;
}

/**
 * /send's language: ?l=fil (or l=en); else the app's own language when the page has one (the rest of the page is
 * translated by it, so the guide matches); else the phone's language (fil / tl); else English. Pure.
 */
export function sendPageLanguage(
   param: string | null,
   navigatorLanguage: string | null | undefined,
   appLocale: string | null = null
): PapersLanguage {
   if (param === 'fil' || param === 'tl') return 'fil';
   if (param === 'en') return 'en';
   if (appLocale) return appLocale === 'fil' ? 'fil' : 'en';
   return /^(fil|tl)\b/i.test(navigatorLanguage ?? '') ? 'fil' : 'en';
}

// ── remembered: the first-tap sheet shows once per paper ────────────────────────────────────────────────────────
/** Two months has its own sheet: seeing the one-month one does not count. */
type SeenId = PaperId | 'papers_history_two';
const SEEN_KEY = (id: SeenId) => `papers_guide_seen:${id}`;
/** Has this phone already shown that paper's sheet? Storage blocked (private mode, in-app browsers) = no. */
export function guideSeen(id: SeenId): boolean {
   try {
      return window.localStorage.getItem(SEEN_KEY(id)) === '1';
   } catch {
      return false;
   }
}
export function markGuideSeen(id: SeenId): void {
   try {
      window.localStorage.setItem(SEEN_KEY(id), '1');
   } catch {
      // Storage blocked: the sheet may show again next time, nothing breaks.
   }
}

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────
// Longest line 8 words. The button words are PAPERS_COPY.upload / uploadAgain (no new label).
type SheetWords = { title: string; helper: string; ok: string; no: string[] };
export type GuideWords = {
   pair: {
      title: string;
      payslip: string;
      payslipJob: string;
      earnings: string;
      earningsJob: string;
      lands: string;
      landsJob: string;
      footAccount: string;
      footPay: string;
   };
   strip: {
      historyOk: string;
      historyNo: string;
      payslipsOk: string;
      payslipsNo: string;
      earningsOk: string;
      earningsNo: string;
      thisMonth: string;
      isPayslip: string;
   };
   sheet: Record<GuideKey, SheetWords>;
   send: { title: string; wholeMonth: string; other: string; change: string };
   close: string;
   /** Screen-reader words for the badges. */
   yes: string;
   not: string;
};

const EN: GuideWords = {
   pair: {
      title: 'We need both of these',
      payslip: 'Payslip',
      payslipJob: 'Says your pay',
      earnings: 'Earnings screen',
      earningsJob: 'Says what you earn',
      lands: 'GCash or bank history',
      landsJob: 'Shows it land',
      footAccount: 'Same pay. Same account.',
      footPay: 'Same pay on both.'
   },
   strip: {
      historyOk: STATEMENT_STRINGS.eg_list.en,
      historyNo: STATEMENT_STRINGS.eg_receipt.en,
      payslipsOk: 'Both: 1–15 and 16–30',
      payslipsNo: 'Not only one',
      earningsOk: 'The whole month',
      earningsNo: 'Not one day',
      thisMonth: 'This month’s',
      isPayslip: 'Payslip: says your pay'
   },
   sheet: {
      history: {
         title: 'Send the whole month',
         helper: 'Screenshot. Scroll down. Screenshot again.',
         ok: '30 days, dates showing',
         no: ['One receipt', 'Balance only', 'One screen only']
      },
      payslips: {
         title: 'Send the whole month',
         helper: 'Paid once a month? One payslip is enough.',
         ok: '1–15 and 16–30, your name',
         no: ['Only one half', 'Old one', 'Someone else’s name']
      },
      earnings: {
         title: 'Send the whole month',
         helper: 'Your earnings or payout screen.',
         ok: 'Whole month, your name',
         no: ['One day only', 'Orders, not money']
      },
      lands: {
         title: 'The account your pay goes into',
         helper: 'Look at your payslip. Same account.',
         ok: 'Your pay shows here',
         no: ['A different account', 'Pay not showing']
      }
   },
   send: { title: 'What are you sending?', wholeMonth: 'Send the whole month', other: 'Something else', change: 'Change' },
   close: 'Close',
   yes: 'Like this',
   not: 'Not like this'
};

const FIL: GuideWords = {
   pair: {
      title: 'Kailangan namin pareho ito', // FIL: native check
      payslip: 'Payslip', // FIL: native check
      payslipJob: 'Sinasabi ang sahod mo', // FIL: native check
      earnings: 'Earnings screen', // FIL: native check
      earningsJob: 'Sinasabi ang kita mo', // FIL: native check
      lands: 'GCash o bank history', // FIL: native check
      landsJob: 'Kita na pumasok ito', // FIL: native check
      footAccount: 'Parehong sahod. Parehong account.', // FIL: native check
      footPay: 'Parehong sahod sa dalawa.' // FIL: native check
   },
   strip: {
      historyOk: STATEMENT_STRINGS.eg_list.fil, // FIL: native check (Buong listahan)
      historyNo: STATEMENT_STRINGS.eg_receipt.fil, // FIL: native check (Hindi resibo)
      payslipsOk: 'Pareho: 1–15 at 16–30', // FIL: native check
      payslipsNo: 'Hindi isa lang', // FIL: native check
      earningsOk: 'Buong buwan', // FIL: native check
      earningsNo: 'Hindi isang araw', // FIL: native check
      thisMonth: 'Ngayong buwan', // FIL: native check
      isPayslip: 'Payslip: sinasabi ang sahod mo' // FIL: native check
   },
   sheet: {
      history: {
         title: 'I-send ang buong buwan', // FIL: native check
         helper: 'Screenshot. Scroll pababa. Screenshot ulit.', // FIL: native check
         ok: '30 araw, kita ang mga petsa', // FIL: native check
         no: [
            'Isang resibo', // FIL: native check
            'Balance lang', // FIL: native check
            'Isang screen lang' // FIL: native check
         ]
      },
      payslips: {
         title: 'I-send ang buong buwan', // FIL: native check
         helper: 'Isang beses ang sahod? Isang payslip, okay na.', // FIL: native check
         ok: '1–15 at 16–30, pangalan mo', // FIL: native check
         no: [
            'Kalahati lang', // FIL: native check
            'Luma na', // FIL: native check
            'Ibang pangalan' // FIL: native check
         ]
      },
      earnings: {
         title: 'I-send ang buong buwan', // FIL: native check
         helper: 'Earnings o payout screen mo.', // FIL: native check
         ok: 'Buong buwan, pangalan mo', // FIL: native check
         no: [
            'Isang araw lang', // FIL: native check
            'Orders lang, walang pera' // FIL: native check
         ]
      },
      lands: {
         title: 'Account na pinapasukan ng sahod mo', // FIL: native check
         helper: 'Tingnan ang payslip mo. Parehong account.', // FIL: native check
         ok: 'Kita rito ang sahod mo', // FIL: native check
         no: [
            'Ibang account', // FIL: native check
            'Wala ang sahod' // FIL: native check
         ]
      }
   },
   send: {
      title: 'Ano ang ise-send mo?', // FIL: native check
      wholeMonth: 'I-send ang buong buwan', // FIL: native check
      other: 'Iba pa', // FIL: native check
      change: 'Palitan' // FIL: native check
   },
   close: 'Isara', // FIL: native check
   yes: 'Ganito', // FIL: native check
   not: 'Hindi ganito' // FIL: native check
};

export const GUIDE_WORDS: Record<PapersLanguage, GuideWords> = { en: EN, fil: FIL };
export const guideWords = (lang: PapersLanguage): GuideWords => GUIDE_WORDS[lang] ?? EN;
