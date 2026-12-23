import { useEffect, useRef, useState } from 'react';

import { useDispatch } from 'react-redux';

import { TOAST_TYPES } from '@/components/ToastSystem/config/toastConfig';
import { useToast } from '@/components/ToastSystem/hooks/useToast';
import { usePaydayDue } from '@/hooks/usePaydayDue';
import type { BorrowerContextState } from '@/lib/borrowerContextFit';
import { emptyBorrowerContext, INCOME_SETUP_TO_TYPE, mapBorrowerContextForSave, PAYDAY_WINDOW_TO_CONFIG } from '@/lib/borrowerContextSave';
import { paydayWindowFromDays, readPaydayWindow } from '@/lib/paydayDates';
import { updateBorrowerContext } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import type { User } from '@/types/authTypes';
import {
   BorrowerContextChipSection,
   BorrowerContextRadioSection,
   cashGapOptions,
   incomeSetupOptions,
   inputShellClass,
   monthlyExpensesOptions,
   monthlyIncomeOptions
} from '@/views/dashboard/components/BorrowerContextStep';
import PaydayPicker from '@/views/dashboard/components/PaydayPicker';

// ─── Reverse mappings: saved DB values → UI option codes ───

const TYPE_TO_INCOME_SETUP: Record<string, string> = Object.fromEntries(
   Object.entries(INCOME_SETUP_TO_TYPE).map(([uiValue, dbValue]) => [dbValue, uiValue])
);

function resolvePaydayWindow(paydayType?: string | null, paydayStart?: number | null, paydayEnd?: number | null): string {
   if (!paydayType) return '';
   if (paydayType === 'irregular') return 'varies';

   const start = paydayStart ?? null;
   const end = paydayEnd ?? null;
   const match = Object.entries(PAYDAY_WINDOW_TO_CONFIG).find(
      ([, config]) => config.type === paydayType && config.start === start && config.end === end
   );
   return match?.[0] ?? '';
}

function buildContextFromUser(user: User | null | undefined): BorrowerContextState {
   if (!user) return emptyBorrowerContext;

   return {
      incomeSetup: (user.incomeType && TYPE_TO_INCOME_SETUP[user.incomeType]) || '',
      // Their exact day(s) when they gave them; else the old range (not exact, so the picker asks).
      paydayWindow: user.paydayDays
         ? paydayWindowFromDays(user.paydayDays)
         : resolvePaydayWindow(user.paydayType, user.paydayStart, user.paydayEnd),
      cashGaps: user.gapReasons ?? [],
      monthlyIncome: user.monthlyIncome ?? '',
      monthlyExpenses: user.monthlyExpenses ?? '',
      otherIncome: user.otherIncome ?? '',
      profession: user.profession ?? '',
      // Not editable here, but must round-trip: the save writes income_description and would null it.
      incomeDescription: user.incomeDescription ?? ''
   };
}

// ─── Edit Bio Info Modal ───

interface EditBioInfoModalProps {
   isOpen: boolean;
   onClose: () => void;
   user: User | null | undefined;
}

export default function EditBioInfoModal({ isOpen, onClose, user }: EditBioInfoModalProps) {
   const dispatch = useDispatch<AppDispatch>();
   const { showToast } = useToast();

   const [context, setContext] = useState<BorrowerContextState>(() => buildContextFromUser(user));
   const [hasOtherIncome, setHasOtherIncome] = useState<boolean>(Boolean(user?.otherIncome));
   const [isSaving, setIsSaving] = useState(false);
   const [error, setError] = useState('');
   const [showMissing, setShowMissing] = useState(false);
   const cardRef = useRef<HTMLDivElement>(null);

   // Re-sync local state with the latest saved values whenever the modal is (re)opened.
   useEffect(() => {
      if (isOpen) {
         const next = buildContextFromUser(user);
         setContext(next);
         setHasOtherIncome(Boolean(next.otherIncome));
         setError('');
         setShowMissing(false);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [isOpen]);

   // A payday given at pre-screening (not yet on the profile) fills the picker too: asked once, never twice.
   const paydayInfo = usePaydayDue(isOpen);
   useEffect(() => {
      if (!paydayInfo?.exact) return;
      setContext((current) =>
         readPaydayWindow(current.paydayWindow).exact ? current : { ...current, paydayWindow: paydayWindowFromDays(paydayInfo.paydays) }
      );
   }, [paydayInfo]);

   const handleClose = () => {
      if (isSaving) return;
      setError('');
      onClose();
   };

   const paydayAnswer = readPaydayWindow(context.paydayWindow);
   // The unanswered required questions, in screen order (data-bio-field marks each section).
   const missing = [
      ...(context.incomeSetup ? [] : ['incomeSetup']),
      ...(paydayAnswer.exact ? [] : ['paydayWindow']),
      ...(context.cashGaps.length > 0 ? [] : ['cashGaps'])
   ];
   const isMissing = (field: string) => showMissing && missing.includes(field);

   const handleSave = async () => {
      if (isSaving) return;
      if (missing.length > 0) {
         // Nothing is saved: say what is still open and go to the first one.
         setShowMissing(true);
         cardRef.current?.querySelector(`[data-bio-field="${missing[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
         return;
      }

      setError('');
      setIsSaving(true);

      const payload = mapBorrowerContextForSave({
         ...context,
         otherIncome: hasOtherIncome ? context.otherIncome : ''
      });

      const result = await dispatch(updateBorrowerContext(payload));
      setIsSaving(false);

      if (updateBorrowerContext.fulfilled.match(result)) {
         showToast(TOAST_TYPES.SUCCESS, 'Bio info saved', 'Your income and budget details have been updated.');
         onClose();
      } else {
         setError(result.error?.message || 'Failed to save bio info. Please try again.');
      }
   };

   if (!isOpen) return null;

   return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#12071f]/50 px-5" onClick={handleClose}>
         <div
            ref={cardRef}
            className="flex w-full max-w-modal max-h-[85vh] flex-col gap-md-3 overflow-y-auto rounded-md-lg bg-white p-md-4"
            onClick={(e) => e.stopPropagation()}
         >
            <div className="flex flex-col gap-2 text-center">
               <h2 className="text-md-h4 font-semibold text-md-heading">Change Bio Info</h2>
               <p className="text-md-b1 text-md-neutral-1200">
                  Update the details moo-lenders see about your work, income, and what you typically need help with.
               </p>
            </div>

            <div className="flex flex-col gap-1.5">
               <p className="text-md-b2 font-semibold text-md-heading">What do you do for work?</p>
               <p className="text-md-b3 text-md-neutral-700">e.g. teacher, nurse, market vendor, driver</p>
               <input
                  aria-label="What do you do for work?"
                  className={`w-full px-md-3 py-md-2 text-md-b1 text-md-heading placeholder:text-md-neutral-600 focus:outline-none ${inputShellClass}`}
                  maxLength={60}
                  onChange={(e) => setContext((current) => ({ ...current, profession: e.target.value }))}
                  placeholder="e.g. teacher"
                  type="text"
                  value={context.profession ?? ''}
               />
            </div>

            <BorrowerContextRadioSection
               fieldId="incomeSetup"
               label="How would you describe your work?"
               missing={isMissing('incomeSetup')}
               onSelect={(value) => setContext((current) => ({ ...current, incomeSetup: value }))}
               options={incomeSetupOptions}
               selectedValue={context.incomeSetup}
            />

            {/* The exact day (2026-12-13), not a range: loans are due the day after it. An old range asks again. */}
            <div className="scroll-mt-24" data-bio-field="paydayWindow">
               <PaydayPicker
                  error={isMissing('paydayWindow') ? 'Tap your payday.' : undefined}
                  known={paydayAnswer.exact && !paydayAnswer.noFixed}
                  noFixedDay={paydayAnswer.noFixed}
                  onNoFixedDay={() => setContext((current) => ({ ...current, paydayWindow: 'varies' }))}
                  onPick={(days) => setContext((current) => ({ ...current, paydayWindow: paydayWindowFromDays(days) }))}
                  paydays={paydayAnswer.paydays}
               />
            </div>

            <BorrowerContextChipSection
               label="What is your approximate monthly income?"
               helper="Helps moo-lenders gauge repayment capacity."
               onSelect={(value) => setContext((current) => ({ ...current, monthlyIncome: value }))}
               options={monthlyIncomeOptions}
               selectedValues={[context.monthlyIncome ?? '']}
            />

            <BorrowerContextChipSection
               label="What do your recurring expenses cost per month?"
               helper="Helps moo-lenders understand your financial commitments."
               onSelect={(value) => setContext((current) => ({ ...current, monthlyExpenses: value }))}
               options={monthlyExpensesOptions}
               selectedValues={[context.monthlyExpenses ?? '']}
            />

            <div className="flex flex-col gap-md-2">
               <div className="flex items-center justify-between">
                  <div>
                     <p className="text-md-b2 font-semibold text-md-heading">Any other income sources?</p>
                     <p className="text-md-b3 text-md-neutral-700">e.g. tutoring, delivery, market trading</p>
                  </div>
                  <div className="flex gap-md-2">
                     {(['No', 'Yes'] as const).map((opt) => (
                        <button
                           key={opt}
                           type="button"
                           onClick={() => {
                              const next = opt === 'Yes';
                              setHasOtherIncome(next);
                              if (!next) setContext((current) => ({ ...current, otherIncome: '' }));
                           }}
                           className={`rounded-md-pill px-4 py-1.5 text-md-b2 font-semibold transition ${
                              (opt === 'Yes') === hasOtherIncome
                                 ? 'bg-md-primary-1200 text-md-neutral-100'
                                 : 'border border-md-neutral-400 text-md-neutral-800'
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
                     className={`w-full px-md-3 py-md-2 text-md-b1 text-md-heading placeholder:text-md-neutral-600 focus:outline-none ${inputShellClass}`}
                     maxLength={60}
                     onChange={(e) => setContext((current) => ({ ...current, otherIncome: e.target.value }))}
                     placeholder="e.g. tutoring on weekends"
                     type="text"
                     value={context.otherIncome ?? ''}
                  />
               )}
            </div>

            <BorrowerContextChipSection
               caption="Pick all that apply."
               fieldId="cashGaps"
               label="What do you usually need short-term help with?"
               missing={isMissing('cashGaps')}
               multi
               onSelect={(value) =>
                  setContext((current) => ({
                     ...current,
                     cashGaps: current.cashGaps.includes(value)
                        ? current.cashGaps.filter((entry) => entry !== value)
                        : [...current.cashGaps, value]
                  }))
               }
               options={cashGapOptions}
               selectedValues={context.cashGaps}
            />

            {error ? <p role="alert" className="text-md-b3 text-md-red-400 text-center w-full">{error}</p> : null}

            <button
               type="button"
               aria-disabled={missing.length > 0}
               disabled={isSaving}
               onClick={handleSave}
               className={`w-full py-md-3 px-md-4 bg-md-primary-1200 rounded-md-lg text-md-b1 font-semibold text-md-neutral-100 flex items-center justify-center gap-2 disabled:opacity-50 ${missing.length > 0 ? 'opacity-50' : ''}`}
            >
               {isSaving ? 'Saving...' : 'Save bio info'}
            </button>
            <button
               type="button"
               onClick={handleClose}
               disabled={isSaving}
               className="w-full py-md-3 px-md-4 border border-md-primary-1200 rounded-md-lg text-md-b1 font-semibold text-md-primary-1200 disabled:opacity-50"
            >
               Cancel
            </button>
         </div>
      </div>
   );
}
