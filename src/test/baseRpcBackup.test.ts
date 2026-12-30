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
   const head = 70_000_000;
   /** A block every 0.2 seconds, times in whole seconds, like Base. */
   const block = (at: string, seconds = 0.2) => {
      const n = at === 'latest' ? head : Number(at);
      return { number: `0x${n.toString(16)}`, timestamp: `0x${Math.floor(now - (head - n) * seconds).toString(16)}` };
   };
   const blockReply = (params: unknown[], seconds?: number) => reply({ id: 1, result: block(String(params[0]), seconds) });
   type Call = { id: number; params: Array<{ fromBlock: string; toBlock: string }> };
   /** The answer to one request holding several log reads. */
   const logReplies = (calls: unknown, logs: (from: number, to: number) => unknown[]) =>
      reply((calls as Call[]).map((c) => ({ id: c.id, result: logs(Number(c.params[0].fromBlock), Number(c.params[0].toBlock)) })).reverse());
   const opts = {
      wallet: '0x00000000000000000000000000000000000000a1',
      usdc: '0xusdc',
      sinceIso: new Date((now - 3 * 86_400) * 1000).toISOString()
   };

   it('covers every block since funding, and dates each deposit', async () => {
      const seen: Array<[number, number]> = [];
      const deposit = (hash: string, blocksAgo: number, blockTimestamp?: string) => ({
         transactionHash: hash,
         topics: ['t', `0x${'0'.repeat(24)}${'b'.repeat(40)}`, 'w'],
         data: '0xfbc520',
         blockNumber: `0x${(head - blocksAgo).toString(16)}`,
         ...(blockTimestamp ? { blockTimestamp } : {})
      });
      stub((_url, body) => {
         if (body.method === 'eth_getBlockByNumber') return blockReply(body.params);
         return logReplies(body, (from, to) => {
            seen.push([from, to]);
            return to === head ? [deposit('0xAA', 600, `0x${(now - 120).toString(16)}`), deposit('0xAB', 300)] : [];
         });
      });
      const got = await inboundUsdcFromLogs(opts);
      expect(got.map((d) => [d.hash, d.from, d.amount])).toEqual([
         ['0xab', `0x${'b'.repeat(40)}`, 16.5],
         ['0xaa', `0x${'b'.repeat(40)}`, 16.5]
      ]);
      expect(Date.parse(got[1].at)).toBe((now - 120) * 1000); // the log's own time
      expect(Math.abs(Date.parse(got[0].at) - (now - 60) * 1000)).toBeLessThan(2000); // worked out from the two ends
      seen.sort((a, b) => a[0] - b[0]);
      expect(seen[0][0]).toBeLessThanOrEqual(head - (3 * 86_400) / 0.2);
      expect(seen.at(-1)?.[1]).toBe(head);
      for (let i = 1; i < seen.length; i++) expect(seen[i][0]).toBe(seen[i - 1][1] + 1);
      expect(seen.every(([a, b]) => b - a < 50_000)).toBe(true);
   });

   it('throws when one piece fails or the connection is behind, so a deposit is never missed quietly', async () => {
      let n = 0;
      stub((_url, body) => (body.method === 'eth_getBlockByNumber' ? blockReply(body.params) : n++ ? usedUp() : logReplies(body, () => [])));
      await expect(inboundUsdcFromLogs(opts)).rejects.toThrow('Monthly capacity');
      await expect(inboundUsdcFromLogs({ ...opts, freshAfterMs: (now + 60) * 1000 })).rejects.toThrow('behind');
      // One read missing from an answered request.
      stub((_url, body) =>
         body.method === 'eth_getBlockByNumber' ? blockReply(body.params) : reply((body as unknown as Call[]).slice(1).map((c) => ({ id: c.id, result: [] })))
      );
      await expect(inboundUsdcFromLogs(opts)).rejects.toThrow('no answer');
   });

   it('says so when Base has become faster and the scan would start too late', async () => {
      stub((_url, body) => (body.method === 'eth_getBlockByNumber' ? blockReply(body.params, 0.1) : logReplies(body, () => [])));
      await expect(inboundUsdcFromLogs(opts)).rejects.toThrow('too late');
   });

   it('reads the last 30 days of an older loan, as far as the connection goes back', async () => {
      let from = head;
      stub((_url, body) => {
         if (body.method === 'eth_getBlockByNumber') return blockReply(body.params);
         return logReplies(body, (a) => ((from = Math.min(from, a)), []));
      });
      expect(await inboundUsdcFromLogs({ ...opts, sinceIso: new Date((now - 60 * 86_400) * 1000).toISOString() })).toEqual([]);
      expect(head - from).toBeGreaterThanOrEqual((30 * 86_400) / 0.2);
      expect(head - from).toBeLessThan((31 * 86_400) / 0.2);
      await expect(inboundUsdcFromLogs({ ...opts, sinceIso: new Date((now - 101 * 86_400) * 1000).toISOString() })).rejects.toThrow('too old');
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
