import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type Row = {
   id: string;
   extra: number;
   loans: number;
   signed_at: string | null;
   signed_name: string | null;
   lang: string | null;
   body: string | null;
   loan_deal_loans: Array<{ loan_id: string }>;
};

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

async function loadDeal(userId: string, loanId?: string): Promise<Row | null> {
   const deals = getSupabaseBrowserClient()
      .from('loan_deals' as never)
      .select(`id, extra, loans, signed_at, signed_name, lang, body, loan_deal_loans${loanId ? '!inner' : ''}(loan_id)`)
      .eq('user_id', userId);
   const answer: { data: unknown } = await (loanId ? deals.eq('loan_deal_loans.loan_id', loanId) : deals.eq('status', 'active')).limit(1);
   return (answer.data as Row[] | null)?.[0] ?? null;
}

/**
 * A small extra this borrower agreed to on their next loan (public.loan_deals), with the contract they signed. On a
 * person's page; with `loanId` (the Fund window) only when that very loan carries it. Nothing for everyone else, or for a
 * lender who isn't on the team.
 */
export default function LoanDealLine({ userId, loanId, className = '' }: { userId: string | null; loanId?: string; className?: string }) {
   const [row, setRow] = useState<Row | null>(null);
   useEffect(() => {
      let live = true;
      setRow(null);
      if (userId)
         loadDeal(userId, loanId).then(
            (deal) => live && setRow(deal),
            () => undefined
         );
      return () => {
         live = false;
      };
   }, [userId, loanId]);
   if (!row) return null;
   const extra = `$${Number(row.extra).toFixed(2).replace(/\.00$/, '')}`;
   const used = row.loan_deal_loans.length;
   return (
      <div className={`text-sm ${className}`} data-testid="loan-deal-line">
         <p className="font-bold">
            {loanId
               ? `Pays back ${extra} more than usual. They agreed to it, it is not for an old loan.`
               : `Agreed with them: ${extra} extra on ${row.loans === 1 ? 'one loan' : `${row.loans} loans`}${used ? `, on ${used} so far` : ''}. Not for an old loan.`}
         </p>
         {row.signed_at ? (
            <details>
               <summary className="cursor-pointer">{`Contract signed ${day(row.signed_at)} as “${row.signed_name}”`}</summary>
               <p className="my-2 whitespace-pre-line" lang={row.lang ?? undefined}>
                  {row.body}
               </p>
            </details>
         ) : (
            <p>Contract not signed yet. The app asks before their next loan request.</p>
         )}
      </div>
   );
}
