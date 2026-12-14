import { assert, assertEquals } from 'jsr:@std/assert@1';

import { takeTurn, type TurnStore } from './gasWalletTurn.ts';

// A fake of public.gas_wallet_take_turn / gas_wallet_end_turn (one holder, a turn that runs out), and a fake
// wallet whose "next nonce" is only moved on by a broadcast, like a node's pending count.
const makeStore = () => {
   let clock = 0;
   let holder: string | null = null;
   let expires = 0;
   const store: TurnStore & { tick(ms: number): void; fail: boolean; takes: number } = {
      fail: false,
      takes: 0,
      tick: (ms) => {
         clock += ms;
      },
      take: (who, seconds) => {
         store.takes += 1;
         if (store.fail) return Promise.reject(new Error('function public.gas_wallet_take_turn does not exist'));
         if (holder === null || expires <= clock || holder === who) {
            holder = who;
            expires = clock + seconds * 1000;
            return Promise.resolve(true);
         }
         return Promise.resolve(false);
      },
      end: (who) => {
         if (holder === who) holder = null;
         return Promise.resolve();
      }
   };
   return store;
};

const makeWallet = () => {
   let next = 5;
   const sent: Array<{ who: string; nonce: number }> = [];
   const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 2));
   return {
      sent,
      /** What both senders do: read the next nonce, (network delay), broadcast with it. */
      send: async (who: string) => {
         const nonce = next;
         await pause();
         sent.push({ who, nonce });
         if (!sent.some((s) => s !== sent[sent.length - 1] && s.nonce === nonce)) next = nonce + 1;
      }
   };
};

Deno.test('without a turn, a gas drip and a top-up sent at the same moment pick the SAME nonce', async () => {
   const wallet = makeWallet();
   await Promise.all([wallet.send('drip'), wallet.send('top-up')]);
   assertEquals(
      wallet.sent.map((s) => s.nonce),
      [5, 5]
   ); // one of them is dropped by the node
});

Deno.test('with the turn, a gas drip and a top-up interleaved in every order get different nonces', async () => {
   const store = makeStore();
   const wallet = makeWallet();
   const sender = async (who: string) => {
      const release = await takeTurn(store, { tries: 50, waitMs: 1 });
      assert(release, `${who} never got the turn`);
      try {
         await wallet.send(who);
      } finally {
         await release();
      }
   };
   await Promise.all([sender('drip-1'), sender('top-up-1'), sender('drip-2'), sender('top-up-2'), sender('drip-3')]);
   assertEquals(
      wallet.sent.map((s) => s.nonce).sort((a, b) => a - b),
      [5, 6, 7, 8, 9]
   );
});

Deno.test('one holder at a time; a second sender that does not wait gets null and sends nothing', async () => {
   const store = makeStore();
   const first = await takeTurn(store);
   assert(first);
   assertEquals(await takeTurn(store), null);
   assertEquals(await takeTurn(store, { tries: 3, waitMs: 1 }), null);
   await first();
   const second = await takeTurn(store);
   assert(second);
   await second();
});

Deno.test("ending a turn twice, or after it was taken over, never ends someone else's turn", async () => {
   const store = makeStore();
   const first = await takeTurn(store, { seconds: 20 });
   assert(first);
   store.tick(21_000); // the first holder crashed or stalled: its turn ran out
   const second = await takeTurn(store);
   assert(second);
   await first(); // late: must not free the second holder's turn
   await first();
   assertEquals(await takeTurn(store), null);
   await second();
   assert(await takeTurn(store));
});

Deno.test('the database functions are missing or down: null, after ONE try, never a throw', async () => {
   const store = makeStore();
   store.fail = true;
   assertEquals(await takeTurn(store, { tries: 40, waitMs: 1 }), null);
   assertEquals(store.takes, 1);
});
