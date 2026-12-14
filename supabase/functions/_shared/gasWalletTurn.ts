// One nonce authority for the server (gas) wallet.
//
// Two things sign from that wallet: the ETH gas drips (_shared/selfGas.ts) and the fee-discount top-ups
// (_shared/feeDiscountChain.ts). Each reads the wallet's next nonce and then broadcasts; if both did that at the
// same moment they would pick the same nonce and one transaction would be dropped. So whoever sends takes the
// wallet's TURN first (public.gas_wallet_take_turn, migration 20261130090000_fee_discount.sql), reads the nonce,
// broadcasts, and ends the turn. A turn runs out by itself after a few seconds, so a crashed sender blocks
// nobody. Every nonce used is logged with its tx hash (public.gas_wallet_log_nonce).
//
// Pure: the database comes in as a store, so the deno tests drive it with fakes.

export interface TurnStore {
   /** True = the turn is yours for `seconds`. May throw (database unreachable, functions not deployed yet). */
   take(holder: string, seconds: number): Promise<boolean>;
   end(holder: string): Promise<void>;
}

export type TurnOptions = {
   /** How many times to ask, and how long to wait in between. */
   tries?: number;
   waitMs?: number;
   seconds?: number;
   holder?: string;
   wait?: (ms: number) => Promise<void>;
};

/**
 * Take the wallet's turn. Returns the function that ends it, or null when it could not be taken (someone else
 * kept it for all the tries, or the store failed). The caller decides what null means: the top-up sender sends
 * nothing; a gas drip goes ahead as it always did.
 */
export const takeTurn = async (store: TurnStore, options: TurnOptions = {}): Promise<(() => Promise<void>) | null> => {
   const holder = options.holder ?? crypto.randomUUID();
   const tries = Math.max(1, options.tries ?? 1);
   const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
   for (let i = 0; i < tries; i += 1) {
      let mine = false;
      try {
         mine = await store.take(holder, options.seconds ?? 20);
      } catch (err) {
         console.error('[gasWalletTurn] take failed', err instanceof Error ? err.message : String(err));
         return null;
      }
      if (mine) {
         let ended = false;
         return async () => {
            if (ended) return;
            ended = true;
            await store.end(holder).catch((err) => console.error('[gasWalletTurn] end failed', err));
         };
      }
      if (i < tries - 1) await wait(options.waitMs ?? 500);
   }
   return null;
};

// deno-lint-ignore no-explicit-any
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }> };

export const supabaseTurnStore = (svc: Rpc): TurnStore => ({
   take: async (holder, seconds) => {
      const { data, error } = await svc.rpc('gas_wallet_take_turn', { p_holder: holder, p_seconds: seconds });
      if (error) throw new Error(error.message);
      return data === true;
   },
   end: async (holder) => {
      const { error } = await svc.rpc('gas_wallet_end_turn', { p_holder: holder });
      if (error) throw new Error(error.message);
   }
});

/** Records which transaction used which nonce. Never throws: a missing log row only costs a later proof. */
export const logGasWalletNonce = async (
   svc: Rpc,
   nonce: number,
   txHash: string,
   purpose: 'gas_drip' | 'fee_discount',
   ref?: string | null
) => {
   try {
      const { error } = await svc.rpc('gas_wallet_log_nonce', {
         p_nonce: nonce,
         p_tx_hash: txHash,
         p_purpose: purpose,
         p_ref: ref ?? null
      });
      if (error) console.error('[gasWalletTurn] nonce log failed', error.message);
   } catch (err) {
      console.error('[gasWalletTurn] nonce log failed', err);
   }
};
