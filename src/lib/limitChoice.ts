import type { Paper } from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Keep my limit or go for a new one" (George, 2026-12-29). The server decides who may choose and how much they keep
// (public.my_limit_choice, setting keep_limit, off at first). Off, an older database or no answer: nothing here shows.

export type LimitChoice = 'keep' | 'new';

export type LimitChoiceState = {
   /** What they may borrow again without new papers. Null = not offered. */
   usd: number | null;
   /** They chose "keep" and it still counts. */
   kept: boolean;
   /** "Send something else" may stand in for a paper they can't get (a person decides). */
   other: boolean;
};

export const NO_LIMIT_CHOICE: LimitChoiceState = { usd: null, kept: false, other: false };

/** my_limit_choice's answer; anything we don't understand = nothing offered. Pure. */
export function parseLimitChoice(raw: unknown): LimitChoiceState {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NO_LIMIT_CHOICE;
   const r = raw as Record<string, unknown>;
   const usd = typeof r.usd === 'number' && Number.isFinite(r.usd) && r.usd > 0 ? r.usd : null;
   return { usd, kept: usd !== null && r.kept === true, other: r.other === true };
}

/** Papers something else can stand in for: never the money history, and the electric bill has its own "I don't have one". Pure. */
export const takesOtherProof = (paper: Pick<Paper, 'id'>): boolean => paper.id !== 'papers_history' && paper.id !== 'papers_electric';

/** The shortest name for what they send instead (public.say_other_proof keeps the same). */
export const OTHER_WHAT_MIN = 3;
export const OTHER_WHAT_MAX = 200;

/** Never throws. */
export async function fetchLimitChoice(): Promise<LimitChoiceState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_limit_choice' as never);
      return error ? NO_LIMIT_CHOICE : parseLimitChoice(data);
   } catch {
      return NO_LIMIT_CHOICE;
   }
}

/** True when it was saved. Never throws. */
export async function chooseLimit(choice: LimitChoice): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('choose_limit' as never, { p_choice: choice } as never);
      return !error && (data as { ok?: unknown } | null)?.ok === true;
   } catch {
      return false;
   }
}

/** A file they just sent stands in for this paper: true when saved. Never throws. */
export async function sayOtherProof(paper: Paper['id'], doc: string, what: string): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'say_other_proof' as never,
         { p_paper: paper, p_doc: doc, p_what: what } as never
      );
      return !error && (data as { ok?: unknown } | null)?.ok === true;
   } catch {
      return false;
   }
}
