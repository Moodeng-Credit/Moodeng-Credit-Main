// Which USDC transfer inside a Base transaction a payment stands for, and the one key that transfer spends.
// Pure (no Deno.* or npm: imports) so vitest covers it; the chain reads are in usdcTransfer.ts.
//
// Every position here is the log's place in the logs of the transaction's OWN receipt (eth_getTransactionReceipt),
// never in a bundler's copy, so the same transfer has the same position whichever way it is looked up.

export interface RawLog {
   address?: string;
   topics?: string[];
   data?: string;
}

export interface DecodedTransfer {
   from: string;
   to: string;
   value: bigint;
   /** The log's place in the list it was read from. */
   position: number;
}

export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const USER_OPERATION_EVENT_TOPIC = '0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f';
/** BeforeExecution(): the EntryPoint logs it once, after checking the operations and before running the first one. */
export const BEFORE_EXECUTION_TOPIC = '0xbb47ee3e183a558b1a2ff0874b079f3fc5478b7454eacf2bfc5af2ff5878f972';

/**
 * The official ERC-4337 EntryPoint contracts, same address on every chain (as listed in viem). Base Account and the
 * Instant Wallet use v0.6; the newer ones are here so a wallet upgrade doesn't stop a repayment.
 */
export const ENTRY_POINTS: ReadonlySet<string> = new Set([
   '0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789', // v0.6
   '0x0000000071727de22e5e9d8baf0edac6f37da032', // v0.7
   '0x4337084d9e255ff0702461cf8895ce9e3b5ff108', // v0.8
   '0x433709009b8330fda32311df1c2afa402ed8d009' // v0.9
]);

export const topicToAddress = (topic: string) => `0x${topic.slice(-40)}`.toLowerCase();
export const hexToBigInt = (hex: string) => (hex && hex !== '0x' ? BigInt(hex) : 0n);

const address = (log: RawLog) => (log.address ?? '').toLowerCase();
const topic0 = (log: RawLog) => (log.topics ?? [])[0]?.toLowerCase();

export const decodeTransfers = (logs: RawLog[] | undefined, token: string): DecodedTransfer[] => {
   const transfers: DecodedTransfer[] = [];
   (logs ?? []).forEach((log, position) => {
      const topics = log.topics ?? [];
      if (address(log) !== token || topic0(log) !== TRANSFER_TOPIC || topics.length < 3) return;
      transfers.push({ from: topicToAddress(topics[1]), to: topicToAddress(topics[2]), value: hexToBigInt(log.data ?? '0x0'), position });
   });
   return transfers;
};

/** A smart-account payment (ERC-4337 user operation), as its EntryPoint logged it. */
export interface UserOp {
   hash: string;
   sender: string;
   success: boolean;
   /** Its own logs are the ones at positions after `start` and before `end`. */
   start: number;
   end: number;
}

/**
 * The user operations in a transaction. The EntryPoint runs them one after another and logs UserOperationEvent as the
 * last thing of each, so an operation's own logs sit between the previous one's event (or BeforeExecution) and its own.
 */
export const decodeUserOps = (logs: RawLog[] | undefined): UserOp[] => {
   const ops: UserOp[] = [];
   const lastMark = new Map<string, number>(); // per EntryPoint
   (logs ?? []).forEach((log, position) => {
      const entryPoint = address(log);
      if (!ENTRY_POINTS.has(entryPoint)) return;
      const topics = log.topics ?? [];
      if (topic0(log) === BEFORE_EXECUTION_TOPIC) {
         lastMark.set(entryPoint, position);
      } else if (topic0(log) === USER_OPERATION_EVENT_TOPIC && topics.length >= 3) {
         // Data: nonce, success, actualGasCost, actualGasUsed (32 bytes each).
         const data = (log.data ?? '0x').slice(2);
         ops.push({
            hash: topics[1].toLowerCase(),
            sender: topicToAddress(topics[2]),
            success: hexToBigInt(`0x${data.slice(64, 128)}`) === 1n,
            start: lastMark.get(entryPoint) ?? -1,
            end: position
         });
         lastMark.set(entryPoint, position);
      }
   });
   return ops;
};

export const isInside = (op: UserOp, position: number) => position > op.start && position < op.end;

/** The user operation hashes the transfer at `position` belongs to, plus every one of `sender`'s in the transaction. */
export const userOpHashesFor = (logs: RawLog[] | undefined, sender: string, position: number): string[] =>
   decodeUserOps(logs)
      .filter((op) => op.sender === sender || isInside(op, position))
      .map((op) => op.hash);

/**
 * The transfer a smart-account payment stands for: the account's own transfer to the expected wallet, else its first
 * one. An account that sent no USDC itself may have paid from a linked wallet, so then the first transfer there is.
 * The caller still checks where it went and whose money it was.
 */
export const chooseTransfer = (transfers: DecodedTransfer[], sender: string, recipient?: string | null): DecodedTransfer | undefined => {
   const own = transfers.filter((t) => t.from === sender);
   return own.find((t) => t.to === recipient?.toLowerCase()) ?? own[0] ?? transfers[0];
};

/** The USDC transfer behind a vault Repaid event: the vault logs the event first, then takes the money. */
export const vaultRepayTransfer = (
   transfers: DecodedTransfer[],
   event: { position: number; payer: string; vault: string; amount: bigint }
): DecodedTransfer | undefined =>
   transfers.find((t) => t.position > event.position && t.from === event.payer && t.to === event.vault && t.value === event.amount);

/**
 * The key one on-chain transfer spends in used_payment_hashes, the same for every method and every path that records
 * it. Hashed because that table only takes 0x + 64 hex.
 */
export const transferSpendKey = async (txHash: string, position: number): Promise<string> => {
   const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`base-usdc:${txHash.toLowerCase()}:${position}`));
   return `0x${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
};

export interface ResolvedPayment {
   paid: DecodedTransfer;
   /** Everything this payment spends against replay (usdcTransfer.ts VerifiedTransfer.spendHashes). */
   spendHashes: string[];
   /**
    * The transfer isn't tied to the account that made the payment: it left another wallet, or no known EntryPoint
    * logged the operation, so its own logs can't be told apart.
    */
   unproven: boolean;
}

/** A Base Account payment (`hash` = its user operation), read from the transaction it landed in. */
export const resolveBasePayment = async (p: {
   logs: RawLog[] | undefined;
   token: string;
   txHash: string;
   hash: string;
   sender: string;
   recipient?: string | null;
}): Promise<ResolvedPayment> => {
   const hash = p.hash.toLowerCase();
   const op = decodeUserOps(p.logs).find((o) => o.hash === hash);
   if (op && !op.success) throw new Error('Payment failed on-chain');
   // Only this payment's own transfers count, not another one's in the same bundle.
   const transfers = decodeTransfers(p.logs, p.token).filter((t) => !op || isInside(op, t.position));
   const paid = chooseTransfer(transfers, op?.sender ?? p.sender.toLowerCase(), p.recipient);
   if (!paid) throw new Error('No USDC transfer found in this payment');
   const spendHashes = [...new Set([hash, ...userOpHashesFor(p.logs, '', paid.position), await transferSpendKey(p.txHash, paid.position)])];
   return { paid, spendHashes, unproven: paid.from !== op?.sender };
};

/** A payment sent in by its transaction hash: the transaction's first USDC transfer. */
export const resolveWalletPayment = async (p: {
   logs: RawLog[] | undefined;
   token: string;
   txHash: string;
   hash: string;
}): Promise<ResolvedPayment> => {
   const [paid] = decodeTransfers(p.logs, p.token);
   if (!paid) throw new Error('No USDC transfer found in this transaction');
   const spendHashes = [
      ...new Set([
         p.hash.toLowerCase(),
         ...userOpHashesFor(p.logs, paid.from, paid.position),
         await transferSpendKey(p.txHash, paid.position)
      ])
   ];
   return { paid, spendHashes, unproven: false };
};
