import type { HearChecks } from '@/app/admin/secondListen';

/**
 * Someone still in the sign-up interview: their answers are saved one by one (pre_screening_save → draft_answers, by
 * question) and only move to `answers` when they press Send. The admin page read `answers` alone, so a person who had
 * answered eight questions and sent a photo and a certificate looked like eight times "Not heard".
 */
type Row<A> = {
   status: string;
   answers: A[] | null;
   draft_answers?: Record<string, Partial<A> | null> | null;
   hear_checks?: HearChecks | null;
};

const EMPTY = { video: null, audio: null, seconds: 0 };

/** The answers to show: what they sent, or, before Send, what is saved so far. */
export const answersToShow = <A extends { q: string }>(row: Row<A>): A[] => {
   if (row.answers?.length || row.status !== 'open') return row.answers ?? [];
   const saved = row.draft_answers;
   if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return [];
   return Object.entries(saved)
      .filter((entry): entry is [string, Partial<A>] => Boolean(entry[1]) && typeof entry[1] === 'object')
      .map(([q, answer]) => ({ ...EMPTY, ...answer, q }) as unknown as A);
};

/** What the speech check wrote down for an unsent clip: nothing is graded yet, so there is no other transcript. */
export const unsentWords = (row: Row<{ q: string }>, audio: string | null | undefined): string | null =>
   row.status === 'open' && audio ? row.hear_checks?.[audio]?.words?.trim() || null : null;
