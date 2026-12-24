import { contractLine, type OldLoanPlanRow } from '@/app/admin/oldLoanPlans';

/** Mahjid program: did they sign? Signed = tap to read the exact words. */
export default function OldLoanContractLine({ row, className }: { row: OldLoanPlanRow; className?: string }) {
   const line = contractLine(row);
   if (!line) return null;
   if (!row.contract) return <p className="font-bold">{line}</p>;
   return (
      <details className={className}>
         <summary className="cursor-pointer">{line}</summary>
         <p className="my-2 whitespace-pre-line" lang={row.contract.lang}>
            {row.contract.body}
         </p>
      </details>
   );
}
