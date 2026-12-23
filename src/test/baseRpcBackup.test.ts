import { afterEach, describe, expect, it, vi } from 'vitest';

import { callBaseRpc, inboundUsdcFromLogs, PUBLIC_BASE_RPCS } from '../../supabase/functions/_shared/baseRpc';

const ALCHEMY = 'https://base-mainnet.g.alchemy.com/v2/key';
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const usedUp = () => reply({ jsonrpc: '2.0', id: 1, error: { code: 429, message: 'Monthly capacity limit exceeded.' } }, 429);

const stub = (answer: (url: string, body: { method: string; params: never[] }) => Response) => {
   const urls: string[] = [];
   vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      urls.push(url);
      return answer(url, JSON.parse(String(init.body)));
   });
   return urls;
};

afterEach(() => {
   vi.unstubAllGlobals();
   vi.resetModules();
});

describe('server: backup connections to Base', () => {
   it('reads from a public connection when Alchemy is out of quota', async () => {
      const urls = stub((url) => (url === ALCHEMY ? usedUp() : reply({ id: 1, result: '0x10' })));
      expect(await callBaseRpc(ALCHEMY, 'eth_blockNumber', [])).toBe('0x10');
      expect(urls).toEqual([ALCHEMY, PUBLIC_BASE_RPCS[0]]);
   });

   it('does not shop around when Base itself says no', async () => {
      const urls = stub(() => reply({ id: 1, error: { code: 3, message: 'execution reverted' } }));
      await expect(callBaseRpc(ALCHEMY, 'eth_call', [])).rejects.toThrow('execution reverted');
      expect(urls).toEqual([ALCHEMY]);
   });

   it('takes "not found yet" as the answer, not as a failure', async () => {
      const urls = stub(() => reply({ id: 1, result: null }));
      expect(await callBaseRpc(ALCHEMY, 'eth_getTransactionReceipt', ['0x1'])).toBeNull();
      expect(urls).toHaveLength(1);
   });

   it('keeps Alchemy-only calls on Alchemy', async () => {
      const urls = stub(() => usedUp());
      await expect(callBaseRpc(ALCHEMY, 'alchemy_getAssetTransfers', [])).rejects.toThrow('Monthly capacity');
      expect(urls).toEqual([ALCHEMY]);
   });
});

describe('server: deposits from the logs', () => {
   const now = 1_798_000_000;
   const head = 50_000_000;
   const block = { number: `0x${head.toString(16)}`, timestamp: `0x${now.toString(16)}` };
   const opts = {
      wallet: '0x00000000000000000000000000000000000000a1',
      usdc: '0xusdc',
      sinceIso: new Date((now - 3 * 86_400) * 1000).toISOString()
   };

   it('covers every block since funding, and dates each deposit', async () => {
      const seen: Array<[number, number]> = [];
      stub((_url, { method, params }) => {
         if (method === 'eth_getBlockByNumber') return reply({ id: 1, result: block });
         const f = params[0] as { fromBlock: string; toBlock: string };
         seen.push([Number(f.fromBlock), Number(f.toBlock)]);
         return reply({
            id: 1,
            result:
               Number(f.toBlock) === head
                  ? [
                       {
                          transactionHash: '0xAB',
                          topics: ['t', `0x${'0'.repeat(24)}${'b'.repeat(40)}`, 'w'],
                          data: '0xfbc520',
                          blockNumber: `0x${(head - 30).toString(16)}`
                       }
                    ]
                  : []
         });
      });
      const got = await inboundUsdcFromLogs(opts);
      expect(got).toEqual([{ hash: '0xab', from: `0x${'b'.repeat(40)}`, amount: 16.5, at: new Date((now - 60) * 1000).toISOString() }]);
      seen.sort((a, b) => a[0] - b[0]);
      expect(seen[0][0]).toBeLessThanOrEqual(head - (3 * 86_400) / 2);
      for (let i = 1; i < seen.length; i++) expect(seen[i][0]).toBe(seen[i - 1][1] + 1);
      expect(seen.every(([a, b]) => b - a < 50_000)).toBe(true);
   });

   it('throws when one piece fails or the connection is behind, so a deposit is never missed quietly', async () => {
      let n = 0;
      stub((_url, { method }) =>
         method === 'eth_getBlockByNumber' ? reply({ id: 1, result: block }) : n++ ? usedUp() : reply({ id: 1, result: [] })
      );
      await expect(inboundUsdcFromLogs(opts)).rejects.toThrow();
      await expect(inboundUsdcFromLogs({ ...opts, freshAfterMs: (now + 60) * 1000 })).rejects.toThrow('behind');
   });
});

describe('app: the one connection the wallet library gets', () => {
   it('skips a connection that is out of quota, and remembers the one that works', async () => {
      const { pickBaseRpcUrl, BASE_RPC_URLS } = await import('@/lib/web3/baseAlchemy');
      const urls = stub((url) => (url === BASE_RPC_URLS[0] ? usedUp() : reply({ id: 1, result: '0x2105' })));
      expect(await pickBaseRpcUrl()).toBe(BASE_RPC_URLS[1]);
      expect(await pickBaseRpcUrl()).toBe(BASE_RPC_URLS[1]);
      expect(urls).toHaveLength(2);
   });

   it('looks again next time when nothing answered', async () => {
      const { pickBaseRpcUrl, BASE_RPC_URLS } = await import('@/lib/web3/baseAlchemy');
      stub(() => usedUp());
      expect(await pickBaseRpcUrl()).toBe(BASE_RPC_URLS[0]);
      stub(() => reply({ id: 1, result: '0x2105' }));
      expect(await pickBaseRpcUrl()).toBe(BASE_RPC_URLS[0]);
   });
});
