// BitRepo vault reads for the Sunday bills ping (see billsDigest.ts).
import type { VaultRead } from './billsDigest.ts';

/** getLoan for each vault loan on Base. A failed read is left out (that bill just won't show). */
export async function readVaultLoansDue(rpcUrl: string, vaultAddress: string, ids: string[]): Promise<Record<string, VaultRead>> {
   const { createPublicClient, http, parseAbi } = await import('npm:viem@2');
   const { base } = await import('npm:viem@2/chains');
   const client = createPublicClient({ chain: base, transport: http(rpcUrl) });
   const abi = parseAbi([
      'function getLoan(string loanId) view returns (uint256 loanPrincipal, uint256 interest, uint256 dueDate, bool pastDue, uint256 totalDueLeft)'
   ]);
   const out: Record<string, VaultRead> = {};
   await Promise.all(
      ids.map(async (id) => {
         try {
            const [principal, interest, , pastDue, totalDueLeft] = (await client.readContract({
               address: vaultAddress as `0x${string}`,
               abi,
               functionName: 'getLoan',
               args: [id]
            })) as readonly [bigint, bigint, bigint, boolean, bigint];
            const owed = principal + interest;
            out[id] = { pastDue, totalDueLeft, payoff: totalDueLeft > owed ? totalDueLeft : owed };
         } catch {
            /* skipped */
         }
      })
   );
   return out;
}
