import { type FormEvent, useRef, useState } from 'react';

import { Check, CircleAlert } from 'lucide-react';
import posthog from 'posthog-js';
import { useSelector } from 'react-redux';

import { type InviteRow, useInviteTaken } from '@/hooks/useFriendReferrals';
import { type InviteCodeAnswer, NO_CODE_AFTER_LOAN, takeInviteCode } from '@/lib/friendReferrals';
import { cleanInviteInput } from '@/lib/inviteCodeStep';
import type { RootState } from '@/store/store';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// "Invite code" in Account settings (George, 2027-01-01: "they can put it in themselves later"). It was a card of the loan form
// until then. One code, once, before their first loan request: the server decides (takeInviteCode).

const PICTURE = '/hippos/account/invite-code.webp';
const HEAD = 'text-balance text-[22px] font-extrabold leading-[27px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]';

const track = (action: string) => {
   try {
      posthog.capture('invite_code_step', { action, source: 'account_settings' });
   } catch {
      // Analytics must never block the card.
   }
};

export default function InviteCodeCard({ row, onBack }: { row: InviteRow; onBack: () => void }) {
   const [code, setCode] = useState('');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const [taken, setTaken] = useState<Extract<InviteCodeAnswer, { taken: string }> | null>(null);
   const box = useRef<HTMLInputElement>(null);
   const inviteTaken = useInviteTaken();
   const userId = useSelector((state: RootState) => state.auth?.user?.id);

   const send = async (event: FormEvent) => {
      event.preventDefault();
      if (busy) return;
      if (code.length < 2) {
         setProblem('Type the code first.');
         return box.current?.focus();
      }
      setBusy(true);
      setProblem('');
      const answer = await takeInviteCode(code, userId);
      if ('taken' in answer) {
         await inviteTaken();
         setTaken(answer);
         track(answer.taken === 'already' ? 'already' : 'added');
      } else {
         setProblem(answer.refused);
         track('refused');
      }
      setBusy(false);
   };

   // The answer she just got stays, whatever the row says by now.
   const words =
      taken?.taken === 'friend' ? (
         <>
            Friend code <span data-i18n-skip="">{taken.code}</span> added. You both earn rewards when you repay.
         </>
      ) : taken?.taken === 'team' ? (
         <>
            Code <span data-i18n-skip="">{taken.code}</span> added. Thanks for telling us!
         </>
      ) : taken || row === 'invited' ? (
         'Someone invited you already. There’s nothing to add.'
      ) : null;

   if (row === 'asking' && !taken && !busy) return <div aria-busy="true" className="min-h-[320px] rounded-[20px] bg-white dark:bg-dv2-card" />;
   return (
      <section
         className="flex flex-col items-center gap-5 rounded-[20px] bg-white px-5 pb-4 pt-6 text-center dark:bg-dv2-card"
         data-testid="invite-code-card"
      >
         <img alt="" aria-hidden="true" className="h-[132px] w-auto select-none object-contain" decoding="async" draggable={false} src={PICTURE} />
         {words ? (
            <>
               <div className="flex flex-col items-center gap-3" role="status">
                  {taken && taken.taken !== 'already' ? (
                     <span className="grid size-11 place-items-center rounded-full bg-[#1a8f4c] text-white">
                        <Check aria-hidden="true" className="size-6" strokeWidth={3.5} />
                     </span>
                  ) : null}
                  <p className="text-balance text-[18px] font-bold leading-[25px] text-[#3b2f4a] dark:text-[#f5f0ff]">{words}</p>
               </div>
               <PrimaryButton onClick={onBack}>Done</PrimaryButton>
            </>
         ) : row === 'ask' || busy || problem ? (
            <>
               <div className="flex flex-col gap-1">
                  <h2 className={HEAD}>Have an invite code?</h2>
                  <p className="text-balance text-[16px] leading-[22px] text-[#594d65] dark:text-[#d9cfe8]">Add it so we know who invited you.</p>
               </div>
               <form className="flex w-full flex-col gap-3" noValidate onSubmit={(event) => void send(event)}>
                  <input
                     aria-describedby={problem ? 'invite-code-problem' : undefined}
                     aria-invalid={Boolean(problem)}
                     aria-label="Invite code"
                     autoCapitalize="characters"
                     autoComplete="off"
                     autoCorrect="off"
                     className={`min-h-[56px] w-full rounded-[16px] border-2 bg-white px-4 text-center text-[21px] font-extrabold uppercase tracking-[0.06em] text-[#3b2f4a] outline-none placeholder:text-[17px] placeholder:font-semibold placeholder:normal-case placeholder:tracking-normal placeholder:text-[#7b6e8b] dark:bg-[#1a1326] dark:text-[#f5f0ff] dark:placeholder:text-[#8f82a1] ${
                        problem ? 'border-[#c0392b] dark:border-[#ff9d92]' : 'border-[#d9cfe6] focus:border-[#6b55f7] dark:border-[#3a2d4f]'
                     }`}
                     data-testid="invite-code-box"
                     enterKeyHint="go"
                     maxLength={24}
                     onChange={(event) => {
                        setCode(cleanInviteInput(event.target.value));
                        setProblem('');
                     }}
                     placeholder="Enter code"
                     readOnly={busy}
                     ref={box}
                     spellCheck={false}
                     type="text"
                     value={code}
                  />
                  {problem ? (
                     <p
                        className="flex items-start gap-2 text-left text-[16px] font-semibold leading-[22px] text-[#b3261e] dark:text-[#ff9d92]"
                        id="invite-code-problem"
                        role="alert"
                     >
                        <CircleAlert aria-hidden="true" className="mt-px size-5 shrink-0" strokeWidth={2.5} />
                        <span className="min-w-0 text-pretty">{problem}</span>
                     </p>
                  ) : null}
                  <div className="flex flex-col">
                     <PrimaryButton busy={busy} type="submit">
                        {busy ? 'Checking code...' : 'Apply code'}
                     </PrimaryButton>
                     <GhostButton className="mt-1" disabled={busy} onClick={onBack}>
                        Back
                     </GhostButton>
                  </div>
               </form>
            </>
         ) : (
            // An old link to this page, and the server takes no code from them any more.
            <>
               <p className="text-balance text-[18px] font-bold leading-[25px] text-[#3b2f4a] dark:text-[#f5f0ff]">{NO_CODE_AFTER_LOAN}</p>
               <PrimaryButton onClick={onBack}>Back</PrimaryButton>
            </>
         )}
      </section>
   );
}
