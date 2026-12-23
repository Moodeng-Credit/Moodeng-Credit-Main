import { format } from 'date-fns';

import type { RequestBoardExpiry } from '@/lib/borrowerCreditUsage';

// Apart from borrowerCreditUsage.ts, which every page loads: this line is all that needs the date library.
export const formatBoardExpiryLabel = ({ postedAt, daysRemaining }: RequestBoardExpiry) => {
   // "Less than a day" (not "leaves today") because the final <24h can span midnight.
   const dayLabel = daysRemaining < 1 ? 'Less than a day' : daysRemaining === 1 ? '1 day' : `${daysRemaining} days`;

   return `Posted ${format(postedAt, 'EEE, MMM d')} · ${dayLabel} left on the board`;
};
