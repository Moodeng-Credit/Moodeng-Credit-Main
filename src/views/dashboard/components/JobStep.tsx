import { useState } from 'react';

import { STILL_RIGHT } from '@/lib/earlierAnswers';
import { useKept } from '@/lib/keptField';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

/**
 * Loan request, for borrowers whose profile has no job saved (George, 2026-11-15): one question,
 * saved to their profile, so it's asked once. Lenders and the call sheet read it.
 * She typed it in the interview already (`earlier`): that answer is shown, and one tap says it is still right.
 */
export default function JobStep({
   initialValue = '',
   earlier = null,
   looking = false,
   onBack,
   onSave
}: {
   initialValue?: string;
   /** Her job from the interview. */
   earlier?: string | null;
   /** It is still being looked up. */
   looking?: boolean;
   onBack: () => void;
   // Saves the job; rejects with a message to show when it didn't save.
   onSave: (job: string) => Promise<void>;
}) {
   const [job, setJob] = useKept('loan:job', initialValue);
   const [changing, setChanging] = useState(false);
   const [saving, setSaving] = useState(false);
   const [error, setError] = useState('');
   const ready = job.trim().length >= 3;
   // Words of their own on the screen (typed before the answer came, or before a reload) stay.
   const confirm = !changing && !job.trim() && earlier ? earlier : null;

   const save = async (words: string) => {
      if (words.trim().length < 3 || saving) return;
      setSaving(true);
      setError('');
      try {
         await onSave(words.trim());
      } catch {
         setError('That didn’t save. Please try again.');
         setSaving(false);
      }
   };

   // A moment at most (earlierAnswers.ts): never an empty box that turns into her answer under her finger.
   if (looking && !job.trim()) return <div aria-busy="true" className="connect-ui min-h-[320px] flex-1" />;

   // Same padding and scroll as the other step cards (SocialHandlesStep, the income card): without it
   // the box and buttons ran edge to edge.
   return (
      <div className="connect-ui flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-5">
         <ConnectHero image={CONNECT_HIPPOS.call} title="What do you do for work?" />
         <div className="flex flex-col gap-2">
            {confirm ? (
               <div className="flex flex-col gap-1" data-testid="job-earlier">
                  <p className="text-md-b1 text-md-neutral-1500 dark:text-md-neutral-600">{STILL_RIGHT.en}</p>
                  {/* Her own words, never translated. */}
                  <p
                     className="text-balance break-words text-[24px] font-semibold leading-[30px] tracking-[-0.02em] text-md-heading dark:text-white"
                     data-i18n-skip=""
                  >
                     {confirm}
                  </p>
               </div>
            ) : (
               <input
                  aria-label="What do you do for work?"
                  autoFocus
                  className="min-h-[48px] w-full rounded-[14px] border border-[#d8d0e2] bg-white px-3 py-2 text-md-b1 text-md-heading placeholder:text-md-neutral-600 focus:border-md-primary-900 focus:outline-none focus:ring-2 focus:ring-md-primary-100"
                  maxLength={60}
                  onChange={(e) => setJob(e.target.value)}
                  onKeyDown={(e) => {
                     if (e.key === 'Enter') {
                        e.preventDefault();
                        void save(job);
                     }
                  }}
                  placeholder="e.g. teacher"
                  type="text"
                  value={job}
               />
            )}
            {error ? (
               <p className="text-md-b3 text-md-red-500" role="alert">
                  {error}
               </p>
            ) : null}
         </div>
         <div className="flex flex-col gap-2">
            {confirm ? (
               <>
                  <PrimaryButton busy={saving} disabled={saving} onClick={() => void save(confirm)}>
                     {saving ? 'Saving…' : 'Yes, still right'}
                  </PrimaryButton>
                  <GhostButton
                     onClick={() => {
                        setJob(confirm);
                        setChanging(true);
                     }}
                  >
                     Change it
                  </GhostButton>
               </>
            ) : (
               <PrimaryButton busy={saving} disabled={!ready || saving} onClick={() => void save(job)}>
                  {saving ? 'Saving…' : 'Continue'}
               </PrimaryButton>
            )}
            <GhostButton onClick={onBack}>Back</GhostButton>
         </div>
      </div>
   );
}
