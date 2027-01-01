import type { CardId, IntakeAnswers } from '@/lib/intake/cards';

// The small clay icons in front of the answers of the income questions: at sign-up (IntakeCard) and on the cards over the
// loan request form (PayStep, PayRouteStep, MoneyNowStep). One picture per answer; the words stay as they are.
// Files: public/icons/income/<name>.webp (128 px), or a bank's own logo.
// A question has a picture on every answer or on none: amounts, plain Yes / No and "why not there?" have none.

export const INCOME_ICONS = [
   'app',
   'bank',
   'bills',
   'cash',
   'changes',
   'children',
   'co-op',
   'company',
   'customers',
   'day',
   'explain',
   'family-money',
   'food',
   'full-time',
   'growing',
   'health',
   'home-family',
   'home-job',
   'home-own',
   'job',
   'just-me',
   'lender',
   'long',
   'month-end',
   'month-start',
   'new',
   'no',
   'on-call',
   'other-account',
   'other-loan',
   'parents',
   'part-time',
   'partner',
   'pawn',
   'proof-right',
   'relatives',
   'rent',
   'rest',
   'ride',
   'school',
   'sell',
   'send',
   'services',
   'share-half',
   'share-little',
   'share-most',
   'stock',
   'store',
   'student',
   'transport',
   'twice-month',
   'unsure',
   'wait',
   'week'
] as const;
export type IncomeIcon = (typeof INCOME_ICONS)[number];
/** An icon of ours, or a logo by its path ("/bank-logos/gcash.webp"). */
export type AnswerPicture = IncomeIcon | `/${string}`;
export type AnswerIcons = Partial<Record<string, AnswerPicture>>;

export const answerIconSrc = (picture: AnswerPicture): string => (picture.startsWith('/') ? picture : `/icons/income/${picture}.webp`);

/** Shared by the sign-up questions and the cards over the loan request form, by the name of the answer list. */
export const ANSWER_ICONS = {
   work: { job: 'job', sell: 'sell', family: 'family-money', student: 'student', none: 'rest' },
   jobstart: { lt4: 'new', '4to12': 'growing', gt12: 'long' },
   worktime: { full: 'full-time', part: 'part-time', call: 'on-call' },
   sidefrom: { sell: 'sell', ride: 'ride', family: 'family-money', other: 'explain' },
   owe: { app: 'app', bank: 'bank', p56: 'lender', family: 'relatives', store: 'store' },
   lands: { gcash: '/bank-logos/gcash.webp', maya: '/bank-logos/maya.webp', bank: 'bank', cash: 'cash' },
   /** How often the pay comes ("How do you get paid?"). */
   payWhen: { once: 'month-end', twice: 'twice-month', weekly: 'week', changes: 'changes' },
   payWho: { employer: 'company', customers: 'customers', family: 'relatives' },
   /** "Your family" (FamilyPeopleStep): who else pays for the home, and how much of it. */
   familyHelper: { me: 'cash', partner: 'partner', parents: 'parents', others: 'relatives' },
   familyShare: { little: 'share-little', half: 'share-half', most: 'share-most' },
   payLoans: { sss: 'bank', pagibig: 'rent', company: 'company', coop: 'co-op', none: 'no' },
   banks: {
      BPI: '/bank-logos/bpi.webp',
      BDO: '/bank-logos/bdo.webp',
      Landbank: '/bank-logos/landbank.webp',
      UnionBank: '/bank-logos/unionbank.webp',
      Metrobank: '/bank-logos/metrobank.webp',
      RCBC: '/bank-logos/rcbc.webp',
      PNB: '/bank-logos/pnb.webp',
      'Security Bank': '/bank-logos/securitybank.webp',
      other: 'bank'
   }
} satisfies Record<string, AnswerIcons>;

/** Their own money first: the same picture as where they said it comes from. */
const mainMoney = (work: string | null | undefined): IncomeIcon =>
   work === 'sell' ? 'sell' : work === 'family' ? 'family-money' : 'twice-month';
export const paybackIcons = (work: string | null | undefined): AnswerIcons => ({
   payday: mainMoney(work),
   side: 'cash',
   family: 'relatives',
   unsure: 'unsure'
});
export const BACKUP_ICONS: AnswerIcons = { wait: 'wait', family: 'relatives', app: 'app', pawn: 'pawn', dunno: 'unsure' };

const CARD_ICONS: Partial<Record<CardId, AnswerIcons>> = {
   work: ANSWER_ICONS.work,
   famwho: { children: 'children', partner: 'partner', parents: 'parents', relatives: 'relatives' },
   famoften: { month: 'month-end', weeks: 'week', changes: 'changes' },
   famwhen: { start: 'month-start', d15: 'week', end: 'month-end', changes: 'changes' },
   payday: { d1530: 'twice-month', end: 'month-end', week: 'week', day: 'day', changes: 'changes' },
   worktime: ANSWER_ICONS.worktime,
   side: ANSWER_ICONS.sidefrom,
   // Paying is money, not another house beside "I own my home".
   rent: { pay: 'cash', share: 'relatives', own: 'home-own', family: 'home-family', job: 'home-job' },
   billsby: { family: 'parents', partner: 'partner', rent: 'rent', employer: 'company', other: 'explain' },
   debts: ANSWER_ICONS.owe,
   mismatch: { proof_right: 'proof-right', not_right: 'explain', sales: 'customers', cash: 'cash', other_account: 'other-account' },
   mismatch2: { proof_right: 'proof-right', sales: 'customers', cash: 'cash' },
   purpose: {
      bills: 'bills',
      food: 'food',
      transport: 'transport',
      school: 'school',
      stock: 'stock',
      health: 'health',
      loan: 'other-loan',
      other: 'explain'
   },
   backup: BACKUP_ICONS,
   jobstart: ANSWER_ICONS.jobstart,
   lands: ANSWER_ICONS.lands,
   biztype: {
      food: 'food',
      sari: 'store',
      stall: 'sell',
      online: 'customers',
      rides: 'ride',
      services: 'services',
      farm: 'growing',
      other: 'explain'
   }
};
/** The pictures of one sign-up card's answers; undefined = none on this card. */
export const cardIcons = (card: CardId, answers: IntakeAnswers): AnswerIcons | undefined =>
   card === 'payback' ? paybackIcons(answers.work) : CARD_ICONS[card];
