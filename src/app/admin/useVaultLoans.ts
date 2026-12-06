'use client';

import { useCallback, useEffect, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { useAccount } from 'wagmi';

import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { readVaultLoan, readVaultStatus, repayVaultLoan, repayVaultLoans, type VaultLoan } from '@/lib/web3/bitrepoVault';

// Admin → Finance → Credit line: loans drawn from the BitRepo vault, read from our records and from the vault
// on Base. Borrowers repay our lending wallet as with any loan; "Pay vault" then sends what they paid on to
// the vault (its interest and principal first, the rest to our cover), from the same wallet that drew it.
// One hook so the page's summary and the vault table use the same reads.

export interface VaultLoanRow {
   id: string;
   tracking_id: string | null;
   loan_amount: number;
   total_repayment_amount: number;
   repaid_amount: number | null;
   repayment_status: string | null;
   due_date: string | null;
   lender_wallet: string | null;
}

export type VaultRowState = 'pay' | 'late' | 'open' | 'paid' | 'loading';

/** What's still to pass on to the vault: what the borrower paid us, less what the vault already took, capped at the payoff. */
export const toPayFor = (row: VaultLoanRow, v: VaultLoan | undefined): bigint => {
   if (!v) return 0n;
   const paidUsBase = BigInt(Math.round(Number(row.repaid_amount ?? 0) * 1e6));
   const passedOn = BigInt(Math.round(Number(row.total_repayment_amount) * 1e6)) - v.totalDueLeft;
   const left = paidUsBase - (passedOn > 0n ? passedOn : 0n);
   return left < v.payoff ? left : v.payoff;
};

/** One state per vault loan, for the filters: repaid to us but not yet to the vault, late, open, or paid off. */
export const vaultRowState = (row: VaultLoanRow, v: VaultLoan | undefined, paid: boolean): VaultRowState => {
   if (!v) return 'loading';
   if (paid || (v.principal === 0n && v.totalDueLeft === 0n)) return 'paid';
   if (toPayFor(row, v) > 0n) return 'pay';
   if (v.pastDue) return 'late';
   return 'open';
};

export interface VaultLoansState {
   rows: VaultLoanRow[];
   onchain: Record<string, VaultLoan>;
   available: bigint | null;
   /** Principal still out from the vault (on Base). */
   out: bigint;
   /** Total the vault is still owed on every loan (on Base). */
   owedTotal: bigint;
   payable: Array<{ row: VaultLoanRow; amount: bigint }>;
   payableTotal: bigint;
   /** Repaid to us, not yet passed to the vault, whatever wallet is connected. */
   waiting: Array<{ row: VaultLoanRow; amount: bigint }>;
   waitingTotal: bigint;
   lateCount: number;
   loaded: boolean;
   error: string | null;
   payingId: string | null;
   paidTx: Record<string, string>;
   address: string | undefined;
   connect: (() => void) | undefined;
   pay: (row: VaultLoanRow, amount: bigint) => Promise<void>;
   payAll: () => Promise<void>;
}

export function useVaultLoans(): VaultLoansState {
   const { address } = useAccount();
   const { openConnectModal } = useConnectModal();
   const [rows, setRows] = useState<VaultLoanRow[]>([]);
   const [onchain, setOnchain] = useState<Record<string, VaultLoan>>({});
   const [available, setAvailable] = useState<bigint | null>(null);
   const [loaded, setLoaded] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [payingId, setPayingId] = useState<string | null>(null);
   const [paidTx, setPaidTx] = useState<Record<string, string>>({});

   const load = useCallback(async () => {
      setError(null);
      const { data, error: dbError } = await getSupabaseBrowserClient()
         .from('loans')
         .select('id, tracking_id, loan_amount, total_repayment_amount, repaid_amount, repayment_status, due_date, lender_wallet')
         .not('vault_address', 'is', null)
         .order('funded_at', { ascending: false });
      if (dbError) {
         setError(dbError.message);
         return;
      }
      const list = (data ?? []) as VaultLoanRow[];
      setRows(list);
      try {
         const [status, ...loans] = await Promise.all([readVaultStatus(), ...list.map((r) => readVaultLoan(r.id))]);
         setAvailable(status.availableToDraw);
         setOnchain(Object.fromEntries(list.map((r, i) => [r.id, loans[i]])));
         setLoaded(true);
      } catch {
         setError('Couldn’t read the vault on Base. Try again in a moment.');
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);
   useAdminLiveReload(['loans'], load);

   const pay = async (row: VaultLoanRow, amount: bigint) => {
      if (!address) return;
      setPayingId(row.id);
      setError(null);
      try {
         const tx = await repayVaultLoan(address, row.id, amount);
         setPaidTx((prev) => ({ ...prev, [row.id]: tx }));
         await load();
      } catch (err) {
         setError((err as Error).message || 'The vault payment didn’t go through. Nothing was sent.');
      } finally {
         setPayingId(null);
      }
   };

   const waiting = rows
      .map((row) => ({ row, amount: toPayFor(row, onchain[row.id]) }))
      .filter(({ row, amount }) => amount > 0n && !paidTx[row.id]);
   const waitingTotal = waiting.reduce((sum, p) => sum + p.amount, 0n);

   // Every repaid loan this wallet can pay into the vault, for "Pay all" (one signature on Base Account).
   const payable = waiting.filter(({ row }) =>
      Boolean(address && row.lender_wallet && address.toLowerCase() === row.lender_wallet.toLowerCase())
   );
   const payableTotal = payable.reduce((sum, p) => sum + p.amount, 0n);

   const payAll = async () => {
      if (!address || !payable.length) return;
      setPayingId('all');
      setError(null);
      try {
         const paid = await repayVaultLoans(
            address,
            payable.map(({ row, amount }) => ({ loanId: row.id, amount }))
         );
         setPaidTx((prev) => ({ ...prev, ...paid }));
         await load();
      } catch (err) {
         setError((err as Error).message || 'The vault payments didn’t go through. Nothing was sent.');
      } finally {
         setPayingId(null);
      }
   };

   const out = rows.reduce((sum, r) => sum + (onchain[r.id]?.principal ?? 0n), 0n);
   const owedTotal = rows.reduce((sum, r) => sum + (onchain[r.id]?.totalDueLeft ?? 0n), 0n);
   const lateCount = rows.filter((r) => vaultRowState(r, onchain[r.id], Boolean(paidTx[r.id])) === 'late').length;

   return {
      rows,
      onchain,
      available,
      out,
      owedTotal,
      payable,
      payableTotal,
      waiting,
      waitingTotal,
      lateCount,
      loaded,
      error,
      payingId,
      paidTx,
      address,
      connect: openConnectModal,
      pay,
      payAll
   };
}
