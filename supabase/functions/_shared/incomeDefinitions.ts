// One set of income words for every AI that reads borrower money (owner, 2026-12-07: "Yes, all AIs"). Today the
// readers say "no income proof" / "looks good" as one yes/no and mix gross with net; with the setting on, each of
// their system prompts gets docMeaning.ts INCOME_DEFINITIONS appended, so they all use the same words.
//
//   telegram_bot_settings 'income_definitions'   'off' (default) | 'on'. Exactly 'on' = on; anything else,
//                                                 missing or unreadable = off. Migration 20261207130000.
//
// Off = every prompt is byte-identical to before (withIncomeDefinitions returns the very same string). Nothing
// here changes a score, a pass mark, a limit, or the shape of any JSON reply.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { INCOME_DEFINITIONS } from './docMeaning.ts';

export { INCOME_DEFINITIONS };

/** telegram_bot_settings key. */
export const INCOME_DEFINITIONS_KEY = 'income_definitions';

/** Is the setting on? Exactly 'on'. Pure. */
export const incomeDefinitionsOnValue = (value: unknown): boolean => value === 'on';

/** The setting from rows of an existing telegram_bot_settings query that included the key. Pure. */
export const incomeDefinitionsFromRows = (rows: Array<{ key: string; value: unknown }> | null | undefined): boolean =>
   incomeDefinitionsOnValue((rows ?? []).find((r) => r.key === INCOME_DEFINITIONS_KEY)?.value);

/** Added for the team-facing writers (call brief, risk verdict, AI brain, opinion), only when on. */
export const TEAM_PROOF_LINE =
   "When you mention income proof, say which parts are present and which are missing, using the definitions' words.";

/**
 * A system prompt with the definitions. Off: the same string, unchanged. On: two newlines, then the definitions.
 * Pure.
 */
export const withIncomeDefinitions = (system: string, on: boolean): string => (on === true ? `${system}\n\n${INCOME_DEFINITIONS}` : system);

/** As withIncomeDefinitions, plus TEAM_PROOF_LINE on its own line after the definitions when on. Pure. */
export const withTeamIncomeDefinitions = (system: string, on: boolean): string =>
   on === true ? `${withIncomeDefinitions(system, true)}\n${TEAM_PROOF_LINE}` : system;

/**
 * Added for every AI whose answer feeds a score, a chance, a verdict or an automatic decision (pre-screening grade,
 * red flags, reply-round read, lending opinion, risk verdict, after-call read, next-loan read), only when on: the
 * definitions change the WORDS, never the result.
 */
export const SCORE_GUARD_LINE =
   'These definitions are for the words you use only. Do not raise or lower any score, chance, verdict or decision because of them; decide exactly as the rules above say.';

/** As withIncomeDefinitions, plus SCORE_GUARD_LINE on its own line when on. Pure. */
export const withScoringIncomeDefinitions = (system: string, on: boolean): string =>
   on === true ? `${withIncomeDefinitions(system, true)}\n${SCORE_GUARD_LINE}` : system;

/** As withTeamIncomeDefinitions, plus SCORE_GUARD_LINE on its own line when on. Pure. */
export const withTeamScoringIncomeDefinitions = (system: string, on: boolean): string =>
   on === true ? `${withTeamIncomeDefinitions(system, true)}\n${SCORE_GUARD_LINE}` : system;

/**
 * The readers that only COPY what a document or video shows (document reader, COE reader, interview video read) never
 * get the definitions: their "readable / not proof of income" answer gates the application, and they gain nothing
 * from them. Kept as a function so the call sites say why. Pure: always the same string.
 */
export const readerKeepsItsPrompt = (system: string, _on?: boolean): string => system;

/** How long one read of the setting is reused in this function instance. */
export const INCOME_DEFINITIONS_TTL_MS = 60_000;

let cached: { at: number; on: Promise<boolean> } | null = null;

/**
 * The setting, read at most once a minute per function instance (the promise is shared, so callers can start it
 * next to their other loads and await it later). Never throws: anything unreadable = off.
 */
export const loadIncomeDefinitions = (svc: Pick<SupabaseClient, 'from'>, now = Date.now()): Promise<boolean> => {
   if (cached && now - cached.at < INCOME_DEFINITIONS_TTL_MS) return cached.on;
   const on = (async () => {
      try {
         const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', INCOME_DEFINITIONS_KEY).maybeSingle();
         if (error) return false;
         return incomeDefinitionsOnValue((data as { value?: unknown } | null)?.value);
      } catch {
         return false;
      }
   })();
   cached = { at: now, on };
   return on;
};

/** Tests only: forget the cached read. */
export const resetIncomeDefinitionsCache = (): void => {
   cached = null;
};
