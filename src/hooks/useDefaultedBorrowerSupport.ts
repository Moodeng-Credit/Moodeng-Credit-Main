import { useEffect, useRef, useState } from 'react';

import {
   EMPTY_DEFAULTED_BORROWER_SUPPORT,
   calculateDefaultedBorrowerSupport,
   isSameOverdue,
   type DefaultableLoan,
   type DefaultedBorrowerSupport
} from '@/lib/defaultedBorrowerSupport';
import { fetchMyLoanFeeDiscounts, withMyFeeDiscounts } from '@/lib/myLoanFeeDiscounts';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

type DefaultedBorrowerSupportState = {
   support: DefaultedBorrowerSupport;
   isLoading: boolean;
   error: string | null;
   checkedUserId: string | null;
};

export async function fetchDefaultedBorrowerSupport(userId: string): Promise<DefaultedBorrowerSupport> {
   if (!isSupabaseBrowserConfigured()) {
      return EMPTY_DEFAULTED_BORROWER_SUPPORT;
   }

   // Only loans past their due day count as defaulted — a loan due today must not flag the borrower,
   // or they get bounced to /account-restricted and can't reach /repay to pay it off. All open loans
   // are fetched (not just overdue ones) so a blocked borrower with any open loan can still repay;
   // calculateDefaultedBorrowerSupport applies the end-of-their-day rule (due_timezone).
   const supabase = getSupabaseBrowserClient();
   // Asked alongside the loans, not after them (never throws: [] when it can't tell).
   const discounts = fetchMyLoanFeeDiscounts(supabase);
   const { data, error } = await supabase
      .from('loans')
      // '*': those six fields. Their fee discount (team-only table) is merged on below for their own loans.
      .select('*')
      .eq('borrower_user_id', userId)
      .eq('loan_status', 'Lent')
      .neq('repayment_status', 'Paid');

   if (error) {
      throw new Error(error.message);
   }

   return calculateDefaultedBorrowerSupport(await withMyFeeDiscounts<DefaultableLoan & { id?: string | null }>(supabase, data ?? [], discounts));
}

// The app shell and /account-restricted ask the same thing at the same moment: one read answers both. Only while it is
// on its way, and only for the same refreshKey: a refresh after a payment never gets a read from before it.
let sharedRead: { userId: string; refreshKey: unknown; promise: Promise<DefaultedBorrowerSupport> } | null = null;

const readDefaultedBorrowerSupport = (userId: string, refreshKey: unknown): Promise<DefaultedBorrowerSupport> => {
   if (sharedRead && sharedRead.userId === userId && Object.is(sharedRead.refreshKey, refreshKey)) return sharedRead.promise;
   const read = {
      userId,
      refreshKey,
      promise: fetchDefaultedBorrowerSupport(userId).finally(() => {
         if (sharedRead === read) sharedRead = null;
      })
   };
   sharedRead = read;
   return read.promise;
};

type DefaultedBorrowerSupportResult = {
   support: DefaultedBorrowerSupport;
   isLoading: boolean;
   error: string | null;
   /** The check has answered at least once for this user (later refreshes keep the last answer meanwhile). */
   checked: boolean;
};

/**
 * `refreshKey`: asks again whenever it changes. `readFromStore` (keep it stable): what the loans the app has just read say
 * (overdueFromMyLoans). When that is what the last good check answered, nothing changed and the server is not asked again.
 * Anything else asks, as without it: a different sum, no loans to compare with, a check that failed or is still on its way.
 * Taking it away asks at once (App.tsx does that on /account-restricted).
 */
export function useDefaultedBorrowerSupport(
   userId?: string | null,
   refreshKey?: unknown,
   readFromStore?: () => DefaultedBorrowerSupport | null
): DefaultedBorrowerSupportResult {
   const [state, setState] = useState<DefaultedBorrowerSupportState>({
      support: EMPTY_DEFAULTED_BORROWER_SUPPORT,
      isLoading: false,
      error: null,
      checkedUserId: null
   });
   const lastCheck = useRef(state);
   useEffect(() => {
      lastCheck.current = state;
   }, [state]);

   useEffect(() => {
      let isMounted = true;

      if (!userId) {
         setState({
            support: EMPTY_DEFAULTED_BORROWER_SUPPORT,
            isLoading: false,
            error: null,
            checkedUserId: null
         });
         return () => {
            isMounted = false;
         };
      }

      if (!isSupabaseBrowserConfigured()) {
         setState({
            support: EMPTY_DEFAULTED_BORROWER_SUPPORT,
            isLoading: false,
            error: 'Supabase is not configured.',
            checkedUserId: userId
         });
         return () => {
            isMounted = false;
         };
      }

      const last = lastCheck.current;
      const fromStore = last.checkedUserId === userId && !last.isLoading && !last.error ? readFromStore?.() : null;
      if (fromStore && isSameOverdue(fromStore, last.support)) return;

      setState((current) => ({
         ...current,
         isLoading: true,
         error: null
      }));

      const fetchDefaultedLoans = async () => {
         try {
            const support = await readDefaultedBorrowerSupport(userId, refreshKey);

            if (!isMounted) {
               return;
            }

            setState({
               support,
               isLoading: false,
               error: null,
               checkedUserId: userId
            });
         } catch (error) {
            if (!isMounted) {
               return;
            }

            setState({
               support: EMPTY_DEFAULTED_BORROWER_SUPPORT,
               isLoading: false,
               error: error instanceof Error ? error.message : 'Unable to check overdue loans.',
               checkedUserId: userId
            });
         }
      };

      void fetchDefaultedLoans();

      return () => {
         isMounted = false;
      };
      // refreshKey deliberately re-runs this fetch when loan data changes elsewhere (e.g. after
      // a repayment), since overdueAmount would otherwise stay stale for the rest of the session.
   }, [userId, refreshKey, readFromStore]);

   if (userId && state.checkedUserId !== userId) {
      return {
         support: EMPTY_DEFAULTED_BORROWER_SUPPORT,
         isLoading: true,
         error: null,
         checked: false
      };
   }

   return {
      support: state.support,
      isLoading: state.isLoading,
      error: state.error,
      checked: Boolean(userId)
   };
}
