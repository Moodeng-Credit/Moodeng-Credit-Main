import { useEffect, useRef, useState } from 'react';

import {
   Briefcase,
   BriefcaseBusiness,
   Bus,
   Check,
   ChevronLeft,
   ChevronRight,
   Clock3,
   FileText,
   Stethoscope,
   Ticket,
   TriangleAlert,
   Users,
   Volume2,
   VolumeX,
   WalletCards
} from 'lucide-react';

import UserAvatar, { PLACEHOLDER_AVATAR } from '@/components/UserAvatar';

import type { BorrowerContextState } from '@/lib/borrowerContextFit';
import { paydayWindowFromDays, readPaydayWindow } from '@/lib/paydayDates';
import { playDing, playSuccess, setSoundsEnabled, useSoundsEnabled } from '@/lib/uiSounds';
import { stepAnimationClass, useStepDirection } from '@/views/dashboard/components/connectKit';
import PaydayPicker from '@/views/dashboard/components/PaydayPicker';

// The two-page bio ("How lenders see you") and its questions. In its own file because the sign-up steps and account
// settings show it too, and should not download the whole loan form for it.

export type BorrowerContextOption = {
   description?: string;
   icon?: typeof BriefcaseBusiness;
   label: string;
   pillLabel?: string;
   value: string;
};

export type BorrowerContextMultiOption = BorrowerContextOption & {
   icon: typeof BriefcaseBusiness;
};

export const inputShellClass =
   'border-md-neutral-600 bg-md-neutral-100 shadow-md-card overflow-hidden rounded-md-input border border-solid transition duration-150 ease-out focus-within:border-md-primary-900 focus-within:ring-2 focus-within:ring-md-primary-100 focus:border-md-primary-900 focus:ring-2 focus:ring-md-primary-100';

export const incomeSetupOptions: BorrowerContextOption[] = [
   {
      label: 'I have a regular job',
      value: 'full_time',
      description: 'Full-time or part-time with a fixed employer',
      icon: Briefcase
   },
   {
      label: 'I work for myself',
      value: 'self_employed',
      description: 'Freelance, gig work, self-employed, or contract',
      icon: Ticket
   },
   {
      label: 'My income varies',
      value: 'irregular',
      description: 'Irregular, seasonal, or mixed sources',
      icon: WalletCards
   },
   {
      label: 'Something else',
      value: 'contract',
      description: 'Describe your situation in your own words',
      icon: FileText
   }
];

export const paydayWindowOptions: BorrowerContextOption[] = [
   { label: '1st-5th', value: '1_5', icon: Clock3 },
   { label: '10th-15th', value: '10_15', icon: Clock3 },
   { label: '15th-20th', value: '15_20', icon: Clock3 },
   { label: '25th-30th', value: '25_30', icon: Clock3 },
   { label: 'It varies', value: 'varies', icon: Clock3 }
];

export const cashGapOptions: BorrowerContextMultiOption[] = [
   { label: 'Gap before payday', value: 'gap_before_payday', icon: Clock3 },
   { label: 'Bills before payday', value: 'bills_before_payday', icon: FileText },
   { label: 'Family needs', value: 'family_needs', icon: Users },
   { label: 'Transport costs', value: 'transport', icon: Bus },
   { label: 'Medical expenses', value: 'medical', icon: Stethoscope },
   { label: 'Emergency costs', value: 'emergency_costs', icon: TriangleAlert },
   { label: 'Work supplies', value: 'work_supplies', icon: Briefcase }
];

export const monthlyIncomeOptions: BorrowerContextOption[] = [
   { label: 'Under $200', value: 'under_200', icon: Clock3 },
   { label: '$200–$400', value: '200_400', icon: Clock3 },
   { label: '$400–$700', value: '400_700', icon: Clock3 },
   { label: 'Over $700', value: '700_plus', icon: Clock3 }
];

export const monthlyExpensesOptions: BorrowerContextOption[] = [
   { label: 'Under $50', value: 'under_50', icon: Clock3 },
   { label: '$50–$150', value: '50_150', icon: Clock3 },
   { label: '$150–$300', value: '150_300', icon: Clock3 },
   { label: 'Over $300', value: '300_plus', icon: Clock3 }
];

const PRAISE_WORDS = ['Nice!', 'Great pick!', 'Awesome!', "You're on a roll!", 'Looking good!'];

export function BorrowerContextLoanStep({
   page,
   context,
   currentAvatarBackground,
   currentAvatarUrl,
   isSubmitting,
   isSavingProfile,
   monthlyIncome,
   monthlyExpenses,
   onBack,
   onNextPage,
   onCashGapToggle,
   onContinue,
   onIncomeSelect,
   onMonthlyIncomeSelect,
   onMonthlyExpensesSelect,
   onOtherIncomeChange,
   onProfessionChange,
   onIncomeDescriptionChange,
   onPaydaySelect,
   onProfileImageClick,
   onProfileNameChange,
   profileName,
   profileSaveError,
   fieldNote = null,
   submitLabel = 'Submit request'
}: {
   // Last-page button: "Submit request" in the application; "Continue" when the bio is part of the
   // Connect filter (PART 1), where nothing is submitted yet.
   submitLabel?: string;
   page: 1 | 2;
   context: BorrowerContextState;
   currentAvatarBackground?: string | null;
   currentAvatarUrl?: string | null;
   isSubmitting: boolean;
   isSavingProfile: boolean;
   onBack: () => void;
   onNextPage: () => void;
   monthlyIncome: string;
   monthlyExpenses: string;
   onCashGapToggle: (value: string) => void;
   onContinue: () => void;
   onIncomeSelect: (value: string) => void;
   onMonthlyIncomeSelect: (value: string) => void;
   onMonthlyExpensesSelect: (value: string) => void;
   onOtherIncomeChange: (value: string) => void;
   onProfessionChange: (value: string) => void;
   onIncomeDescriptionChange: (value: string) => void;
   onPaydaySelect: (value: string) => void;
   onProfileImageClick: () => void;
   onProfileNameChange: (value: string) => void;
   profileName: string;
   profileSaveError: string;
   /** What to change in one of the two boxes, shown right under it. */
   fieldNote?: { field: 'work' | 'situation'; text: string } | null;
}) {
   const noteRef = useRef<HTMLParagraphElement | null>(null);
   useEffect(() => {
      if (fieldNote) noteRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
   }, [fieldNote]);
   const noteUnder = (field: 'work' | 'situation') =>
      fieldNote?.field === field ? (
         <p
            className="text-[14px] font-semibold leading-[19px] text-[#c2410c] dark:text-[#ffb38a]"
            data-testid="bio-note"
            ref={noteRef}
            role="alert"
         >
            {fieldNote.text}
         </p>
      ) : null;
   const [hasOtherIncome, setHasOtherIncome] = useState<boolean>(Boolean(context.otherIncome));
   // Page 1 needs the "how do you work?" choice; page 2 needs payday, income, expenses + at least one help reason.
   const page1Complete = Boolean(context.incomeSetup);
   const isBusy = isSubmitting || isSavingProfile;
   const rootRef = useRef<HTMLDivElement | null>(null);
   const pageDirection = useStepDirection(page);
   // The unanswered questions on this page, in screen order (data-bio-field marks each section).
   // Only an exact day counts now: an old range ('15_20') asks the day again.
   const paydayAnswer = readPaydayWindow(context.paydayWindow);
   const missing = (
      page === 1
         ? [!page1Complete ? { field: 'incomeSetup', label: 'how you describe your work' } : null]
         : [
              !paydayAnswer.exact ? { field: 'paydayWindow', label: 'your payday' } : null,
              !monthlyIncome ? { field: 'monthlyIncome', label: 'your monthly income' } : null,
              !monthlyExpenses ? { field: 'monthlyExpenses', label: 'your monthly expenses' } : null,
              context.cashGaps.length === 0 ? { field: 'cashGaps', label: 'what you need help with' } : null
           ]
   ).filter((item): item is { field: string; label: string } => item !== null);
   const requiredCount = page === 1 ? 1 : 4;
   const answeredCount = requiredCount - missing.length;
   const progress = answeredCount / requiredCount;
   const hippoPose = progress >= 1 ? 'finish' : missing.length === 1 && answeredCount > 0 ? 'sprint' : 'jog';
   // Duolingo-style reward for each answer: a word of praise in the footer for a moment, a tiny
   // buzz (Android), and a glow on the progress bar. Only when the count goes UP.
   const [lastAnswered, setLastAnswered] = useState({ page, count: answeredCount });
   const [praise, setPraise] = useState<{ id: number; word: string; done: boolean } | null>(null);
   if (lastAnswered.page !== page || lastAnswered.count !== answeredCount) {
      const wentUp = lastAnswered.page === page && answeredCount > lastAnswered.count;
      setLastAnswered({ page, count: answeredCount });
      setPraise(
         wentUp ? { id: Date.now(), word: PRAISE_WORDS[answeredCount % PRAISE_WORDS.length], done: answeredCount === requiredCount } : null
      );
   }
   // Answer chimes (off until they tap the speaker): a ding per answer, a little fanfare when done.
   const soundOn = useSoundsEnabled();
   const toggleSound = () => {
      setSoundsEnabled(!soundOn);
      if (!soundOn) playDing(true);
   };
   useEffect(() => {
      if (!praise) return undefined;
      try {
         navigator.vibrate?.(12);
      } catch {
         // ignore
      }
      if (praise.done) playSuccess();
      else playDing();
      const timer = window.setTimeout(() => setPraise(null), 1800);
      return () => window.clearTimeout(timer);
   }, [praise]);
   // Continue stays tappable: a tap with something unanswered marks those questions in red and
   // scrolls to the first, instead of a disabled button that silently does nothing (Oct 2026 replay).
   const [showMissing, setShowMissing] = useState(false);
   const isMissing = (field: string) => showMissing && missing.some((item) => item.field === field);

   // A new page starts at its top, not wherever the last one was scrolled to.
   const isFirstPageRenderRef = useRef(true);
   useEffect(() => {
      if (isFirstPageRenderRef.current) {
         isFirstPageRenderRef.current = false;
         return;
      }
      setShowMissing(false);
      rootRef.current?.scrollIntoView({ block: 'start' });
   }, [page]);

   const primaryRef = useRef<HTMLButtonElement | null>(null);
   // Restart the shake on every tap (removing and re-adding the class replays the animation).
   const shake = (el: Element | null | undefined) => {
      if (!el) return;
      el.classList.remove('connect-shake');
      void (el as HTMLElement).offsetWidth;
      el.classList.add('connect-shake');
   };

   const handlePrimary = () => {
      if (isBusy) return;
      if (missing.length > 0) {
         setShowMissing(true);
         // "Not yet": the button shakes and the phone buzzes (Android — iPhone browsers can't vibrate),
         // then we scroll to the first unanswered question and shake it once it's in view.
         shake(primaryRef.current);
         try {
            navigator.vibrate?.([40, 40, 40]);
         } catch {
            // Vibration blocked — the shake is enough.
         }
         const firstMissing = rootRef.current?.querySelector(`[data-bio-field="${missing[0].field}"]`);
         firstMissing?.scrollIntoView({ behavior: 'smooth', block: 'center' });
         window.setTimeout(() => {
            // Some browsers skip smooth scrolling (power saving, reduced motion): if it's still hidden
            // (off screen or under the pinned footer), jump there.
            const box = firstMissing?.getBoundingClientRect();
            if (box && (box.top < 0 || box.bottom > window.innerHeight - 150)) firstMissing?.scrollIntoView({ block: 'center' });
            shake(firstMissing);
         }, 380);
         return;
      }
      if (page === 1) onNextPage();
      else onContinue();
   };

   const backButton = (
      <button
         className="inline-flex min-h-[52px] items-center justify-center gap-md-1 rounded-[16px] border-2 border-b-4 border-[#e5ddf0] bg-white text-md-b1 font-bold text-md-heading transition duration-100 hover:bg-[#faf8fd] active:translate-y-[2px] active:border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
         onClick={onBack}
         type="button"
      >
         <ChevronLeft className="size-5" strokeWidth={2} />
         Back
      </button>
   );

   // Pinned to the bottom of the screen (onboarding) or the sheet (loan form), so Continue is always
   // in view — on page 2 it used to sit below the fold on phones and borrowers never found it.
   const footer = (
      <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-auto flex flex-col gap-2 border-t border-[#f0ecf5] bg-white px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 after:absolute after:inset-x-0 after:top-full after:h-5 after:bg-inherit after:content-['']">
         {/* Where they are, always: "2 of 4 answered" + a bar, then a green "all done". */}
         <div aria-live="polite" className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-md-b3 font-bold leading-[18px]">
               {praise && !showMissing ? (
                  <span className="connect-praise text-[15px] text-[#1f7a3d]" key={praise.id}>
                     {praise.word}{' '}
                     {missing.length > 0 ? `${missing.length} to go.` : `All done ✓ Tap ${page === 1 ? 'Continue' : submitLabel}.`}
                  </span>
               ) : missing.length > 0 ? (
                  <span className={showMissing ? 'text-md-red-500' : 'text-md-primary-1200'}>
                     Still needed: {missing.map((item) => item.label).join(', ')}.
                  </span>
               ) : (
                  <span className="text-[#1f7a3d]">{`All done ✓ Tap ${page === 1 ? 'Continue' : submitLabel}.`}</span>
               )}
               <span className="flex shrink-0 items-center gap-1.5 text-[#8a7c9c]">
                  {answeredCount} of {requiredCount}
                  <button
                     aria-label={soundOn ? 'Turn sounds off' : 'Turn sounds on'}
                     aria-pressed={soundOn}
                     className="grid size-7 place-items-center rounded-full text-[#8a7c9c] transition hover:bg-[#f3ecff] hover:text-[#6b55f7]"
                     onClick={toggleSound}
                     type="button"
                  >
                     {soundOn ? <Volume2 className="size-4" strokeWidth={2.4} /> : <VolumeX className="size-4" strokeWidth={2.4} />}
                  </button>
               </span>
            </div>
            {/* The race: the hippo runs along the bar toward the finish flag as answers come in —
                jogging, sprinting on the last one, jumping when it reaches the flag. */}
            {/* Not on a short phone: with it the questions had 120 of 568 pixels. The words above say the same. */}
            <div className="relative h-[46px] [@media(max-height:640px)]:hidden">
               <div className="absolute inset-x-0 bottom-0 h-2.5 overflow-hidden rounded-full bg-[#ede8f3]">
                  <div
                     className={`h-full rounded-full bg-[#22a35a] transition-[width] duration-500 ease-out ${praise ? 'connect-bar-glow' : ''}`}
                     key={praise?.id ?? 'bar'}
                     style={{ width: `${progress * 100}%` }}
                  />
               </div>
               <img
                  alt=""
                  aria-hidden="true"
                  className="absolute bottom-[6px] right-0 h-8 w-auto select-none"
                  draggable={false}
                  src="/hippos/progress/finish-flag.png"
               />
               <div className="absolute bottom-[6px] left-0 right-[24px] top-0">
                  <img
                     alt=""
                     aria-hidden="true"
                     className={`absolute bottom-0 h-10 w-auto select-none transition-[left,transform] duration-500 ease-out ${
                        progress >= 1 ? (praise ? 'connect-hippo-jump' : '') : praise ? 'connect-hippo-run' : ''
                     }`}
                     draggable={false}
                     src={`/hippos/progress/hippo-${hippoPose}.png`}
                     style={{ left: `${progress * 100}%`, transform: `translateX(-${progress * 100}%)` }}
                  />
               </div>
            </div>
         </div>
         <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-3">
            {backButton}
            <button
               ref={primaryRef}
               aria-disabled={missing.length > 0}
               className={`inline-flex min-h-[52px] items-center justify-center gap-md-1 rounded-[16px] px-md-4 py-md-3 text-md-b1 font-bold transition duration-100 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2 ${
                  missing.length > 0
                     ? 'bg-[#e8e3ef] text-[#a99fb6] shadow-[0_4px_0_#d6cfe0]'
                     : 'bg-[#6b55f7] text-white shadow-[0_4px_0_#4a35c9] hover:brightness-110 active:translate-y-[4px] active:shadow-none'
               }`}
               disabled={isBusy}
               onClick={handlePrimary}
               type="button"
            >
               {page === 1 ? (
                  isBusy ? (
                     'Checking…'
                  ) : (
                     <>
                        Continue
                        <ChevronRight className="size-5" strokeWidth={2} />
                     </>
                  )
               ) : isSavingProfile ? (
                  'Saving profile...'
               ) : isSubmitting ? (
                  'Submitting...'
               ) : (
                  submitLabel
               )}
            </button>
         </div>
      </div>
   );

   if (page === 1) {
      return (
         <div key="bio-1" ref={rootRef} className={`connect-ui flex min-h-0 flex-col gap-5 ${stepAnimationClass(pageDirection)}`}>
            <section className="rounded-[20px] border border-[#e7d8ff] bg-[#f8f4fc] p-4">
               <div className="mb-3">
                  <p className="text-[12px] font-[590] leading-[18px] text-[#5d16c9]">Public borrower profile</p>
                  <p className="mt-0.5 text-[13px] font-normal leading-5 text-[#695b7b]">
                     This is the identity moo-lenders see beside your request.
                  </p>
               </div>
               <button
                  className="flex w-full items-center gap-3 border-b border-[#e7d8ff] pb-4 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                  onClick={onProfileImageClick}
                  type="button"
               >
                  <UserAvatar
                     alt="Profile image"
                     backgroundColor={currentAvatarBackground ?? undefined}
                     clickable={false}
                     size={48}
                     src={currentAvatarUrl || PLACEHOLDER_AVATAR}
                  />
                  <div className="min-w-0 flex-1">
                     <p className="text-[15px] font-[590] leading-5 text-[#26143f]">Profile image</p>
                     <p className="mt-0.5 text-[12px] font-normal leading-[18px] text-[#695b7b]">Tap to choose a photo or avatar.</p>
                  </div>
                  <TrustBadge label="+15" earned={Boolean(currentAvatarUrl)} />
               </button>

               <label className="mt-4 flex flex-col gap-2">
                  <span className="flex items-center justify-between gap-md-2">
                     <span className="text-[15px] font-[590] leading-5 text-[#26143f]">Name shown to moo-lenders</span>
                     <TrustBadge label="+10" earned={Boolean(profileName.trim())} />
                  </span>
                  <input
                     className="min-h-[48px] rounded-[14px] border border-[#d8d0e2] bg-white px-3 py-2 text-md-b1 font-normal text-[#26143f] placeholder:text-[#8a7c9c] focus:border-md-primary-900 focus:outline-none focus:ring-2 focus:ring-md-primary-100"
                     maxLength={30}
                     onChange={(event) => onProfileNameChange(event.target.value)}
                     placeholder="e.g. Maya, Jay, or a friendly nickname"
                     type="text"
                     value={profileName}
                  />
                  <span className="flex items-start justify-between gap-md-2 text-[12px] font-normal leading-[18px] text-[#695b7b]">
                     <span>Use a first name or friendly nickname.</span>
                     <span className="shrink-0">{profileName.length}/30</span>
                  </span>
                  {profileSaveError ? (
                     <span className="text-md-b3 font-medium leading-[18px] text-md-red-500">{profileSaveError}</span>
                  ) : null}
               </label>
            </section>

            <BorrowerContextRadioSection
               answered={Boolean(context.incomeSetup)}
               fieldId="incomeSetup"
               label="How would you describe your work?"
               missing={isMissing('incomeSetup')}
               onSelect={onIncomeSelect}
               options={incomeSetupOptions}
               selectedValue={context.incomeSetup}
            />

            {context.incomeSetup === 'contract' ? (
               <div className="flex flex-col gap-1.5">
                  <p className="text-md-b2 font-[590] text-md-heading" id="bio-situation-label">
                     Describe your situation
                  </p>
                  <p className="text-md-b3 text-md-neutral-700">Tell moo-lenders how you earn, in your own words.</p>
                  <textarea
                     aria-labelledby="bio-situation-label"
                     autoFocus
                     className="w-full resize-none rounded-md-input border border-md-neutral-600 bg-md-neutral-100 px-md-3 py-md-2 text-md-b1 text-md-heading placeholder:text-md-neutral-600 shadow-md-card focus:border-md-primary-900 focus:outline-none focus:ring-2 focus:ring-md-primary-100"
                     maxLength={200}
                     rows={3}
                     onChange={(e) => onIncomeDescriptionChange(e.target.value)}
                     placeholder="e.g. I run a small online shop and income changes month to month"
                     value={context.incomeDescription ?? ''}
                  />
                  {noteUnder('situation')}
               </div>
            ) : null}

            <div className="flex flex-col gap-2">
               <div>
                  <p className="text-[15px] font-[590] leading-5 text-md-heading">What do you do for work?</p>
                  <p className="mt-0.5 text-[12px] leading-[18px] text-md-neutral-1200">
                     Be specific, for example teacher or market vendor.
                  </p>
               </div>
               <input
                  aria-label="What do you do for work?"
                  className="min-h-[48px] w-full rounded-[14px] border border-[#d8d0e2] bg-white px-3 py-2 text-md-b1 text-md-heading placeholder:text-md-neutral-600 focus:border-md-primary-900 focus:outline-none focus:ring-2 focus:ring-md-primary-100"
                  maxLength={60}
                  onChange={(e) => onProfessionChange(e.target.value)}
                  placeholder="e.g. teacher"
                  type="text"
                  value={context.profession ?? ''}
               />
               {noteUnder('work')}
            </div>

            {footer}
         </div>
      );
   }

   return (
      <div key="bio-2" ref={rootRef} className={`connect-ui flex min-h-0 flex-col gap-5 ${stepAnimationClass(pageDirection)}`}>
         {/* The exact day (George, 2026-12-13), not a range: the loan is due the day after it. */}
         <fieldset className="flex scroll-mt-24 flex-col gap-3 border-t border-[#e7e0ec] pt-4" data-bio-field="paydayWindow">
            <legend className="sr-only">Your payday</legend>
            <PaydayPicker
               error={isMissing('paydayWindow') ? 'Tap your payday.' : undefined}
               known={paydayAnswer.exact && !paydayAnswer.noFixed}
               noFixedDay={paydayAnswer.noFixed}
               onNoFixedDay={() => onPaydaySelect('varies')}
               onPick={(days) => onPaydaySelect(paydayWindowFromDays(days))}
               paydays={paydayAnswer.paydays}
            />
         </fieldset>

         <BorrowerContextChipSection
            answered={Boolean(monthlyIncome)}
            fieldId="monthlyIncome"
            label="What is your approximate monthly income?"
            helper="Helps moo-lenders gauge repayment capacity."
            missing={isMissing('monthlyIncome')}
            onSelect={onMonthlyIncomeSelect}
            options={monthlyIncomeOptions}
            selectedValues={[monthlyIncome]}
         />

         <BorrowerContextChipSection
            answered={Boolean(monthlyExpenses)}
            fieldId="monthlyExpenses"
            label="What do your recurring expenses cost per month?"
            helper="Helps moo-lenders understand your financial commitments."
            missing={isMissing('monthlyExpenses')}
            onSelect={onMonthlyExpensesSelect}
            options={monthlyExpensesOptions}
            selectedValues={[monthlyExpenses]}
         />

         <div className="flex flex-col gap-3 border-t border-[#e7e0ec] pt-4">
            <div className="flex items-center justify-between">
               <div>
                  <p className="text-[15px] font-[590] leading-5 text-md-heading">Any other income sources?</p>
                  <p className="mt-0.5 text-[12px] leading-[18px] text-md-neutral-1200">
                     For example tutoring, delivery, or market trading.
                  </p>
               </div>
               <div className="flex gap-md-2">
                  {(['No', 'Yes'] as const).map((opt) => (
                     <button
                        key={opt}
                        type="button"
                        onClick={() => {
                           const next = opt === 'Yes';
                           setHasOtherIncome(next);
                           if (!next) onOtherIncomeChange('');
                        }}
                        className={`min-h-9 rounded-md-pill border px-4 py-1.5 text-[13px] font-[590] transition ${
                           (opt === 'Yes') === hasOtherIncome
                              ? 'border-md-primary-900 bg-md-primary-100 text-md-primary-1200'
                              : 'border-[#d8d0e2] bg-white text-md-neutral-1400'
                        }`}
                     >
                        {opt}
                     </button>
                  ))}
               </div>
            </div>
            {hasOtherIncome && (
               <input
                  aria-label="Any other income sources?"
                  autoFocus
                  className="min-h-[48px] w-full rounded-[14px] border border-[#d8d0e2] bg-white px-3 py-2 text-md-b1 text-md-heading placeholder:text-md-neutral-600 focus:border-md-primary-900 focus:outline-none focus:ring-2 focus:ring-md-primary-100"
                  maxLength={60}
                  onChange={(e) => onOtherIncomeChange(e.target.value)}
                  placeholder="e.g. tutoring on weekends"
                  type="text"
                  value={context.otherIncome ?? ''}
               />
            )}
         </div>

         <BorrowerContextChipSection
            caption="Pick all that apply."
            answered={context.cashGaps.length > 0}
            fieldId="cashGaps"
            label="What do you usually need short-term help with?"
            missing={isMissing('cashGaps')}
            multi
            onSelect={onCashGapToggle}
            options={cashGapOptions}
            selectedValues={context.cashGaps}
         />

         {footer}
      </div>
   );
}

// Compact reward pill: a coin dot + the points, right-aligned in its own column so it can
// never wrap into the label it sits beside (the old inline "+15 Trust Points" pill broke
// awkwardly on narrow phones). `shrink-0` keeps it intact when space is tight.
function TrustBadge({ label, earned = false }: { label: string; earned?: boolean }) {
   // Two states so the pill is live feedback: "available" (soft) until the field is filled,
   // then "earned" (solid green + check) so the reward visibly lights up when you complete it.
   if (earned) {
      return (
         <span className="inline-flex shrink-0 items-center gap-[4px] rounded-md-pill bg-md-green-700 px-[8px] py-[3px] text-md-b4 font-[700] text-md-neutral-100 shadow-[0_2px_8px_rgba(26,164,91,0.35)]">
            <Check className="size-[11px]" strokeWidth={3} aria-hidden="true" />
            {label}
         </span>
      );
   }
   return (
      <span className="inline-flex shrink-0 items-center gap-[4px] rounded-md-pill bg-md-green-100 px-[8px] py-[3px] text-md-b4 font-[700] text-md-green-900">
         <span aria-hidden="true" className="size-[10px] rounded-full bg-md-green-700" />
         {label}
      </span>
   );
}

// Inline, red field-level error shown directly under a terms input. role="alert" so screen
// readers announce it the moment it appears (the whole point is feedback the user can't miss).
function AnsweredCheck() {
   return (
      <span
         aria-label="Answered"
         className="connect-celebrate-pop grid size-6 shrink-0 place-items-center rounded-full bg-[#22a35a] text-white shadow-[0_2px_0_#1a7f45]"
         role="img"
      >
         <Check aria-hidden="true" className="size-4" strokeWidth={3} />
      </span>
   );
}

export function BorrowerContextRadioSection({
   answered = false,
   fieldId,
   label,
   missing = false,
   onSelect,
   options,
   selectedValue
}: {
   // The bio shows a green check beside the question once it's answered.
   answered?: boolean;
   // data-bio-field, so the bio's Continue can scroll to it when it's unanswered.
   fieldId?: string;
   label: string;
   missing?: boolean;
   onSelect: (value: string) => void;
   options: BorrowerContextOption[];
   selectedValue: string;
}) {
   return (
      <fieldset className="flex scroll-mt-24 flex-col gap-3" data-bio-field={fieldId}>
         <legend className="flex w-full items-center justify-between gap-2">
            <span className={`text-[15px] font-[590] leading-5 ${missing ? 'text-md-red-500' : 'text-md-heading'}`}>{label}</span>
            {answered ? <AnsweredCheck /> : null}
         </legend>
         {missing ? <span className="-mt-1 text-[12px] font-[590] leading-[18px] text-md-red-500">Choose one to continue.</span> : null}
         <div className="grid grid-cols-1 gap-2">
            {options.map((option) => (
               <BorrowerContextRadioCard
                  key={option.value}
                  isSelected={selectedValue === option.value}
                  onClick={() => onSelect(option.value)}
                  option={option}
               />
            ))}
         </div>
      </fieldset>
   );
}

function BorrowerContextRadioCard({
   isSelected,
   onClick,
   option
}: {
   isSelected: boolean;
   onClick: () => void;
   option: BorrowerContextOption;
}) {
   return (
      <button
         aria-pressed={isSelected}
         className={`grid min-h-[64px] w-full grid-cols-[minmax(0,1fr)_22px] items-center gap-3 rounded-[16px] border-2 border-b-4 px-4 py-3 text-left transition duration-100 active:translate-y-[2px] active:border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-1 ${
            isSelected
               ? 'connect-pick border-md-primary-900 border-b-[#4a35c9] bg-[#f3e8ff] text-md-primary-1200'
               : 'border-[#e5ddf0] bg-white text-md-neutral-1200 hover:bg-[#faf8fd]'
         }`}
         onClick={onClick}
         type="button"
      >
         <span className="min-w-0">
            <span className={`block text-[14px] font-[590] leading-5 ${isSelected ? 'text-md-primary-1200' : 'text-md-heading'}`}>
               {option.label}
            </span>
            {option.description ? (
               <span className="mt-0.5 block text-[12px] font-normal leading-[18px] text-md-neutral-1200">{option.description}</span>
            ) : null}
         </span>
         <span
            className={`flex size-5 shrink-0 items-center justify-center rounded-md-pill border ${
               isSelected ? 'border-md-primary-1200 bg-md-primary-1200 text-md-neutral-100' : 'border-md-neutral-700 bg-md-neutral-100'
            }`}
         >
            {isSelected ? <Check className="size-3.5" strokeWidth={2.6} /> : null}
         </span>
      </button>
   );
}

export function BorrowerContextChipSection({
   answered = false,
   caption,
   fieldId,
   helper,
   label,
   missing = false,
   multi = false,
   onSelect,
   options,
   selectedValues
}: {
   // The bio shows a green check beside the question once it's answered.
   answered?: boolean;
   caption?: string;
   // data-bio-field, so the bio's Continue can scroll to it when it's unanswered.
   fieldId?: string;
   helper?: string;
   label: string;
   missing?: boolean;
   multi?: boolean;
   onSelect: (value: string) => void;
   options: BorrowerContextOption[];
   selectedValues: string[];
}) {
   return (
      <fieldset className="flex scroll-mt-24 flex-col gap-3 border-t border-[#e7e0ec] pt-4" data-bio-field={fieldId}>
         <legend className="sr-only">{label}</legend>
         <div className="flex flex-col gap-0.5">
            <span className="flex items-center justify-between gap-2">
               <span className={`text-[15px] font-[590] leading-5 ${missing ? 'text-md-red-500' : 'text-md-heading'}`}>{label}</span>
               {answered ? <AnsweredCheck /> : null}
            </span>
            {missing ? (
               <span className="text-[12px] font-[590] leading-[18px] text-md-red-500">
                  {multi ? 'Pick at least one to continue.' : 'Choose one to continue.'}
               </span>
            ) : null}
            {caption ? <span className="text-[12px] font-normal leading-[18px] text-md-neutral-1200">{caption}</span> : null}
            {helper ? <span className="text-[12px] font-normal leading-[18px] text-md-neutral-1200">{helper}</span> : null}
         </div>
         <div className="flex flex-wrap gap-2">
            {options.map((option) => (
               <BorrowerContextChoiceChip
                  key={option.value}
                  isSelected={selectedValues.includes(option.value)}
                  label={option.pillLabel ?? option.label}
                  multi={multi}
                  onClick={() => onSelect(option.value)}
               />
            ))}
         </div>
      </fieldset>
   );
}

function BorrowerContextChoiceChip({
   isSelected,
   label,
   multi,
   onClick
}: {
   isSelected: boolean;
   label: string;
   multi: boolean;
   onClick: () => void;
}) {
   return (
      <button
         aria-pressed={isSelected}
         className={`inline-flex min-h-[42px] items-center justify-center gap-[6px] rounded-[14px] border-2 border-b-4 px-3 py-2 text-[14px] font-bold leading-[18px] transition duration-100 active:translate-y-[2px] active:border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-1 ${
            isSelected
               ? 'connect-pick border-md-primary-900 border-b-[#4a35c9] bg-[#f3e8ff] text-md-primary-1200'
               : 'border-[#e5ddf0] bg-white text-md-neutral-1400 hover:bg-[#faf8fd]'
         }`}
         onClick={onClick}
         type="button"
      >
         {label}
         {multi && isSelected ? <Check className="size-3.5" strokeWidth={2.6} /> : null}
      </button>
   );
}
