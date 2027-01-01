import { useCallback } from 'react';

import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';

import { aboutYouDoneOnAccount, aboutYouParked, saveParkedAboutYou } from '@/lib/aboutYou';
import { householdPledgeDoneOnAccount, householdPledgeParked, saveParkedHouseholdPledge } from '@/lib/householdPledge';
import type { RootState } from '@/store/store';
import type { User } from '@/types/authTypes';
import { useIdTrackStatus } from '@/views/indonesia/idFlow';

// "About you" and "Just you", once, right after "I want to borrow" and before the first real step. Until 2027-01-01 they were the first screens of
// sign-up: of 207 people 39 left there, with no account and no way for us to reach them.
//
// The account knows who has answered. This phone only remembers it per account (two people can share a phone).

type Answered = { about: boolean; pledge: boolean };
export type FirstQuestion = 'wait' | 'about' | 'pledge' | null;

const queryKey = (userId: string) => ['first-questions', userId] as const;
const doneKey = (userId: string) => `md_first_questions_done:${userId}`;

const doneBefore = (userId: string): boolean => {
   try {
      return window.localStorage.getItem(doneKey(userId)) !== null;
   } catch {
      return false;
   }
};
const rememberDone = (userId: string) => {
   try {
      window.localStorage.setItem(doneKey(userId), String(Date.now()));
   } catch {
      // Storage blocked: the account is asked again next time.
   }
};

const readAnswered = async (userId: string): Promise<Answered> => {
   if (doneBefore(userId)) return { about: true, pledge: true };
   // Answered on the old sign-up, just before the account existed: saved first, so nobody is asked twice.
   await Promise.all([saveParkedAboutYou(), saveParkedHouseholdPledge()]);
   const [about, pledge] = await Promise.all([aboutYouDoneOnAccount(), householdPledgeDoneOnAccount()]);
   if (about === true && pledge === true) rememberDone(userId);
   // No answer from the server (null) lets them go on: the next page load asks again.
   return { about: about !== false || aboutYouParked(), pledge: pledge !== false || householdPledgeParked() };
};

const query = (userId: string) => ({
   queryKey: queryKey(userId),
   queryFn: () => readAnswered(userId),
   staleTime: Infinity,
   gcTime: Infinity
});

/** Looked up ahead, for a page that is about to open. */
export const loadFirstQuestions = (client: QueryClient, userId: string): Promise<void> => client.prefetchQuery(query(userId));

/**
 * A borrower on the way to a first loan. Never a lender or a partner, and nobody the team has decided on: an approved borrower from before these
 * cards gets the family card on the loan form instead. Somebody without a role yet can be on /screen already. Pure.
 */
export const isAskedFirst = (user: Pick<User, 'id' | 'userRole' | 'loanAccessStatus'> | null | undefined): boolean =>
   Boolean(user?.id) && (!user?.userRole || user.userRole === 'borrower') && (user?.loanAccessStatus ?? 'none') === 'none';

/** Which of the two questions is next; 'wait' = not known yet; null = nothing (left) to ask. */
export function useFirstQuestions(on = true): { step: FirstQuestion; done: (question: 'about' | 'pledge') => void } {
   const user = useSelector((state: RootState) => state.auth?.user);
   const client = useQueryClient();
   const userId = user?.id ?? '';
   const asked = on && isAskedFirst(user);
   const { data } = useQuery({ ...query(userId), enabled: asked });
   // The Indonesia track has an "about" step of its own.
   const idTrack = useIdTrackStatus();
   const done = useCallback(
      (question: 'about' | 'pledge') =>
         client.setQueryData<Answered>(queryKey(userId), (now) => ({ about: true, pledge: false, ...now, [question]: true })),
      [client, userId]
   );
   if (!asked) return { step: null, done };
   if (!data) return { step: 'wait', done };
   if (data.about && data.pledge) return { step: null, done };
   if (idTrack.isLoading) return { step: 'wait', done };
   if (idTrack.isIndo) return { step: null, done };
   return { step: data.about ? 'pledge' : 'about', done };
}
