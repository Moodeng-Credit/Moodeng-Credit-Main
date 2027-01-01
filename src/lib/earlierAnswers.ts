// Asked once (George, 2027-01-01: "reduce taps"): what she told us before fills in a later question that asks the same. She sees it, and one tap says
// it is still right; it is never skipped, because the team and the lenders read the answer.
//
//   loan form, "What do you do for work?"      her job from the interview               my_interview_answers (20270103010000)
//   loan form, "How do you get paid?"          how often and which days, from there     the same
//   interview, "Who else lives on this money?" her family from "About you"              her own row in users
//
// Nothing known, no signal, an older server = the question as it always was.
import { useEffect, useState } from 'react';

import type { PayWhen } from '@/lib/payRoute';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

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

/** Kids and others from "About you" as the interview's "Just me", "1–2 people", "3 or more". null = she never said both. Pure. */
export const peopleFrom = (kids: unknown, others: unknown): 'me' | 'few' | 'many' | null => {
   if (typeof kids !== 'number' || typeof others !== 'number') return null;
   const n = kids + others;
   return n <= 0 ? 'me' : n <= 2 ? 'few' : 'many';
};

/** Never throws. */
export async function myFamily(): Promise<'me' | 'few' | 'many' | null> {
   try {
      const db = getSupabaseBrowserClient();
      const { data: auth } = await db.auth.getSession();
      const id = auth.session?.user.id;
      if (!id) return null;
      const { data } = await db.from('users').select('about_kids, about_others').eq('id', id).maybeSingle();
      const row = data as { about_kids?: unknown; about_others?: unknown } | null;
      return peopleFrom(row?.about_kids, row?.about_others);
   } catch {
      return null;
   }
}

/** Looked up once when a part of the interview opens, long before its question comes. */
export const useMyFamily = (): 'me' | 'few' | 'many' | null => {
   const [family, setFamily] = useState<'me' | 'few' | 'many' | null>(null);
   useEffect(() => {
      let here = true;
      void myFamily().then((said) => here && setFamily(said));
      return () => {
         here = false;
      };
   }, []);
   return family;
};
