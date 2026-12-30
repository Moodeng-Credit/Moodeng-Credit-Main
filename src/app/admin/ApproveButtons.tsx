'use client';

import { useCallback, useEffect, useState } from 'react';

import { approveAdminUser } from '@/app/admin/adminSupabase';
import { approveForCall, type CallStep, hadCall, loadCallStep } from '@/app/admin/approveFor';
import { LOAN_LOCKED, YES_LOCKED } from '@/app/admin/spendingSeen';

type Result = { ok: boolean; summary: string };

const LOOK = {
   sm: 'inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-[13px] font-semibold',
   md: 'inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-2 text-base font-black'
};
const MAIN = 'bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-50';
const OUTLINE = 'border border-emerald-700 text-emerald-300 hover:bg-emerald-950 disabled:opacity-50';

/**
 * "Approve for call" and "Approve for loan" for someone who is not decided yet. One plain "Approve" was read as the
 * call and let a person borrow (2026-12-25). `run` = the screen's own way to run it and show the answer.
 */
export default function ApproveButtons({
   userId,
   name,
   size,
   busy,
   run
}: {
   userId: string;
   name: string;
   size: keyof typeof LOOK;
   busy: boolean;
   run: (what: 'call' | 'loan', work: () => Promise<Result>) => Promise<void>;
}) {
   const [step, setStep] = useState<{ of: string; is: CallStep } | null>(null);
   const load = useCallback(
      () =>
         loadCallStep(userId).then(
            (is) => setStep({ of: userId, is }),
            () => setStep({ of: userId, is: { kind: 'said', text: 'Could not check their call. Reload the page.' } })
         ),
      [userId]
   );
   useEffect(() => void load(), [load]);

   const call = step?.of === userId ? step.is : null;
   const notSeen = call?.notSeen;
   const locked = call?.locked === true;
   const first = notSeen ? `${notSeen}.\n\n` : '';
   const press = async (what: 'call' | 'loan', ask: string, work: () => Promise<Result>) => {
      if (!window.confirm(ask)) return;
      await run(what, work);
      await load();
   };

   return (
      <>
         {call?.kind === 'ask' ? (
            <button
               className={`${LOOK[size]} ${MAIN}`}
               disabled={busy || locked}
               onClick={() =>
                  void press(
                     'call',
                     `${first}Approve ${name} for a CALL${notSeen ? ' anyway' : ''}?\n\nThey're told to book their 15-minute call. They can't borrow yet.`,
                     () => approveForCall(userId, call.screenId, name)
                  )
               }
               type="button"
            >
               Approve for call
            </button>
         ) : null}
         <button
            className={`${LOOK[size]} ${call?.kind === 'none' ? MAIN : OUTLINE}`}
            disabled={busy || !call || locked}
            onClick={() =>
               void press(
                  'loan',
                  `${first}Approve ${name} for a LOAN${hadCall(call) ? '' : ' without a call'}${notSeen ? ' anyway' : ''}?\n\nThey're told now that they can borrow.`,
                  () => approveAdminUser(userId)
               )
            }
            type="button"
         >
            Approve for loan
         </button>
         {notSeen ? (
            <p className="order-last w-full text-[13px] font-semibold text-red-300">{locked ? `${notSeen}. ${call?.kind === 'ask' ? YES_LOCKED : LOAN_LOCKED}` : notSeen}</p>
         ) : null}
         {call?.kind === 'said' ? <p className="order-last w-full text-[13px] font-semibold text-[#a89bb8]">{call.text}</p> : null}
      </>
   );
}
