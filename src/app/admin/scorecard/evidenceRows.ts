import { type BillPhoto, utilityBills } from '@/app/admin/scorecard/billPhoto';
import type { ChecklistItem, EmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { familyFact, familyQuestions } from '@/app/admin/scorecard/familyView';
import {
   afterBasicsText,
   andList,
   basicsFor,
   billsWords,
   fromPay,
   householdMoney,
   notKnown,
   withSchool
} from '@/app/admin/scorecard/householdBudget';
import { HEAVY_SHARE, HISTORY_ENOUGH_DAYS, type IncomePicture, moneyText } from '@/app/admin/scorecard/incomePicture';
import type { PaperRef, Quote } from '@/app/admin/scorecard/paperRef';
import { payRoutePartsOf } from '@/app/admin/scorecard/payRouteView';
import { band, type CellKey, GAMBLING_UNREAD, type Scorecard, type ScoreCell } from '@/app/admin/scorecard/scorecardModel';
import type { LandedPay } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { DossierUser } from '@/app/admin/user/userDossierModel';
import { cleanPaydays, paydaysBetween } from '@/lib/paydayDates';
import { payRouteFrom } from '@/lib/payRoute';

import { saysNothing, whoseTitle } from '../../../../supabase/functions/_shared/betWhose';

// The evidence card (George and Emma 2026-12-16: "whether these things are covered and how good they are ... based
// entirely on evidence"): one row for each thing the team needs to see before lending, a word for where it stands, and
// the facts that say how good it is. It replaced the five-sided shape of scores.
//
// Nothing here is a new rule or a new read. Each row words what the models already worked out (the papers in
// emmaChecklist.ts, the payslip and the pay landing in incomePicture.ts, the sums in householdBudget.ts, the gambling
// read in scorecardModel.ts, the pay card's check in payRouteView.ts), so two places can never disagree.
//
// Two things are kept apart on purpose:
//   "Not asked" is our gap, never the borrower's. It is grey and never reads as missing.
//   "Does not match" (and its colour) needs two real figures that code compared. Doubt is never a warning. The same colour
//   says "ask about it" when the sum itself comes out below zero.
// Team only, display only: no stored number, limit or decision reads it. Pure: no I/O, no clock.

export type EvidenceState =
   | 'covered'
   /** Some of it: a short history, a payslip not seen landing, a figure that is only their word. */
   | 'partly'
   /** Something to ask about: two figures we hold do not agree, nothing is left after bills or basics, older bills are not paid, or they spoke of betting themselves. */
   | 'ask'
   /** Betting in their own papers. */
   | 'found'
   | 'missing'
   /** We never asked, so it is not the borrower's gap. */
   | 'not_asked'
   /** Sent and waiting, or a read that did not load. */
   | 'waiting'
   | 'not_needed';

export type EvidenceKey = 'payslip' | 'history' | 'landing' | 'route' | 'payday' | 'bills' | 'gambling' | 'family' | 'left';
export type EvidenceRow = {
   key: EvidenceKey;
   label: string;
   state: EvidenceState;
   /** Where it stands, in one or two words. */
   word: string;
   /** How good it is: the facts. */
   fact: string;
   /** A second fact, when there is one. */
   more?: string;
   /** Two figures the team reads next to each other: never cut to one line, also when the row is closed. */
   whole?: boolean;
   /** The paper the fact was read from: "See the paper" opens it first. */
   quote?: Quote;
};

/** A part of "Also checked": words, never a number. */
export type AlsoRow = { key: CellKey; label: string; state: 'good' | 'look' | 'none'; fact: string };

export type EvidenceCardView = {
   rows: EvidenceRow[];
   covered: number;
   /** Rows that apply to them. */
   total: number;
   also: AlsoRow[];
   /** Musts that failed, without ambition: a host's feeling about someone is not evidence. */
   weakMusts: string[];
   showVerdict: boolean;
};

const WORD: Record<EvidenceState, string> = {
   covered: 'Covered',
   partly: 'Partly',
   ask: 'Does not match',
   found: 'Found',
   missing: 'Missing',
   not_asked: 'Not asked',
   waiting: 'Waiting',
   not_needed: 'Not needed'
};

/** Pay comes early for a weekend or a holiday, or a few days late: the same days as the pay card's own check (_shared/payRoute.ts). */
export const PAY_EARLY_DAYS = 4;
export const PAY_LATE_DAYS = 5;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "30 Nov 2025": a payslip can be a year old, so its day always carries the year. Pure. */
const dayMonthYear = (iso: string): string => {
   const day = dayMonth(iso);
   return day ? `${day} ${iso.slice(0, 4)}` : iso;
};
/** "30 Nov"; null when it is not a date. Pure. */
export const dayMonth = (iso: string | null | undefined): string | null => {
   const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
   const month = m ? MONTHS[Number(m[2]) - 1] : null;
   return m && month ? `${Number(m[3])} ${month}` : null;
};
const ordinal = (n: number) => {
   if (n === 31) return 'last day';
   const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
   return `${n}${s}`;
};
const daysText = (days: number[]) => days.map(ordinal).join(' and ');
const shift = (iso: string, n: number) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const obj = (v: unknown): Record<string, unknown> | null =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const join = (parts: Array<string | null | undefined | false>, by = ' · ') => parts.filter(Boolean).join(by);

/** Does a deposit on this day fit the paydays they gave? Pure. */
export const paydayFits = (days: number[], landedOn: string): boolean =>
   paydaysBetween(days, shift(landedOn, -PAY_LATE_DAYS), shift(landedOn, PAY_EARLY_DAYS)).length > 0;

const row = (key: EvidenceKey, label: string, state: EvidenceState, fact: string, over: Partial<EvidenceRow> = {}): EvidenceRow => ({
   key,
   label,
   state,
   word: WORD[state],
   fact,
   ...over
});

/** A paper the list could not judge: sent and waiting for a person, or a read that did not load. */
const unjudged = (key: EvidenceKey, label: string, paper: ChecklistItem, held?: string | null): EvidenceRow => {
   const sent = /^Sent/.test(paper.text);
   return row(key, label, 'waiting', join([sent ? 'Sent, waiting for the team to look' : 'The check did not load', held], '. '), {
      word: sent ? WORD.waiting : 'Not checked'
   });
};

const LABEL: Record<EvidenceKey, string> = {
   payslip: 'Payslip',
   history: 'Bank or GCash history',
   landing: 'Pay landing in the history',
   route: 'How they get paid',
   payday: 'Payday',
   bills: 'Rent and bills',
   gambling: 'Gambling',
   family: 'Family',
   left: 'Money left each month'
};

/**
 * A payslip in somebody else's name is on file ("What doesn't add up" names them): the row may not call it covered, and
 * with no payslip of their own (`own`) there is no pay on it to show.
 */
const notTheirs = (r: EvidenceRow, own: boolean): EvidenceRow =>
   !own
      ? row('payslip', r.label, 'ask', 'The payslip they sent is in another person’s name. Its pay is not counted', {
           word: 'Another name'
        })
      : r.state === 'covered'
        ? { ...r, state: 'partly', word: WORD.partly, more: join(['One payslip is in another name', r.more], '. ') }
        : r;

/** What a row quotes; undefined when the read does not say which paper it came from. */
const quoteOf = (from: PaperRef | undefined, amount?: number | null, say?: string): Quote | undefined =>
   from ? { paper: from, ...(amount != null && say ? { amount, say } : {}) } : undefined;
const landingQuote = (income: IncomePicture | null | undefined): Quote | undefined => {
   const l = income?.landing;
   return l ? quoteOf(l.from, l.php, moneyText(income.currency, l.php)) : undefined;
};
const matchedQuote = (m: LandedPay | undefined, income: IncomePicture | null | undefined): Quote | undefined =>
   m && quoteOf(m.from, m.net, moneyText(income?.currency ?? 'PHP', m.net));
/** The history a pay on this day was seen in. */
const paidOn = (iso: string | null | undefined, income: IncomePicture | null | undefined, landed: LandedPay[]): Quote | undefined => {
   const day = iso?.slice(0, 10);
   if (!day) return undefined;
   return (
      matchedQuote(landed.filter((m) => m.date === day).at(-1), income) ??
      (income?.landing?.date?.slice(0, 10) === day ? landingQuote(income) : undefined)
   );
};

function payslipRow(paper: ChecklistItem | null, income: IncomePicture | null): EvidenceRow {
   const p = income?.payslip ?? null;
   const money = (n: number) => moneyText(income?.currency ?? 'PHP', n);
   // Payslips sent apart that make a month read like several in one send. The month is the newest payslips', and the one
   // read best can be an older one: then the last day and the employer are the month's.
   const added = income?.payslipsMonth ?? null;
   const apart = p && !p.month && added && added.count > 1 ? added : null;
   const month = apart ? { net: apart.oneTime?.normalNet ?? apart.net, count: apart.count } : p?.month;
   const last = apart ? income?.payslips.find((s) => s.period === apart.to) : null;
   const to = apart?.to ?? p?.period;
   const read = p
      ? join([
           month
              ? `${money(month.net)} received in ${month.count >= 4 ? `${month.count} weeks` : 'a month'}${month.count > 1 ? `, ${month.count} payslips added up` : ''}`
              : `${money(p.gross)} gross, ${money(p.net)} received`,
           last?.employer ?? p.employer,
           join([p.periodDays && !month ? plural(p.periodDays, 'day') : null, to ? `to ${dayMonthYear(to)}` : null], ' ') || null
        ])
      : null;
   const more =
      p && p.detail === 'total' && p.taken >= HEAVY_SHARE
         ? `${Math.round(p.taken * 100)}% is taken and the payslip does not say what for. Ask: it is often a loan.`
         : undefined;
   const quote = p ? quoteOf(p.from, p.net, money(p.net)) : undefined;
   const label = paper && /earnings/i.test(paper.label) ? 'Earnings papers' : LABEL.payslip;
   if (paper?.status === 'not_needed') return row('payslip', label, 'not_needed', paper.text.replace(/^Not needed: /, ''));
   if (paper?.status === 'ok') return row('payslip', label, 'covered', read ?? 'On file for the whole month', { more, quote });
   if (p)
      return row('payslip', label, 'partly', read as string, {
         more: more ?? (p.month || added ? 'Not accepted yet' : 'Not yet the whole month'),
         quote
      });
   if (income?.payslipUnreadable) return row('payslip', label, 'partly', 'Sent, but the numbers on it do not add up');
   if (paper?.status === 'unknown') return unjudged('payslip', label, paper);
   if (paper && /^On file/.test(paper.text)) return row('payslip', label, 'partly', paper.text);
   return row('payslip', label, 'missing', 'None on file', { more: income?.missing.find((m) => m.key === 'payslip')?.why });
}

function historyRow(paper: ChecklistItem | null, income: IncomePicture | null): EvidenceRow {
   const h = income?.history ?? null;
   const held = h ? join([plural(h.days, 'day'), h.paper]) : null;
   const quote = quoteOf(h?.from);
   if (paper?.status === 'ok')
      return row('history', LABEL.history, 'covered', held && h && h.days >= HISTORY_ENOUGH_DAYS ? held : join([paper.text, h?.paper]), {
         quote
      });
   if (paper?.status === 'unknown') return unjudged('history', LABEL.history, paper, held);
   if (h && h.days < HISTORY_ENOUGH_DAYS) return row('history', LABEL.history, 'partly', `${held}. A month is needed`, { quote });
   // Long enough, but the papers rule does not count it (older than 90 days, or not all of it readable).
   if (h) return row('history', LABEL.history, 'partly', held as string, { more: paper ? paper.text : undefined, quote });
   if (paper && /^Only \d/.test(paper.text)) return row('history', LABEL.history, 'partly', `${paper.text}. A month is needed`);
   return row('history', LABEL.history, 'missing', paper?.text && paper.text !== 'Missing' ? paper.text : 'None on file');
}

/**
 * The server's own look for the payslip's pay in the histories (screening_papers.landing). `fromSelf`: that money came in
 * under their own name (notAddingUpInput.ts withSender).
 */
const serverLanding = (user: DossierUser | null | undefined) => {
   const l = obj(obj(user?.screening_papers)?.landing);
   return { status: str(l?.status ?? l?.result), on: str(l?.landed_on ?? l?.landed_at ?? l?.date), fromSelf: l?.from_self === true };
};

function landingRow(card: Scorecard, user: DossierUser | null | undefined, landed: LandedPay[], otherName: boolean): EvidenceRow {
   const income = card.income;
   const money = (n: number) => moneyText(income?.currency ?? 'PHP', n);
   const l = income?.landing ?? null;
   const slip = income?.payslip ?? null;
   const server = serverLanding(user);
   const quote = landingQuote(income);
   const onDay = paidOn(server.on, income, landed);
   const seen = l ? join([`${money(l.php)}${dayMonth(l.date) ? ` on ${dayMonth(l.date)}` : ''}`, l.paper]) : null;
   // The amount is there, but they moved it in themselves: not yet pay landing from an employer.
   if (server.fromSelf && server.status === 'landed') {
      const on = dayMonth(server.on);
      return row('landing', LABEL.landing, 'partly', `The payslip’s amount came in${on ? ` on ${on}` : ''}, under their own name`, {
         quote: onDay
      });
   }
   if (income?.agree) return row('landing', LABEL.landing, 'covered', `${seen}. Same amount as the payslip`, { quote });
   if (server.status === 'landed')
      return row(
         'landing',
         LABEL.landing,
         'covered',
         `The payslip’s pay landed${dayMonth(server.on) ? ` on ${dayMonth(server.on)}` : ''}`,
         {
            quote: onDay
         }
      );
   // Somebody else's pay not arriving here is no question for them.
   if (server.status === 'not_landed' && !(otherName && !slip))
      return row('landing', LABEL.landing, 'ask', 'The payslip’s pay is not in the history on payday. Ask where it arrives', {
         more: seen ? `Seen instead: ${seen}` : undefined,
         quote
      });
   // The reader matched a payslip's own pay to one line of a history.
   const matched = landed.at(-1);
   if (matched)
      return row(
         'landing',
         LABEL.landing,
         'covered',
         `The payslip’s ${money(matched.net)} landed${dayMonth(matched.date) ? ` on ${dayMonth(matched.date)}` : ''} in ${matched.where}`,
         { quote: matchedQuote(matched, income) }
      );
   if (obj(user?.screening_papers)?.paid_in_cash)
      return row('landing', LABEL.landing, 'partly', 'They say they are paid in cash. Confirm with the employer');
   if (l && !l.named) return row('landing', LABEL.landing, 'partly', `${seen}. The line does not say it is pay`, { quote });
   if (l && slip)
      return row('landing', LABEL.landing, 'partly', `${seen}. The payslip says ${money(slip.net)}, so check they are the same pay`, {
         quote
      });
   if (l) return row('landing', LABEL.landing, 'partly', `${seen}. No payslip to compare it with`, { quote });
   if (slip)
      return row(
         'landing',
         LABEL.landing,
         'missing',
         income?.history ? 'A payslip says the pay, but it is not seen landing' : 'A payslip says the pay. No history to see it land in'
      );
   return row('landing', LABEL.landing, 'missing', income?.history ? 'No pay seen in the history' : 'No history to look in');
}

/** "The 31 Dec payslip’s pay came early: ₱9,000 on 15 Dec": for the payday the "How do you get paid?" check did not find. */
function cameEarly(income: IncomePicture | null, user: DossierUser | null | undefined): string | null {
   const payday = Date.parse(str(obj(user?.pay_route_check)?.payday)?.slice(0, 10) ?? '');
   const l = income?.landed?.find((x) => x.early && Math.abs(Date.parse(x.period) - payday) <= 4 * 86_400_000);
   if (!l) return null;
   return `The ${dayMonth(l.period)} payslip’s pay came early: ${moneyText(income?.currency ?? 'PHP', l.net)} on ${dayMonth(l.date)}. ${l.named ? 'The line says payroll' : 'Who sent it is not checked'}`;
}

function routeRow(card: Scorecard, user: DossierUser | null | undefined, landed: LandedPay[]): EvidenceRow {
   const route = card.household?.route ?? null;
   if (!route) return row('route', LABEL.route, 'not_asked', 'Which account the pay goes into, and who sends it');
   const parts = payRoutePartsOf(user);
   const early = parts?.status === 'not_found' && !serverLanding(user).fromSelf ? cameEarly(card.income, user) : null;
   // That payday's pay is in the history, only weeks before the day the server's check looks at: not a pay that never came.
   if (early) return row('route', LABEL.route, 'partly', route.said, { word: WORD.partly, more: early });
   const quote = paidOn(parts?.seenOn, card.income, landed);
   if (route.tone === 'good') return row('route', LABEL.route, 'covered', route.said, { more: route.seen, quote });
   if (route.tone === 'ask')
      return row('route', LABEL.route, 'ask', route.said, {
         word: parts?.status === 'not_found' && !route.landedInstead ? 'Not seen' : WORD.ask,
         more: route.seen,
         quote
      });
   return row('route', LABEL.route, 'partly', route.said, {
      word: route.landedInstead ? WORD.partly : 'Said only',
      more: route.seen,
      quote
   });
}

function paydayRow(card: Scorecard, user: DossierUser | null | undefined, answer: ChecklistItem | null, matched: LandedPay[]): EvidenceRow {
   const days = cleanPaydays(user?.payday_days);
   const route = payRouteFrom(user?.pay_route);
   const said = route?.days.length ? route.days : days;
   const saidText = said.length ? `Says the ${daysText(said)}` : answer?.status === 'ok' ? `Says ${answer.text}` : null;
   if (!saidText) return row('payday', LABEL.payday, 'not_asked', 'Which days of the month the pay comes');
   const parts = payRoutePartsOf(user);
   const l = card.income?.landing ?? null;
   const server = serverLanding(user);
   // A deposit only counts as their pay when something says so: its own words, the payslip, or the server's match.
   const landed =
      parts?.seenOn ??
      (server.status === 'landed' ? server.on : null) ??
      (server.status === 'not_landed' ? null : (matched.at(-1)?.date ?? null)) ??
      (l && (l.named || card.income?.agree) ? l.date : null);
   const on = dayMonth(landed);
   const quote = paidOn(landed, card.income, matched);
   const came = server.fromSelf ? 'That amount came in' : 'Pay landed';
   const fits = parts?.day ?? (said.length && landed && on ? paydayFits(said, landed) : null);
   if (fits === true)
      return row('payday', LABEL.payday, 'covered', `${saidText}. ${came}${on ? ` on ${on}` : ' on those days'}`, {
         word: 'Matches',
         quote
      });
   if (fits === false)
      return row(
         'payday',
         LABEL.payday,
         'ask',
         `${saidText}, but ${server.fromSelf ? 'that amount came in' : 'the pay landed'}${on ? ` on ${on}` : ' on another day'}`,
         { quote }
      );
   return row(
      'payday',
      LABEL.payday,
      'partly',
      on ? `${saidText}. ${came} on ${on}` : `${saidText}. No pay seen landing to check it against`,
      { word: 'Said only', quote }
   );
}

const BILL_NAME: Record<BillPhoto['kind'], string> = {
   electricity: 'One electricity bill',
   water: 'One water bill',
   internet: 'One internet or phone bill',
   medical: 'One prescription or hospital bill',
   other: 'One bill'
};
/** "One electricity bill (Sample Electric): ₱1,800, due 20 Dec"; with older months in it: "…: ₱1,800 is this month, ₱4,100 was not paid before". Pure. */
export function billPhotoText(b: BillPhoto): string {
   const name = `${BILL_NAME[b.kind]}${b.from === 'sign_up' ? ' from sign-up' : ''}${b.biller ? ` (${b.biller})` : ''}`;
   const facts = [
      b.amountPhp == null ? 'no amount read' : b.amountPhp === 0 ? 'shows ₱0 to pay' : householdMoney(b.amountPhp),
      dayMonth(b.dueDate) ? `due ${dayMonth(b.dueDate)}` : null,
      b.monthsLate && !b.parts ? `${plural(b.monthsLate, 'month')} overdue, so not one month’s cost` : null,
      b.oldRead ? `sent ${dayMonth(b.oldRead)}, too old to count` : null
   ];
   const parts = b.parts?.before
      ? `${householdMoney(b.parts.month)} is this month, ${householdMoney(b.parts.before)} was not paid before`
      : null;
   return join([`${name}: ${join(facts, ', ')}`, parts], '. ');
}

function billsRow(card: Scorecard, paper: ChecklistItem | null, home: ChecklistItem | null): EvidenceRow {
   const c = card.household?.costs ?? null;
   const photos = (card.billPhotos ?? []).map(billPhotoText).join('. ') || undefined;
   const shot = card.billPhotos?.[0];
   const quote = shot?.path
      ? quoteOf({ paths: [shot.path] }, shot.amountPhp || null, shot.amountPhp ? householdMoney(shot.amountPhp) : undefined)
      : undefined;
   const said = join(
      [
         c?.rentPhp != null
            ? c.rentPhp > 0
               ? `${householdMoney(c.rentPhp)} rent${c.rentShared ? ' (their share)' : ''}`
               : 'no rent'
            : null,
         c?.billsPhp != null
            ? c.billsPhp > 0
               ? `${householdMoney(c.billsPhp)} ${billsWords(c)}`
               : c.billsWithNet
                 ? 'no bills to pay'
                 : 'no water or electricity to pay'
            : null
      ],
      ', '
   );
   const typed = said ? `Says ${said}` : null;
   // Where they typed an amount, the bill on file is said beside it, on the row itself: both figures, no verdict.
   const beside = c?.billsPhp
      ? utilityBills(card.billPhotos ?? [])
           .map((b) => `${BILL_NAME[b.kind]} says ${householdMoney(b.php)}`)
           .join('. ')
      : '';
   const whole = beside ? true : undefined;
   const seen = home?.check && (home.check.mark === 'seen' || home.check.mark === 'proven') ? home.check.text : undefined;
   const notSeen = home?.check?.mark === 'not_seen' ? home.check.text : undefined;
   const more = join([photos, seen ?? notSeen], '. ') || undefined;
   // The photo is one bill, what they typed is for several together: the two are never set against each other.
   // Older months in the bill: what they pay a month can be right and the bill still far higher. Said on the row, not in the details.
   const behind = card.billPhotos?.find((b) => b.behind);
   const owed = behind
      ? join([typed, `${BILL_NAME[behind.kind]} says ${householdMoney(behind.amountPhp ?? 0)}, with older months in it`], '. ')
      : null;
   const saidLine = join([typed, beside], '. ') || null;
   // A paper this loan needs and does not have comes first; what is owed is still said next to it.
   if (owed && behind && paper?.status !== 'missing')
      return row('bills', LABEL.bills, 'ask', owed, {
         word: 'Overdue',
         whole: true,
         more,
         quote: behind.path ? quoteOf({ paths: [behind.path] }, behind.amountPhp, householdMoney(behind.amountPhp ?? 0)) : quote
      });
   if (paper?.status === 'ok')
      return row('bills', LABEL.bills, 'covered', join(['The bill is on file', saidLine], '. '), { more, quote, whole });
   if (paper?.status === 'missing') {
      // The bill in hand is another one, or too old: never read as the one that is missing.
      const other = photos ? `Not the paper this loan needs: ${photos}` : undefined;
      const which = /hospital/i.test(paper.label)
         ? 'The prescription or hospital bill is not on file'
         : 'The bill this loan is for is not on file';
      return row('bills', LABEL.bills, 'missing', join([which, owed ?? saidLine], '. '), {
         more: join([other, seen ?? notSeen], '. ') || undefined,
         whole
      });
   }
   if (paper?.status === 'unknown' && !said && /^Sent/.test(paper.text))
      return unjudged('bills', LABEL.bills, paper, photos && `The one before it: ${photos}`);
   if (said && seen) return row('bills', LABEL.bills, 'partly', saidLine as string, { word: 'Seen paid', more, quote, whole });
   if (said)
      return row('bills', LABEL.bills, 'partly', saidLine as string, { word: photos ? WORD.partly : 'Said only', more, quote, whole });
   return row('bills', LABEL.bills, 'not_asked', 'What they pay for rent, water and electricity', { more });
}

function gamblingRow(c: ScoreCell | undefined, card: Scorecard, history: EvidenceRow): EvidenceRow {
   const quote = quoteOf(c?.from);
   const bet = card.goes?.kinds.find((k) => k.kind === 'betting');
   const whose = card.whoseBetting && !saysNothing(card.whoseBetting.whose) ? whoseTitle(card.whoseBetting.whose) : null;
   const spent =
      join(
         [
            whose,
            bet && card.goes ? `${moneyText(card.goes.currency, bet.php)} went to betting in the ${card.goes.paper ?? 'history'}` : null
         ],
         '. '
      ) || undefined;
   if (c?.score == null) {
      const none = history.state === 'missing';
      // Never a tick here: no flag on a history is not the same as a check of it.
      return row(
         'gambling',
         LABEL.gambling,
         none ? 'missing' : 'partly',
         none ? 'No money history to check' : (c?.fact ?? 'The history was not checked'),
         {
            word: none ? 'Not checked' : 'Not fully checked',
            more: spent,
            quote
         }
      );
   }
   if (c.score < 50) return row('gambling', LABEL.gambling, 'found', c.fact, { more: spent, quote });
   if (c.score < 70) return row('gambling', LABEL.gambling, 'ask', c.fact, { word: 'Ask about it', more: spent, quote });
   const whole = c.score === 100 && !c.fact.includes(GAMBLING_UNREAD);
   return row('gambling', LABEL.gambling, whole ? 'covered' : 'partly', c.fact, {
      word: whole ? 'None found' : 'None found yet',
      more: spent,
      quote
   });
}

/** Only there once they answered the "Your family" card. Their word: it is never a paper to cover, and never a warning by itself. */
function familyRow(card: Scorecard, user: DossierUser | null | undefined): EvidenceRow[] {
   const fact = card.household ? familyFact(card.household) : null;
   if (!fact) return [];
   const n = familyQuestions(card.household, user?.loan_checkin).length;
   return [row('family', LABEL.family, n ? 'ask' : 'partly', fact, { word: n ? `${n} to ask` : 'They say' })];
}

const PAY_FROM = { payslip: 'on the payslip', seen: 'seen landing', said: 'as they say' } as const;

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function leftRow(card: Scorecard): EvidenceRow {
   const h = card.household;
   if (!h || h.payMonth == null)
      return row('left', LABEL.left, 'missing', 'Cannot be worked out: we do not know their pay', { word: 'Not known' });
   const from = `${fromPay(h, h.payMonth)} a month (${PAY_FROM[h.payFrom ?? 'said']})`;
   const slip = card.income?.payslip;
   const quote = h.payFrom === 'payslip' ? quoteOf(slip?.from) : h.payFrom === 'seen' ? quoteOf(card.income?.landing?.from) : undefined;
   const costs = andList([
      'rent',
      'bills',
      'debts',
      ...(h.family?.schoolPhp ? ['school'] : []),
      ...(h.sendsPhp > 0 ? ['money to family'] : [])
   ]);
   const range = afterBasicsText(h);
   const basics = range ? `${upFirst(range)} after basics${withSchool(h) ? ' and school' : ''} for ${basicsFor(h)}` : null;
   if (h.leftAfterBills != null && h.leftAfterBills <= 0)
      return row('left', LABEL.left, 'ask', `Pay is ${from}, and ${costs} take all of it${basics ? `. ${basics}` : ''}`, {
         word: 'Nothing left',
         quote
      });
   const bills =
      h.leftAfterBills == null
         ? `Pay is ${from}. ${h.notAsked || !h.family?.unsure ? 'Not asked yet' : 'Not known yet'}: ${notKnown(h) ?? 'rent and bills'}`
         : `${upFirst(fromPay(h, h.leftAfterBills))} of ${from}, after ${costs}`;
   // What is left comes first: a closed row is one line. The same range as the box in the details and the one on top.
   const fact = basics ? `${basics}. ${bills}` : bills;
   if (h.leftAfterNeeds != null && h.leftAfterNeeds < 0)
      return row('left', LABEL.left, 'ask', fact, {
         word: 'Ask about it',
         quote
      });
   if (h.leftAfterBills == null) return row('left', LABEL.left, 'partly', fact, { quote });
   return row('left', LABEL.left, h.payFrom === 'said' ? 'partly' : 'covered', fact, {
      word: h.payFrom === 'said' ? 'Said only' : 'Worked out',
      quote
   });
}

const ALSO: ReadonlyArray<{ key: CellKey; label: string }> = [
   { key: 'identity', label: 'ID and face' },
   { key: 'accounts', label: 'Other accounts' },
   { key: 'fraud', label: 'Fraud signs' },
   { key: 'repays', label: 'Repays on time' }
];

/** Their time in this work, from Emma's list. The stored "job" number mixes it with income proof, which has its own rows here. */
function jobTime(a: ChecklistItem | null): AlsoRow {
   const label = 'Time in the job';
   if (a?.status !== 'ok') return { key: 'job', label, state: 'none', fact: a?.status === 'not_needed' ? a.text : 'Not known yet' };
   const proven = a.check?.mark === 'proven' || a.check?.mark === 'seen';
   const fact = a.check?.text ?? `${a.text}. Only what they said`;
   // Under 4 months is something to look at whoever says it; a longer time counts as fine only once a paper says it.
   return {
      key: 'job',
      label,
      state: /under 4 months/i.test(a.text) || a.check?.mark === 'not_seen' ? 'look' : proven ? 'good' : 'none',
      fact
   };
}

/** The scorecard's lines use a tick as a word. */
const plainFact = (s: string) =>
   s
      .replace(/ID check ✓/g, 'ID check done')
      .replace(/Facebook ✓/g, 'Facebook confirmed')
      .replace(/ ✓/g, ' done');

/**
 * Pure: the card's rows, from what the scorecard and Emma's list already worked out. `checklist` null = it could not be
 * worked out. `landed`: payslip pays the reader found in their histories (landedPays), oldest first.
 */
export function buildEvidenceCard(
   card: Scorecard,
   checklist: EmmaChecklist | null,
   user: DossierUser | null | undefined,
   landed: LandedPay[] = [],
   payslipInOtherName = false
): EvidenceCardView {
   const paper = (k: string) => checklist?.papers.find((p) => p.key === k) ?? null;
   const answer = (k: string) => checklist?.answers.find((a) => a.key === k) ?? null;
   const cellOf = (k: CellKey) => card.cells.find((c) => c.key === k);
   const history = historyRow(paper('history'), card.income);
   const payslip = payslipRow(paper('payslips'), card.income);
   const rows = [
      payslipInOtherName ? notTheirs(payslip, !!card.income?.payslip) : payslip,
      history,
      landingRow(card, user, landed, payslipInOtherName),
      routeRow(card, user, landed),
      paydayRow(card, user, answer('payday'), landed),
      billsRow(card, paper('bill'), answer('home')),
      gamblingRow(cellOf('gambling'), card, history),
      ...familyRow(card, user),
      leftRow(card)
   ];
   const need = rows.filter((r) => r.state !== 'not_needed' && r.key !== 'family');
   const weakMusts = card.weakMusts.filter((m) => m !== 'ambition');
   return {
      rows,
      covered: need.filter((r) => r.state === 'covered').length,
      total: need.length,
      also: [jobTime(answer('jobstart'))].concat(
         ALSO.flatMap(({ key, label }) => {
            const c = cellOf(key);
            if (!c) return [];
            // One shared phone or account still scores 80: too much for a green tick, whatever the number says.
            const b = key === 'accounts' && c.score != null && c.score < 100 ? 'check' : band(c.score);
            return [
               { key, label, state: b === 'good' ? 'good' : b === 'none' ? 'none' : 'look', fact: plainFact(c.fact) } satisfies AlsoRow
            ];
         })
      ),
      weakMusts,
      showVerdict: card.verdict != null && !(card.verdict === 'go' && weakMusts.length > 0) && !card.nothingYet
   };
}
