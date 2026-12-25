import ParkedForInfo from '@/views/dashboard/components/ParkedForInfo';

const TITLE = 'text-md-b2 font-semibold text-[#8a5300]';
const LINE = 'text-md-b3 text-[#8a5300]';

/** The only holds a call lifts. Every other one, and any new or missing reason, must not talk about a call. Pure. */
export const holdWaitsForCall = (reason: string | null | undefined): boolean => reason === 'awaiting_call' || reason === 'no_show';

/**
 * On the borrower's own request while moo-lenders can't see it (loans.on_hold_since). Says what is true for each hold;
 * a reason without words of its own (paid_scammer, one added later, none saved) reads the same as team_check: our team is
 * checking it, nothing about why. The quiet holds never get here (QUIET_HOLDS, showsHoldNotice).
 */
export default function HeldRequestNotice({ reason, onBookCall }: { reason: string | null | undefined; onBookCall: () => void }) {
   return (
      <div className="flex flex-col gap-md-2 rounded-md-lg border border-[#f5c56b] bg-[#fff6e0] p-md-3">
         {reason === 'over_cap' ? (
            <>
               <p className={TITLE}>Our team is checking this amount</p>
               <p className={LINE}>We&apos;ll message you soon.</p>
            </>
         ) : reason === 'awaiting_proof' ? (
            <ParkedForInfo />
         ) : reason === 'not_sent' ? (
            // The request check (20261221100000_request_decline) stopped it; it is removed in a moment and the
            // borrower gets a message with why. Kind words only, never the reason here.
            <>
               <p className={TITLE}>We can&apos;t send this request</p>
               <p className={LINE}>We&apos;re sending you a message about it now.</p>
            </>
         ) : reason === 'awaiting_call' ? (
            <>
               <p className={TITLE}>Waiting for your video call</p>
               <p className={LINE}>
                  Moo-lenders will see this request after your short video call with us. Haven&apos;t booked yet, or need a new time?
               </p>
            </>
         ) : reason === 'no_show' ? (
            <>
               <p className={TITLE}>On hold: book a new call to put it back</p>
               <p className={LINE}>
                  We missed you on your video call, so moo-lenders can&apos;t see this request for now. It goes straight back on the board
                  once you&apos;ve booked.
               </p>
            </>
         ) : (
            <>
               <p className={TITLE}>Our team is checking this request</p>
               <p className={LINE}>Nothing to do now. We will message you.</p>
            </>
         )}
         {holdWaitsForCall(reason) ? (
            <button
               type="button"
               onClick={onBookCall}
               className="w-full rounded-md-lg bg-md-primary-1200 py-md-3 text-md-b1 font-semibold text-md-neutral-100 transition-all duration-150 hover:brightness-110 active:scale-[0.98]"
            >
               {reason === 'awaiting_call' ? 'Book or change your call' : 'Book a new call'}
            </button>
         ) : null}
      </div>
   );
}
