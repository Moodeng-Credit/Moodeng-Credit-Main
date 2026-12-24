import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import OldLoanContractLine from '@/app/admin/OldLoanContractLine';
import {
   limitLine,
   loadOldLoanPlans,
   newLoanLine,
   oldLoanLine,
   type OldLoanPlanRow,
   planState,
   startedLine
} from '@/app/admin/oldLoanPlans';
import { LINK } from '@/app/admin/user/pageParts';

/** On a person's page: their place in the Mahjid program. Nothing for everyone else. */
export default function OldLoanPlanCard({ userId }: { userId: string }) {
   const [row, setRow] = useState<OldLoanPlanRow | null>(null);
   useEffect(() => {
      let live = true;
      setRow(null);
      loadOldLoanPlans(userId).then(
         (rows) => live && setRow(rows[0] ?? null),
         () => undefined
      );
      return () => {
         live = false;
      };
   }, [userId]);
   if (!row) return null;
   return (
      <section className="mt-5 border-t border-[#2a1453] pt-4 text-sm text-[#cfc6dd]" data-testid="old-loan-plan-card">
         <p className="text-base font-bold text-white">Mahjid program: {planState(row).text}</p>
         <p className="mt-1">{[oldLoanLine(row), limitLine(row), startedLine(row)].filter(Boolean).join('. ')}</p>
         <OldLoanContractLine row={row} />
         {row.loans.map((l) => (
            <p key={l.loan_id}>{newLoanLine(l)}</p>
         ))}
         <Link className={`${LINK} mt-1`} to="/admin/old-loan-plans">
            Open the program
         </Link>
      </section>
   );
}
