// Data first (spec 6m, 2026-11-30): what confirm-loan-payment already knows about a repayment, kept for
// the per-loan dataset (public.loan_behaviour). One row per recorded repayment in repay_payment_facts:
//   method   'wallet' (Instant Wallet / connected wallet) | 'base' (Base Pay), as the app sent it
//   sender   instant_wallet = their Moodeng app wallet (embedded_wallet_grants)
//            own_wallet     = another wallet on file for them (the existing known-wallet check said yes)
//            unknown        = not on file (often an exchange)
// No chain calls and no addresses stored. Never throws and never changes the payment's answer.

// deno-lint-ignore no-explicit-any
type Svc = any;

export type RepaySender = 'instant_wallet' | 'own_wallet' | 'unknown';

/** Pure: which kind of sender, from what the payment check already worked out. */
export const repaySenderKind = (senderIsKnown: boolean, isInstantWallet: boolean): RepaySender =>
   isInstantWallet ? 'instant_wallet' : senderIsKnown ? 'own_wallet' : 'unknown';

export async function recordRepayPaymentFact(
   svc: Svc,
   f: {
      loanId: string;
      userId: string | null;
      method: string;
      from: string;
      senderIsKnown: boolean;
      viaVault: boolean;
      closedLoan: boolean;
   }
): Promise<boolean> {
   try {
      if (f.method !== 'wallet' && f.method !== 'base') return false;
      let instant = false;
      if (f.userId && /^0x[0-9a-fA-F]{40}$/.test(f.from)) {
         const { data } = await svc.from('embedded_wallet_grants').select('wallet_address').eq('user_id', f.userId);
         instant = ((data ?? []) as Array<{ wallet_address: string | null }>).some(
            (g) => (g.wallet_address ?? '').toLowerCase() === f.from.toLowerCase()
         );
      }
      const { error } = await svc.from('repay_payment_facts').insert({
         loan_id: f.loanId,
         method: f.method,
         sender: repaySenderKind(f.senderIsKnown, instant),
         via_vault: f.viaVault,
         closed_loan: f.closedLoan
      });
      if (error) console.error('repay facts: not saved', error.message);
      return !error;
   } catch (err) {
      console.error('repay facts: not saved', err instanceof Error ? err.message : err);
      return false;
   }
}
