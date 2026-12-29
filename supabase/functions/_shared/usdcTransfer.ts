// Base USDC transfer verification shared by confirm-loan-payment, admin-refund-loan and record-withdrawal.
import { BLOCK_SECONDS, callBaseRpc } from './baseRpc.ts';
import {
   type DecodedTransfer,
   decodeTransfers,
   decodeUserOps,
   type RawLog,
   resolveBasePayment,
   resolveWalletPayment,
   transferSpendKey,
   userOpHashesFor,
   vaultRepayTransfer
} from './paymentTransfers.ts';

export { type DecodedTransfer, hexToBigInt, type RawLog, topicToAddress, TRANSFER_TOPIC, transferSpendKey } from './paymentTransfers.ts';

export const USDC_ADDRESS = (Deno.env.get('BASE_USDC_ADDRESS') || '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913').toLowerCase();
export const ALCHEMY_ID = Deno.env.get('ALCHEMY_ID') ?? '';
export const RPC_URL = ALCHEMY_ID ? `https://base-mainnet.g.alchemy.com/v2/${ALCHEMY_ID}` : 'https://mainnet.base.org';
// Base Pay userOperation lookups (eth_getUserOperationReceipt), tried in order until one answers.
// Coinbase moved Base Pay status checks to chain-proxy.wallet.coinbase.com (SDK 2.6.0, Oct 29 2026)
// and shut off the developer key older SDKs, and this file, used (401 "request denied"), which left
// every Base Pay repayment unverifiable. Coinbase's new endpoint remembers old userOps; Alchemy's
// Base endpoint serves the same call for recent ones (~30 minutes). CDP_BUNDLER_URL (optional) is
// our own Coinbase CDP endpoint if one is ever added.
const DEFAULT_BASE_ALCHEMY_ID = 'E5yDrf19k4QC9THtY7xec';
export const ALCHEMY_BASE_URL = `https://base-mainnet.g.alchemy.com/v2/${ALCHEMY_ID || DEFAULT_BASE_ALCHEMY_ID}`;
const COINBASE_STATUS_URL = 'https://chain-proxy.wallet.coinbase.com?targetName=base';
export const BUNDLER_URLS = [COINBASE_STATUS_URL, Deno.env.get('CDP_BUNDLER_URL')?.trim(), ALCHEMY_BASE_URL].filter(
   (url): url is string => !!url
);
export const BUNDLER_URL = BUNDLER_URLS[0];

export const decodeUsdcTransfers = (logs: RawLog[] | undefined): DecodedTransfer[] => decodeTransfers(logs, USDC_ADDRESS);

// Standard eth_ calls move on to a public Base connection when `url` is out of quota or down (baseRpc.ts).
export const rpcCall = callBaseRpc;

export class PaymentNotConfirmedError extends Error {
   constructor() {
      super('Payment is not confirmed on-chain yet');
   }
}

export interface VerifiedTransfer {
   from: string;
   to: string;
   micros: bigint;
   blockNumber?: string;
   // The real, Basescan-verifiable on-chain transaction hash. For 'wallet' payments this equals the
   // input hash; for 'base' (ERC-4337) payments the input is a userOperation hash — which 404s on the
   // explorer — so we surface the bundler's resolved transactionHash instead.
   txHash?: string;
   // Everything this payment spends against replay: the submitted hash, the smart-account payment(s) it
   // belongs to, and the key of the one USDC transfer it stands for (paymentTransfers.ts transferSpendKey),
   // which is the same whichever hash or method the transfer is submitted with. A bundler can put several
   // people's payments in one transaction, so a Base Account payment never spends the bundle's tx hash.
   spendHashes: string[];
   // A smart-account payment whose transfer isn't tied to the account that made it (paymentTransfers.ts
   // ResolvedPayment). A repayment like this waits for the team, unless the money left the loan's payout wallet.
   unproven?: boolean;
}

interface UserOpReceipt {
   success: boolean;
   sender: string;
   receipt: { transactionHash?: string };
}

interface TxReceipt {
   status?: string;
   logs?: RawLog[];
   blockNumber?: string;
   transactionHash?: string;
}

// The transaction's own receipt. No answer (not mined yet, or every connection down) = "not confirmed yet",
// so the caller retries. `tries`: a bundler can know a payment a moment before this connection has the block.
const RECEIPT_WAIT_MS = 1000;
const readReceipt = async (txHash: string | undefined, tries = 1): Promise<TxReceipt> => {
   for (let i = 0; txHash && i < tries; i++) {
      if (i) await new Promise((resolve) => setTimeout(resolve, RECEIPT_WAIT_MS));
      const receipt = await rpcCall(RPC_URL, 'eth_getTransactionReceipt', [txHash]).catch(() => null);
      if (receipt) return receipt as TxReceipt;
   }
   throw new PaymentNotConfirmedError();
};

// Best-effort block timestamp (ms) for freshness checks. Fail-open: any RPC/parse problem returns null so
// the caller skips the check rather than false-rejecting a legitimate payment.
export const getBlockTimestampMs = async (blockNumber?: string): Promise<number | null> => {
   if (!blockNumber) return null;
   try {
      const block = await rpcCall(RPC_URL, 'eth_getBlockByNumber', [blockNumber, false]);
      if (!block?.timestamp) return null;
      return Number(BigInt(block.timestamp)) * 1000;
   } catch {
      return null;
   }
};

// Ask each bundler endpoint in turn; the first non-null receipt wins. A refusing endpoint is skipped.
const getUserOpReceipt = async (hash: string): Promise<UserOpReceipt | null> => {
   for (const url of BUNDLER_URLS) {
      try {
         const result = await rpcCall(url, 'eth_getUserOperationReceipt', [hash]);
         if (result) return result as UserOpReceipt;
      } catch {
         // 401 / rate limit / outage on this endpoint: try the next one.
      }
   }
   return null;
};

// Bundlers only remember recent userOps (Alchemy: ~30 minutes), so a payment finished hours later
// (the reconciler, a support replay) is found through the recipient's USDC history instead: each
// recent incoming transfer's transaction is checked for this userOp's event from a known EntryPoint.
const RECIPIENT_LOOKBACK_BLOCKS = Math.ceil((3 * 86_400) / BLOCK_SECONDS); // 3 days
const findUserOpViaRecipient = async (hash: string, recipient: string): Promise<UserOpReceipt | null> => {
   const target = hash.toLowerCase();
   const head = Number(await rpcCall(ALCHEMY_BASE_URL, 'eth_blockNumber', []));
   const history = await rpcCall(ALCHEMY_BASE_URL, 'alchemy_getAssetTransfers', [
      {
         fromBlock: `0x${Math.max(0, head - RECIPIENT_LOOKBACK_BLOCKS).toString(16)}`,
         toAddress: recipient,
         contractAddresses: [USDC_ADDRESS],
         category: ['erc20'],
         order: 'desc',
         maxCount: '0x32'
      }
   ]);
   const txHashes = [...new Set(((history?.transfers ?? []) as { hash: string }[]).map((t) => t.hash))].slice(0, 25);
   for (const txHash of txHashes) {
      const receipt = await rpcCall(ALCHEMY_BASE_URL, 'eth_getTransactionReceipt', [txHash]);
      const op = decodeUserOps(receipt?.logs).find((o) => o.hash === target);
      if (op) return { success: op.success, sender: op.sender, receipt: { transactionHash: receipt.transactionHash ?? txHash } };
   }
   return null;
};

// A repayment paid straight into a BitRepo vault (vault.repay(loanId, …), e.g. from an Instant Wallet).
// Finds the vault's Repaid event for THIS loan id in the tx, so a vault payment can only ever count for
// the loan it named. Null when the tx isn't mined yet or holds no such event (the caller then falls back
// to the plain USDC-transfer check). `to` is the vault, `micros` what the vault actually took.
// `ignorePayers`: our own pass-ons (Pay vault / Pay all from the lending wallet) never count as a borrower's payment.
export const findVaultRepay = async (
   hash: string,
   vault: string,
   loanId: string,
   ignorePayers: ReadonlyArray<string | null | undefined> = []
): Promise<VerifiedTransfer | null> => {
   const ignore = new Set(ignorePayers.filter((a): a is string => !!a).map((a) => a.toLowerCase()));
   const receipt = await rpcCall(RPC_URL, 'eth_getTransactionReceipt', [hash]);
   if (!receipt || receipt.status !== '0x1') return null;
   const { decodeEventLog, parseAbi } = await import('npm:viem@2');
   const abi = parseAbi([
      'event Repaid(string loanId, address indexed payer, uint256 amount, uint256 toInterest, uint256 toPrincipal, uint256 toCover, bytes data)'
   ]);
   const vaultLc = vault.toLowerCase();
   const logs = (receipt.logs ?? []) as RawLog[];
   for (const [position, log] of logs.entries()) {
      if ((log.address ?? '').toLowerCase() !== vaultLc) continue;
      try {
         const ev = decodeEventLog({ abi, data: log.data as `0x${string}`, topics: log.topics as [`0x${string}`, ...`0x${string}`[]] });
         if (ev.eventName !== 'Repaid' || ev.args.loanId !== loanId) continue;
         const payer = ev.args.payer.toLowerCase();
         if (ignore.has(payer)) continue;
         const txHash = receipt.transactionHash ?? hash;
         const paid = vaultRepayTransfer(decodeUsdcTransfers(logs), { position, payer, vault: vaultLc, amount: ev.args.amount });
         const spent = paid?.position ?? position;
         return {
            from: payer,
            to: vaultLc,
            micros: ev.args.amount,
            blockNumber: receipt.blockNumber,
            txHash,
            spendHashes: [...new Set([hash.toLowerCase(), ...userOpHashesFor(logs, payer, spent), await transferSpendKey(txHash, spent)])]
         };
      } catch {
         // another vault event
      }
   }
   return null;
};

// Confirms `hash` on-chain and returns the USDC transfer it produced. Throws
// PaymentNotConfirmedError if it's simply not landed yet (caller should retry), or a plain
// Error for anything short of "money definitely moved to someone" (failed tx, wrong token, no
// USDC transfer in the receipt at all).
// `expectedRecipient` (optional) lets a Base payment older than the bundlers' memory still verify.
export const verifyPayment = async (
   method: 'wallet' | 'base',
   hash: string,
   expectedRecipient?: string | null
): Promise<VerifiedTransfer> => {
   if (method === 'base') {
      const result =
         (await getUserOpReceipt(hash)) ?? (expectedRecipient ? await findUserOpViaRecipient(hash, expectedRecipient.toLowerCase()) : null);
      if (!result) throw new PaymentNotConfirmedError();
      if (!result.success) throw new Error('Payment failed on-chain');
      const receipt = await readReceipt(result.receipt?.transactionHash, 4);
      const txHash = receipt.transactionHash ?? (result.receipt.transactionHash as string);
      const { paid, spendHashes, unproven } = await resolveBasePayment({
         logs: receipt.logs,
         token: USDC_ADDRESS,
         txHash,
         hash,
         sender: result.sender ?? '',
         recipient: expectedRecipient
      });
      return { from: paid.from, to: paid.to, micros: paid.value, blockNumber: receipt.blockNumber, txHash, spendHashes, unproven };
   }

   const receipt = await readReceipt(hash);
   if (receipt.status !== '0x1') throw new Error('Transaction failed on-chain');
   const txHash = receipt.transactionHash ?? hash;
   const { paid, spendHashes } = await resolveWalletPayment({ logs: receipt.logs, token: USDC_ADDRESS, txHash, hash });
   return { from: paid.from, to: paid.to, micros: paid.value, blockNumber: receipt.blockNumber, txHash, spendHashes };
};
