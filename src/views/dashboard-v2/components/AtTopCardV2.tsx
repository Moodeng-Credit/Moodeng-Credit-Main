import { useMemo, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import AtTopCard from '@/components/cards2/AtTopCard';
import { cards2Copy } from '@/components/cards2/copy';

import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';

// Cards v2 (VITE_CARDS_V2) at-the-top card for the dashboard. Shown exactly where today's at-ceiling note
// shows (DashboardV2 `atCeiling`), which it replaces; "Show my income" only where today's proof link shows
// (the Philippines), to the same page (/documents). "Later" hides it until the next visit.
// Banked boosts: the borrower's ceiling answer (my_limit_ceiling) does not send them yet, so the dashboard
// passes 0 and the bar stays hidden until the server sends a count.

export default function AtTopCardV2({
   limit,
   variant,
   locale,
   banked = 0
}: {
   limit: number;
   variant: 'steps' | 'flag';
   locale: string;
   banked?: number;
}) {
   const navigate = useNavigate();
   const inPhilippines = useMemo(() => isLikelyPhilippines(), []);
   const [hidden, setHidden] = useState(false);
   if (hidden || !(limit > 0)) return null;
   return (
      <AtTopCard
         className="mx-5"
         copy={cards2Copy(locale)}
         variant={variant}
         limit={limit}
         banked={banked}
         showIncome={inPhilippines}
         onIncome={() => navigate('/documents')}
         onLater={() => setHidden(true)}
      />
   );
}
