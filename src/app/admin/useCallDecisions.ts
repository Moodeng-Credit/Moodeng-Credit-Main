'use client';

import { useCallback, useState } from 'react';

import {
   type AdminCallApprovalRow,
   type AdminCallDecision,
   approveAdminUser,
   decideAdminCall,
   rejectAdminUser
} from '@/app/admin/adminSupabase';
import { cameNotDecided, isApprovalRequest } from '@/app/admin/callApprovalsModel';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { overrideAsk, overrideLabel, pressOverride } from '@/app/admin/takeBackYes';

// Calls: the decisions on one call. Two steps, never one press: did they come (showed up, no-show), then yes or no to a
// loan (approve for loan, reject). The row on the list and the call sheet both draw their buttons from `actionsFor`, so a
// decision is the same call to the server wherever it is pressed: same limits, same message to the borrower, same log.

export interface CallAction {
   /** 'came' only saves that they were on the call; 'approve' is the yes for a loan. */
   key: 'came' | 'approve' | 'no_show' | 'reject';
   label: string;
   tone: 'main' | 'outline' | 'plain' | 'bad';
   /** Cannot be pressed now; the page says why beside it. */
   locked?: true;
   run: () => Promise<void>;
}

export interface CallNotice {
   userId: string;
   ok: boolean;
   text: string;
   /** Which button it was. */
   key?: CallAction['key'];
   /** "Decide later" was pressed: nothing was saved, the call still needs a decision. */
   later?: boolean;
}

/**
 * `held` = why this person cannot be let in to borrow yet: the account they spend from is not seen (spendingSeen.ts).
 * `mayLend` = this admin may say yes all the same.
 */
export function useCallDecisions(
   reload: () => Promise<void>,
   held: (row: AdminCallApprovalRow) => string | null = () => null,
   mayLend = false
) {
   const [busyId, setBusyId] = useState<string | null>(null);
   const [notice, setNotice] = useState<CallNotice | null>(null);

   const run = useCallback(
      async (
         row: AdminCallApprovalRow,
         key: CallAction['key'],
         work: () => Promise<{ ok: boolean; summary: string }>,
         confirmText?: string,
         failed = 'Could not save the decision.'
      ) => {
         if (confirmText && !window.confirm(confirmText)) return;
         setBusyId(row.userId);
         setNotice(null);
         try {
            const result = await work();
            homeWorkDone('calls');
            setNotice({ userId: row.userId, ok: result.ok, text: result.summary, key });
            await reload();
         } catch (err) {
            setNotice({ userId: row.userId, ok: false, text: err instanceof Error ? err.message : failed });
         } finally {
            setBusyId(null);
         }
      },
      [reload]
   );

   const actionsFor = (row: AdminCallApprovalRow): CallAction[] => {
      const decide = (key: CallAction['key'], input: AdminCallDecision, confirmText?: string) =>
         run(row, key, () => decideAdminCall(input), confirmText);
      const notSeen = row.loanAccessStatus === 'approved' ? null : held(row);
      const locked = notSeen !== null && !mayLend;
      const lock = locked ? { locked: true as const } : {};
      const anyway = notSeen ? `${notSeen}.\n\nApprove ${row.name} for a LOAN anyway?\n\nThey're told now that they can borrow.` : undefined;
      if (isApprovalRequest(row) && row.request) {
         const requestId = row.request.id;
         return [
            {
               key: 'approve',
               label: '✅ Approve for loan',
               tone: 'main',
               ...lock,
               run: () => decide('approve', { requestId, decision: 'approved' }, anyway)
            },
            {
               key: 'reject',
               label: 'Reject',
               tone: 'plain',
               run: () => decide('reject', { requestId, decision: 'rejected' }, `Reject ${row.name}? They'll be told they can't borrow.`)
            }
         ];
      }
      if (row.loanAccessStatus === 'rejected') return [];
      // With a call request it is decided like the Telegram card; without one they are rejected directly
      // (same message and call cancel as Telegram's Reject).
      const requestId = row.request?.id;
      const rejectText = cameNotDecided(row)
         ? `Reject ${row.name}? They're told now that they can't borrow.`
         : `Reject ${row.name}? Their call is cancelled and they're told they can't borrow.`;
      const reject: CallAction = {
         key: 'reject',
         label: '🚫 Reject',
         tone: 'bad',
         run: () =>
            requestId
               ? decide('reject', { requestId, decision: 'rejected' }, rejectText)
               : run(row, 'reject', () => rejectAdminUser(row.userId), rejectText)
      };
      // Already approved for a loan: a plain Reject never undoes that, so this is the second look that does.
      const approved = row.loanAccessStatus === 'approved';
      const override: CallAction = {
         key: 'reject',
         label: `🚫 ${overrideLabel('loan')}`,
         tone: 'bad',
         run: () => run(row, 'reject', () => pressOverride(row.userId, 'loan'), overrideAsk('loan', row.name))
      };
      // Came to the call but not approved for loans yet: one tap lets them request a loan (same approve_user as
      // the Directory; they get the approved message).
      if (cameNotDecided(row))
         return [
            {
               key: 'approve',
               label: '🔓 Approve for loan',
               tone: 'main',
               ...lock,
               run: () =>
                  run(
                     row,
                     'approve',
                     () => approveAdminUser(row.userId),
                     anyway ?? `Approve ${row.name} for a LOAN?\n\nThey're told now that they can borrow.`,
                     'Could not approve them.'
                  )
            },
            reject
         ];
      if (row.outcome === 'attended') return approved ? [override] : [];
      const showedUp = () => decide('came', { userId: row.userId, decision: 'attended' });
      if (row.outcome === 'no_show')
         return [
            { key: 'came', label: 'Actually showed up', tone: 'outline', run: showedUp },
            ...(approved ? [override] : [])
         ];
      return [
         { key: 'came', label: '✅ Showed up', tone: 'main', run: showedUp },
         {
            key: 'no_show',
            label: '❌ No-show',
            tone: 'plain',
            run: () =>
               decide('no_show', { userId: row.userId, decision: 'no_show' }, `Mark ${row.name} a no-show? They'll be asked to book again.`)
         },
         approved ? override : reject
      ];
   };

   return { busyId, notice, setNotice, actionsFor };
}
