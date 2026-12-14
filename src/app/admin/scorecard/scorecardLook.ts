import type { BarKey } from '@/app/admin/scorecard/incomePicture';
import type { Band } from '@/app/admin/scorecard/scorecardModel';

// The scorecard's number-box colours, one place for the card (BorrowerScorecard.tsx) and the Users tab strip
// (DirectoryScores.tsx). Which colour a number gets is band() in scorecardModel.ts.

export const BOX: Record<Band, string> = {
   good: 'bg-emerald-500 text-[#06281b]',
   check: 'bg-amber-400 text-[#2b1a00]',
   weak: 'bg-red-500 text-white',
   none: 'bg-[#2a1453] text-[#a89bb8]'
};

/** The deductions bar's colours (the card's income block and the Users tab's Compare view). */
export const BAR_FILL: Record<BarKey, string> = {
   government: 'bg-slate-400',
   loans: 'bg-red-500',
   attendance: 'bg-amber-400',
   company: 'bg-sky-400',
   unexplained: 'bg-[repeating-linear-gradient(135deg,#8c7fa3_0_4px,#c9c0d8_4px_8px)]',
   left: 'bg-emerald-500'
};
