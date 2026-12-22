import { useEffect, useRef } from 'react';

import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { isOpenfortWalletProvider } from '@/lib/walletProvider';
import type { RootState } from '@/store/store';

// The team's no-money test (migration 20261202030000_auto_repay_probe.sql): no loan, nothing owed.
const PROBE_LOAN_ID = '00000000-0000-0000-0000-000000000000';

type PendingGrant = {
   loan_id: string;
   vault_address: string;
   owed: number | string;
   valid_until: string;
   call_limit: number;
   session_address: string;
};

/**
 * Auto-pay setup (migration 20261202013000_auto_repay.sql): once per open vault loan, while the borrower's
 * Instant Wallet is unlocked, approve the vault for what they owe and grant Moodeng's vault-only session key.
 * Then a later deposit into their wallet pays the loan without them tapping Repay.
 *
 * Silent and best-effort: the server only lists loans when the auto_repay switch is on for this user, the
 * wallet unlocks the way a send does (no prompt), and any failure is recorded (at most 3 tries a day).
 * Runs a few seconds after sign-in (so it doesn't compete with the first screen) and again whenever their open
 * loans change — right after "Send request" — so it's set up before the loan is even funded.
 */
export function useAutoRepaySetup() {
   const userId = useSelector((s: RootState) => s.auth.user?.id);
   const walletProvider = useSelector((s: RootState) => s.auth.user?.walletProvider);
   const walletAddress = useSelector((s: RootState) => s.auth.user?.walletAddress);
   // Their own open loans (requests included): a new "Send request" changes this, so setup runs again right
   // then, while the wallet is unlocked — not only on the next visit after funding.
   const myOpenLoans = useSelector((s: RootState) =>
      s.loans.loans.floans
         .filter((l) => l.borrowerUser === userId && !l.repaidAt && l.repaymentStatus !== 'Paid')
         .map((l) => l.id)
         .sort()
         .join(',')
   );
   const ran = useRef<string | null>(null);

   useEffect(() => {
      const runKey = `${userId}|${myOpenLoans}`;
      if (!userId || !walletAddress || !isOpenfortWalletProvider(walletProvider) || ran.current === runKey) return;
      ran.current = runKey;
      const timer = window.setTimeout(() => {
         void (async () => {
            const supabase = getSupabaseBrowserClient();
            const { data, error } = await supabase.rpc('auto_repay_pending_grants');
            if (error || !Array.isArray(data) || !data.length) return;
            const { grantAutoRepaySession } = await import('@/lib/web3/openfort/embeddedWallet');
            for (const g of data as PendingGrant[]) {
               try {
                  const owed = Number(g.owed);
                  const validUntil = new Date(g.valid_until);
                  const {
                     sessionId,
                     allowance,
                     validUntil: lastsUntil
                  } = await grantAutoRepaySession({
                     vault: g.vault_address,
                     owedUsd: owed,
                     sessionAddress: g.session_address,
                     validUntil,
                     callLimit: Number(g.call_limit) || 4,
                     expectedAddress: walletAddress
                  });
                  if (g.loan_id === PROBE_LOAN_ID) {
                     await supabase.rpc('auto_repay_save_probe', { p_session_id: sessionId, p_detail: null });
                     continue;
                  }
                  await supabase.rpc('auto_repay_save_grant', {
                     p_loan: g.loan_id,
                     p_status: 'active',
                     p_session_id: sessionId,
                     p_allowance: allowance,
                     p_valid_until: lastsUntil.toISOString(),
                     p_detail: null
                  });
               } catch (err) {
                  const reason = err instanceof Error ? err.message : String(err);
                  if (g.loan_id === PROBE_LOAN_ID) {
                     await supabase.rpc('auto_repay_save_probe', { p_session_id: null, p_detail: reason.slice(0, 500) });
                     continue;
                  }
                  console.warn('[auto-repay] setup failed', reason);
                  await supabase.rpc('auto_repay_save_grant', {
                     p_loan: g.loan_id,
                     p_status: 'failed',
                     p_session_id: null,
                     p_allowance: null,
                     p_valid_until: null,
                     p_detail: reason.slice(0, 500)
                  });
               }
            }
         })().catch((err) => console.warn('[auto-repay] setup skipped', err));
      }, 8000);
      return () => window.clearTimeout(timer);
   }, [userId, walletProvider, walletAddress, myOpenLoans]);
}

/** Loans with auto-pay set up (for the repay screen's "Auto-pay is on" line). Empty when the switch is off. */
export function useAutoRepayActiveLoans(): string[] {
   const { data } = useQuery({
      queryKey: ['auto-repay-active-loans'],
      queryFn: async () => {
         const { data: ids, error } = await getSupabaseBrowserClient().rpc('auto_repay_active_loans');
         return !error && Array.isArray(ids) ? (ids as string[]) : [];
      },
      staleTime: 60_000
   });
   return data ?? [];
}

/**
 * Loans auto-pay looked at and is NOT paying right now, with the wallet balance it saw (rpc
 * auto_repay_not_paying). Auto-pay only counts money the borrower sent in, the Repay screen counts the whole
 * wallet: where they disagree the screen shows the Pay button, not "Auto-pay is paying it…". `watch` re-reads
 * every few seconds while the screen is waiting on auto-pay.
 */
export function useAutoRepayNotPaying(watch: boolean): Array<{ loanId: string; balance: number }> {
   const { data } = useQuery({
      queryKey: ['auto-repay-not-paying'],
      queryFn: async () => {
         const { data: rows, error } = await getSupabaseBrowserClient().rpc('auto_repay_not_paying');
         if (error || !Array.isArray(rows)) return [];
         return (rows as Array<{ loan_id: string; balance: number | string }>).map((r) => ({
            loanId: r.loan_id,
            balance: Number(r.balance)
         }));
      },
      enabled: watch,
      refetchInterval: watch ? 6000 : false
   });
   return data ?? [];
}

/** Auto-pay said no for this loan at this very balance (a new deposit changes the balance: wait again). */
export const autoPaySaidNo = (
   rows: Array<{ loanId: string; balance: number }>,
   loanId: string | null | undefined,
   walletBalance: number | null
): boolean =>
   Boolean(loanId) && walletBalance !== null && rows.some((r) => r.loanId === loanId && Math.abs(r.balance - walletBalance) < 0.000001);
