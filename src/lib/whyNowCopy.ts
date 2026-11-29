// "Why now?" card in the loan request (2026-11-29): words and the visibility rule. Pure (no Supabase),
// so src/test/whyNow.test.ts and src/i18n/screenTranslations.ts can import it.
//
// Shown only when the server says so (why_now_card_state(): switch why_now_card = 'on' AND the borrower
// repaid a loan in the last 48 hours), never on the Indonesia form, and only once per opening. Anything
// else, including the RPC failing or still loading, = hidden, so the modal is exactly as before.

export type WhyNowCategory = 'salary_delayed' | 'emergency' | 'business_stock' | 'bills_due' | 'keep_building';

export const WHY_NOW_TITLE = 'Why now?';
export const WHY_NOW_SUBTITLE = 'No wrong answers. It helps us say yes faster.';
export const WHY_NOW_NOTE_LABEL = 'Anything to add? (optional)';
export const WHY_NOW_PHOTO_LABEL = 'Add a photo (optional)';
export const WHY_NOW_NEXT = 'Next';
export const WHY_NOW_NOTE_MAX = 200;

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
   [WHY_NOW_SUBTITLE]: 'Walang maling sagot. Makakatulong ito para mas mabilis kaming makapag-oo.',
   [WHY_NOW_NOTE_LABEL]: 'May gusto ka pang idagdag? (optional)',
   [WHY_NOW_PHOTO_LABEL]: 'Magdagdag ng litrato (optional)',
   'My salary is delayed': 'Na-delay ang sahod ko',
   'An emergency': 'May emergency',
   'Stock for my business': 'Paninda para sa negosyo ko',
   'Bills are due': 'May mga bayarin na due na',
   'I just want to keep building': 'Gusto ko lang ituloy ang pagbuo ng credit ko'
};

/** Show the card? Only when the server said yes (true, not undefined), not Indonesia, not answered yet. Pure. */
export const shouldShowWhyNow = (args: { serverSaysShow: boolean | undefined; isIdLoan: boolean; answered: boolean }) =>
   args.serverSaysShow === true && !args.isIdLoan && !args.answered;

export type WhyNowAnswer = { category: WhyNowCategory; note: string; photo: File | null };

/** Cleans the typed line: trimmed, single spaces, max 200 characters. Pure. */
export const cleanWhyNowNote = (note: string) => note.replace(/\s+/g, ' ').trim().slice(0, WHY_NOW_NOTE_MAX);
