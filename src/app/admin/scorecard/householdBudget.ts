import { type BillKind, billMonthOf, billOverSaid, type BillPhoto } from '@/app/admin/scorecard/billPhoto';
import { expectedGov, govLabels, namesGsis } from '@/app/admin/scorecard/govDeductions';
import { type IncomePicture, type PayslipsTotal, slipsPerMonth } from '@/app/admin/scorecard/incomePicture';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { type PayRouteView, payRouteViewOf } from '@/app/admin/scorecard/payRouteView';
import { FAMILY_WHO, type FamilyPeople, familyPeopleFrom, familyTotals, type FamilyWho, type HelperShare } from '@/lib/familyPeople';
import { type PayAnswers, payAnswersFrom } from '@/lib/payAnswers';

// The scorecard's household line (Jimmy 2026-12-14): how many people live on this person's money, what their basics
// cost, and what the pay leaves after that. Rent, water and electricity and the debts they pay each month come off
// the NET pay (Emma's list 2026-12-15), from what they told us ("Your money now", or sign-up); one never asked is
// said so, never taken as zero. The bill photo (billPhoto.ts) counts where it shows more than they typed. Deductions only read right next to family size: nothing left at the end
// of the month is ordinary with a family to feed, and a question when nobody else lives on the money.
//
// That question is a flag for a person on the team to ask about. It is NOT a gambling finding: the money can also be
// rent, a debt they did not tell us about, people they support and did not count, or pay we read wrong. Gambling is
// still only what the papers show (scorecardModel.ts gamblingCell).
//
// Team only, display only: no stored number, rule, limit or decision reads it. Pure: no I/O, no clock.

/**
 * One person's basics for a month (food, transport, load), in pesos. A starting figure, not a measured one: change
 * it here when the team has a better number. Rent and bills are not in it.
 */
export const NEEDS_PER_PERSON_PHP = 3000;
/** How much of the home's basics somebody else pays, by the words of the "Your family" card. Rough on purpose. */
export const HELPER_SHARE: Record<HelperShare, number> = { little: 0.25, half: 0.5, most: 0.75 };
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
   pay_answers?: unknown;
   /** "Your money now" or sign-up answers (admin_user_dossier user.loan_checkin): rent, bills, debts. */
   loan_checkin?: unknown;
   /** The "How do you get paid?" card and the check of it (payRouteView.ts). */
   pay_route?: unknown;
   pay_route_at?: string | null;
   pay_route_check?: unknown;
   /** The papers the server counted; here only its look for the payslip's pay (payRouteView.ts). */
   screening_papers?: unknown;
};

/** Rent, water and electricity, and debts paid each month, as they said. null = never asked (never zero). */
export type HomeCosts = {
   rentPhp: number | null;
   /** They share the rent: rentPhp is their share. */
   rentShared: boolean;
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

/**
 * Attendance and company deductions the payslips themselves name, when they are the month the hidden-loan question is
 * asked on: the same money taken. That month leaves out one-time pay, so its gross can be lower, never higher. Pure.
 */
function explainedOn(month: PayslipsTotal | null | undefined, slips: { gross: number; net: number } | null): number {
   if (!month || !slips || month.detail !== 'lines') return 0;
   if (Math.abs(month.gross - month.net - (slips.gross - slips.net)) > 1 || slips.gross > month.gross + 1) return 0;
   return month.bar.filter((b) => b.key === 'attendance' || b.key === 'company').reduce((n, b) => n + b.php, 0);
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
   /** Them plus kids plus others; null until both are answered. */
   people: number | null;
   /** At least this many: them plus the kids when the other people were never answered. Same as `people` when both are. */
   peopleMin: number | null;
   /** Pay after deductions for a month: from the payslips of one send added up to a month, else their newest payslips added up to one (payslipsMonth), else one payslip times its cycle (a half-month payslip counts twice), else the month the document check added up, else the pay seen arriving in their own history, else what they said they receive; null = none. */
   payMonth: number | null;
   /** Where payMonth comes from. */
   payFrom: 'payslip' | 'seen' | 'said' | null;
   /** "How do you get paid?": what they said and what their history shows; null = not answered. */
   route: PayRouteView | null;
   /** The "Your pay" card, as they answered it; null = not answered. */
   pay: PayAnswers | null;
   /** Money sent to family plus paluwagan, a month, as they said; 0 when none or not answered. */
   sendsPhp: number;
   /** The hidden-loan question on their own numbers; null = nothing to ask. */
   payGap: PayGap | null;
   /** people (else peopleMin) × NEEDS_PER_PERSON_PHP. */
   needsPhp: number | null;
   /** needsPhp counts peopleMin only: the other people were never answered, so it is this or more. */
   needsAtLeast: boolean;
   /** Rent, water and electricity, and debts a month, as they said; null parts were never asked. */
   costs: HomeCosts;
   /** What the sum takes for water and electricity, and whether the photo (not their word) gave it. */
   billsUsed: { php: number | null; photo: BillKind | null };
   /** An internet or phone bill on file: its own cost, nobody asked about it. */
   internetPhp: number | null;
   /** The water or electricity bill is clearly more than they typed for both. */
   billOver: boolean;
   /** What was never asked of rent, bills and debts, in words ("rent and bills"); null = all known. */
   notAsked: string | null;
   /** payMonth − rent − bills − debts − sendsPhp; null until all three are known. Can be below zero. */
   leftAfterBills: number | null;
   /** payMonth − needsPhp − sendsPhp − whichever of rent, bills and debts are known; can be below zero. */
   leftAfterNeeds: number | null;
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
};

const count = (v: unknown): number | null => {
   if (v == null || v === '') return null;
   const n = Number(v);
   return Number.isInteger(n) && n >= 0 && n <= 20 ? n : null;
};
const round = (n: number) => Math.round(n);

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
function familyCosts(people: FamilyPeople, remitPhp: number): FamilyCosts {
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
      unsure: unsure.length ? andList(unsure) : null
   };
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
   const basics = `${peso(NEEDS_PER_PERSON_PHP)} for one person’s basics (our estimate)`;
   return `After ${taken ? `${taken} and ` : ''}${basics}, about ${peso(sparePhp)} of the pay is not explained. ${notAsked ? `${notAsked.charAt(0).toUpperCase()}${notAsked.slice(1)} not asked yet. ` : ''}`;
};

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
}): HouseholdBudget | null {
   const card = familyPeopleFrom(input.user?.family);
   const kids = card ? card.home.kids : count(input.user?.about_kids);
   const others = card ? card.home.partner + card.home.parents + card.home.others : count(input.user?.about_others);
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
   const added = php ? (slip?.month?.net ?? (newestNet > 0 ? round(newestNet) : null)) : null;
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
   if (people == null && payMonth == null && kids == null) return null;

   const family = card ? familyCosts(card, pay?.remit ?? 0) : null;
   const sendsPhp = (family ? family.sentPhp : (pay?.remit ?? 0)) + (pay?.paluwagan ?? 0);
   const schoolPhp = family?.schoolPhp ?? 0;
   const costs = homeCostsOf(input.user?.loan_checkin);
   const month = billMonthOf(input.bills ?? []);
   // The photo is one bill; what they typed is for water and electricity together. So the higher of the two. The sign-up
   // answer has internet and phone in it already: that bill is then one of the same amount, never taken off again.
   const inSame = costs.billsWithNet === true && costs.billsPhp != null && month.utilityPhp == null;
   const photoPhp = inSame ? month.internetPhp : month.utilityPhp;
   const photoKind: BillKind | null = inSame ? (month.internetPhp == null ? null : 'internet') : month.utility;
   const photoWins = photoPhp != null && photoPhp > (costs.billsPhp ?? 0);
   const billsUsed = { php: photoWins ? photoPhp : costs.billsPhp, photo: photoWins ? photoKind : null };
   const internetPhp = costs.billsWithNet === true && costs.billsPhp != null ? null : month.internetPhp;
   const knownCosts = (costs.rentPhp ?? 0) + (billsUsed.php ?? 0) + (internetPhp ?? 0) + (costs.debtsPhp ?? 0);
   // One bill in hand is not all of them: what is still to ask is the rest.
   const notAsked = notAskedText(costs, photoWins);
   // Somebody else at home pays a part of the food and the home. Never below one person's: they still eat.
   const helped = card?.helper ? HELPER_SHARE[card.helper.share] : 0;
   const needsPhp = peopleMin != null ? Math.max(NEEDS_PER_PERSON_PHP, round(peopleMin * NEEDS_PER_PERSON_PHP * (1 - helped))) : null;
   const leftAfterBills = payMonth != null && !notAsked && !family?.unsure ? payMonth - knownCosts - sendsPhp - schoolPhp : null;
   const leftAfterNeeds = payMonth != null && needsPhp != null ? payMonth - needsPhp - sendsPhp - schoolPhp - knownCosts : null;

   const g = input.goes && input.goes.currency === 'PHP' && (input.goes.days ?? 0) >= MONTH_MIN_DAYS ? input.goes : null;
   const kindPhp = (kind: string) => g?.kinds.find((k) => k.kind === kind)?.php ?? 0;
   const outMonth = g ? round(((g.outPhp - kindPhp('own')) * 30) / (g.days as number)) : null;

   let flag: HouseholdFlag | null = null;
   if (people === 1 && !card?.away.length && payMonth != null && outMonth != null && leftAfterNeeds != null) {
      const allOut = outMonth >= payMonth * ALL_OUT_SHARE;
      if (allOut && leftAfterNeeds >= FLAG_MIN_SPARE_PHP) {
         const known = [
            kindPhp('lender') > 0 ? `${peso(kindPhp('lender'))} of it went to lenders` : null,
            kindPhp('betting') > 0 ? `${peso(kindPhp('betting'))} to betting` : null
         ].filter(Boolean);
         flag = {
            sparePhp: leftAfterNeeds,
            text: `Nobody else lives on this money, yet all of it goes out: ${peso(payMonth)} pay after deductions, ${peso(outMonth)} out in a month. ${spareSentence(leftAfterNeeds, sendsPhp, { ...costs, billsPhp: billsUsed.php }, notAsked, internetPhp, photoWins && costs.billsPhp == null ? photoKind : null)}Ask where it goes: gambling, a debt we don’t know about, or people they support.`,
            known: known.length ? known.join(', ') : null
         };
      }
   }

   return {
      kids,
      others,
      people,
      peopleMin,
      payMonth,
      payFrom,
      route,
      pay,
      sendsPhp,
      // The rates are the Philippines': no figure for a person whose papers are in another currency.
      payGap: php
         ? payGapOf(pay, slips, explainedOn(newestMonth, slips), { gsis: newestMonth != null && namesGsis(govLabels(newestMonth)) })
         : null,
      needsPhp,
      needsAtLeast: needsPhp != null && people == null,
      costs,
      billsUsed,
      internetPhp,
      billOver: billOverSaid(photoPhp, costs.billsPhp),
      notAsked,
      leftAfterBills,
      leftAfterNeeds,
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
/** Who the basics are counted for: "4 people", "at least 2 people", "one person". */
export function basicsFor(h: Pick<HouseholdBudget, 'people' | 'peopleMin' | 'needsAtLeast'>): string {
   const n = h.peopleMin ?? h.people ?? 1;
   return `${h.needsAtLeast ? 'at least ' : ''}${n === 1 ? 'one person' : `${n} people`}`;
}
