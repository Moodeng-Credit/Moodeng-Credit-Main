import { expectedGov } from '@/app/admin/scorecard/govDeductions';
import {
   BASICS_FIRST_PHP,
   BASICS_FURTHER_SHARE,
   billsWords,
   groupText,
   helperText,
   type HouseholdBudget,
   notKnown,
   householdMoney as peso,
   SCHOOL_PHP,
   signedMoney,
   type SlipTaken,
   withSchool
} from '@/app/admin/scorecard/householdBudget';
import type { BarPart } from '@/app/admin/scorecard/incomePicture';
import { shortName, shortNames } from '@/app/admin/scorecard/lineNames';
import { loansNotToldOf } from '@/app/admin/scorecard/loansNotTold';
import type { StatedPay } from '@/app/admin/scorecard/statedPay';
import { isRentHome, type RentHome } from '@/lib/intake/cards';

// "Where their pay goes" (George 2027-01-02: "imagine a box"): a month of pay before deductions as one box, cut from the top into
// what is taken before it lands, what lands, their home, debts, family, and what is left. This file turns the figures of
// householdBudget.ts into blocks and their heights; PayBox.tsx draws them.
//
// It works out no amount of its own but one: what an answer without a payslip leaves for government deductions, by the official
// rates. Team only, display only: no stored number, rule, limit or decision reads it. Pure: no I/O, no clock.

export type PaySource = 'payslip' | 'they said' | 'estimate' | 'history' | 'bill';
export type BlockKey = 'loans' | 'gov' | 'absent' | 'company' | 'unknown' | 'rent' | 'bills' | 'internet' | 'debts' | 'sends' | 'family';
export type BlockLine = { label: string; text: string };
export type Block = {
   key: BlockKey;
   label: string;
   /** null = never asked: drawn as an empty outline, never as zero. */
   php: number | null;
   /** Only the family block: php is its low end and this its high one. */
   high?: number;
   source: PaySource | null;
   /** What opens under it: its parts, and a sentence or two. */
   lines: BlockLine[];
   notes: string[];
   /** Said on the block itself, under its name. */
   small?: string;
   /** What inside it was never asked: on the block, in the outline of everything not asked. */
   open?: string[];
};

export type Person = { key: string; who: string; kind: 'self' | 'adult' | 'kid'; low: number; high: number };

export type PayBox = {
   /** Pay before deductions: what lands and all that was taken. Equal to `lands` when nobody told us what is taken. */
   topPhp: number;
   lands: number;
   landsSource: PaySource;
   landsFrom: string | null;
   /** The payslips' pay on the lines of their history; null = not seen. */
   landsSeen: string | null;
   /** What they said they earn, when the paper shows another figure: a line to read. */
   landsSaid: StatedPay | null;
   /** Every figure made from the pay is "about". */
   about: boolean;
   taken: Block[];
   out: Block[];
   people: Person[];
   /** Low and high; `before` = what was never asked, so it is still to come off. */
   left: { low: number; high: number; before: string | null };
   /** How far the blocks run past the pay; 0 and 0 = they fit. */
   over: { low: number; high: number };
   /** Answered, and nothing to pay: words, so it is not read as forgotten. */
   nothing: string[];
};

const LOAN_NAME = { sss: 'SSS loan', pagibig: 'Pag-IBIG loan', company: 'company loan', coop: 'co-op loan' } as const;
const LEFT_TEXT = {
   lt4: 'under 4 months left',
   '4to12': '4 to 12 months left',
   gt12: 'over a year left',
   unsure: 'not sure how long is left'
} as const;
const NO_RENT: Record<RentHome, string> = {
   own: 'rent (owns their home)',
   family: 'rent (lives with family)',
   job: 'rent (the job gives a place)'
};
/** A difference smaller than this, between their own two numbers and the official rates, is the rates being an estimate. */
export const SMALL_REST_PHP = 300;

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const BAR_BLOCK: Record<Exclude<BarPart['key'], 'left'>, { key: BlockKey; label: string }> = {
   loans: { key: 'loans', label: 'Loans from pay' },
   government: { key: 'gov', label: 'Government and tax' },
   attendance: { key: 'absent', label: 'Late and absent' },
   company: { key: 'company', label: 'Company and savings' },
   unexplained: { key: 'unknown', label: 'Not explained' }
};
/** From the top: loans, government, then the rest. */
const TAKEN_ORDER = ['loans', 'government', 'attendance', 'company', 'unexplained'] as const;

/** The loans and the advance they named on "Your pay", in one sentence; null = none. */
export function namedText(h: HouseholdBudget): string | null {
   const pay = h.pay;
   if (!pay || !(pay.loan_month + pay.advance)) return null;
   const loans = pay.loans.length
      ? `${pay.loans.map((l) => LOAN_NAME[l]).join(', ')}, ${peso(pay.loan_month)} a month${pay.months_left ? `, ${LEFT_TEXT[pay.months_left]}` : ''}`
      : null;
   return `They told us: ${[loans, pay.advance ? `cash advance, ${peso(pay.advance)} this month` : null].filter(Boolean).join('; ')}.`;
}

/** On the loans of a payslip: which of them they never mentioned, or that we never asked. */
function toldUs(h: HouseholdBudget, lines: number): Pick<Block, 'small' | 'open'> {
   const loans = loansNotToldOf(h);
   if (!loans) return { open: ['Loans from pay: not asked'] };
   if (!loans.length) return {};
   const names = [...new Set(loans.map((l) => l.label))].join(', ');
   return { small: loans.length === lines ? 'Not mentioned by them' : `${names}: not mentioned by them` };
}

/** From a payslip: its own kinds. */
function fromSlip(h: HouseholdBudget, slip: SlipTaken): Block[] {
   return TAKEN_ORDER.flatMap((kind): Block[] => {
      const part = slip.parts.find((b) => b.key === kind);
      if (!part) return [];
      const names = shortNames(part.lines.map((l) => l.label));
      const totalOnly = kind === 'unexplained' && slip.detail === 'total';
      const named = kind === 'loans' ? namedText(h) : null;
      return [
         {
            key: BAR_BLOCK[kind].key,
            label:
               kind === 'loans' && names.length
                  ? upFirst(names.join(', '))
                  : totalOnly
                    ? 'Taken, only the total was read'
                    : BAR_BLOCK[kind].label,
            php: part.php,
            source: 'payslip',
            lines: part.lines.map((l) => ({ label: shortName(l.label), text: peso(l.php) })),
            ...(kind === 'loans' ? toldUs(h, part.lines.length) : {}),
            notes: [
               ...(totalOnly ? ['The payslip itself may say what for: open it.'] : []),
               ...(named ? [named] : []),
               ...(slip.scaled ? ['The payslips we hold, brought to one month.'] : [])
            ]
         }
      ];
   });
}

/** No payslip lines: the pay before and after, the loans they named, and the official rates for the rest. */
function fromWord(h: HouseholdBudget): Block[] | null {
   const pay = h.pay;
   const month = h.askedOn;
   if (!pay || !month) return null;
   const taken = Math.max(0, Math.round(month.gross - month.net));
   const named = pay.loan_month + pay.advance;
   const loans = Math.min(named, taken);
   const rest = taken - loans;
   const gov = expectedGov(month.gross);
   const open = rest - gov.totalPhp;
   // Close to the rates, or under them: all of it is the government block. Well over them: the difference is not explained.
   const govPhp = open >= SMALL_REST_PHP ? gov.totalPhp : rest;
   const names = [...pay.loans.map((l) => LOAN_NAME[l]), pay.advance ? 'cash advance' : null].filter((x): x is string => x != null);
   const blocks: Block[] = [];
   if (loans > 0)
      blocks.push({
         key: 'loans',
         label: upFirst(names.join(', ') || 'loans from pay'),
         php: loans,
         source: 'they said',
         lines: [
            ...(pay.loan_month
               ? [
                    {
                       label: 'Loans, all together',
                       text: `${peso(pay.loan_month)} a month${pay.months_left ? `, ${LEFT_TEXT[pay.months_left]}` : ''}`
                    }
                 ]
               : []),
            ...(pay.advance ? [{ label: 'Cash advance', text: `${peso(pay.advance)} this month` }] : [])
         ],
         notes: named > taken ? [`They named ${peso(named)}, but their two numbers leave only ${peso(taken)}.`] : []
      });
   if (govPhp > 0)
      blocks.push({
         key: 'gov',
         label: 'Government and tax',
         php: govPhp,
         source: 'estimate',
         lines: [
            { label: 'SSS', text: peso(gov.sssPhp) },
            { label: 'PhilHealth', text: peso(gov.philhealthPhp) },
            { label: 'Pag-IBIG', text: peso(gov.pagibigPhp) },
            { label: 'Tax', text: peso(gov.taxPhp) }
         ],
         notes: [
            `By the official rates on ${peso(month.gross)}: about ${peso(gov.totalPhp)}.${govPhp === gov.totalPhp ? '' : ` Their own two numbers leave ${peso(govPhp)}.`}`
         ]
      });
   if (open >= SMALL_REST_PHP)
      blocks.push({
         key: 'unknown',
         label: 'Not explained',
         php: open,
         source: 'they said',
         lines: [],
         notes: [
            `${peso(month.gross)} before and ${peso(month.net)} after. Government${loans ? ' and the loans' : ''} do not make up the difference.`
         ]
      });
   return blocks;
}

/** Who lives on it, and what one month costs for each. */
function peopleOf(h: HouseholdBudget): Person[] {
   if (h.peopleMin == null) return [];
   const further = {
      low: BASICS_FIRST_PHP.low * BASICS_FURTHER_SHARE,
      high: BASICS_FIRST_PHP.high * BASICS_FURTHER_SHARE
   };
   const some = (n: number, kind: 'adult' | 'kid', who: string, school: { low: number; high: number }, from = 0): Person[] =>
      Array.from({ length: n }, (_, i) => ({
         key: `${kind}${from + i}`,
         who,
         kind,
         low: Math.round(further.low + school.low),
         high: Math.round(further.high + school.high)
      }));
   const none = { low: 0, high: 0 };
   const all: Person[] = [
      { key: 'self', who: 'Them', kind: 'self', ...BASICS_FIRST_PHP },
      ...some(h.others ?? 0, 'adult', 'Adult', none),
      ...(h.family
         ? // With the "Your family" card school is their own figure, said on the block: no starting figure on a child.
           some(h.kids ?? 0, 'kid', 'Child', none)
         : h.kidsInSchool == null
           ? // Not asked: school is anything from nothing to the high figure.
             some(h.kids ?? 0, 'kid', 'Child', { low: 0, high: SCHOOL_PHP.high })
           : [
                ...some(h.kidsInSchool, 'kid', 'In school', SCHOOL_PHP),
                ...some((h.kids ?? 0) - h.kidsInSchool, 'kid', 'Child', none, h.kidsInSchool)
             ])
   ];
   // Somebody else at home pays a part (the card): each figure is lowered by the same share, so they add up to the block.
   if (!h.family?.people.helper || h.needsPhp == null || h.needsHighPhp == null) return all;
   const sum = all.reduce((n, p) => ({ low: n.low + p.low, high: n.high + p.high }), none);
   const [low, high] = [h.needsPhp / sum.low, h.needsHighPhp / sum.high];
   return all.map((p) => ({ ...p, low: Math.round(p.low * low), high: Math.round(p.high * high) }));
}

const more = (n: number, one: string, many: string) => `${n >= 5 ? '5 or more' : n} ${n === 1 ? one : many}`;
function familyLabel(h: HouseholdBudget): string {
   const who = [
      h.kids ? more(h.kids, 'child', 'children') : null,
      // "Who lives on your money?" counts everyone who is not their child.
      h.others ? more(h.others, 'other', 'others') : null
   ].filter(Boolean);
   return who.length ? `Basics for them, ${who.join(', ')}` : 'Basics for them';
}

/** "School costs for 2 of 3 children". */
const schoolText = (kids: number, inSchool: number): string =>
   inSchool === 0
      ? kids === 1
         ? 'Their child is not in school'
         : 'None of the children is in school'
      : `School costs for ${inSchool} of ${more(kids, 'child', 'children')}`;

/** The box, or null when no month of pay is known. Pure. */
export function payBoxOf(h: HouseholdBudget): PayBox | null {
   const lands = h.payMonth;
   if (lands == null || lands <= 0) return null;
   const nothing: string[] = [];
   const taken: Block[] = (h.slip ? fromSlip(h, h.slip) : fromWord(h)) ?? [
      { key: 'gov', label: 'Taken from the pay before it lands', php: null, source: null, lines: [], notes: [] }
   ];
   if (!taken.length) nothing.push('taken before the pay lands');

   const { costs } = h;
   const out: Block[] = [];
   const cost = (key: BlockKey, label: string, php: number | null, zero: string, b: Partial<Block> = {}) => {
      if (php === 0) {
         nothing.push(zero);
         return;
      }
      out.push({ key, label, php, source: php == null ? null : 'they said', lines: [], notes: [], ...b });
   };
   cost(
      'rent',
      costs.rentShared ? 'Rent, their share' : 'Rent',
      costs.rentPhp,
      isRentHome(costs.rentHome) ? NO_RENT[costs.rentHome] : 'rent',
      {
         notes: costs.rentPhp ? [`They said ${peso(costs.rentPhp)} a month${costs.rentShared ? ', their share' : ''}.`] : []
      }
   );
   const bill = h.billsUsed.photo;
   cost('bills', bill ? `One ${bill} bill` : upFirst(billsWords(costs)), h.billsUsed.php, billsWords(costs), {
      source: h.billsUsed.php == null ? null : bill ? 'bill' : 'they said',
      ...(h.billsBeside ? { small: upFirst(h.billsBeside) } : bill ? { small: 'The other bills: not asked' } : {}),
      notes: bill
         ? ['They never gave an amount, so the one bill on file counts.']
         : costs.billsPhp
           ? [`They said ${peso(costs.billsPhp)} a month for ${billsWords(costs)}.${h.billsBeside ? ' That is the number used here.' : ''}`]
           : []
   });
   if (h.internetPhp)
      cost('internet', 'Internet or phone', h.internetPhp, '', {
         source: 'bill',
         notes: ['From the one bill on file. Nobody asked them.']
      });
   cost('debts', 'Debts they pay', costs.debtsPhp, 'debts', {
      notes: costs.debtsPhp ? [`They said ${peso(costs.debtsPhp)} a month, without loans already taken from the pay.`] : []
   });
   // The "Your family" card: what they send is the card's, each group by name; school is their own figure; somebody at home may pay a part.
   const card = h.family;
   const sent = card && !card.sentFromPay ? card.people.away.filter((x) => x.php !== null) : null;
   const toFamily = sent ? sent.length > 0 : Boolean(h.pay?.remit);
   if (h.sendsPhp > 0)
      cost(
         'sends',
         h.pay?.paluwagan ? (toFamily ? 'Family elsewhere, paluwagan' : 'Paluwagan') : 'Sent to family elsewhere',
         h.sendsPhp,
         '',
         {
            lines: [
               ...(sent
                  ? sent.map((x) => ({ label: upFirst(groupText(x.who, x.n)), text: peso(x.php ?? 0) }))
                  : h.pay?.remit
                    ? [{ label: 'Sent to family', text: peso(h.pay.remit) }]
                    : []),
               ...(h.pay?.paluwagan ? [{ label: 'Paluwagan', text: peso(h.pay.paluwagan) }] : [])
            ]
         }
      );
   const asked = h.needsPhp != null && h.needsHighPhp != null;
   const school = card?.schoolPhp ?? 0;
   const helper = card ? helperText(card.people) : null;
   out.push({
      key: 'family',
      label: asked ? familyLabel(h) : 'Who lives on this money',
      php: h.needsPhp == null ? null : h.needsPhp + school,
      ...(h.needsHighPhp == null ? {} : { high: h.needsHighPhp + school }),
      source: asked ? 'estimate' : null,
      lines: [],
      ...(card
         ? school
            ? { small: `With school, ${peso(school)} a month, they say` }
            : {}
         : h.kids && h.kidsInSchool != null
           ? { small: schoolText(h.kids, h.kidsInSchool) }
           : {}),
      open: [
         ...(h.needsAtLeast ? ['Other people: not asked'] : []),
         ...(!card && h.kids && h.kidsInSchool == null
            ? [`School: up to ${peso(SCHOOL_PHP.high)} a child; we have not asked who is in school`]
            : []),
         ...(card?.unsure ? [`Not sure: ${card.unsure}`] : [])
      ],
      notes: asked
         ? [
              `Food, fares and load: ${peso(BASICS_FIRST_PHP.low)} to ${peso(BASICS_FIRST_PHP.high)} a month for one person, ${BASICS_FURTHER_SHARE * 100}% of that for each further one.`,
              ...(helper ? [`${upFirst(helper)} of the food and the home, they say: the basics are lowered by that share.`] : []),
              ...(card && school ? [`School: ${peso(school)} a month, their own figure from the “Your family” card.`] : []),
              ...(withSchool(h)
                 ? [
                      `School: ${peso(SCHOOL_PHP.low)} to ${peso(SCHOOL_PHP.high)} a month for each child in school. A starting figure, nobody measured it.`
                   ]
                 : []),
              ...(h.familyChanged ? [h.familyChanged] : [])
           ]
         : []
   });

   const known = out.reduce((n, b) => n + (b.php ?? 0), 0);
   const high = lands - known;
   const low = high - ((h.needsHighPhp ?? 0) - (h.needsPhp ?? 0));
   return {
      topPhp: lands + taken.reduce((n, b) => n + (b.php ?? 0), 0),
      lands,
      landsSource: h.payFrom === 'payslip' ? 'payslip' : h.payFrom === 'seen' ? 'history' : 'they said',
      landsFrom: h.paySource,
      landsSeen: h.paySeen,
      landsSaid: h.statedPay,
      about: h.payAbout || h.slip?.scaled === true,
      taken,
      out,
      people: peopleOf(h),
      // Not sure on the card (school, money sent) is still to come off, like what was never asked.
      left: { low, high, before: asked ? notKnown(h) : h.notAsked ? `${h.notAsked.replace(' and ', ', ')} and family` : 'family' },
      over: { low: Math.max(0, -high), high: Math.max(0, -low) },
      nothing
   };
}

/** "₱1,200 to ₱3,400", or one amount. Pure. */
export const rangeText = (low: number, high: number): string =>
   low === high ? signedMoney(low) : `${signedMoney(low)} to ${signedMoney(high)}`;
/** "₱2,000 more than their pay"; null = it fits. Pure. */
export function overText({ low, high }: PayBox['over']): string | null {
   if (!high) return null;
   return `${low === high ? peso(high) : low ? `${peso(low)} to ${peso(high)}` : `Up to ${peso(high)}`} more than their pay`;
}

// ── Heights ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A block that carries a name is never lower than one line of text. */
export const MIN_BLOCK_PX = 32;
/** How high the whole pay is drawn. */
export const BOX_PX = 520;
/** The most it grows so that a big family's figures fit their block. */
const MAX_GROW = 1.6;

export type Slice = {
   key: string;
   /** `band` = between the low and the high end of the family: it is either theirs or left. */
   kind: 'block' | 'empty' | 'band' | 'left';
   block?: Block;
   px: number;
   /** The name is on the first slice of a block. */
   first: boolean;
   /** The family's figures go on its bigger slice. */
   people?: boolean;
   /** On a band: what is left has no slice of its own, so its name goes here. */
   leftHere?: boolean;
   below: boolean;
};

/**
 * The blocks as slices, each as tall as its pesos, cut where the pay ends. `peoplePx` = what the family's figures need. A slice
 * with a name on it is at least MIN_BLOCK_PX, so a very small amount is drawn a little taller than it is. Pure.
 */
export function slicesOf(box: PayBox, peoplePx = 0): { taken: Slice[]; above: Slice[]; below: Slice[] } {
   const family = box.out.find((b) => b.key === 'family');
   const plain = BOX_PX / box.topPhp;
   const k = family?.php ? Math.min(Math.max(plain, peoplePx / family.php), plain * MAX_GROW) : plain;
   const tall = (php: number, named: boolean) => Math.max(Math.round(php * k), named ? MIN_BLOCK_PX : 0);
   const taken = box.taken.map(
      (b): Slice => ({
         key: b.key,
         kind: b.php == null ? 'empty' : 'block',
         block: b,
         px: b.php == null ? MIN_BLOCK_PX : tall(b.php, true),
         first: true,
         below: false
      })
   );
   const above: Slice[] = [];
   const below: Slice[] = [];
   let at = 0;
   const put = (php: number, slice: Omit<Slice, 'px' | 'below' | 'first' | 'key'> & { key: string }, named: boolean) => {
      const fits = Math.max(0, Math.min(php, box.lands - at));
      at += php;
      const two = fits > 0 && fits < php;
      if (fits > 0)
         above.push({
            ...slice,
            px: tall(fits, named),
            first: named,
            below: false,
            people: slice.people && (!two || fits >= php - fits)
         });
      if (fits < php)
         below.push({
            ...slice,
            key: two ? `${slice.key}-over` : slice.key,
            px: tall(php - fits, named && !two),
            first: named && !two,
            below: true,
            leftHere: false,
            people: slice.people && (!two || fits < php - fits)
         });
   };
   for (const b of box.out) {
      if (b.php == null) {
         (at > box.lands ? below : above).push({
            key: b.key,
            kind: 'empty',
            block: b,
            px: MIN_BLOCK_PX,
            first: true,
            below: at > box.lands
         });
         continue;
      }
      put(b.php, { key: b.key, kind: 'block', block: b, people: b.key === 'family' }, true);
      const range = (b.high ?? b.php) - b.php;
      if (range > 0) {
         const leftHere = box.left.low <= 0 && box.left.high > 0;
         put(range, { key: `${b.key}-range`, kind: 'band', block: b, leftHere }, false);
         if (leftHere) {
            const band = above.find((s) => s.leftHere);
            if (band) band.px = Math.max(band.px, MIN_BLOCK_PX + 14);
         }
      }
   }
   if (box.left.low > 0) above.push({ key: 'left', kind: 'left', px: tall(box.left.low, true), first: true, below: false });
   return { taken, above, below };
}
