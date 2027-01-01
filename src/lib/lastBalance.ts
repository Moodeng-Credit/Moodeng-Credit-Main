/**
 * The USDC the balance card last saw in this wallet on this phone (WalletBalanceCard writes it). Null = never seen.
 * For drawing only: which layout to hold while the real balance is read. Never for what somebody may pay or send.
 */
export const lastSeenBalance = (address: string | null | undefined): number | null => {
   if (!address) return null;
   try {
      const raw = window.localStorage.getItem(`wallet_last_balance_${address.toLowerCase()}`);
      const value = raw === null ? Number.NaN : Number(raw);
      return Number.isFinite(value) && value >= 0 ? value : null;
   } catch {
      return null;
   }
};
