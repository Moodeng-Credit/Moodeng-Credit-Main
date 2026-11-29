import { useQuery } from '@tanstack/react-query';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * The signed-in borrower's income ceiling and growth rule (public.my_limit_ceiling, migration
 * 20261129100000): their limit stops growing at `ceiling`, and `mode` says how it grows. `source` says what
 * set it: the team, a team-approved income document, or the sign-up answer. It is their OWN rule only: the
 * server never sends the peso figure, a group, or anything about other rules. Anything unexpected (not deployed, network error, loading) reads as null = no ceiling shown, so
 * this can never hide a real level-up (the server applies the ceiling either way). Null also means "not
 * loaded yet": use useLimitCeilingState when the screen must not guess the borrower's rule.
 */
export type LimitCeiling = {
   ceiling: number;
   source: 'team' | 'income_proof' | 'sign_up';
   /** Approved income proof stops counting after this date (YYYY-MM-DD). */
   proofUntil: string | null;
   /** Sign-up: did they ever answer the monthly income question? */
   answered: boolean;
   /** 'budget' = pay any time, the limit grows by at most `budget` a month; 'step' = +$10 for a loan paid in its 2nd half. */
   mode: 'budget' | 'step';
   /** Budget mode: the most the limit can grow in any 30 days. */
   budget: number | null;
   /** Budget mode: what is left of it right now. Null = not known (don't promise a number). */
   budgetLeft: number | null;
   /** The rule for a loan funded before the switch (creditTiers LADDER5_FROM): 'spin' = the first spin ladder. */
   prior: 'spin' | 'step';
};

/** The part of the ceiling answer the growth rule needs (creditTiers growthRuleFor). */
export type LadderView = Pick<LimitCeiling, 'mode' | 'budget' | 'budgetLeft' | 'prior'>;

/** Reads public.my_limit_ceiling's answer. Anything unexpected reads as the plain rule ('step'), never as a spin. */
export const parseLimitCeiling = (res: unknown): LimitCeiling | null => {
   if (!res || typeof res !== 'object') return null;
   const value = res as Record<string, unknown>;
   const ceiling = Number(value.ceiling);
   if (!Number.isFinite(ceiling) || ceiling <= 0) return null;
   const source: LimitCeiling['source'] = value.source === 'team' || value.source === 'income_proof' ? value.source : 'sign_up';
   const mode: LimitCeiling['mode'] = value.mode === 'budget' ? 'budget' : 'step';
   const budget = Number(value.budget);
   const left = value.budget_left == null ? Number.NaN : Number(value.budget_left);
   const hasBudget = mode === 'budget' && Number.isFinite(budget) && budget > 0;
   return {
      ceiling,
      source,
      proofUntil: typeof value.proof_until === 'string' ? value.proof_until : null,
      answered: value.answered !== false,
      // A budget rule without its number can't be shown honestly: treat it as not known (plain rule).
      mode: hasBudget ? 'budget' : 'step',
      budget: hasBudget ? budget : null,
      budgetLeft: hasBudget && Number.isFinite(left) ? Math.max(0, Math.min(left, budget)) : null,
      prior: value.prior === 'spin' ? 'spin' : 'step'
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
 * (loading, or a first read that failed): screens must not show a pay rule (2nd half, pay anytime, spin)
 * until it is true, because the rule depends on the ceiling (review 2026-11-28). Not enabled counts as known.
 */
export const useLimitCeilingState = (enabled: boolean): { ceiling: LimitCeiling | null; known: boolean } => {
   const { data } = useQuery(limitCeilingQuery(enabled));
   return { ceiling: data ?? null, known: isCeilingKnown(enabled, data) };
};
