import { type BillKind, billMonthOf, type BillPhoto, utilityBills } from '@/app/admin/scorecard/billPhoto';
import { expectedGov } from '@/app/admin/scorecard/govDeductions';
import { type BarKey, type IncomePicture, type PayslipsMonth, slipsPerMonth } from '@/app/admin/scorecard/incomePicture';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { payLandingOf, payPickOf, type PayPickView, type PayRouteView, payRouteViewOf } from '@/app/admin/scorecard/payRouteView';
import { type StatedPay, statedPayOf } from '@/app/admin/scorecard/statedPay';
import { FAMILY_WHO, type FamilyPeople, familyPeopleFrom, familyTotals, type FamilyWho, type HelperShare } from '@/lib/familyPeople';
import { isRentHome, type RentHome } from '@/lib/intake/cards';
import { type PayAnswers, payAnswersFrom } from '@/lib/payAnswers';

import { familyChangeLine } from '../../../../supabase/functions/_shared/familyChange';
import { payLandedOf } from '../../../../supabase/functions/_shared/payLanded';

// The scorecard's household line (Jimmy 2026-12-14): how many people live on this person's money, what their basics
// cost, and what the pay leaves after that. Rent, water and electricity and the debts they pay each month come off
// the NET pay (Emma's list 2026-12-15), from what they told us ("Your money now", or sign-up); one never asked is
// said so, never taken as zero. The bill photo is ONE bill (billPhoto.ts): it counts only where they gave no amount. Deductions only read right next to family size: nothing left at the end
// of the month is ordinary with a family to feed, and a question when nobody else lives on the money.
//
// That question is a flag for a person on the team to ask about. It is NOT a gambling finding: the money can also be
// rent, a debt they did not tell us about, people they support and did not count, or pay we read wrong. Gambling is
// still only what the papers show (scorecardModel.ts gamblingCell).
//
// Team only, display only: no stored number, rule, limit or decision reads it. Pure: no I/O, no clock.

/**
 * The first person's basics for a month (food, transport, load), in pesos, as a low and a high. Starting figures, not
 * measured ones; the owner sets them. Low = about the official food line for one person. High = the flat figure used
 * before, about the official poverty line for one person. Rent and bills are not in it.
 */
export const BASICS_FIRST_PHP = { low: 1900, high: 3000 } as const;
/** Each further person costs this share of the first: a household shares its costs. A starting figure too. */
export const BASICS_FURTHER_SHARE = 0.7;
/** A month of basics for this many people (1 or more). Pure. */
export const basicsPhp = (people: number): { low: number; high: number } => {
   const of = (first: number) => Math.round(first * (1 + (people - 1) * BASICS_FURTHER_SHARE));
   return { low: of(BASICS_FIRST_PHP.low), high: of(BASICS_FIRST_PHP.high) };
};
/** How much of the home's basics somebody else pays, by the words of the "Your family" card. Rough on purpose. */
export const HELPER_SHARE: Record<HelperShare, number> = { little: 0.25, half: 0.5, most: 0.75 };
/** The basics less the share somebody else at home pays: off both ends, and neither below one person's, they still eat. Pure. */
export const basicsAfterHelp = (people: number, share: HelperShare | null | undefined): { low: number; high: number } => {
   const all = basicsPhp(people);
   if (!share) return all;
   const one = basicsPhp(1);
   const less = (php: number) => Math.round(php * (1 - HELPER_SHARE[share]));
   return { low: Math.max(one.low, less(all.low)), high: Math.max(one.high, less(all.high)) };
};
/**
 * School for one child, a month, as a low and a high (fare, food there, things to buy, fees). A STARTING figure, not a measured
 * one; the owner sets it. Derived, for want of a figure per child: the PSA's 2023 family survey has families spend about
 * ₱258,050 a year, about 4% of it on education, so about ₱860 a month for a whole family. Replace it when a measured figure per
 * child exists. No official figure sets sons apart from daughters, so neither do we. Only for the children who are in school; not asked
 * (everyone before 2027-01-02) = anything from nothing to all of them, so nobody is asked about on a guess.
 */
export const SCHOOL_PHP = { low: 300, high: 900 } as const;
/** Basics for the people, and school for the children who go; `inSchool` null = not asked. Pure. */
export const familyPhp = (people: number, kids: number, inSchool: number | null): { low: number; high: number } => {
   const basics = basicsPhp(people);
   return { low: basics.low + (inSchool ?? 0) * SCHOOL_PHP.low, high: basics.high + (inSchool ?? kids) * SCHOOL_PHP.high };
};
/** The family figure has the starting figure for school in it. Never with the "Your family" card: there school is their own figure. Pure. */
export const withSchool = (h: Pick<HouseholdBudget, 'kids' | 'kidsInSchool' | 'family'>): boolean =>
   !h.family && Boolean(h.kids) && h.kidsInSchool !== 0;
/** Money out within this share of the pay counts as "all of it goes out". */
export const ALL_OUT_SHARE = 0.95;
/** The flag needs at least this much pay beyond one person's basics: below it, nothing left is no surprise. */
export const FLAG_MIN_SPARE_PHP = 2000;
/** A money history shorter than this cannot stand for a month. */
export const MONTH_MIN_DAYS = 25;

/** The pay-gap flag needs at least this much unexplained, and at least this share of gross. */
export const GAP_MIN_PHP = 1000;
export const GAP_MIN_SHARE = 0.05;

export type HouseholdUser = {
   about_kids?: string | number | null;
   about_others?: string | number | null;
   /** The "Your family" card (familyPeople.ts). There = the two above and the money sent on "Your pay" are not read for the sum. */
   family?: unknown;
   /** What they had said before the card, each time the card's numbers were other ones (save_family_people): [{kids, others, at}]. */
   family_before?: unknown;
   /** How many of the kids are in school, and when they said so. */
   about_kids_in_school?: number | null;
   about_kids_in_school_at?: string | null;
   family_changes?: unknown;
   pay_answers?: unknown;
   /** "Your money now" or sign-up answers (admin_user_dossier user.loan_checkin): rent, bills, debts. */
   loan_checkin?: unknown;
   /** What they answered in the interview when the papers showed less than they said: {v, at} (20270103190000). */
   income_gap?: unknown;
   /** The "How do you get paid?" card and the check of it (payRouteView.ts). */
   pay_route?: unknown;
   pay_route_at?: string | null;
   pay_route_check?: unknown;
   /** Which of their two numbers for a month of pay is right (payPickOf). */
   pay_pick?: unknown;
   /** The papers the server counted; here only its look for the payslip's pay (payRouteView.ts). */
   screening_papers?: unknown;
};

/** Rent, water and electricity, and debts paid each month, as they said. null = never asked (never zero). */
export type HomeCosts = {
   rentPhp: number | null;
   /** They share the rent: rentPhp is their share. */
   rentShared: boolean;
   /** Why they pay no rent, when they said (never part of a sum). */
   rentHome?: RentHome;
   /** Water and electricity; 0 when someone else pays. */
   billsPhp: number | null;
   /** Debts paid each month, not counting loans taken from pay (those are already off the net pay). */
   debtsPhp: number | null;
   /** The bills amount is the sign-up answer, which asked for internet and phone too (the later question does not). */
   billsWithNet?: boolean;
};

const objOf = (v: unknown): Record<string, unknown> | null =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const pesosOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** Pure: rent, bills and debts from loan_checkin (the newest answer, else sign-up). A part that does not read is null. */
export function homeCostsOf(raw: unknown): HomeCosts {
   const lc = objOf(raw);
   const answers = objOf(lc?.answers) ?? {};
   const signUp = objOf(lc?.sign_up) ?? {};
   const part = (k: string) => objOf(answers[k]) ?? objOf(signUp[k]);
   const rent = part('rent');
   const bills = part('bills');
   const debts = part('debts');
   return {
      rentPhp: rent?.mode === 'none' ? 0 : rent?.mode === 'pay' || rent?.mode === 'share' ? pesosOf(rent.amount) : null,
      rentShared: rent?.mode === 'share',
      ...(rent?.mode === 'none' && isRentHome(rent.home) ? { rentHome: rent.home } : {}),
      billsPhp: bills?.none === true ? 0 : bills?.none === false ? pesosOf(bills.amount) : null,
      ...(bills && !objOf(answers.bills) ? { billsWithNet: true } : {}),
      debtsPhp: debts?.has === 'no' ? 0 : debts?.has === 'yes' ? pesosOf(debts.monthly) : null
   };
}

/** What the "Your pay" card says leaves their pay that nothing they told us accounts for. */
export type PayGap = {
   /** gross − what lands. */
   takenPhp: number;
   /** Loans from pay and a cash advance, as they named them. */
   namedPhp: number;
   /** takenPhp − government deductions by the official rates − namedPhp − what the payslips' own lines explain; only when it is big enough to ask about. */
   gapPhp: number;
   text: string;
};

/**
 * The hidden-loan check: take-home well below gross minus the government deductions (govDeductions.ts) and the loans they
 * named. On a month of payslips when we hold one (what they type is often a guess), else on their own numbers.
 * `explainedPhp` = what that month's payslips show as attendance or company deductions; `gsis` = a government employee,
 * who pays GSIS instead of SSS. null = no answer, or nothing big enough to ask about. A question for the team, never a finding. Pure.
 */
export function payGapOf(
   pay: PayAnswers | null,
   slips: { gross: number; net: number } | null = null,
   explainedPhp = 0,
   opts: { gsis?: boolean } = {}
): PayGap | null {
   if (!pay) return null;
   const { gross, net } = slips ?? pay;
   const takenPhp = gross - net;
   const namedPhp = pay.loan_month + pay.advance;
   const govPhp = expectedGov(gross, opts).totalPhp;
   const gapPhp = Math.round(takenPhp - govPhp - namedPhp - explainedPhp);
   if (gapPhp < Math.max(GAP_MIN_PHP, gross * GAP_MIN_SHARE)) return null;
   const reasons = [
      `government deductions (about ${peso(govPhp)} by the official rates)`,
      explainedPhp > 0 ? `the ${peso(explainedPhp)} for attendance and company deductions on the payslips` : null,
      namedPhp > 0 ? `the ${peso(namedPhp)} in loans and advances they named` : null
   ].filter((x): x is string => x != null);
   return {
      takenPhp,
      namedPhp,
      gapPhp,
      text: `About ${peso(gapPhp)} a month leaves their pay that ${andList(reasons)} do not explain (${peso(gross)} pay, ${peso(net)} received${slips ? ' on the payslips' : ''}). Most often this is a loan they did not mention. Ask what it is.`
   };
}

/** What a month of payslips shows was taken, kind by kind. The pay box and the hidden-loan question both read this one. */
export type SlipTaken = {
   gross: number;
   /** What lands: the month of pay of the sum. */
   net: number;
   parts: Array<{ key: Exclude<BarKey, 'left'>; php: number; lines: Array<{ label: string; php: number }> }>;
   /** 'total' = the payslips do not say what it was taken for. */
   detail: 'lines' | 'total';
   /** The payslips we hold are not this month exactly: brought to it. */
   scaled: boolean;
};

/** The payslips' own kinds, brought to the month that lands; null = no payslip in pesos with a pay on it. Pure. */
export function slipTakenOf(income: IncomePicture | null, lands: number): SlipTaken | null {
   if (!income || income.currency !== 'PHP') return null;
   const src = income.payslipsMonth ?? income.payslip;
   if (!src) return null;
   // Without a 13th month or a bonus, as the month that lands is.
   const net = src.oneTime?.normalNet ?? src.net;
   if (!(net > 0)) return null;
   const by = lands / net;
   const parts = src.bar.flatMap((b) => {
      const php = round(b.php * by);
      return b.key === 'left' || php <= 0 ? [] : [{ key: b.key, php, lines: b.lines.map((l) => ({ label: l.label, php: l.php * by })) }];
   });
   return { gross: lands + parts.reduce((n, b) => n + b.php, 0), net: lands, parts, detail: src.detail, scaled: Math.abs(by - 1) > 0.01 };
}

/**
 * The same question on payslips that name their lines: only what stands on them with no name we know, and not the loans they
 * told us about that no line names. A loan the payslip shows is in the pay box already: never asked about again. Pure.
 */
export function slipGapOf(pay: PayAnswers | null, slip: SlipTaken): PayGap | null {
   if (!pay) return null;
   const php = (key: BarKey) => slip.parts.find((p) => p.key === key)?.php ?? 0;
   const namedPhp = pay.loan_month + pay.advance;
   const gapPhp = round(php('unexplained') - Math.max(0, namedPhp - php('loans')));
   if (gapPhp < Math.max(GAP_MIN_PHP, slip.gross * GAP_MIN_SHARE)) return null;
   const names = slip.parts.find((p) => p.key === 'unexplained')?.lines.map((l) => l.label) ?? [];
   return {
      takenPhp: slip.gross - slip.net,
      namedPhp,
      gapPhp,
      text: `About ${peso(gapPhp)} a month is taken on the payslip and we do not know for what${names.length ? ` (${names.join(', ')})` : ''}. Most often this is a loan they did not mention. Ask what it is.`
   };
}

export type HouseholdFlag = {
   /** Pay beyond one person's basics that went out and nothing accounts for. */
   sparePhp: number;
   text: string;
   /** What the same history already names (lenders, betting), so the team does not ask about it twice. */
   known: string | null;
};

export type HouseholdBudget = {
   /** As they said; null = never asked or not answered. A card's "5+" is 5: read it as "5 or more". */
   kids: number | null;
   others: number | null;
   /** How many of the kids are in school; null = never asked, or the number of kids changed since. */
   kidsInSchool: number | null;
   /** "Sign-up: 2 kids. Interview: nobody." when they changed it there; null = one answer only. */
   familyChanged: string | null;
   /** Them plus kids plus others; null until both are answered. */
   people: number | null;
   /** At least this many: them plus the kids when the other people were never answered. Same as `people` when both are. */
   peopleMin: number | null;
   /** Pay after deductions for a month: from the payslips of one send added up to a month, else their newest payslips added up to one (payslipsMonth), else one payslip times its cycle (a half-month payslip counts twice), else the month the document check added up, else the pay seen arriving in their own history, else what they said they receive; null = none. */
   payMonth: number | null;
   /** Where payMonth comes from. */
   payFrom: 'payslip' | 'seen' | 'said' | null;
   /** The same in a few words, for the team: how sure the figure is. null = no pay. */
   paySource: string | null;
   /** Where that pay is in their own history: "Seen arriving: ₱9,000 and ₱8,500 on 15 Dec"; null = not seen, or not from payslips. */
   paySeen: string | null;
   /** What they said they earn, when a paper gives payMonth and the two are not the same; null = they agree, or there is no paper. */
   statedPay: StatedPay | null;
   /** payMonth is one half-month or weekly payslip multiplied up: every figure made from it is "about". */
   payAbout: boolean;
   /** "How do you get paid?": what they said and what their history shows; null = not answered. */
   route: PayRouteView | null;
   /** Their two numbers for a month of pay did not agree, and which one they picked; null = never asked. */
   payPick: PayPickView | null;
   /** The "Your pay" card, as they answered it; null = not answered. */
   pay: PayAnswers | null;
   /** Money sent to family plus paluwagan, a month, as they said; 0 when none or not answered. */
   sendsPhp: number;
   /** What the payslips show was taken; null = the pay is not from a payslip, or its lines are not here. */
   slip: SlipTaken | null;
   /** Without that: the month before and after deductions, from payslips added up elsewhere or from their own word. */
   askedOn: { gross: number; net: number } | null;
   /** The hidden-loan question, on the same numbers as the pay box; null = nothing to ask. */
   payGap: PayGap | null;
   /**
    * Basics for people (else peopleMin), the low end; leftAfterNeeds is worked out with this one. With the "Your family" card: less the
    * helper's share, and school is their own figure (family.schoolPhp), not in here. Without it: plus the starting figure for school.
    */
   needsPhp: number | null;
   /** The high end of the basics; leftAfterNeedsLow is worked out with this one. */
   needsHighPhp: number | null;
   /** needsPhp counts peopleMin only: the other people were never answered, so it is this or more. */
   needsAtLeast: boolean;
   /** Rent, water and electricity, and debts a month, as they said; null parts were never asked. */
   costs: HomeCosts;
   /** What the sum takes for water and electricity: what they said, else the one bill on file (`photo` = which). */
   billsUsed: { php: number | null; photo: BillKind | null };
   /** They typed an amount, and a bill is on file too: said beside it, never compared and never in the sum. */
   billsBeside: string | null;
   /** An internet or phone bill on file: its own cost, nobody asked about it. */
   internetPhp: number | null;
   /** What was never asked of rent, bills and debts, in words ("rent and bills"); null = all known. */
   notAsked: string | null;
   /** payMonth − rent − bills − debts − sendsPhp − school; null until all are known (`family.unsure` too). Can be below zero. */
   leftAfterBills: number | null;
   /**
    * payMonth − needsPhp − sendsPhp − school − whichever of rent, bills and debts are known; can be below zero. The HIGH end
    * of what is left: "below zero" is only said when this one is. null when they were not sure what family costs.
    */
   leftAfterNeeds: number | null;
   /** The low end: the same with needsHighPhp. */
   leftAfterNeedsLow: number | null;
   /** Money out in the history, scaled to 30 days, without what went to their own accounts; null = no month of history. */
   outMonth: number | null;
   flag: HouseholdFlag | null;
   /** What the "Your family" card adds; not there when they have not answered it. */
   family?: FamilyCosts;
};

export type FamilyCosts = {
   people: FamilyPeople;
   /** Money sent to family somewhere else, a month. */
   sentPhp: number;
   /** They were not sure on the card, so it is the amount from "Your pay". */
   sentFromPay: boolean;
   schoolPhp: number;
   /** What is still not known, in words ("money to parents"); null = all of it is. */
   unsure: string | null;
   /** Kids and others as they said them before this card, when the card says other numbers. Not there = the same, or nothing before. */
   before?: { kids: number | null; others: number | null };
};

const count = (v: unknown): number | null => {
   if (v == null || v === '') return null;
   const n = Number(v);
   return Number.isInteger(n) && n >= 0 && n <= 20 ? n : null;
};
const round = (n: number) => Math.round(n);

/** The answer, when it still fits: more than the kids they have now, or another number of kids since, and it is open again. */
function inSchoolOf(user: HouseholdUser | null | undefined, kids: number | null): number | null {
   const n = count(user?.about_kids_in_school);
   if (n == null || !kids || n > kids) return null;
   const at = Date.parse(user?.about_kids_in_school_at ?? '');
   const changed = (Array.isArray(user?.family_changes) ? user.family_changes : []).some((c) => {
      const o = objOf(c);
      return o != null && o.kids !== o.kids_was && Date.parse(String(o.at)) > at;
   });
   return changed ? null : n;
}

export { slipsPerMonth };

const peso = (n: number) => `₱${String(round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

/** "a", "a and b", "a, b and c". */
export const andList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Who the money goes to, inside a sentence. */
export const FAMILY_WORD: Record<FamilyWho, string> = {
   kids: 'kids',
   partner: 'their partner',
   parents: 'their parents',
   others: 'other family'
};

/**
 * What family costs each month, from the "Your family" card. Nothing counts twice: who lives at home is in the basics
 * only, who lives somewhere else is in the money sent only, and the money sent on "Your pay" is not added to it. It stands
 * in only when they were not sure on the card and it is more than the amounts they did know. Pure.
 */
function familyCosts(people: FamilyPeople, remitPhp: number, before: FamilyCosts['before']): FamilyCosts {
   const t = familyTotals(people);
   const sentFromPay = t.awayUnsure.length > 0 && remitPhp > t.awayPhp;
   const unsure = [
      t.awayUnsure.length && !sentFromPay ? `money to ${andList(t.awayUnsure.map((w) => FAMILY_WORD[w]))}` : null,
      t.schoolUnsure ? 'school costs' : null
   ].filter((x): x is string => x != null);
   return {
      people,
      sentPhp: sentFromPay ? remitPhp : t.awayPhp,
      sentFromPay,
      schoolPhp: t.schoolPhp,
      unsure: unsure.length ? andList(unsure) : null,
      ...(before ? { before } : {})
   };
}

/** The oldest entry of users.family_before: what they had said before the card. Anything else = nothing. Pure. */
function familyBefore(raw: unknown): FamilyCosts['before'] {
   const first: unknown = Array.isArray(raw) ? raw[0] : null;
   if (!first || typeof first !== 'object') return undefined;
   const { kids, others } = first as Record<string, unknown>;
   const n = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
   return n(kids) == null && n(others) == null ? undefined : { kids: n(kids), others: n(others) };
}

/** "rent and bills", "debts", "rent, bills and debts"; null = all three known. */
const notAskedText = (c: HomeCosts, oneBill = false): string | null => {
   const parts = [
      c.rentPhp == null ? 'rent' : null,
      c.billsPhp == null ? (oneBill ? 'the other bills' : 'bills') : null,
      c.debtsPhp == null ? 'debts' : null
   ].filter((x): x is string => x != null);
   return parts.length ? andList(parts) : null;
};

/** "one electricity bill on file: ₱2,900", for next to the amount they typed; null = no amount typed, or no such bill. Pure. */
function besideTyped(c: HomeCosts, bills: BillPhoto[] = []): string | null {
   if (!c.billsPhp) return null;
   const on = utilityBills(bills).map((b) => `one ${b.kind} bill on file: ${peso(b.php)}`);
   return on.length ? on.join(', ') : null;
}

/** What the bills amount they typed is for. Pure. */
export const billsWords = (c: HomeCosts): string => (c.billsWithNet ? 'water, electricity and internet' : 'water and electricity');

/** Each known amount taken off, in words: "₱3,000 rent, ₱1,200 water and electricity, ₱1,500 debts". Pure. */
export function costsTakenText(c: HomeCosts, internetPhp: number | null = null, only: BillKind | null = null): string | null {
   const parts = [
      c.rentPhp ? `${peso(c.rentPhp)} rent${c.rentShared ? ' (their share)' : ''}` : null,
      c.billsPhp ? `${peso(c.billsPhp)} ${only ?? billsWords(c)}` : null,
      internetPhp ? `${peso(internetPhp)} internet` : null,
      c.debtsPhp ? `${peso(c.debtsPhp)} debts` : null
   ].filter(Boolean);
   return parts.length ? parts.join(', ') : null;
}

/** "After ₱5,000 rent and ₱3,000 for one person's basics, about ₱9,000 of the pay is not explained. Rent not asked yet. " */
const spareSentence = (
   sparePhp: number,
   sendsPhp: number,
   c: HomeCosts,
   notAsked: string | null,
   internetPhp: number | null,
   only: BillKind | null
) => {
   const taken = [costsTakenText(c, internetPhp, only), sendsPhp ? `${peso(sendsPhp)} for family or a paluwagan` : null]
      .filter(Boolean)
      .join(', ');
   const basics = `up to ${peso(BASICS_FIRST_PHP.high)} for one person’s basics (our estimate)`;
   return `After ${taken ? `${taken} and ` : ''}${basics}, about ${peso(sparePhp)} of the pay is not explained. ${notAsked ? `${notAsked.charAt(0).toUpperCase()}${notAsked.slice(1)} not asked yet. ` : ''}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const MONTH_MS = 31 * 86_400_000;

/**
 * The pay of this month's payslips on the lines of their history, as it came in: with the 13th month still in it, which the month
 * of pay leaves out. Said, so the two figures never look like a mistake. `landing` = the server's own look (pay_landings): it also
 * reads histories this page does not hold. Money under their own name is not called pay arriving. Pure.
 */
export function paySeenOf(income: IncomePicture | null | undefined, landing: unknown = null): string | null {
   const month = income?.payslipsMonth;
   const to = month?.to ?? income?.payslip?.period;
   if (!income || !to || (landing as { from_self?: unknown } | null)?.from_self === true) return null;
   const held = month?.count ?? 1;
   const ofMonth = (period: string | null) =>
      period != null && (month ? period <= to && Date.parse(to) - Date.parse(period) < MONTH_MS : period === to);
   const here = (income.landed ?? []).filter((l) => ofMonth(l.period)).slice(0, held);
   const server = here.length ? null : payLandedOf(landing);
   const theirs = server && income.payslips.some((p) => ofMonth(p.period) && Math.abs(p.net - server.net) <= 1);
   const seen = (server && theirs ? [{ net: server.net, date: server.on }] : here).sort(
      (a, b) => a.date.localeCompare(b.date) || b.net - a.net
   );
   if (!seen.length) return null;
   const days = [...new Set(seen.map((l) => l.date))].map(
      (d) => `${andList(seen.filter((l) => l.date === d).map((l) => peso(l.net)))} on ${dayText(d)}`
   );
   const extra = (month ?? income.payslip)?.oneTime?.php;
   return `Seen arriving${seen.length < held ? ` (${seen.length} of ${held})` : ''}: ${andList(days)}${extra ? `. ${peso(extra)} of the pay was a 13th month or bonus, left out here` : ''}`;
}

const monthSource = (n: number) => (n === 1 ? 'one monthly payslip' : `from ${n} payslips of one month`);

/**
 * The month one send adds up to, when it is one: two halves, four weeks or one monthly payslip. A longer stretch (three
 * halves, or a half next to a monthly payslip) was brought back to a month by averaging: not used. The tile and the
 * checklist count the payslips with this too. Pure.
 */
export function sendMonthOf(income: IncomePicture | null | undefined): PayslipsMonth | null {
   const month = income?.payslip?.month;
   if (!month || month.count === 3) return null;
   const perMonth = slipsPerMonth(income.payslip?.periodDays ?? null);
   if (perMonth == null) return month;
   if (month.count !== Math.floor(perMonth)) return null;
   const monthly = income.payslips.some((p) => slipsPerMonth(p.periodDays) === 1);
   return perMonth === 2 && monthly ? null : month;
}

/**
 * The household line, or null when there is nothing to say (family never answered and no payslip).
 * Pesos only: the basics figure is in pesos, so a paper in another currency gets the family size and no sums.
 */
export function buildHouseholdBudget(input: {
   user: HouseholdUser | null | undefined;
   income: IncomePicture | null;
   goes: MoneyGoes | null;
   /** The bill photos on file (billPhotosOf); none = only what they typed. */
   bills?: BillPhoto[];
   /** One month of their payslips added up (payLanded.ts), for when the newest payslip's own days make none. */
   payslipMonth?: { gross: number; net: number } | null;
   /** The income cards of the interview as they sent them (pre_screenings.intake): what they said they earn. */
   intake?: unknown;
}): HouseholdBudget | null {
   const card = familyPeopleFrom(input.user?.family);
   const kids = card ? card.home.kids : count(input.user?.about_kids);
   const others = card ? card.home.partner + card.home.parents + card.home.others : count(input.user?.about_others);
   const kidsInSchool = inSchoolOf(input.user, kids);
   const people = kids != null && others != null ? 1 + kids + others : null;
   const peopleMin = people ?? (kids != null ? 1 + kids : null);

   const slip = input.income?.payslip ?? null;
   const php = (input.income?.currency ?? 'PHP') === 'PHP';
   const perMonth = slip ? slipsPerMonth(slip.periodDays) : null;
   // Payslips added up are the real month; one payslip times two only stands in for it.
   const newestMonth = input.income?.payslipsMonth;
   // Four weekly payslips are 28 days: brought up to a month, as one weekly payslip is (slipsPerMonth).
   const weeks = newestMonth && newestMonth.count >= 4 ? 52 / 12 / newestMonth.count : 1;
   const newestNet = newestMonth ? (newestMonth.oneTime?.normalNet ?? newestMonth.net) * weeks : 0;
   const sendMonth = php ? sendMonthOf(input.income) : null;
   const added = php ? (sendMonth?.net ?? (newestNet > 0 ? round(newestNet) : null)) : null;
   // Without the 13th month and one-time bonuses: they do not come again next payday (oneTimePay.ts).
   const slipNet = slip ? (slip.oneTime?.normalNet ?? slip.net) : 0;
   const slipMonth = php && perMonth != null && slipNet > 0 ? round(slipNet * perMonth) : null;
   const pay = payAnswersFrom(input.user?.pay_answers);
   const route = payRouteViewOf(input.user);
   const seenMonth = route?.seenMonth ?? null;
   const slips = php ? (input.payslipMonth ?? null) : null;
   const paperMonth = added ?? slipMonth ?? (slips ? round(slips.net) : null);
   const payMonth = paperMonth ?? seenMonth ?? pay?.net ?? route?.saidMonth ?? null;
   const payFrom = paperMonth != null ? 'payslip' : seenMonth != null ? 'seen' : payMonth != null ? 'said' : null;
   // One half (or one week) multiplied up: a single one is often unusual, so it is never shown as a fact.
   const payAbout = added == null && slipMonth != null && perMonth !== 1;
   const paySource =
      added != null
         ? monthSource(sendMonth?.count ?? newestMonth?.count ?? 1)
         : slipMonth != null
           ? perMonth === 1
              ? monthSource(1)
              : perMonth === 2
                ? 'one half-month payslip, doubled'
                : 'one weekly payslip, made into a month'
           : payFrom === 'payslip'
             ? 'from their payslips of one month'
             : payFrom === 'seen'
               ? 'from their money history'
               : payFrom === 'said'
                 ? `their own number, ${slip || input.income?.payslipUnreadable ? 'no month from the payslip' : 'no payslip yet'}`
                 : null;
   if (people == null && payMonth == null && kids == null) return null;
   // One set of numbers for the pay box and for what we ask: the payslips first, then what they said.
   const slipTaken = payFrom === 'payslip' && payMonth ? slipTakenOf(input.income, payMonth) : null;
   const askedOn = slipTaken ? null : (slips ?? (pay ? { gross: pay.gross, net: pay.net } : null));

   const family = card ? familyCosts(card, pay?.remit ?? 0, familyBefore(input.user?.family_before)) : null;
   const sendsPhp = (family ? family.sentPhp : (pay?.remit ?? 0)) + (pay?.paluwagan ?? 0);
   const schoolPhp = family?.schoolPhp ?? 0;
   const costs = homeCostsOf(input.user?.loan_checkin);
   const month = billMonthOf(input.bills ?? []);
   // The photo is one bill; what they typed is for several together, so the two are never set against each other. The
   // sign-up answer has internet and phone in it already: that bill is then never taken off again.
   const photoCounts = costs.billsPhp == null && month.utilityPhp != null;
   const photoKind = month.utility;
   const billsUsed = { php: photoCounts ? month.utilityPhp : costs.billsPhp, photo: photoCounts ? photoKind : null };
   const internetPhp = costs.billsWithNet === true && costs.billsPhp != null ? null : month.internetPhp;
   const knownCosts = (costs.rentPhp ?? 0) + (billsUsed.php ?? 0) + (internetPhp ?? 0) + (costs.debtsPhp ?? 0);
   // One bill in hand is not all of them: what is still to ask is the rest.
   const notAsked = notAskedText(costs, photoCounts);
   // With the "Your family" card somebody else at home may pay a part of the food and the home, and school is their own figure from
   // the card (schoolPhp above): the starting figure per child in school is not added on top, so school never counts twice. Without
   // the card: the basics and the starting figure.
   const basics =
      peopleMin == null ? null : card ? basicsAfterHelp(peopleMin, card.helper?.share) : familyPhp(peopleMin, kids ?? 0, kidsInSchool);
   const needsPhp = basics?.low ?? null;
   const needsHighPhp = basics?.high ?? null;
   // Not sure what family costs: no figure for what is left, neither after bills nor after basics.
   const unsure = Boolean(family?.unsure);
   const leftAfterBills = payMonth != null && !notAsked && !unsure ? payMonth - knownCosts - sendsPhp - schoolPhp : null;
   const leftWith = (needs: number | null) =>
      payMonth != null && needs != null && !unsure ? payMonth - needs - sendsPhp - schoolPhp - knownCosts : null;
   const leftAfterNeeds = leftWith(needsPhp);
   const leftAfterNeedsLow = leftWith(needsHighPhp);

   const g = input.goes && input.goes.currency === 'PHP' && (input.goes.days ?? 0) >= MONTH_MIN_DAYS ? input.goes : null;
   const kindPhp = (kind: string) => g?.kinds.find((k) => k.kind === kind)?.php ?? 0;
   const outMonth = g ? round(((g.outPhp - kindPhp('own')) * 30) / (g.days as number)) : null;

   let flag: HouseholdFlag | null = null;
   if (people === 1 && !card?.away.length && payMonth != null && outMonth != null && leftAfterNeedsLow != null) {
      const allOut = outMonth >= payMonth * ALL_OUT_SHARE;
      // On the low end of what is left: the same people are asked about as with one flat figure.
      if (allOut && leftAfterNeedsLow >= FLAG_MIN_SPARE_PHP) {
         const known = [
            kindPhp('lender') > 0 ? `${peso(kindPhp('lender'))} of it went to lenders` : null,
            kindPhp('betting') > 0 ? `${peso(kindPhp('betting'))} to betting` : null
         ].filter(Boolean);
         flag = {
            sparePhp: leftAfterNeedsLow,
            text: `Nobody else lives on this money, yet all of it goes out: ${payAbout ? 'about ' : ''}${peso(payMonth)} pay after deductions, ${peso(outMonth)} out in a month. ${spareSentence(leftAfterNeedsLow, sendsPhp, { ...costs, billsPhp: billsUsed.php }, notAsked, internetPhp, photoCounts ? photoKind : null)}Ask where it goes: gambling, a debt we don’t know about, or people they support.`,
            known: known.length ? known.join(', ') : null
         };
      }
   }

   return {
      kids,
      others,
      kidsInSchool,
      familyChanged: familyChangeLine(input.user?.family_changes),
      people,
      peopleMin,
      payMonth,
      payFrom,
      paySource,
      paySeen: payFrom === 'payslip' ? paySeenOf(input.income, payLandingOf(input.user)) : null,
      statedPay:
         payMonth != null && payFrom !== 'said'
            ? statedPayOf(payMonth, {
                 intake: input.intake,
                 checkin: input.user?.loan_checkin,
                 gap: input.user?.income_gap,
                 typedPhp: pay?.net
              })
            : null,
      payAbout,
      route,
      payPick: payPickOf(input.user),
      pay,
      sendsPhp,
      slip: slipTaken,
      askedOn,
      // The rates are the Philippines': no figure for a person whose papers are in another currency.
      payGap: !php ? null : slipTaken?.detail === 'lines' ? slipGapOf(pay, slipTaken) : payGapOf(pay, slipTaken ?? slips),
      needsPhp,
      needsHighPhp,
      needsAtLeast: needsPhp != null && people == null,
      costs,
      billsUsed,
      billsBeside: besideTyped(costs, input.bills),
      internetPhp,
      notAsked,
      leftAfterBills,
      leftAfterNeeds,
      leftAfterNeedsLow,
      outMonth,
      flag,
      ...(family ? { family } : {})
   };
}

const GROUP: Record<FamilyWho, [string, string]> = {
   kids: ['kid', 'kids'],
   partner: ['partner', 'partners'],
   parents: ['parent', 'parents'],
   others: ['other relative', 'other relatives']
};
/** "2 kids", "partner" (there is only one), "1 parent". Pure. */
export const groupText = (who: FamilyWho, n: number): string => (who === 'partner' ? 'partner' : `${n} ${GROUP[who][n === 1 ? 0 : 1]}`);

/** "Them + 2 kids + partner = 4 at home. Somewhere else: 2 parents". Pure. */
export function familyText(f: FamilyPeople): string {
   const home = FAMILY_WHO.filter((w) => f.home[w]).map((w) => groupText(w, f.home[w]));
   const at = home.length ? `Them + ${home.join(' + ')} = ${familyTotals(f).home} at home` : 'Just them at home';
   return f.away.length ? `${at}. Somewhere else: ${andList(f.away.map((x) => groupText(x.who, x.n)))}` : at;
}

/** What is not known yet of the sum after bills: never asked, or they were not sure. Pure. */
export const notKnown = (h: Pick<HouseholdBudget, 'notAsked' | 'family'>): string | null =>
   [h.notAsked, h.family?.unsure].filter(Boolean).join(' and ') || null;

/** "partner pays about half": who else pays for the home; null = nobody. Pure. */
export const helperText = (f: FamilyPeople): string | null =>
   f.helper
      ? `${{ partner: 'partner pays', parents: 'parents pay', others: 'other family pays' }[f.helper.who]} ${{ little: 'a little', half: 'about half', most: 'most' }[f.helper.share]}`
      : null;

/** "Them + 2 kids + 1 other = 4 people"; "Just them"; null until both are answered. Pure. */
export function householdText(b: Pick<HouseholdBudget, 'kids' | 'others' | 'people' | 'family'>): string | null {
   if (b.family) return familyText(b.family.people);
   if (b.people == null || b.kids == null || b.others == null) return null;
   if (b.people === 1) return 'Just them';
   const more = (n: number) => (n >= 5 ? '5 or more' : String(n));
   const parts = [
      b.kids ? `${more(b.kids)} kid${b.kids === 1 ? '' : 's'}` : null,
      b.others ? `${more(b.others)} other${b.others === 1 ? '' : 's'}` : null
   ].filter(Boolean);
   const atLeast = b.kids >= 5 || b.others >= 5 ? 'at least ' : '';
   return `Them + ${parts.join(' + ')} = ${atLeast}${b.people} people`;
}

export const householdMoney = peso;
/** An amount that can be below zero: "−₱2,100". */
export const signedMoney = (n: number) => (n < 0 ? `−${peso(-n)}` : peso(n));
/** A figure made from the pay, in words: "₱13,800", "about ₱13,800" on one payslip multiplied up. */
export const fromPay = (h: Pick<HouseholdBudget, 'payAbout'>, php: number) => `${h.payAbout ? 'about ' : ''}${signedMoney(php)}`;
/** What is left after basics, lowest first: "about ₱10,800 to ₱11,900"; null = not worked out. */
export const afterBasicsText = (h: Pick<HouseholdBudget, 'payAbout' | 'leftAfterNeeds' | 'leftAfterNeedsLow'>): string | null =>
   h.leftAfterNeeds == null || h.leftAfterNeedsLow == null
      ? null
      : `${fromPay(h, h.leftAfterNeedsLow)} to ${signedMoney(h.leftAfterNeeds)}`;
/** For a small box: a line never ends on a minus or on the "to" of a range. */
export const unbroken = (text: string) => text.replace(/−/g, '−\u2060').replace(/ to (?=[−₱])/g, ' to\u00a0');
/** Who the basics are counted for: "4 people", "at least 2 people", "one person". */
export function basicsFor(h: Pick<HouseholdBudget, 'people' | 'peopleMin' | 'needsAtLeast'>): string {
   const n = h.peopleMin ?? h.people ?? 1;
   return `${h.needsAtLeast ? 'at least ' : ''}${n === 1 ? 'one person' : `${n} people`}`;
}
/** How the basics were counted, under their figure. Pure. */
export const basicsNote = (h: Pick<HouseholdBudget, 'peopleMin' | 'needsAtLeast' | 'family'>): string =>
   [
      `our estimate${h.peopleMin === 1 ? '' : ', each person after the first counts for less'}`,
      h.needsAtLeast ? 'other people not asked yet' : null,
      h.family ? helperText(h.family.people) : null
   ]
      .filter(Boolean)
      .join('; ');
