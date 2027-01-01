// Asked once (George, 2027-01-01: "reduce taps"): what she told us before fills in a later question that asks the same. She sees it, and one tap says
// it is still right; it is never skipped, because the team and the lenders read the answer.
//
//   loan form, "What do you do for work?"      her job from the interview               my_interview_answers (20270103010000)
//   loan form, "How do you get paid?"          how often and which days, from there     the same
//
//   interview, who lives on her money          kids and others from "About you"         her own row in users; a change: change_family (20270103040000)
//
// Nothing known, no signal, an older server = the question as it always was.
import { useEffect, useState } from 'react';

import { type FamilyAnswers, validFamily } from '@/lib/aboutYou';
import type { PayWhen } from '@/lib/payRoute';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { FamilySize } from '../../supabase/functions/_shared/familyChange';

export const STILL_RIGHT = {
   en: 'You told us this before. Still right?',
   fil: 'Sinabi mo na ito dati. Tama pa rin ba?' // FIL: native check
} as const;

export type InterviewAnswers = { job: string | null; payday: string | null };
const NOTHING: InterviewAnswers = { job: null, payday: null };

/** A question never waits longer than this for an earlier answer. */
const WAIT_MS = 4000;
const soon = <T>(call: PromiseLike<T>): Promise<T> =>
   Promise.race([Promise.resolve(call), new Promise<never>((_, late) => window.setTimeout(() => late(new Error('slow')), WAIT_MS))]);

/** Never throws. */
export async function myInterviewAnswers(): Promise<InterviewAnswers> {
   try {
      const { data, error } = (await soon(getSupabaseBrowserClient().rpc('my_interview_answers' as never))) as {
         data: unknown;
         error: unknown;
      };
      const o = !error && data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      const job = typeof o.job === 'string' ? o.job.trim() : '';
      // As long as the job question asks for at least.
      return { job: job.length >= 3 ? job : null, payday: typeof o.payday === 'string' ? o.payday : null };
   } catch {
      return NOTHING;
   }
}

/** Her job from the interview. undefined = not known yet. */
export const useEarlierJob = (userId: string | undefined, on: boolean): string | null | undefined => {
   const [job, setJob] = useState<string | null | undefined>(undefined);
   const ask = on && Boolean(userId);
   useEffect(() => {
      if (!ask) return undefined;
      let here = true;
      void myInterviewAnswers().then((said) => here && setJob(said.job));
      return () => {
         here = false;
      };
   }, [ask, userId]);
   return ask ? job : null;
};

/**
 * The interview's payday as the loan form's "How often?" and its days (31 = the last day of the month). "Every day" has no answer there, and
 * "It changes" has no days. null = leave it empty. Pure.
 */
export const payWhenFrom = (payday: string | null): { when: PayWhen; days: number[] } | null =>
   payday === 'd1530'
      ? { when: 'twice', days: [15, 30] }
      : payday === 'end'
        ? { when: 'once', days: [31] }
        : payday === 'week'
          ? { when: 'weekly', days: [] }
          : payday === 'changes'
            ? { when: 'changes', days: [] }
            : null;

const person = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : null);

/** Kids and others from "About you"; null = no account, never asked, or not known. Never throws. */
export async function myFamily(): Promise<FamilySize | null> {
   try {
      const db = getSupabaseBrowserClient();
      const { data: auth } = (await soon(db.auth.getSession())) as { data: { session: { user: { id: string } } | null } };
      const id = auth.session?.user.id;
      if (!id) return null;
      const { data: row } = (await soon(db.from('users').select('about_kids, about_others').eq('id', id).maybeSingle())) as {
         data: { about_kids?: unknown; about_others?: unknown } | null;
      };
      return row ? { kids: person(row.about_kids), others: person(row.about_others) } : null;
   } catch {
      return null;
   }
}

/** Looked up once when a part of the interview opens, long before its question comes. undefined = not known yet. `set`: she changed it. */
export const useMyFamily = (): { family: FamilySize | null | undefined; set: (f: FamilySize) => void } => {
   const [family, set] = useState<FamilySize | null | undefined>(undefined);
   useEffect(() => {
      let here = true;
      // What she picked meanwhile stays.
      void myFamily().then((said) => here && set((now) => (now === undefined ? said : now)));
      return () => {
         here = false;
      };
   }, []);
   return { family, set };
};

/**
 * Her new numbers, on her account; the server keeps the ones before (public.family_changes). False = it did not reach us: ask again. True also when
 * there is nowhere to keep them (nobody signed in, a server without the function): the interview has its answer either way. Never throws.
 */
export async function changeFamily(f: FamilyAnswers): Promise<boolean> {
   if (!validFamily(f)) return false;
   try {
      const { error } = (await soon(
         getSupabaseBrowserClient().rpc('change_family' as never, { p_kids: f.kids, p_others: f.others } as never)
      )) as { error: { code?: string } | null };
      return !error || error.code === 'PGRST202' || error.code === '42501';
   } catch {
      return false;
   }
}
