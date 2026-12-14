// Fee discount: the real Base chain, database and team alerts behind _shared/feeDiscountSender.ts.
//
// The server wallet is the existing gas wallet (vault secret OPENFORT_GAS_WALLET, read through
// public.gas_wallet_key(): the same key _shared/selfGas.ts drips ETH with). It only ever calls USDC
// transferFrom(reserve → lender wallet) inside the allowance the owner approved to it. It is never
// created here: no gas wallet = no top-ups.
//
// NOT exercised by the tests (they use fakes): nothing in this file has been run against Base.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type {
   Attempt,
   ClaimResult,
   TopUpAlerts,
   TopUpChain,
   TopUpDeps,
   TopUpState,
   TopUpStore,
   TransferArgs
} from './feeDiscountSender.ts';
import { logGasWalletNonce, supabaseTurnStore, takeTurn } from './gasWalletTurn.ts';
import { sendTelegramMessage } from './telegram.ts';
import {
   ALCHEMY_BASE_URL,
   hexToBigInt,
   type RawLog,
   RPC_URL,
   rpcCall,
   topicToAddress,
   TRANSFER_TOPIC,
   USDC_ADDRESS
} from './usdcTransfer.ts';

const BASE_CHAIN_ID = 8453;
const LOW_ALERT_KEY = 'fee_discount_low_alerted_at';
const LOW_ALERT_EVERY_MS = 6 * 60 * 60 * 1000;
// The scan for a transfer with no hash on file only looks this far back; older = check by hand.
const SCAN_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

const ERC20_ABI = [
   {
      type: 'function',
      name: 'allowance',
      stateMutability: 'view',
      inputs: [
         { name: 'owner', type: 'address' },
         { name: 'spender', type: 'address' }
      ],
      outputs: [{ type: 'uint256' }]
   },
   {
      type: 'function',
      name: 'balanceOf',
      stateMutability: 'view',
      inputs: [{ name: 'account', type: 'address' }],
      outputs: [{ type: 'uint256' }]
   },
   {
      type: 'function',
      name: 'transferFrom',
      stateMutability: 'nonpayable',
      inputs: [
         { name: 'from', type: 'address' },
         { name: 'to', type: 'address' },
         { name: 'amount', type: 'uint256' }
      ],
      outputs: [{ type: 'bool' }]
   }
] as const;

type Hex = `0x${string}`;

export const getSetting = async (svc: SupabaseClient, key: string): Promise<string> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return ((data as { value?: string } | null)?.value ?? '').trim();
};

const loadViem = async () => {
   const viem = await import('npm:viem@2');
   const accounts = await import('npm:viem@2/accounts');
   const chains = await import('npm:viem@2/chains');
   return { viem, accounts, chains };
};

/** The server wallet (read-only: never creates the key). */
const serverAccount = async (svc: SupabaseClient) => {
   const { data, error } = await svc.rpc('gas_wallet_key');
   if (error) throw new Error(`gas_wallet_key: ${error.message}`);
   if (typeof data !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(data.trim())) throw new Error('The server wallet does not exist yet');
   const { accounts } = await loadViem();
   return accounts.privateKeyToAccount(data.trim() as Hex);
};

const VAULT_ABI = [
   {
      type: 'function',
      name: 'getLoan',
      stateMutability: 'view',
      inputs: [{ name: 'loanId', type: 'string' }],
      outputs: [
         { name: 'loanPrincipal', type: 'uint256' },
         { name: 'interest', type: 'uint256' },
         { name: 'dueDate', type: 'uint256' },
         { name: 'pastDue', type: 'bool' },
         { name: 'totalDueLeft', type: 'uint256' }
      ]
   }
] as const;

export const makeChain = (
   svc: SupabaseClient
): TopUpChain & { ethBalance(): Promise<bigint>; vaultDueLeft(vault: string, loanId: string): Promise<bigint> } => {
   const client = async () => {
      const { viem, chains } = await loadViem();
      return { viem, publicClient: viem.createPublicClient({ chain: chains.base, transport: viem.http(RPC_URL) }) };
   };
   const usdc = USDC_ADDRESS as Hex;
   return {
      spender: async () => (await serverAccount(svc)).address.toLowerCase(),
      // What the BitRepo vault still counts as owed on this loan (0 = closed in the vault).
      vaultDueLeft: async (vault, loanId) => {
         const { publicClient } = await client();
         const loan = (await publicClient.readContract({
            address: vault as Hex,
            abi: VAULT_ABI,
            functionName: 'getLoan',
            args: [loanId]
         })) as readonly [bigint, bigint, bigint, boolean, bigint];
         return loan[4];
      },
      ethBalance: async () => {
         const { publicClient } = await client();
         return await publicClient.getBalance({ address: (await serverAccount(svc)).address });
      },
      allowance: async (owner, spender) => {
         const { publicClient } = await client();
         return (await publicClient.readContract({
            address: usdc,
            abi: ERC20_ABI,
            functionName: 'allowance',
            args: [owner as Hex, spender as Hex]
         })) as bigint;
      },
      balance: async (owner) => {
         const { publicClient } = await client();
         return (await publicClient.readContract({
            address: usdc,
            abi: ERC20_ABI,
            functionName: 'balanceOf',
            args: [owner as Hex]
         })) as bigint;
      },
      preflight: async (args: TransferArgs) => {
         const account = await serverAccount(svc);
         const { viem, publicClient } = await client();
         const data = viem.encodeFunctionData({
            abi: ERC20_ABI,
            functionName: 'transferFrom',
            args: [args.from as Hex, args.to as Hex, args.amount]
         });
         // Throws when the transfer would revert right now (allowance or balance gone).
         await publicClient.estimateGas({ account: account.address, to: usdc, data });
      },
      // The wallet's turn, shared with the gas drips (a drip holds it for a second or two).
      takeTurn: () => takeTurn(supabaseTurnStore(svc), { tries: 8, waitMs: 500 }),
      sign: async (args: TransferArgs) => {
         const account = await serverAccount(svc);
         const { viem, publicClient } = await client();
         const data = viem.encodeFunctionData({
            abi: ERC20_ABI,
            functionName: 'transferFrom',
            args: [args.from as Hex, args.to as Hex, args.amount]
         });
         const fees = await publicClient.estimateFeesPerGas();
         const nonce = await publicClient.getTransactionCount({ address: account.address, blockTag: 'pending' });
         const block = Number(await publicClient.getBlockNumber());
         const raw = await account.signTransaction({
            chainId: BASE_CHAIN_ID,
            type: 'eip1559',
            to: usdc,
            data,
            value: 0n,
            nonce,
            // A USDC transferFrom on Base uses well under this; the dry run (preflight) already passed.
            gas: 160_000n,
            maxFeePerGas: fees.maxFeePerGas * 2n,
            maxPriorityFeePerGas: fees.maxPriorityFeePerGas
         });
         const hash = viem.keccak256(raw).toLowerCase();
         await logGasWalletNonce(svc, nonce, hash, 'fee_discount');
         return { hash, raw, nonce, block: Number.isFinite(block) ? block : null };
      },
      broadcast: async (raw) => {
         // ONE plain request. viem's transport would retry a timed-out send, and the retry's "nonce too low"
         // for a transaction that DID land must never be read as "not sent".
         await rpcCall(RPC_URL, 'eth_sendRawTransaction', [raw]);
      },
      receipt: async (hash, expect) => {
         const receipt = await rpcCall(RPC_URL, 'eth_getTransactionReceipt', [hash]);
         if (!receipt) return null;
         if (receipt.status !== '0x1') return 'reverted';
         const moved = ((receipt.logs ?? []) as RawLog[]).some(
            (log) =>
               (log.address ?? '').toLowerCase() === USDC_ADDRESS &&
               (log.topics ?? [])[0]?.toLowerCase() === TRANSFER_TOPIC &&
               topicToAddress((log.topics as string[])[1]) === expect.from.toLowerCase() &&
               topicToAddress((log.topics as string[])[2]) === expect.to.toLowerCase() &&
               hexToBigInt(log.data ?? '0x') === expect.amount
         );
         // Mined fine but without our transfer in it: not something to guess about (and never a reason to resend).
         if (!moved) throw new Error(`transaction ${hash} succeeded but shows no matching USDC transfer`);
         return 'success';
      },
      confirmedNonce: async () => {
         const { publicClient } = await client();
         return await publicClient.getTransactionCount({ address: (await serverAccount(svc)).address, blockTag: 'latest' });
      },
      blockNumber: async () => {
         const { publicClient } = await client();
         return Number(await publicClient.getBlockNumber());
      },
      // A DIFFERENT transaction that used this nonce: named in the nonce log AND seen mined on Base from the
      // server wallet with exactly that nonce. Anything less = not known.
      nonceConsumer: async (nonce, exceptHash) => {
         const { data, error } = await svc.rpc('gas_wallet_nonce_users', { p_nonce: nonce, p_except_hash: exceptHash });
         if (error) throw new Error(`gas_wallet_nonce_users: ${error.message}`);
         const wallet = (await serverAccount(svc)).address.toLowerCase();
         for (const hash of (data ?? []) as string[]) {
            const tx = await rpcCall(RPC_URL, 'eth_getTransactionByHash', [hash]);
            if (tx && tx.blockNumber && String(tx.from ?? '').toLowerCase() === wallet && Number(hexToBigInt(tx.nonce ?? '0x')) === nonce)
               return hash.toLowerCase();
         }
         return null;
      },
      findTransfers: async (args, sinceIso) => {
         const ageMs = Date.now() - new Date(sinceIso).getTime();
         if (!Number.isFinite(ageMs) || ageMs > SCAN_MAX_AGE_MS) throw new Error('too old to scan');
         const head = Number(await rpcCall(ALCHEMY_BASE_URL, 'eth_blockNumber', []));
         if (!Number.isFinite(head) || head <= 0) throw new Error('no block number');
         // Base makes a block every 2 seconds; start 20 minutes before the claim.
         const fromBlock = Math.max(0, head - Math.ceil(Math.max(0, ageMs) / 2000) - 600);
         const history = await rpcCall(ALCHEMY_BASE_URL, 'alchemy_getAssetTransfers', [
            {
               fromBlock: `0x${fromBlock.toString(16)}`,
               fromAddress: args.from,
               toAddress: args.to,
               contractAddresses: [USDC_ADDRESS],
               category: ['erc20'],
               order: 'asc',
               maxCount: '0x3e8'
            }
         ]);
         if (!history || !Array.isArray(history.transfers)) throw new Error('no transfer history');
         if (history.pageKey) throw new Error('too many transfers to scan');
         return (history.transfers as { hash: string; rawContract?: { value?: string } }[])
            .filter((t) => hexToBigInt(t.rawContract?.value ?? '0x') === args.amount)
            .map((t) => t.hash.toLowerCase());
      }
   };
};

export const makeStore = (svc: SupabaseClient): TopUpStore => ({
   state: async (loanId) => {
      const { data, error } = await svc.rpc('fee_discount_top_up_state', { p_loan_id: loanId });
      if (error) throw new Error(`fee_discount_top_up_state: ${error.message}`);
      if (!data) return null;
      const row = data as TopUpState & { attempt: (Attempt & { nonce: number | string | null }) | null };
      if (row.attempt && row.attempt.nonce !== null) row.attempt.nonce = Number(row.attempt.nonce);
      return row as TopUpState;
   },
   claim: async (loanId, allowance, balance, spender) => {
      const { data, error } = await svc.rpc('fee_discount_claim_top_up', {
         p_loan_id: loanId,
         // USDC base units fit a JS number comfortably at these sizes; cap so a huge allowance can't overflow bigint.
         p_allowance_micros: Number(allowance > 9_000_000_000_000n ? 9_000_000_000_000n : allowance),
         p_balance_micros: Number(balance > 9_000_000_000_000n ? 9_000_000_000_000n : balance),
         p_spender: spender
      });
      if (error) throw new Error(`fee_discount_claim_top_up: ${error.message}`);
      return (data ?? { error: 'claim_failed' }) as ClaimResult;
   },
   saveSigned: async (attemptId, hash, nonce, raw, block) => {
      const { data, error } = await svc.rpc('fee_discount_attempt_signed', {
         p_attempt: attemptId,
         p_tx_hash: hash,
         p_nonce: nonce,
         p_raw_tx: raw,
         p_block: block
      });
      if (error) throw new Error(`fee_discount_attempt_signed: ${error.message}`);
      return data === true;
   },
   result: async (attemptId, outcome, seen, detail, proof) => {
      const { data, error } = await svc.rpc('fee_discount_attempt_result', {
         p_attempt: attemptId,
         p_outcome: outcome,
         p_detail: detail ?? null,
         p_expect_outcome: seen.outcome,
         p_expect_tx_hash: seen.txHash,
         p_proof: proof ?? null
      });
      if (error) return { error: `rpc: ${error.message}` };
      const failed = (data as { error?: string } | null)?.error;
      return failed ? { error: failed } : { ok: true as const };
   },
   explained: async (hash, loanId) => {
      const { data, error } = await svc.rpc('fee_discount_hash_explained', { p_hash: hash, p_loan_id: loanId });
      if (error) throw new Error(`fee_discount_hash_explained: ${error.message}`);
      return data === true;
   },
   needsPerson: async (loanId, note) => {
      const { data, error } = await svc.rpc('fee_discount_needs_person', { p_loan_id: loanId, p_note: note });
      if (error) throw new Error(`fee_discount_needs_person: ${error.message}`);
      return data === true;
   },
   markAlerted: async (loanId, why) => {
      const { data, error } = await svc.rpc('fee_discount_mark_alerted', { p_loan_id: loanId, p_error: why.slice(0, 300) });
      if (error) throw new Error(`fee_discount_mark_alerted: ${error.message}`);
      return data === true;
   }
});

const short = (address: string | null) => (address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '?');
const usd = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '')}`;

// Plain words for the team: why a top-up is waiting.
export const pendingReason = (why: string): string => {
   if (why === 'allowance_low') return 'the approved amount has run out';
   if (why === 'balance_low') return 'the reserve wallet has too little USDC';
   if (why === 'daily_cap') return 'the daily cap was reached';
   if (why === 'over_max') return 'it is above the max for one top-up';
   if (why === 'no_reserve') return 'no reserve wallet is set';
   if (why === 'spender_mismatch') return 'the server wallet is not the approved spender in settings';
   if (why === 'bad_destination') return 'the loan has no lender wallet';
   return why;
};

export const pendingAlertText = (info: {
   trackingId: string | null;
   amount: number;
   destination: string | null;
   why: string;
   txHash?: string | null;
}) =>
   info.why.startsWith('needs a person')
      ? `🧑‍🔧 <b>Fee discount top-up needs a person</b>: ${info.trackingId ?? 'a loan'} is paid by the borrower (they owe nothing more). ` +
        `We can't tell whether our ${usd(info.amount)} reached the lender wallet ${short(info.destination)}: ${info.why.replace(/^needs a person:\s*/, '')}.\n` +
        (info.txHash ? `Look: https://basescan.org/tx/${info.txHash}\n` : '') +
        `Nothing more is sent for this loan until the owner presses "Mark resolved by hand" (Admin → Fee discount reserve).`
      : `⚠️ <b>Fee discount top-up waiting</b>: ${info.trackingId ?? 'a loan'} is paid by the borrower (they owe nothing more), ` +
        `but our ${usd(info.amount)} to the lender wallet ${short(info.destination)} was not sent: ${pendingReason(info.why)}.\n` +
        `It is retried every hour. To send it now: Admin → Fee discount reserve → Send top-up.`;

export const vaultSentAlertText = (info: { trackingId: string | null; amount: number }) =>
   `🏦 <b>Fee discount</b>: ${usd(info.amount)} top-up sent to the lending wallet for ${info.trackingId ?? 'a vault loan'}. ` +
   `Press <b>Pay vault</b> (Admin → Credit line) to close.`;

export const lowReserveAlertText = (leftUsd: number) =>
   `🪙 <b>Fee discount reserve is low</b>: ${usd(leftUsd)} of approved amount left. At $0 no new discounts are offered. ` +
   `Admin → Fee discount reserve → Approve more.`;

export const makeAlerts = (svc: SupabaseClient): TopUpAlerts => {
   const tell = async (text: string, borrowerUserId: string | null) => {
      const chatId = await getSetting(svc, 'kyc_alert_chat_id');
      if (!chatId) return;
      await sendTelegramMessage(chatId, text, borrowerUserId ? { aboutUserIds: [borrowerUserId] } : {}).catch((err) =>
         console.error('[feeDiscount] alert failed', err)
      );
   };
   return {
      pending: async (info) => {
         console.error(JSON.stringify({ evt: 'fee_discount_top_up_pending', loanId: info.loanId, why: info.why }));
         await tell(pendingAlertText(info), info.borrowerUserId);
      },
      sent: async (info) => {
         console.log(JSON.stringify({ evt: 'fee_discount_top_up_sent', loanId: info.loanId, tx: info.txHash, to: info.destination }));
         if (info.vault) await tell(vaultSentAlertText(info), info.borrowerUserId);
         if (info.allowanceLeft === null) return;
         const low = Number.parseFloat(await getSetting(svc, 'fee_discount_low_allowance')) || 5;
         const left = Number(info.allowanceLeft) / 1e6;
         if (left >= low) return;
         const last = Number.parseInt(await getSetting(svc, LOW_ALERT_KEY), 10);
         if (Number.isFinite(last) && Date.now() - last < LOW_ALERT_EVERY_MS) return;
         await svc.from('telegram_bot_settings').upsert({ key: LOW_ALERT_KEY, value: String(Date.now()) }, { onConflict: 'key' });
         await tell(lowReserveAlertText(left), null);
      }
   };
};

export const makeTopUpDeps = (svc: SupabaseClient): TopUpDeps => ({
   store: makeStore(svc),
   chain: makeChain(svc),
   alerts: makeAlerts(svc)
});
