import { readContract, sendCalls, waitForCallsStatus, waitForTransactionReceipt, writeContract } from '@wagmi/core';
import { encodeFunctionData, parseAbi } from 'viem';

import { USDC_ADDRESS } from '@/config/loanFundingConfig';
import { ALLOWED_CHAIN_ID, config } from '@/config/wagmiConfig';
import type { Bill } from '@/lib/bills';
import { batchUnsupported, BITREPO_VAULT_ABI, BITREPO_VAULT_ADDRESS, repayVaultLoan, vaultAllowance } from '@/lib/web3/bitrepoVault';
import { ERC20_ABI } from '@/lib/web3/loanManager/abi';

const USDC_TRANSFER_ABI = parseAbi(['function transfer(address to, uint256 amount) returns (bool)']);

export const usdcBalanceOf = async (owner: string): Promise<bigint> =>
   (await readContract(config, {
      address: USDC_ADDRESS as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [owner as `0x${string}`],
      chainId: ALLOWED_CHAIN_ID
   })) as bigint;

/**
 * Pays every bill from the connected wallet. Base Account signs ONCE (approve the vault total, one repay per
 * vault loan, one USDC transfer per person), all or nothing. Wallets that can't batch fall back to one
 * signature per payment. Returns the tx hash per bill key; with the fallback a mid-way failure throws after
 * the payments already sent, which are in `err.paid`.
 */
export async function payBills(owner: string, bills: Bill[]): Promise<Record<string, `0x${string}`>> {
   const vault = bills.filter((b) => b.kind === 'vault');
   const transfers = bills.filter((b) => b.kind !== 'vault');
   const vaultTotal = vault.reduce((s, b) => s + b.amount, 0n);
   const allowance = vault.length ? await vaultAllowance(owner) : 0n;
   const approve =
      vault.length && allowance < vaultTotal
         ? [
              {
                 to: USDC_ADDRESS as `0x${string}`,
                 data: encodeFunctionData({ abi: ERC20_ABI, functionName: 'approve', args: [BITREPO_VAULT_ADDRESS, vaultTotal] })
              }
           ]
         : [];
   const calls = [
      ...approve,
      ...vault.map((b) => ({
         to: BITREPO_VAULT_ADDRESS,
         data: encodeFunctionData({ abi: BITREPO_VAULT_ABI, functionName: 'repay', args: [b.to, b.amount, '0x'] })
      })),
      ...transfers.map((b) => ({
         to: USDC_ADDRESS as `0x${string}`,
         data: encodeFunctionData({ abi: USDC_TRANSFER_ABI, functionName: 'transfer', args: [b.to as `0x${string}`, b.amount] })
      }))
   ];

   try {
      const { id } = await sendCalls(config, { calls, chainId: ALLOWED_CHAIN_ID, forceAtomic: true });
      const result = await waitForCallsStatus(config, { id, timeout: 180_000 });
      if (result.status !== 'success') throw new Error('The payments failed on-chain. Nothing was sent.');
      const hash = result.receipts?.[result.receipts.length - 1]?.transactionHash ?? (id as `0x${string}`);
      return Object.fromEntries(bills.map((b) => [b.key, hash]));
   } catch (err) {
      if (!batchUnsupported(err)) throw err;
   }

   // No batching: one signature per payment, in order. Anything already sent is reported on failure.
   const paid: Record<string, `0x${string}`> = {};
   try {
      for (const b of vault) paid[b.key] = await repayVaultLoan(owner, b.to, b.amount);
      for (const b of transfers) {
         const hash = await writeContract(config, {
            address: USDC_ADDRESS as `0x${string}`,
            abi: USDC_TRANSFER_ABI,
            functionName: 'transfer',
            args: [b.to as `0x${string}`, b.amount],
            chainId: ALLOWED_CHAIN_ID
         });
         const receipt = await waitForTransactionReceipt(config, { hash, chainId: ALLOWED_CHAIN_ID });
         if (receipt.status !== 'success') throw new Error(`The payment to ${b.title} failed on-chain.`);
         paid[b.key] = hash;
      }
   } catch (err) {
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), { paid });
   }
   return paid;
}
