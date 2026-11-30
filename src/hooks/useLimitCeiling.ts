import { useQuery } from '@tanstack/react-query';

import { EARLY_MIN_DAYS } from '@/config/creditTiers';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * The signed-in borrower's income ceiling and growth rule (public.my_limit_ceiling, migration
 * 20261129100000): their limit stops growing at `ceiling`, and `mode` says how it grows. `source` says what
 * set it: the team, a team-approved income document, or the sign-up answer. It is their OWN rule only: the
 * server never sends the peso figure, a tier, a name, or anything about other rules. Anything unexpected
 * (not deployed, network error, loading) reads as null = no ceiling shown, so this can never hide a real
 * level-up (the server applies the ceiling either way). Null also means "not loaded yet": use
 * useLimitCeilingState when the screen must not guess the borrower's rule.
 */
export type LimitCeiling = {
   ceiling: number;
   source: 'team' | 'income_proof' | 'sign_up';
   /** Approved income proof stops counting after this date (YYYY-MM-DD). */
   proofUntil: string | null;
   /** Sign-up: did they ever answer the monthly income question? */
   answered: boolean;
   /**
    * 'budget' = their own growth rule since 2026-12-08: a full-limit loan held into its 2nd half and paid on
    * time adds up to `step`; paid earlier, but `earlyDays` or more after funding, it gets one spin for one of
    * `prizes` (most spins add nothing); sooner than that, nothing. Never more than `budget` in any 30 days.
    * 'step' = everything else (+$10 for a loan paid in its 2nd half; or a limit that does not grow).
    */
   mode: 'budget' | 'step';
   /** 'budget': the most the limit can grow in any 30 days. */
   budget: number | null;
   /** 'budget': what is left of it right now. Null = not known (don't promise a number). */
   budgetLeft: number | null;
   /** 'budget': the most ONE held, on-time repayment adds. Null = not known (don't promise a number). */
   step: number | null;
   /** 'budget': what their own wheel can show, smallest first. Empty = not known (or no spin). */
   prizes: number[];
   /** 'budget': a loan repaid sooner than this many days after funding earns nothing. */
   earlyDays: number | null;
   /** 'budget': the sure path's bar: `notches` of `notchesFor` (a lost spin adds one; full = a sure +$1). */
   notches: number | null;
   notchesFor: number | null;
   /**
    * 'budget': true = they have no counted repayment in the last 30 days, so a FULL bar stays full and gives
    * nothing until they repay a loan on time (public.my_limit_ceiling "sure_needs_repay"). Only strictly true counts.
    */
   sureNeedsRepay?: boolean;
   /** The rule for a loan funded before the switch (creditTiers LADDER5_FROM): 'spin' = the first spin ladder. */
   prior: 'spin' | 'step';
   /** They have shown their income (the yes / no only; never an amount). */
   hasProof: boolean;
   /** The server switch for the "Show your income" prompts. Anything but true = ask nobody. */
   incomeAsk: boolean;
};

/** The part of the ceiling answer the growth rule needs (creditTiers growthRuleFor). */
export type LadderView = Pick<
   LimitCeiling,
   'mode' | 'budget' | 'budgetLeft' | 'prior' | 'step' | 'prizes' | 'earlyDays' | 'notches' | 'notchesFor' | 'sureNeedsRepay'
>;

const wholeAtLeast = (value: unknown, least: number): number | null => {
   if (value == null || typeof value === 'boolean' || value === '') return null;
   const number = Number(value);
   return Number.isFinite(number) && number >= least ? Math.floor(number) : null;
};

/** The prizes the server lists for their wheel: whole dollars of $1 or more, each once, smallest first, at most 4. */
const readPrizes = (value: unknown): number[] => {
   if (!Array.isArray(value)) return [];
   const prizes = value.map((item) => wholeAtLeast(item, 1)).filter((item): item is number => item !== null);
   return [...new Set(prizes)].sort((a, b) => a - b).slice(0, 4);
};

/** Reads public.my_limit_ceiling's answer. Anything unexpected reads as the plain rule ('step'), never as a spin. */
export const parseLimitCeiling = (res: unknown): LimitCeiling | null => {
   if (!res || typeof res !== 'object') return null;
   const value = res as Record<string, unknown>;
   const ceiling = Number(value.ceiling);
   if (!Number.isFinite(ceiling) || ceiling <= 0) return null;
   const source: LimitCeiling['source'] = value.source === 'team' || value.source === 'income_proof' ? value.source : 'sign_up';
   const budget = Number(value.budget);
   const left = value.budget_left == null ? Number.NaN : Number(value.budget_left);
   // The rule without its monthly number can't be shown honestly: treat it as not known (plain rule).
   const hasBudget = value.mode === 'budget' && Number.isFinite(budget) && budget > 0;
   const stepRaw = wholeAtLeast(value.step, 1);
   const notchesFor = hasBudget ? wholeAtLeast(value.notches_for, 1) : null;
   const notches = notchesFor === null ? null : wholeAtLeast(value.notches, 0);
   return {
      ceiling,
      source,
      proofUntil: typeof value.proof_until === 'string' ? value.proof_until : null,
      answered: value.answered !== false,
      mode: hasBudget ? 'budget' : 'step',
      budget: hasBudget ? budget : null,
      budgetLeft: hasBudget && Number.isFinite(left) ? Math.max(0, Math.min(left, budget)) : null,
      // A step never reads as more than the month allows.
      step: hasBudget && stepRaw !== null && Math.floor(budget) >= 1 ? Math.min(stepRaw, Math.floor(budget)) : null,
      prizes: hasBudget ? readPrizes(value.prizes) : [],
      // Never read as fewer days than the rule's own floor (the server never sends fewer either).
      earlyDays: hasBudget ? Math.max(wholeAtLeast(value.early_days, 1) ?? EARLY_MIN_DAYS, EARLY_MIN_DAYS) : null,
      notches: notches === null || notchesFor === null ? null : Math.min(notches, notchesFor),
      notchesFor: notches === null ? null : notchesFor,
      // Strictly true, and only with the rule it belongs to: anything else reads as "the bar pays out".
      sureNeedsRepay: hasBudget && value.sure_needs_repay === true,
      prior: value.prior === 'spin' ? 'spin' : 'step',
      // Strictly true: a missing key, a string or anything else is "no" / "off".
      hasProof: value.has_proof === true,
      incomeAsk: value.income_ask === true
   };
};

const limitCeilingQuery = (enabled: boolean) => ({
   queryKey: ['my-limit-ceiling'] as const,
   queryFn: async (): Promise<LimitCeiling | null> => {
      const { data: res, error } = await getSupabaseBrowserClient().rpc('my_limit_ceiling');
      // A failed read is "not known yet" (thrown, so it retries), never "no ceiling".
      if (error) throw error;
      return parseLimitCeiling(res);
   },
   enabled,
   // The answer carries what is left of this month's growth, which changes when a loan is repaid or a spin
   // opens: those screens ask again themselves (LIMIT_CEILING_QUERY_KEY), so the cache can stay long.
   staleTime: 5 * 60_000
});

/** The query key, for screens that must refresh it after a repayment. */
export const LIMIT_CEILING_QUERY_KEY = ['my-limit-ceiling'] as const;

export const useLimitCeiling = (enabled: boolean): LimitCeiling | null => {
   const { data } = useQuery(limitCeilingQuery(enabled));
   return data ?? null;
};

/**
 * Known = we have an answer: not enabled (previews), or a read came back (a ceiling, or null = no ceiling).
 * A failed background refetch keeps the cached answer (react-query keeps `data`), so it stays known
 * (review 2026-11-29: `isSuccess` flipped it back and closed the advice). Only "never answered" is unknown.
 */
export const isCeilingKnown = (enabled: boolean, data: LimitCeiling | null | undefined): boolean => !enabled || data !== undefined;

/**
 * The same ceiling, plus whether we actually KNOW it yet. `known` is false until the first read answers
 * (loading, or a first read that failed): screens must not show a pay rule (2nd half, a spin)
 * until it is true, because the rule depends on the ceiling (review 2026-11-28). Not enabled counts as known.
 */
export const useLimitCeilingState = (enabled: boolean): { ceiling: LimitCeiling | null; known: boolean } => {
   const { data } = useQuery(limitCeilingQuery(enabled));
   return { ceiling: data ?? null, known: isCeilingKnown(enabled, data) };
};
