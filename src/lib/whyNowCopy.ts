// "Why now?" card in the loan request (2026-11-29): words and the visibility rule. Pure (no Supabase),
// so src/test/whyNow.test.ts and src/i18n/screenTranslations.ts can import it.
//
// Shown only when the server says so (why_now_card_info(): switch why_now_card = 'on' / 'recent' = the
// borrower repaid a loan in the last 48 hours; 'always' = any request after their first funded loan),
// never on the Indonesia form, and only once per opening. Anything else, including the RPC failing or
// still loading, = hidden, so the modal is exactly as before.
//
// Data first (2026-11-30): with 'recent' / 'always' the server also names ONE quick question (a pool of
// five, never the same twice in a row: @/lib/quickQuestions). It is a second
// panel of the same card: one tap answers it (required; "I'd rather not" is an answer and is saved).
import { QUICK_OPTIONS, type QuickQuestion, RATHER_NOT } from '@/lib/quickQuestions';

export type WhyNowCategory = 'salary_delayed' | 'emergency' | 'business_stock' | 'bills_due' | 'keep_building';

export const WHY_NOW_TITLE = 'Why now?';
export const WHY_NOW_SUBTITLE = 'No wrong answers. It helps us say yes faster.';
export const WHY_NOW_NOTE_LABEL = 'Anything to add? (optional)';
export const WHY_NOW_PHOTO_LABEL = 'Add a photo (optional)';
export const WHY_NOW_PHOTO_TOO_BIG = 'That file is too big. Send a screenshot instead.';
export const WHY_NOW_NEXT = 'Next';
export const WHY_NOW_NOTE_MAX = 200;
export const QUICK_RATHER_NOT_LABEL = "I'd rather not say";
export const WHY_NOW_MORE_LABEL = 'Add a note or photo (optional)';

export const WHY_NOW_OPTIONS: ReadonlyArray<{ value: WhyNowCategory; label: string }> = [
   { value: 'salary_delayed', label: 'My salary is delayed' },
   { value: 'emergency', label: 'An emergency' },
   { value: 'business_stock', label: 'Stock for my business' },
   { value: 'bills_due', label: 'Bills are due' },
   { value: 'keep_building', label: 'I just want to keep building' }
];

// Filipino — NEEDS A NATIVE SPEAKER CHECK before why_now_card is switched on (written 2026-11-29, not reviewed).
// Merged into filipinoScreenTranslations, which the DOM bridge uses to swap the English on screen.
export const WHY_NOW_FIL: Record<string, string> = {
   [WHY_NOW_TITLE]: 'Bakit ngayon?',
   [WHY_NOW_SUBTITLE]: 'Walang maling sagot. Makakatulong ito para mas mabilis kaming maka-oo.',
   [WHY_NOW_NOTE_LABEL]: 'May gusto ka pang idagdag? (optional)',
   [WHY_NOW_PHOTO_LABEL]: 'Magdagdag ng photo (optional)',
   [WHY_NOW_PHOTO_TOO_BIG]: 'Masyadong malaki ang file. Screenshot na lang.',
   'My salary is delayed': 'Na-delay ang sahod ko',
   'An emergency': 'May emergency',
   'Stock for my business': 'Paninda para sa negosyo ko',
   'Bills are due': 'May mga bayarin na due na',
   'I just want to keep building': 'Gusto ko lang ituloy ang pagbuo ng credit ko',
   // Data first quick question (2026-11-30) — NEEDS A NATIVE SPEAKER CHECK too.
   [WHY_NOW_MORE_LABEL]: 'Magdagdag ng note o photo (optional)',
   'How will you repay this one?': 'Paano mo ito babayaran?',
   'What changed since your last loan?': 'Ano ang nagbago mula sa huli mong loan?',
   'When is your next payday?': 'Kailan ang susunod mong sahod?',
   'Any new debt since last time?': 'May bago ka bang utang mula noong huli?',
   'Who else depends on this money?': 'Sino pa ang umaasa sa perang ito?',
   'From my salary': 'Sa sahod ko',
   'From my business': 'Sa negosyo ko',
   'My family will help': 'Tutulong ang pamilya ko',
   'Other income': 'Ibang kita',
   'Not sure yet': 'Hindi pa sigurado',
   'Nothing changed': 'Walang nagbago',
   'I earn more now': 'Mas malaki na ang kita ko',
   'I earn less now': 'Mas maliit na ang kita ko',
   'A new expense': 'May bagong gastos',
   'A new job or work': 'Bagong trabaho',
   'This week': 'Ngayong linggo',
   'Next week': 'Sa susunod na linggo',
   'In 2 weeks': 'Sa loob ng 2 linggo',
   'Later than that': 'Mas matagal pa',
   'No fixed payday': 'Walang regular na sahod',
   'No new debt': 'Walang bagong utang',
   'A lending app': 'Sa isang lending app',
   'Friends or family': 'Sa kaibigan o pamilya',
   'A credit card or bank': 'Sa credit card o bangko',
   'Another debt': 'Ibang utang',
   'Just me': 'Ako lang',
   'My kids': 'Mga anak ko',
   'My parents': 'Mga magulang ko',
   'My partner': 'Asawa o partner ko',
   'My whole family': 'Buong pamilya ko',
   [QUICK_RATHER_NOT_LABEL]: 'Ayaw kong sabihin'
};

/** why_now_card value → mode ('on' = the first version: 48h rule, no quick question). Mirrors private.why_now_mode. Pure. */
export type WhyNowMode = 'off' | 'legacy' | 'recent' | 'always';
export const parseWhyNowMode = (value: unknown): WhyNowMode => {
   const v = String(value ?? '')
      .trim()
      .toLowerCase();
   return v === 'on' ? 'legacy' : v === 'recent' || v === 'always' ? v : 'off';
};

/**
 * The server's rule (why_now_card_info), written out so it can be tested next to the card: 'always' =
 * any request after their first funded loan; 'legacy' / 'recent' = they repaid a loan in the last 48h;
 * off = never. A first-time borrower (nothing funded) is never asked. Pure.
 */
export const whyNowCardShows = (mode: WhyNowMode, facts: { hasFundedLoan: boolean; repaidWithin48h: boolean }) =>
   mode === 'off' ? false : mode === 'always' ? facts.hasFundedLoan : facts.hasFundedLoan && facts.repaidWithin48h;

/** Does this mode add the rotating quick question? ('on' keeps the card exactly as first shipped.) Pure. */
export const whyNowAsksQuestion = (mode: WhyNowMode) => mode === 'recent' || mode === 'always';

/** Show the card? Only when the server said yes (true, not undefined), not Indonesia, not answered yet. Pure. */
export const shouldShowWhyNow = (args: { serverSaysShow: boolean | undefined; isIdLoan: boolean; answered: boolean }) =>
   args.serverSaysShow === true && !args.isIdLoan && !args.answered;

export type WhyNowQuick = { question: QuickQuestion; answer: string };
export type WhyNowAnswer = { category: WhyNowCategory; note: string; photo: File | null; quick?: WhyNowQuick | null };

// ── The rotating quick question (English; Filipino below) ──────────────────────────────────────────────
export const QUICK_TITLE: Record<QuickQuestion, string> = {
   repay_plan: 'How will you repay this one?',
   what_changed: 'What changed since your last loan?',
   next_payday: 'When is your next payday?',
   new_debt: 'Any new debt since last time?',
   dependents: 'Who else depends on this money?'
};
const QUICK_LABEL: Record<string, string> = {
   salary: 'From my salary',
   business: 'From my business',
   family: 'My family will help',
   other_income: 'Other income',
   not_sure: 'Not sure yet',
   nothing: 'Nothing changed',
   more_income: 'I earn more now',
   less_income: 'I earn less now',
   new_expense: 'A new expense',
   new_job: 'A new job or work',
   this_week: 'This week',
   next_week: 'Next week',
   two_weeks: 'In 2 weeks',
   later: 'Later than that',
   no_payday: 'No fixed payday',
   none: 'No new debt',
   lending_app: 'A lending app',
   friends_family: 'Friends or family',
   credit_card: 'A credit card or bank',
   other_debt: 'Another debt',
   just_me: 'Just me',
   kids: 'My kids',
   parents: 'My parents',
   partner: 'My partner',
   big_family: 'My whole family'
};
/** The question's tap options in order, "I'd rather not say" last. Pure. */
export const quickOptions = (q: QuickQuestion): Array<{ value: string; label: string }> => [
   ...QUICK_OPTIONS[q].map((value) => ({ value, label: QUICK_LABEL[value] ?? value })),
   { value: RATHER_NOT, label: QUICK_RATHER_NOT_LABEL }
];


/** Cleans the typed line: trimmed, single spaces, max 200 characters. Pure. */
export const cleanWhyNowNote = (note: string) => note.replace(/\s+/g, ' ').trim().slice(0, WHY_NOW_NOTE_MAX);
