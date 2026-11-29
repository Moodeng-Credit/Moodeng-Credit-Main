// The app's copy of the quick-question pool and the early-repay source answers (data first, 2026-11-30).
// Kept in sync with supabase/functions/_shared/quickQuestions.ts and migration 20261130120000
// (private.quick_pool / private.quick_options / repay_sources.source); src/test/dataFirst.test.ts checks
// the two copies match. Pure.

export const QUICK_QUESTIONS = ['repay_plan', 'what_changed', 'next_payday', 'new_debt', 'dependents'] as const;
export type QuickQuestion = (typeof QUICK_QUESTIONS)[number];

/** Stored as itself: "I'd rather not" is an answer too. */
export const RATHER_NOT = 'rather_not';

export const QUICK_OPTIONS: Record<QuickQuestion, readonly string[]> = {
   repay_plan: ['salary', 'business', 'family', 'other_income', 'not_sure'],
   what_changed: ['nothing', 'more_income', 'less_income', 'new_expense', 'new_job'],
   next_payday: ['this_week', 'next_week', 'two_weeks', 'later', 'no_payday'],
   new_debt: ['none', 'lending_app', 'friends_family', 'credit_card', 'other_debt'],
   dependents: ['just_me', 'kids', 'parents', 'partner', 'big_family']
};

export const isQuickQuestion = (v: unknown): v is QuickQuestion => typeof v === 'string' && (QUICK_QUESTIONS as readonly string[]).includes(v);

/** The question after the one answered last (pool order, wrapping); the first one when none. Pure. */
export const nextQuickQuestion = (last: string | null | undefined): QuickQuestion => {
   const i = isQuickQuestion(last) ? QUICK_QUESTIONS.indexOf(last) : -1;
   return QUICK_QUESTIONS[(i + 1) % QUICK_QUESTIONS.length];
};

export const REPAY_SOURCES = ['salary', 'sold_something', 'business', 'family', 'borrowed_elsewhere', 'other'] as const;
export type RepaySource = (typeof REPAY_SOURCES)[number];
