// Cash out to a Philippine bank account, the app's side. The rules are one file, shared with the server
// (supabase/functions/_shared/pesoCashOut.ts); here are the calls, and the account this phone remembers.
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { Bank, IdRefusal, PayoutOutcome, QrAccount } from '../../supabase/functions/_shared/pesoCashOut';

export {
   type AccountNumberProblem,
   accountNumberProblem,
   cleanAccountNumber,
   correctedAll,
   costOfPrice,
   estimateCost,
   guessAll,
   inFours,
   largestThatFits,
   MAX_PHP,
   MIN_PHP,
   PESO_CASHOUT_COST_SHARE
} from '../../supabase/functions/_shared/pesoCashOut';
export type { Bank, IdRefusal, PayoutOutcome, QrAccount };

export type DepositInstructions = { address: string; chainId: number; tokenAddress: string; decimals: number; amount: string };
export type Payout = {
   paymentId: string;
   amount: number | null;
   bank: string | null;
   last4: string | null;
   startedAt: string;
   sent: boolean;
};

export type CashOutReply = {
   ok?: boolean;
   code?: string | null;
   error?: string;
   /** The payout partner's own words, shown under ours. */
   reason?: string | null;
   enabled?: boolean;
   // setup
   emailVerified?: boolean;
   kycApproved?: boolean;
   kycStatus?: string;
   kycUrl?: string | null;
   reuseAvailable?: boolean;
   reuseImportStatus?: string | null;
   consentText?: string | null;
   ownPhones?: string[];
   verifiedName?: string | null;
   // email_start, kyc_start, kyc_status
   challengeId?: string | null;
   sessionId?: string | null;
   verificationUrl?: string;
   // bank_list, qr_read
   banks?: Bank[];
   account?: QrAccount;
   // get, and bank_create refused because one is still open
   outcome?: PayoutOutcome;
   payout?: Payout | null;
   idRefusal?: IdRefusal;
   /** Pesos per dollar on the market when this price was made; null = not known. */
   marketRate?: number | null;
   result?: {
      payment?: {
         id?: string;
         status?: string;
         quoteExpiresAt?: string;
         expiresAt?: string;
      };
      nextAction?: { type?: string; url?: string; expiresAt?: string | null; depositInstructions?: DepositInstructions } | null;
   };
};

export type CashOutBody = { cashOut: string } & Record<string, string | boolean>;

/** Ask the server. Never throws: a lost connection is an answer like any other. */
export const askCashOut = async (body: CashOutBody): Promise<CashOutReply> => {
   const lost: CashOutReply = { ok: false, code: 'no_answer', error: 'Cash-out did not answer. Try again in a minute.' };
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('stableyard-deposit-address', { body });
      if (!error) return (data as CashOutReply | null) ?? lost;
      const context = (error as { context?: { json?: () => Promise<CashOutReply> } }).context;
      return (await context?.json?.().catch(() => null)) ?? lost;
   } catch {
      return lost;
   }
};

// ── The account this phone remembers ─────────────────────────────────────────────────────────────────────────────
// Only on this device: the whole account number is never kept on the server. It used to be kept the moment the USDC left
// the wallet, so a wrong number was filled in again (one person bounced three times in six hours). Now it is `proven`
// only after a payout arrived, and it is thrown away when one came back.

export type SavedAccount = {
   bankCode: string;
   accountNumber: string;
   accountName: string;
   /** The payout it was last used for. */
   paymentId: string;
   proven: boolean;
   /** The transaction of that payout, to tell the server again if it never heard of it. */
   txHash?: string;
};

const savedKey = (userId: string) => `moodeng.pesoCashOut.account.${userId}`;

export const readSavedAccount = (userId: string): SavedAccount | null => {
   try {
      const saved = JSON.parse(window.localStorage.getItem(savedKey(userId)) ?? 'null') as Partial<SavedAccount> | null;
      const whole = [saved?.bankCode, saved?.accountNumber, saved?.accountName, saved?.paymentId].every((v) => typeof v === 'string' && v);
      return saved && whole ? ({ ...saved, proven: saved.proven === true } as SavedAccount) : null;
   } catch {
      return null;
   }
};

export const writeSavedAccount = (userId: string, account: SavedAccount | null) => {
   try {
      if (account) window.localStorage.setItem(savedKey(userId), JSON.stringify(account));
      else window.localStorage.removeItem(savedKey(userId));
   } catch {
      // Private mode or storage blocked: just don't remember.
   }
};

export type AfterLook = {
   /** What to keep from now on. Null = forget it. */
   account: SavedAccount | null;
   show: 'worked' | 'came_back' | 'on_hold' | 'tracking';
};

/** What the last payout says about the remembered account, and what the person sees first. */
export const afterLook = (account: SavedAccount, outcome: PayoutOutcome | undefined): AfterLook => {
   if (outcome === 'succeeded') return { account: { ...account, proven: true }, show: 'worked' };
   if (outcome === 'failed' || outcome === 'refunded') return { account: null, show: 'came_back' };
   if (outcome === 'on_hold') return { account, show: 'on_hold' };
   // "expired" too: this one was paid, so it is not over until Stableyard says what became of it.
   return { account, show: 'tracking' };
};
