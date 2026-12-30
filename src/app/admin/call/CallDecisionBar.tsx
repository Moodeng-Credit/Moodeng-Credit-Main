import { MAIN_BUTTON, QUIET_BUTTON } from '@/app/admin/call/callParts';
import type { CallAction, CallNotice } from '@/app/admin/useCallDecisions';

// The call sheet's decision: the same buttons as this person's row on the Calls list, then what happened and the next
// call to decide, so nobody goes back to the list between two calls.

export interface CallSheetDecision {
   /** The buttons their row on the list has right now. */
   actions: CallAction[];
   /** Why they cannot be let in to borrow yet, or null. */
   held?: string | null;
   busy: boolean;
   /** The call has started, or never had a time: offer the decision without waiting for Done. */
   due: boolean;
   /** Not turned down: false for a rejection, and for a no-show, which can only be corrected. */
   open: boolean;
   /** They can borrow already: a reject on the sheet takes that back. */
   approved?: boolean;
   /** They came and can borrow: nothing left to decide, only to take it back. */
   decided?: boolean;
   /** What the last press on this person did. */
   notice: CallNotice | null;
   /** Who the next undecided call is with; null when this was the last one. */
   nextName: string | null;
   onNext: () => void;
   onLater: () => void;
   /** "Lend to them?" = 1 went through on the sheet: the list has to know. */
   onRejectedOnSheet: (summary: string) => void;
}

const REJECT_BUTTON =
   'inline-flex min-h-9 items-center justify-center rounded-lg border border-[#d9d0f0] bg-white px-3 text-[13px] font-semibold text-[#b42318] hover:bg-[#fde8e8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6d3cff] disabled:opacity-50';

export default function CallDecisionBar({
   decision,
   onNext,
   onClose
}: {
   decision: CallSheetDecision;
   /** The sheet's own way to the next call: it saves what was typed first. */
   onNext: () => void;
   onClose: () => void;
}) {
   const { actions, busy, decided, held, notice, nextName, open } = decision;
   // "Showed up" is only half of it: the yes or no to a loan is still open, so its buttons come next.
   const settled = Boolean(notice?.ok && !notice.later) && !(notice?.key === 'came' && open && !decided);
   return (
      <div aria-label="Decide on this call" className="flex flex-wrap items-center gap-2" data-testid="call-decision" role="group">
         {notice ? (
            <p
               aria-live="polite"
               className={`min-w-0 basis-full whitespace-pre-line text-sm font-semibold sm:flex-1 sm:basis-64 ${notice.ok ? 'text-[#17663a]' : 'text-[#b42318]'}`}
            >
               {notice.text}
            </p>
         ) : (
            <p className="mr-1 text-sm font-semibold text-[#1c1530]">
               {decided ? 'Approved for loan' : open ? 'Decide' : 'Marked a no-show'}
            </p>
         )}
         {held && !settled && open ? <p className="order-last basis-full text-[13px] font-semibold text-[#b42318]">{held}</p> : null}
         {settled
            ? null
            : actions.map((a) => (
                 <button
                    className={a.tone === 'main' ? MAIN_BUTTON : a.tone === 'bad' ? REJECT_BUTTON : QUIET_BUTTON}
                    disabled={busy || a.locked}
                    key={a.key}
                    onClick={() => void a.run()}
                    type="button"
                 >
                    {a.label}
                 </button>
              ))}
         {!settled && open && !decided && !notice?.later ? (
            <button className={QUIET_BUTTON} disabled={busy} onClick={decision.onLater} type="button">
               Decide later
            </button>
         ) : null}
         {settled || notice?.later || !open ? (
            nextName ? (
               <button className={settled ? MAIN_BUTTON : QUIET_BUTTON} disabled={busy} onClick={onNext} type="button">
                  Next call: {nextName} →
               </button>
            ) : settled || notice?.later ? (
               <>
                  <span className="text-[13px] text-[#6b6280]">No other calls to decide.</span>
                  <button className={QUIET_BUTTON} onClick={onClose} type="button">
                     Back to the list
                  </button>
               </>
            ) : null
         ) : null}
      </div>
   );
}
