// The borrower's side of "repay from abroad": what their card shows now, and "I sent it" with the receipt. The card is made
// once and fills itself from the order the team saved for them (supabase/functions/_shared/payAbroadOrders.ts, cardFor).
// No order = no card.
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { BeforeCard } from '../../supabase/functions/_shared/payAbroadAsk';
import type { Card as OrderCard } from '../../supabase/functions/_shared/payAbroadOrders';

/** The order's own states, and before there is an order: the offer to pay in local money, and the ask that waits. */
export type Card = OrderCard | Exclude<BeforeCard, { state: 'none' }>;

const call = async <T>(body: Record<string, unknown>): Promise<T | null> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('stableyard-deposit-address', { body });
      return error ? null : (data as T);
   } catch {
      return null;
   }
};

/** Their card right now, and whether GCrypto and PDAX are off for repaying. null = could not ask (keep what is on the screen). */
export const loadMyCard = async (): Promise<{ card: Card; cashOnly: boolean } | null> => {
   const got = await call<{ card?: Card; cashOnly?: boolean }>({ payAbroadMine: 'card' });
   return got?.card ? { card: got.card, cashOnly: got.cashOnly === true } : null;
};

/** What Repay knows of this card: the other ways to pay step aside for it. */
export type CardLook = { state: Card['state']; cashOnly: boolean };

/**
 * Do GCrypto and PDAX step aside? Only when they are switched off AND this person has the cash card on the screen: whoever
 * can not be offered it (no seller for them today, a country without one) keeps the old ways, so nobody is left with none.
 */
export const cashTakesOver = (look: CardLook | null): boolean =>
   look !== null && look.cashOnly && look.state !== 'none' && look.state !== 'done';

/** "I have USDC already": not while their payment is running, or they could pay twice. */
export const mayUseUsdc = (state: Card['state']): boolean =>
   state !== 'getting_ready' && state !== 'pay' && state !== 'checking' && state !== 'problem';

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

export type SentResult = 'ok' | 'too_big' | 'wrong_type' | 'time_up' | 'failed';

/** Put the receipt in their own folder, then tell the team. The order moves on only when the file is really there. */
export const sendReceipt = async (orderId: string, file: File): Promise<SentResult> => {
   if (file.size > MAX_RECEIPT_BYTES) return 'too_big';
   if (file.type && !RECEIPT_TYPES.includes(file.type)) return 'wrong_type';
   try {
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth.user?.id;
      if (!userId) return 'failed';
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'receipt';
      const path = `${userId}/pay-abroad/${crypto.randomUUID()}-${safeName}`;
      const { error } = await supabase.storage
         .from('income-docs')
         .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
      if (error) return 'failed';
      const got = await call<{ ok?: boolean; why?: string }>({ payAbroadMine: 'sent', orderId, path });
      if (got?.ok === true) return 'ok';
      return got?.why === 'time_up' ? 'time_up' : 'failed';
   } catch {
      return 'failed';
   }
};

/** They picked a payment app and ask to pay in the money of the country they are in. The team is told. */
export const askToPay = async (app: string): Promise<boolean> => (await call<{ ok?: boolean }>({ payAbroadMine: 'ask', app }))?.ok === true;

/** "I'm ready now": they are at their phone. The team is told and buys only then. */
export const sayReady = async (orderId: string): Promise<boolean> =>
   (await call<{ ok?: boolean }>({ payAbroadMine: 'ready', orderId }))?.ok === true;
