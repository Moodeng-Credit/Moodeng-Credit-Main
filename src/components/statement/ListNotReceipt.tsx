// The money-history ask in one look: "the whole list" (many payments) next to "one receipt" (George 2026-12-16:
// "can we stop people from sending single receipts"). In the two weeks before, 8 people sent 24 of these here; two of
// them tried 5 and 12 times and gave up. Drawn in code, made-up amounts, no peso sign and no app's logo. Never sent.
// Only where the history is asked for: a receipt IS right for rent, help and remittance.
import { Check, X } from 'lucide-react';

import type { ILang } from '@/lib/intake/interview';
import { S } from '@/lib/statement/words';

const ROWS: Array<[day: string, amount: string]> = [
   ['12', '+3,500'],
   ['11', '−120'],
   ['9', '+500'],
   ['7', '−1,240']
];

export default function ListNotReceipt({ lang }: { lang: ILang }) {
   return (
      <div aria-label={S('eg_both', lang)} className="lnr rise" data-testid="list-not-receipt" role="img">
         <figure className="yes">
            <div className="scr">
               {ROWS.map(([day, amount]) => (
                  <p key={day}>
                     <i>{day}</i>
                     <u />
                     <b className={amount.startsWith('+') ? 'in' : undefined}>{amount}</b>
                  </p>
               ))}
            </div>
            <figcaption>
               <span>
                  <Check size={14} strokeWidth={4} />
               </span>
               {S('eg_list', lang)}
            </figcaption>
         </figure>
         <figure className="no">
            <div className="scr">
               <em />
               <b>500.00</b>
               <u />
               <u />
            </div>
            <figcaption>
               <span>
                  <X size={14} strokeWidth={4} />
               </span>
               {S('eg_receipt', lang)}
            </figcaption>
         </figure>
      </div>
   );
}
