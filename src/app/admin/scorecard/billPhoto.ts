import { BILL_PARTS_OFF_PHP, billTotalOf } from '@/lib/evidence/billTotal';
import type { ClaimsEvidenceRow } from '@/lib/evidence/claims';

// What the bill photo says, for the evidence card's "Rent and bills" row and the money-left sum (George 2026-12-16:
// "the amount from the bill photo"). The server already reads it (evidenceCardRead.ts, kept as bills:bill); nothing is
// read again here.
//
// One photo is ONE bill, so it is shown as a fact and only goes into the sum when that is fair:
//   water or electricity   counts only when they never gave an amount. It is never set against what they typed for a month:
//                          that is for several bills together (2027-01-02; the one bill was higher for 6 of 14 and lower for 6).
//   internet or phone      the question never asked about it, so it is a line of its own.
//   anything else          (rent, school, a hospital, a biller we do not know) is shown, never added up.
// A bill with older months in it (George 2026-12-29: "left says 3000 but bill says 14k") is said on the row itself, and
// only its own month goes into the sum, when the bill prints that apart and the two parts make the total.
// Never in the sum: ₱0 or no amount printed (no amount is not "costs nothing"), an overdue bill that does not print its own
// month, and a read older than the papers rule keeps a bill for.
// Team only, display only: no stored number, rule, limit or decision reads it. Pure: no I/O, no clock.

/** As long as the papers rule counts a bill (app_private.papers_check). */
export const BILL_FRESH_DAYS = 90;
/** Older months in a bill from this much are said; a few pesos left over are not. */
export const BILL_BEHIND_MIN_PHP = 300;

export type BillKind = 'electricity' | 'water' | 'internet' | 'medical' | 'other';
export type BillPhoto = {
   kind: BillKind;
   biller: string | null;
   /** Whole pesos; 0 = the bill shows nothing to pay; null = no amount was read. */
   amountPhp: number | null;
   /** YYYY-MM-DD. */
   dueDate: string | null;
   monthsLate: number | null;
   /** The two parts the bill prints, whole pesos; null = not printed, or they do not make the total. */
   parts?: { month: number; before: number } | null;
   /** Older months are in the amount: a fresh read of a kind we know. A few pesos left over are not. */
   behind?: boolean;
   /** One month's cost is known (billMonthPhp), from a fresh read and a kind we know. */
   monthly: boolean;
   from: 'sent' | 'sign_up';
   /** The photo itself, to open it. */
   path?: string;
   /** Set when it was read longer ago than a bill counts for: the day it was read. */
   oldRead?: string | null;
};

const obj = (v: unknown): Record<string, unknown> | null =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const day = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

// The loan form's "bill" can be for school, rent or a loan too, so a name counts only when it is a utility's own name.
// Not sure = 'other': shown, never added up.
const NOT_A_UTILITY =
   /school|academ|colleg|universit|learning|montessori|christian|church|apartment|apts?\b|residen|rental|condo|dorm|boarding|hotel|resort|\binn\b|hospital|clinic|medical|pharma|insurance|assurance|savings|loan|lending|credit|financ|\bbank|padala|remit|pawn|\bmart\b|[a-rt-z]mart\b|store|\bshop|mall\b|mac center|appliance|hardware|electronics|suppl(?:y|ies) store|refilling|station|fitness|gym\b|travel|\blife\b|trading|multi-?\s?purpose|employees|realty|bikes?\b|motors?\b|contractor|\bauto\b|cent(?:er|re)\b/i;
const INTERNET =
   /\b(converge|pldt|cignal|streamtech|starlink|bayantel|eastern communications|royal cable|dito tele\w*|globe (?:telecom\w*|at home|postpaid|broadband|g?fib\w*|home)|smart (?:communications?|postpaid|bro|telecom\w*)|sky ?(?:cable|broadband|fib(?:er|re)|internet)|telecom\w*|telephone|broadband|internet|cable ?(?:tv|vision|television))\b|^\s*(?:globe|smart|dito|sky|gomo)\s*$/i;
const WATER =
   /\b(maynilad|mcwd|baciwa|manila water|prime ?water|(?:laguna|clark|subic|boracay|cebu|davao|iloilo) ?water|water ?works|water (?:district|utilit\w+|system|concession\w*|company|corp\w*|co))\b/i;
// Electric cooperatives print a short name. Most end in -elco (PELCO, ISELCO, CAGELCO); the rest are listed.
const ELECTRICITY =
   /\b(electric|electricity|meralco|enerzone|decorp|[a-z]+elco|batelec|moelci|inec|(?:light|electric) (?:and|&) power|power (?:and|&) light|(?:davao|cotabato|bohol) light|cepalco|sfelapco|lueco|more power|veco|moresco|cebeco|casureco|canoreco|soreco|aleco|ileco|ceneco|noceco|noneco|negreco|vresco|noreco|boheco|bileco|leyeco|soleco|ormeco|omeco|paleco|zameco|lasureco|suleco|nordeco|apec|albay power|negros power|fleco|iseco|anteco|neeco|presco|beneco|abreco|mopreco|socoteco|dasureco|daneco|doreco|aneco|surneco|surseco|fibeco|buseco|laneco|zaneco|zamsureco)\b/i;

/** Which bill it is, from the company printed on it. Pure. */
export function billKindOf(biller: string | null | undefined): BillKind {
   // "Meralco Business Center", "Meralco Residential": the company's own words, not a shop or a home
   const b = (biller ?? '').replace(/\b(?:business cent(?:er|re)|residential)\b/gi, ' ').trim();
   if (NOT_A_UTILITY.test(b)) return 'other';
   if (INTERNET.test(b)) return 'internet';
   if (WATER.test(b)) return 'water';
   if (ELECTRICITY.test(b)) return 'electricity';
   return 'other';
}

/**
 * Sent on the loan form's "Your electric bill" row (bill-elec-…): electricity, also when the company is a small one we do
 * not know or could not read. A name that is clearly something else still goes by that name. Pure.
 */
const sentKind = (v: Record<string, unknown>): BillKind => {
   const biller = str(v.biller);
   const kind = billKindOf(biller);
   const onElectricRow = str(v.path)?.includes('/evidence/bill-elec-') === true;
   return kind === 'other' && onElectricRow && !NOT_A_UTILITY.test(biller ?? '') ? 'electricity' : kind;
};

const KNOWN: ReadonlySet<BillKind> = new Set(['electricity', 'water', 'internet']);

/** "This month" and "not paid before", as printed; null unless both are there and make the total. Pure. */
function partsOf(v: Record<string, unknown>): { month: number; before: number } | null {
   const [total, month, before] = [billTotalOf(v), num(v.this_month), num(v.unpaid_before)];
   if (total == null || month == null || before == null || Math.abs(month + before - total) > BILL_PARTS_OFF_PHP) return null;
   return { month: Math.round(month), before: Math.round(before) };
}

/** What the bill is for one month: its own month when printed apart, else the total when nothing older is in it. Pure. */
export const billMonthPhp = (b: Pick<BillPhoto, 'amountPhp' | 'monthsLate' | 'parts'>): number | null =>
   b.parts ? b.parts.month : b.monthsLate === 0 ? b.amountPhp : null;

function photoOf(v: Record<string, unknown>, kind: BillKind, from: BillPhoto['from'], now: number): BillPhoto {
   const due = billTotalOf(v);
   // whole pesos, as every other amount in the sum; under half a peso is nothing to pay
   const amountPhp = due == null ? null : Math.round(due);
   const monthsLate = num(v.months_late);
   const readOn = day(v.read_on);
   const age = readOn ? (now - Date.parse(`${readOn}T00:00:00Z`)) / 86_400_000 : null;
   const counts = KNOWN.has(kind) && age != null && age <= BILL_FRESH_DAYS;
   const parts = partsOf(v);
   return {
      kind,
      biller: str(v.biller),
      amountPhp,
      dueDate: day(v.due_date),
      monthsLate,
      parts,
      behind: counts && (parts ? parts.before >= BILL_BEHIND_MIN_PHP : (monthsLate ?? 0) > 0 && (amountPhp ?? 0) > 0),
      monthly: counts && (billMonthPhp({ amountPhp, monthsLate, parts }) ?? 0) > 0,
      from,
      ...(str(v.path) ? { path: str(v.path) as string } : {}),
      ...(age != null && age > BILL_FRESH_DAYS ? { oldRead: readOn } : {})
   };
}

/**
 * The bill photos on file: the electric bill or the one bill sent (bills:bill), the bill this loan will pay when both
 * were sent (bills:loan_bill), a medical loan's paper
 * (need:loan_paper), and, when neither is there, the one from sign-up (it does not say which company, so it is only
 * ever shown). Pure.
 */
export function billPhotosOf(
   rows: ReadonlyArray<Pick<ClaimsEvidenceRow, 'key' | 'value'>> | null | undefined,
   intakeReads: unknown,
   now: number
): BillPhoto[] {
   const read = (key: string) => {
      const v = obj(rows?.find((r) => r.key === key)?.value);
      return v?.readable === true ? v : null;
   };
   const out: BillPhoto[] = [];
   const bill = read('bills:bill');
   if (bill) out.push(photoOf(bill, sentKind(bill), 'sent', now));
   const loanBill = read('bills:loan_bill');
   if (loanBill) out.push(photoOf(loanBill, billKindOf(str(loanBill.biller)), 'sent', now));
   const medical = read('need:loan_paper');
   if (medical) {
      // A utility bill can be sent for a medical loan as well (kind 'other'): then it goes by its company. Never added up.
      const known = typeof medical.kind === 'string' && medical.kind !== 'other';
      out.push({ ...photoOf(medical, known ? 'medical' : billKindOf(str(medical.biller)), 'sent', now), monthly: false });
   }
   if (!out.length) {
      const v = obj(obj(intakeReads)?.bill);
      if (v?.readable === true && (num(v.amount_due) != null || day(v.due_date))) out.push(photoOf(v, 'other', 'sign_up', now));
   }
   return out;
}

/** What the photos put into a month's costs: null = nothing that is fair to add. Pure. */
export function billMonthOf(photos: readonly BillPhoto[]): {
   utilityPhp: number | null;
   utility: BillKind | null;
   internetPhp: number | null;
} {
   const utility = photos.find((p) => p.monthly && (p.kind === 'electricity' || p.kind === 'water'));
   const internet = photos.find((p) => p.monthly && p.kind === 'internet');
   const php = (b: BillPhoto | undefined) => (b ? billMonthPhp(b) : null);
   return { utilityPhp: php(utility), utility: utility?.kind ?? null, internetPhp: php(internet) };
}

/** Each water or electricity bill whose month is known, with that month's amount: to say next to what they typed. Pure. */
export const utilityBills = (photos: readonly BillPhoto[]): Array<{ kind: BillKind; php: number }> =>
   photos.flatMap((b) => {
      const php = b.parts?.month ?? b.amountPhp;
      return b.monthly && php && (b.kind === 'electricity' || b.kind === 'water') ? [{ kind: b.kind, php }] : [];
   });
