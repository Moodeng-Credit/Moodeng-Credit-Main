import type { Band } from '@/app/admin/scorecard/scorecardModel';

// The scorecard's number-box colours, one place for the card (BorrowerScorecard.tsx) and the Users tab strip
// (DirectoryScores.tsx). Which colour a number gets is band() in scorecardModel.ts.

export const BOX: Record<Band, string> = {
   good: 'bg-emerald-500 text-[#06281b]',
   check: 'bg-amber-400 text-[#2b1a00]',
   weak: 'bg-red-500 text-white',
   none: 'bg-[#2a1453] text-[#a89bb8]'
};
