import { useState } from 'react';

import { cleanPaydays, paydayLabel } from '@/lib/paydayDates';

/**
 * "Your payday?" on the loan request (George, 2026-12-13): one tap on the day of the month, a second tap for
 * borrowers paid twice a month. The loan is then due the day after. 31 = the last day of the month.
 *
 *   known  -> "Payday: 20th · Change"
 *   asking -> "15th & 30th" first (most Filipinos are paid in halves, kinsenas/katapusan: 15 of 18 pre-screening
 *             payday answers), then the day grid, "2 other days" and "My pay day changes"
 */
type Props = {
   /** Their payday(s) when known (picked now or saved before); [] with `noFixedDay` = "it changes". */
   paydays: number[];
   known: boolean;
   noFixedDay: boolean;
   error?: string;
   onPick: (paydays: number[]) => void;
   onNoFixedDay: () => void;
};

const DAYS = Array.from({ length: 30 }, (_, i) => i + 1);
/** The 15th and the end of the month (31 = the last day, so February works too). */
export const HALVES: number[] = [15, 31];

export default function PaydayPicker({ paydays, known, noFixedDay, error, onPick, onNoFixedDay }: Props) {
   const [asking, setAsking] = useState(false);
   const [twice, setTwice] = useState(paydays.length === 2);
   const [draft, setDraft] = useState<number[]>([]);

   if ((known || noFixedDay) && !asking) {
      return (
         <div className="flex flex-col gap-md-1">
            <span className="text-md-b2 font-[590] text-md-heading">Your payday</span>
            <p className="text-md-b2 font-normal text-md-heading" data-testid="payday-known">
               {noFixedDay ? 'Changes' : paydayLabel(paydays)}
               {' · '}
               <button
                  type="button"
                  className="font-semibold text-md-primary-1200 underline underline-offset-2"
                  onClick={() => {
                     setDraft([]);
                     setTwice(paydays.length === 2);
                     setAsking(true);
                  }}
               >
                  Change
               </button>
            </p>
         </div>
      );
   }

   const tap = (day: number) => {
      if (!twice) {
         setAsking(false);
         onPick([day]);
         return;
      }
      const next = draft.includes(day) ? draft.filter((d) => d !== day) : cleanPaydays([...draft, day]);
      setDraft(next);
      if (next.length === 2) {
         setAsking(false);
         setDraft([]);
         onPick(next);
      }
   };

   const cell = (day: number, label: string, wide = false) => {
      const active = draft.includes(day);
      return (
         <button
            key={day}
            type="button"
            aria-pressed={active}
            aria-label={day === 31 ? 'Last day of the month' : `Day ${day}`}
            onClick={() => tap(day)}
            className={`h-[38px] rounded-md-input border text-md-b2 font-semibold transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 ${
               wide ? 'col-span-2' : ''
            } ${active ? 'border-md-primary-900 bg-md-primary-1200 text-md-neutral-100' : 'border-md-neutral-700 bg-md-neutral-100 text-md-heading'}`}
         >
            {label}
         </button>
      );
   };

   return (
      <div className="flex flex-col gap-md-1" id="paydayPicker" role="group" aria-labelledby="paydayPickerLabel">
         <span id="paydayPickerLabel" className="text-md-b2 font-[590] text-md-heading">
            {twice ? (draft.length ? 'Tap your 2nd payday' : 'Tap your 2 paydays') : 'Your payday?'}
         </span>
         {twice ? null : (
            <>
               <button
                  type="button"
                  data-testid="payday-halves"
                  onClick={() => {
                     setAsking(false);
                     setDraft([]);
                     onPick(HALVES);
                  }}
                  className="h-[48px] w-full rounded-md-input bg-md-primary-1200 text-md-b1 font-semibold text-md-neutral-100 transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
               >
                  15th &amp; 30th
               </button>
               <span className="text-md-b3 font-normal text-md-neutral-1000">Or tap your day</span>
            </>
         )}
         <div className="grid grid-cols-7 gap-[6px]">
            {DAYS.map((day) => cell(day, String(day)))}
            {cell(31, 'Last day', true)}
         </div>
         {error ? (
            <p className="text-md-b3 font-medium text-md-red-500" role="alert">
               {error}
            </p>
         ) : null}
         <div className="flex flex-wrap gap-x-md-3 gap-y-md-1">
            <button
               type="button"
               className="text-md-b3 font-medium text-md-neutral-1000 underline underline-offset-2"
               onClick={() => {
                  setTwice((on) => !on);
                  setDraft([]);
               }}
            >
               {twice ? 'Paid once a month' : '2 other days'}
            </button>
            <button
               type="button"
               className="text-md-b3 font-medium text-md-neutral-1000 underline underline-offset-2"
               onClick={() => {
                  setAsking(false);
                  setDraft([]);
                  onNoFixedDay();
               }}
            >
               My pay day changes
            </button>
         </div>
      </div>
   );
}
