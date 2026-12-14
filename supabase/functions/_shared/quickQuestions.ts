// Data first (spec 6m, 2026-11-30): the ONE rotating quick question on the "Why now?" card, and the
// "Where did the money come from?" answers after an early repayment. Keys only + the team's short labels.
// The database holds the same lists (migration 20261130120500: private.quick_pool / private.quick_options,
// repay_sources.source); the borrower's words (English + Filipino) live in src/lib/whyNowCopy.ts and
// src/lib/repaySource.ts. Pure: no Supabase, no Deno, so vitest imports it too.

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

export const isQuickQuestion = (v: unknown): v is QuickQuestion =>
   typeof v === 'string' && (QUICK_QUESTIONS as readonly string[]).includes(v);

/** One of that question's answers, or "rather_not". Pure. */
export const isQuickAnswer = (question: unknown, answer: unknown) =>
   isQuickQuestion(question) && typeof answer === 'string' && (answer === RATHER_NOT || QUICK_OPTIONS[question].includes(answer));

/**
 * The question after the one they answered last (pool order, wrapping), the first one when they never
 * answered one. Never the same twice in a row. Same rule as private.next_quick_question. Pure.
 */
export const nextQuickQuestion = (last: string | null | undefined): QuickQuestion => {
   const i = isQuickQuestion(last) ? QUICK_QUESTIONS.indexOf(last) : -1;
   return QUICK_QUESTIONS[(i + 1) % QUICK_QUESTIONS.length];
};

// ── Team labels (Telegram follow-up line, admin page) ──────────────────────────────────────────────────
export const QUICK_TEAM_LABEL: Record<QuickQuestion, string> = {
   repay_plan: 'Repays with',
   what_changed: 'Since last loan',
   next_payday: 'Next payday',
   new_debt: 'New debt',
   dependents: 'Depends on it'
};

export const QUICK_ANSWER_TEAM_LABEL: Record<string, string> = {
   salary: 'salary',
   business: 'business',
   family: 'family',
   other_income: 'other income',
   not_sure: 'not sure',
   nothing: 'nothing changed',
   more_income: 'earns more',
   less_income: 'earns less',
   new_expense: 'new expense',
   new_job: 'new job',
   this_week: 'this week',
   next_week: 'next week',
   two_weeks: 'in 2 weeks',
   later: 'later',
   no_payday: 'no fixed payday',
   none: 'none',
   lending_app: 'lending app',
   friends_family: 'friends/family',
   credit_card: 'card/bank',
   other_debt: 'other debt',
   just_me: 'just me',
   kids: 'kids',
   parents: 'parents',
   partner: 'partner',
   big_family: 'whole family',
   [RATHER_NOT]: 'rather not say'
};

/** "❓ Next payday: this week", or null when there is no (valid) quick answer. Pure. */
export const quickAnswerLine = (question: string | null | undefined, answer: string | null | undefined): string | null => {
   if (!isQuickQuestion(question) || !answer) return null;
   return `❓ ${QUICK_TEAM_LABEL[question]}: ${QUICK_ANSWER_TEAM_LABEL[answer] ?? answer}`;
};

// ── Where the early repayment's money came from ────────────────────────────────────────────────────────
export const REPAY_SOURCES = ['salary', 'sold_something', 'business', 'family', 'borrowed_elsewhere', 'other'] as const;
export type RepaySource = (typeof REPAY_SOURCES)[number];
export const isRepaySource = (v: unknown): v is RepaySource => typeof v === 'string' && (REPAY_SOURCES as readonly string[]).includes(v);

export const REPAY_SOURCE_TEAM_LABEL: Record<RepaySource, string> = {
   salary: 'Salary came in',
   sold_something: 'Sold something',
   business: 'Business income',
   family: 'Family helped',
   borrowed_elsewhere: 'Borrowed elsewhere',
   other: 'Other'
};
