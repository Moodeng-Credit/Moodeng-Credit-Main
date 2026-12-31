import { type RefObject, useEffect, useMemo, useState } from 'react';

import { X } from 'lucide-react';

import OldLoanLine from '@/components/OldLoanLine';

import { fetchLoanDeal } from '@/lib/loanDeal';
import { fixedRepayment, PICK_MAX_DAYS, PICK_MIN_DAYS } from '@/lib/loanPricing';
import { checkLoanReason, type ReasonCheckLocale } from '@/lib/loanReasonCheck';
import { fetchOldLoanPlan, withOldLoanExtra } from '@/lib/oldLoanPlan';
import { checkReasonQuality } from '@/lib/reasonQuality';
import { usePaydayDue } from '@/hooks/usePaydayDue';
import {
   buildPaydaySplit,
   freeDueDay,
   lastPickDay,
   noDueReason,
   paydayDueDay,
   paydayDueSuggestion,
   splitFitsPaydays
} from '@/lib/paydayDates';
import { canSplitRepayment, formatMilestoneDay } from '@/lib/repaymentSchedule';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Loan } from '@/types/loanTypes';
import NoDueDayNote from '@/views/dashboard/components/NoDueDayNote';
import PaydayDateAdvice from '@/views/dashboard/components/PaydayDateAdvice';

// Edit sheet for a borrower's own pending request (George, 2026-12-03: "so people don't have to delete and create
// a new one"). Saves through public.edit_loan_request (20261203090000_edit_loan_request.sql), which re-checks
// everything: Philippines only, amount never above what they first asked, date 7..31 days out, always 10%.
// Deleting and re-posting counted toward the repost cooldown; an edit doesn't.

const REASON_MIN_LENGTH = 40;
const DAY_MS = 86400000;

const localDay = (date: Date) =>
   `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const dayLabel = (day: string) =>
   new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

/** The server's words without PostgREST's wrapping ("loans: ..." prefixes stay readable either way). */
const serverMessage = (message: string) => message.replace(/^loans:\s*/i, '').trim() || 'Something went wrong. Try again.';

export default function EditLoanRequestModal({
   loan,
   clickOutsideRef,
   locale = 'en',
   onClose,
   onSaved
}: {
   loan: Loan | null;
   clickOutsideRef: RefObject<HTMLDivElement>;
   locale?: ReasonCheckLocale;
   onClose: () => void;
   onSaved: () => void | Promise<void>;
}) {
   const today = useMemo(() => new Date(), []);
   const todayDay = localDay(today);
   const minDay = localDay(addDays(today, PICK_MIN_DAYS));
   // Payday + 2 (20261213190000_payday_plus_one): the first of 2 parts lands on a payday + 2 near halfway.
   const paydayInfo = usePaydayDue(Boolean(loan));
   const paydays = paydayInfo?.paydays ?? [];
   // Big holidays and their birthday: never a repayment day (George, 2026-12-31).
   const noDays = paydayInfo?.noDays ?? [];
   // 31 days from today; a little later only when no payday fits before that (lastPickDay).
   const maxDay = lastPickDay(paydays, todayDay, noDays);
   // An old loan plan adds $1 to what they pay back, or an extra they agreed to (src/lib/loanDeal.ts); 0 for everyone else.
   const [oldLoanExtra, setOldLoanExtra] = useState(0);
   const [extraAgreed, setExtraAgreed] = useState(false);

   const [amount, setAmount] = useState('');
   // null = they have not picked a day here yet.
   const [pickedDay, setPickedDay] = useState<string | null>(null);
   const [reason, setReason] = useState('');
   const [split, setSplit] = useState(false);
   const [error, setError] = useState('');
   const [reasonHint, setReasonHint] = useState('');
   const [saving, setSaving] = useState(false);

   useEffect(() => {
      if (!loan) return;
      setAmount(String(Number(loan.loanAmount)));
      setPickedDay(null);
      setReason(loan.reason ?? '');
      setSplit(Boolean(loan.repaymentSchedule?.length));
      setError('');
      setReasonHint('');
      setSaving(false);
   }, [loan]);

   const loanId = loan?.id;
   useEffect(() => {
      let live = true;
      setOldLoanExtra(0);
      if (loanId) {
         Promise.all([fetchOldLoanPlan(loanId), fetchLoanDeal(loanId)]).then(
            ([plan, deal]) => {
               if (!live) return;
               // Not signed: the server adds nothing to this request.
               setOldLoanExtra(plan?.extra || (deal && !deal.contract ? deal.extra : 0));
               setExtraAgreed(!plan?.extra);
            },
            () => undefined
         );
      }
      return () => {
         live = false;
      };
   }, [loanId]);

   if (!loan) return null;

   // A date that's now out of the 7..31 window (an older request) starts on the day after their payday, or on the
   // nearest allowed day when we don't know it. One on a holiday or their birthday starts on the nearest free day.
   const currentDay = loan.dueDate ? loan.dueDate.slice(0, 10) : '';
   const currentFits = currentDay >= minDay && currentDay <= maxDay;
   const dueDay =
      pickedDay ??
      (currentFits
         ? freeDueDay(currentDay, maxDay, noDays)
         : (paydayDueDay(paydays, todayDay, noDays) ?? freeDueDay(currentDay > maxDay ? maxDay : minDay, maxDay, noDays)));
   const originalAmount = Number(loan.loanAmount);
   const amountNum = Number(amount);
   const amountOk =
      Number.isFinite(amountNum) && amountNum > 0 && amountNum <= originalAmount && Math.round(amountNum * 100) === amountNum * 100;
   const inWindow = Boolean(dueDay) && dueDay >= minDay && dueDay <= maxDay;
   const noDue = inWindow ? noDueReason(dueDay, noDays) : null;
   const dayOk = inWindow && !noDue;
   const splitAvailable = amountOk && dayOk && canSplitRepayment(amountNum, todayDay, dueDay) && splitFitsPaydays(paydays, todayDay, dueDay, noDays);
   const splitOn = split && splitAvailable;
   const total = amountOk ? withOldLoanExtra(fixedRepayment(amountNum, { split: splitOn }), oldLoanExtra, splitOn) : null;
   const parts = splitOn && total ? buildPaydaySplit(total, todayDay, dueDay, paydays, noDays) : null;
   const days = dayOk ? Math.round((Date.parse(`${dueDay}T00:00:00Z`) - Date.parse(`${todayDay}T00:00:00Z`)) / DAY_MS) : null;
   // A day that is not a payday + 2 gets the request form's advice; they can still save any day (George, 2026-12-27).
   const paydaySuggestion = dayOk && paydayInfo?.exact ? paydayDueSuggestion(paydays, todayDay, dueDay, noDays) : null;
   const trimmedReason = reason.trim();
   const reasonChanged = trimmedReason !== (loan.reason ?? '').trim();

   const save = async () => {
      if (saving) return;
      setError('');
      setReasonHint('');
      if (!amountOk) {
         setError(
            amountNum > originalAmount
               ? `You can only lower the amount here (up to $${originalAmount}). To borrow more, delete this request and ask again.`
               : 'Enter how much you want to borrow.'
         );
         return;
      }
      if (noDue) {
         setError(noDue === 'birthday' ? 'That day is your birthday. Pick another day.' : 'That day is a holiday. Pick another day.');
         return;
      }
      if (!dayOk) {
         setError(`Pick a date ${PICK_MIN_DAYS} to ${PICK_MAX_DAYS} days from today.`);
         return;
      }
      if (trimmedReason.length < REASON_MIN_LENGTH) {
         setReasonHint(`Tell moo-lenders a bit more (at least ${REASON_MIN_LENGTH} characters).`);
         return;
      }
      setSaving(true);
      try {
         if (reasonChanged) {
            const quality = checkReasonQuality(trimmedReason);
            if (quality.code === 'not-english') {
               setReasonHint(quality.hint);
               return;
            }
            // Same AI check as the request form. It fails open, so a slow check never blocks the save.
            const verdict = await checkLoanReason(trimmedReason, locale);
            if (!verdict.ok) {
               setReasonHint(verdict.hint || 'Tell moo-lenders what the money will be used for.');
               return;
            }
         }
         const { error: rpcError } = await getSupabaseBrowserClient().rpc(
            'edit_loan_request' as never,
            {
               p_loan_id: loan.id,
               p_loan_amount: amountNum,
               p_due_day: dueDay,
               p_reason: trimmedReason,
               p_split: splitOn
            } as never
         );
         if (rpcError) {
            setError(serverMessage(rpcError.message));
            return;
         }
         await onSaved();
      } catch (caught) {
         setError(serverMessage(caught instanceof Error ? caught.message : String(caught)));
      } finally {
         setSaving(false);
      }
   };

   const inputClass =
      'w-full rounded-md-lg border border-md-neutral-500 bg-white px-md-3 py-md-2 text-md-b1 text-md-heading focus:border-md-primary-900 focus:outline-none';

   return (
      <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#12071f]/45 px-md-3 py-md-4 sm:items-center">
         <div
            ref={clickOutsideRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-loan-request-title"
            className="flex max-h-[92vh] w-full max-w-[408px] flex-col overflow-hidden rounded-t-[32px] bg-white shadow-md-overlay sm:rounded-[32px]"
         >
            <div className="flex items-center justify-between border-b border-md-neutral-400 px-md-4 py-md-3">
               <div>
                  <h2 id="edit-loan-request-title" className="text-md-h4 font-semibold text-md-heading">
                     Edit your request
                  </h2>
               </div>
               <button
                  type="button"
                  onClick={onClose}
                  disabled={saving}
                  aria-label="Close edit request"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-md-heading active:bg-md-neutral-300 disabled:cursor-not-allowed disabled:opacity-50"
               >
                  <X className="size-7" strokeWidth={2.25} />
               </button>
            </div>

            <div className="flex flex-col gap-md-4 overflow-y-auto px-md-4 py-md-5">
               <label className="flex flex-col gap-md-1">
                  <span className="text-md-b2 font-[590] text-md-heading">How much (USDC)</span>
                  <input
                     className={inputClass}
                     inputMode="decimal"
                     max={originalAmount}
                     min={1}
                     onChange={(event) => setAmount(event.target.value)}
                     step={1}
                     type="number"
                     value={amount}
                  />
                  <span className="text-md-b3 text-md-neutral-1000">Up to ${originalAmount}</span>
               </label>

               <div className="flex flex-col gap-md-2">
                  <label className="flex flex-col gap-md-1">
                     <span className="text-md-b2 font-[590] text-md-heading">Repayment date</span>
                     <input
                        className={inputClass}
                        max={maxDay}
                        min={minDay}
                        onChange={(event) => setPickedDay(event.target.value)}
                        type="date"
                        value={dueDay}
                     />
                     <span className="text-md-b3 text-md-neutral-1000">
                        {days != null ? `${days} days to pay` : `${PICK_MIN_DAYS} to ${PICK_MAX_DAYS} days away`}
                     </span>
                  </label>
                  {/* Outside the label: a tap on the advice must not open the date field. */}
                  {noDue ? (
                     <NoDueDayNote
                        onUse={(day) => {
                           setPickedDay(day);
                           setError('');
                        }}
                        suggestion={freeDueDay(dueDay, maxDay, noDays)}
                        todayDay={todayDay}
                        why={noDue}
                     />
                  ) : null}
                  {paydaySuggestion ? (
                     <PaydayDateAdvice paydays={paydays} suggestion={paydaySuggestion} todayDay={todayDay} onUse={setPickedDay} />
                  ) : null}
               </div>

               {splitAvailable ? (
                  <div className="grid grid-cols-2 gap-md-1" role="radiogroup" aria-label="How will you pay it back?">
                     {[
                        { on: false, title: 'All at once' },
                        { on: true, title: 'In 2 parts' }
                     ].map((option) => (
                        <button
                           key={option.title}
                           type="button"
                           role="radio"
                           aria-checked={splitOn === option.on}
                           onClick={() => setSplit(option.on)}
                           className={`rounded-md-lg border px-md-3 py-md-2 text-md-b2 font-semibold ${
                              splitOn === option.on
                                 ? 'border-md-primary-1200 bg-md-primary-100 text-md-primary-1200'
                                 : 'border-md-neutral-500 text-md-neutral-1200'
                           }`}
                        >
                           {option.title}
                        </button>
                     ))}
                  </div>
               ) : null}

               <label className="flex flex-col gap-md-1">
                  <span className="text-md-b2 font-[590] text-md-heading">What it's for</span>
                  <textarea
                     className={`${inputClass} min-h-[96px] resize-none ${reasonHint ? '!border-md-red-500' : ''}`}
                     maxLength={1000}
                     onChange={(event) => {
                        setReason(event.target.value);
                        setReasonHint('');
                     }}
                     value={reason}
                  />
                  {reasonHint ? <span className="text-md-b3 font-medium text-md-red-600">{reasonHint}</span> : null}
               </label>

               {total && dayOk ? (
                  <div className="rounded-md-lg bg-md-neutral-200 px-md-4 py-md-3 text-md-b2 font-medium leading-[1.45] text-md-neutral-1200">
                     {`Borrow $${amountNum.toFixed(2)}, pay back`} <strong>${total.toFixed(2)}</strong>{' '}
                     {parts ? (
                        <>
                           <span>in 2 parts:</span>{' '}
                           {parts.map((part) => `$${part.amount.toFixed(2)} ${formatMilestoneDay(part.due)}`).join(' · ')}
                        </>
                     ) : (
                        <>
                           <span>by</span> {dayLabel(dueDay)}
                        </>
                     )}
                     .
                     <OldLoanLine agreed={extraAgreed} extra={splitOn ? 0 : oldLoanExtra} total={total} />
                  </div>
               ) : null}

               {error ? (
                  <p
                     role="alert"
                     className="rounded-md-lg border border-red-100 bg-red-50 px-md-3 py-md-2 text-md-b2 font-medium text-red-700"
                  >
                     {error}
                  </p>
               ) : null}

               <button
                  type="button"
                  onClick={() => void save()}
                  disabled={saving}
                  className="w-full rounded-md-lg bg-md-primary-1200 px-md-4 py-md-3 text-md-b1 font-semibold text-white active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
               >
                  {saving ? 'Saving...' : 'Save changes'}
               </button>
            </div>
         </div>
      </div>
   );
}
