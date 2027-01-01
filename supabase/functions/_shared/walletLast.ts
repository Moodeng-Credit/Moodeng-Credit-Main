// "Wallet last" (telegram_bot_settings 'wallet_last' = on, migration 20261117220000_wallet_last): a borrower's Instant Wallet is
// made by itself when she sends her loan request, so it is not a step of hers and the bot never names it. The app asks the same
// setting through public.get_wallet_last() (src/hooks/useWalletLast.ts). Off, no row, or any error = wallet first, as before.

// deno-lint-ignore no-explicit-any
type Svc = any;

/** Same rule as get_wallet_last(). Pure. */
export const readWalletLast = (value: unknown): boolean => String(value ?? '').trim().toLowerCase() === 'on';

/** One read. Never throws. */
export const loadWalletLast = async (svc: Svc): Promise<boolean> => {
   try {
      const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', 'wallet_last').maybeSingle();
      return !error && readWalletLast((data as { value?: unknown } | null)?.value);
   } catch {
      return false;
   }
};
