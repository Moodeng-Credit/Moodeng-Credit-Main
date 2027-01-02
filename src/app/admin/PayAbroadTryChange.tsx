// Admin → Repay from abroad → The float → "Test the change", for the owner only: a few cents of his own USDC in Binance
// become USDT the way a borrower's cash-out does (supabase/functions/_shared/payAbroadTryChange.ts). Nothing runs until he
// presses it.
import { useState } from 'react';

import { MoneyNote } from '@/app/admin/moneyLook';
import { tryChange } from '@/lib/payAbroadCashOut';

export default function PayAbroadTryChange() {
   const [busy, setBusy] = useState(false);
   const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
   const go = async () => {
      setBusy(true);
      setSaid(null);
      setSaid(await tryChange());
      setBusy(false);
   };
   return (
      <div className="abroad-float-setup" data-testid="try-change">
         <h3>Test the change to USDT</h3>
         <p className="abroad-order-line">
            Uses your newest USDC deposit in Binance of $1 or less, for example 10 cents. It is changed to USDT and moved to Funding, as
            for a borrower. The money stays yours.
         </p>
         <button className="bento-btn" data-kind="go" data-testid="try-change-go" disabled={busy} onClick={() => void go()} type="button">
            {busy ? 'Changing it in Binance, up to 2 minutes…' : 'Test the change'}
         </button>
         {said ? <MoneyNote tone={said.ok ? 'good' : 'bad'}>{said.text}</MoneyNote> : null}
      </div>
   );
}
