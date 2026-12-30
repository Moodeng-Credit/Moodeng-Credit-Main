// Backup connections to Base (2026-12-23).
//
// Every server read of Base went through one Alchemy key. On 2026-12-23 that key hit its monthly limit (HTTP
// 429 "Monthly capacity limit exceeded"), so payments couldn't be checked and auto-pay went quiet. Now a
// standard read moves on to a public Base connection when a connection is out of quota or down.
//
// No Deno globals in here, so src/test can load it.

/** Public Base connections, no key needed. publicnode first: mainnet.base.org limits busy callers. */
export const PUBLIC_BASE_RPCS = ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://mainnet.base.org'];

/** Most blocks publicnode allows in one eth_getLogs. */
const LOG_RANGE = 50_000;
/** Ranges sent in one request, and requests at once: 30 days = 26 requests, about 7 seconds (measured 2026-12-25). */
const LOG_BATCH = 10;
const LOG_PARALLEL = 6;
/** Time between two Base blocks, measured 2026-12-25 (it was 2 seconds until autumn 2026). */
export const BLOCK_SECONDS = 0.2;
/** Block times are whole seconds: a connection this little behind is still up to date. */
const FRESH_SLACK_MS = 2_000;
/** How far back publicnode still answers (it refuses a little after 31 days). */
const LOG_HISTORY_DAYS = 30;
/** Loans older than this are not read from the logs at all: say "can't read" instead. */
const MAX_SCAN_DAYS = 100;

/** The connection is out of quota or down (try the next one), as opposed to Base itself answering with an error. */
export class RpcDownError extends Error {}

const LIMIT_MESSAGE = /capacity limit|compute units|rate limit|request limit|too many requests/i;

/** Alchemy-only methods (alchemy_…) and bundler calls exist nowhere else; everything else in eth_ is standard. */
const isStandard = (method: string) => method.startsWith('eth_') && !/UserOperation/i.test(method);

export const rpcUrlsFor = (url: string, methods: string[]): string[] =>
   methods.every(isStandard) ? [url, ...PUBLIC_BASE_RPCS.filter((u) => u !== url)] : [url];

const host = (url: string) => {
   try {
      return new URL(url).host; // never the path: it holds the key
   } catch {
      return 'rpc';
   }
};

type RpcReply = { id?: number; result?: unknown; error?: { code?: number; message?: string } };

const postRpc = async (url: string, body: unknown, timeoutMs: number): Promise<unknown> => {
   let res: Response;
   try {
      res = await fetch(url, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify(body),
         // A hung connection must not eat a caller's whole time budget (e.g. the 5-minute job).
         signal: AbortSignal.timeout(timeoutMs)
      });
   } catch (err) {
      throw new RpcDownError(`${host(url)}: ${err instanceof Error ? err.message : String(err)}`);
   }
   const json = await res.json().catch(() => null);
   const message = String((json as RpcReply | null)?.error?.message ?? '');
   if (res.status === 429 || res.status === 401 || res.status === 403 || res.status >= 500 || json === null) {
      throw new RpcDownError(`${host(url)}: ${message || `HTTP ${res.status}`}`);
   }
   return json;
};

const readReply = (url: string, reply: RpcReply | undefined): unknown => {
   if (!reply) throw new RpcDownError(`${host(url)}: no answer`);
   if (reply.error) {
      const message = reply.error.message || 'RPC error';
      if (reply.error.code === 429 || LIMIT_MESSAGE.test(message)) throw new RpcDownError(`${host(url)}: ${message}`);
      throw new Error(message);
   }
   return reply.result;
};

const tryEach = async <T>(urls: string[], run: (url: string) => Promise<T>): Promise<T> => {
   let last: unknown = null;
   for (const url of urls) {
      try {
         return await run(url);
      } catch (err) {
         if (!(err instanceof RpcDownError)) throw err;
         last = err;
         console.warn('[base-rpc] connection down', err.message);
      }
   }
   throw last;
};

/** One JSON-RPC call. A standard eth_ call goes on to the public connections when `url` is out of quota or down. */
export const callBaseRpc = (url: string, method: string, params: unknown[], timeoutMs = 15_000) =>
   tryEach(
      rpcUrlsFor(url, [method]),
      async (u) =>
         // deno-lint-ignore no-explicit-any
         readReply(u, (await postRpc(u, { jsonrpc: '2.0', id: 1, method, params }, timeoutMs)) as RpcReply) as any
   );

export type InboundTransfer = { hash: string; from: string; amount: number; at: string };

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const hex = (n: number) => `0x${n.toString(16)}`;

/**
 * USDC sent into `wallet` since `sinceIso`, read from Base's own logs on a public connection: the backup for
 * alchemy_getAssetTransfers. All or nothing: one failed piece throws, so a missing deposit never reads as
 * "nothing came in". `freshAfterMs` = the caller has already read the balance at that time, so a connection
 * that is behind it is refused.
 * Older than LOG_HISTORY_DAYS: only that long is read. What is missing makes "their own money" smaller, never bigger.
 */
export const inboundUsdcFromLogs = async (opts: {
   wallet: string;
   usdc: string;
   sinceIso: string;
   freshAfterMs?: number;
}): Promise<InboundTransfer[]> => {
   const url = PUBLIC_BASE_RPCS[0];
   const one = async (method: string, params: unknown[]) =>
      readReply(url, (await postRpc(url, { jsonrpc: '2.0', id: 1, method, params }, 15_000)) as RpcReply);

   const since = Date.parse(opts.sinceIso);
   if (!Number.isFinite(since)) throw new Error('no start date for the log scan');
   const latest = (await one('eth_getBlockByNumber', ['latest', false])) as { number: string; timestamp: string } | null;
   const head = Number(latest?.number);
   const headSeconds = Number(latest?.timestamp);
   if (!latest || !(head > 0) || !(headSeconds > 0)) throw new Error('no latest block');
   if (opts.freshAfterMs && headSeconds * 1000 < opts.freshAfterMs - FRESH_SLACK_MS) throw new Error('connection is behind');
   const ageSeconds = Math.max(0, headSeconds - since / 1000);
   if (ageSeconds > MAX_SCAN_DAYS * 86_400) throw new Error('too old for a log scan');

   // Start 10 minutes early (the caller filters on the exact time), and look at that first block's own time: if
   // Base has become faster again, the scan would start too late and miss deposits without anybody noticing.
   const scanSeconds = Math.min(ageSeconds, LOG_HISTORY_DAYS * 86_400);
   const start = Math.max(0, head - Math.ceil((scanSeconds + 600) / BLOCK_SECONDS));
   const first = (await one('eth_getBlockByNumber', [hex(start), false])) as { timestamp: string } | null;
   const startSeconds = Number(first?.timestamp);
   if (!first || !(startSeconds > 0)) throw new Error('no first block');
   if (start > 0 && startSeconds > headSeconds - scanSeconds) throw new Error('the scan starts too late');
   const secondsPerBlock = (headSeconds - startSeconds) / Math.max(1, head - start);
   const ranges: Array<[number, number]> = [];
   for (let from = start; from <= head; from += LOG_RANGE) ranges.push([from, Math.min(head, from + LOG_RANGE - 1)]);

   const topic = `0x${opts.wallet.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;
   const out: InboundTransfer[] = [];
   const readRanges = async (part: Array<[number, number]>): Promise<unknown[]> => {
      const calls = part.map(([from, to], id) => ({
         jsonrpc: '2.0',
         id,
         method: 'eth_getLogs',
         params: [{ address: opts.usdc, topics: [TRANSFER_TOPIC, null, topic], fromBlock: hex(from), toBlock: hex(to) }]
      }));
      const replies = await postRpc(url, calls, 15_000);
      if (!Array.isArray(replies)) {
         readReply(url, replies as RpcReply); // one refusal for the whole request
         throw new Error('no logs');
      }
      return calls.map(({ id }) => readReply(url, (replies as RpcReply[]).find((r) => r.id === id)));
   };
   const batches: Array<Array<[number, number]>> = [];
   for (let i = 0; i < ranges.length; i += LOG_BATCH) batches.push(ranges.slice(i, i + LOG_BATCH));
   for (let i = 0; i < batches.length; i += LOG_PARALLEL) {
      const pages = (await Promise.all(batches.slice(i, i + LOG_PARALLEL).map(readRanges))).flat();
      for (const page of pages) {
         if (!Array.isArray(page)) throw new Error('no logs');
         for (const log of page as Array<{ transactionHash: string; topics: string[]; data: string; blockNumber: string; blockTimestamp?: string }>) {
            const seconds = Number(log.blockTimestamp) || startSeconds + (Number(log.blockNumber) - start) * secondsPerBlock;
            out.push({
               hash: log.transactionHash.toLowerCase(),
               from: `0x${log.topics[1].slice(-40)}`.toLowerCase(),
               amount: Number(BigInt(log.data)) / 1e6,
               at: new Date(seconds * 1000).toISOString()
            });
         }
      }
   }
   return out.reverse(); // newest first, like the Alchemy list
};
