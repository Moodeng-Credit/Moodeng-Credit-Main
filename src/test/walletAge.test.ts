import { afterEach, describe, expect, it, vi } from 'vitest';

import { BASE_ALCHEMY_RPC_URL } from '@/lib/web3/baseAlchemy';
import { getWalletAgeInfo } from '@/lib/web3/walletAge';

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
// One address per test: answers are cached per address.
const wallet = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;

describe('getWalletAgeInfo', () => {
   afterEach(() => vi.unstubAllGlobals());

   it('asks the working Base address, with the category list Alchemy requires', async () => {
      const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
         answer({ result: { transfers: [{ metadata: { blockTimestamp: '2026-01-01T00:00:00.000Z' } }] } })
      );
      vi.stubGlobal('fetch', fetchMock);

      const info = await getWalletAgeInfo(wallet(1));

      expect(info?.hasHistory).toBe(true);
      expect(info?.firstTxDate).toBe('2026-01-01');
      expect(fetchMock).toHaveBeenCalledTimes(4);
      fetchMock.mock.calls.forEach(([url, init]) => {
         expect(url).toBe(BASE_ALCHEMY_RPC_URL);
         expect(url).not.toContain('your_alchemy_id');
         expect(JSON.parse(String(init.body)).params[0].category).toEqual(['external', 'erc20']);
      });
   });

   it('says nothing when Alchemy refuses, instead of calling the wallet brand new', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => answer({ error: { message: 'Must be authenticated!' } }, 401)));
      expect(await getWalletAgeInfo(wallet(2))).toBeNull();
   });

   it('says nothing when the error comes back with a normal status', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => answer({ error: 'Invalid category param' })));
      expect(await getWalletAgeInfo(wallet(3))).toBeNull();
   });

   it('still reads a really unused wallet as no history', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => answer({ result: { transfers: [] } })));
      expect((await getWalletAgeInfo(wallet(4)))?.hasHistory).toBe(false);
   });
});
