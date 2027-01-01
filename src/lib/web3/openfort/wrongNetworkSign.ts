// The part of wrongNetwork.ts that builds, checks and signs the operation. Loaded when they tap "Get my money back".
import { encodeAbiParameters, encodeFunctionData, keccak256, recoverMessageAddress } from 'viem';

import { ensureEmbeddedWalletReady, signHashWithEmbeddedWallet } from '@/lib/web3/openfort/walletKit';
import { callWrongNetwork, type WrongNetworkItem } from '@/lib/web3/openfort/wrongNetwork';

import {
   buildRecoveryOp,
   type Hex,
   isRecoveryChain,
   RECOVERY_CHAINS,
   sameAddress,
   userOpHashV06,
   type UserOpV06,
   type ViemOps
} from '../../../../supabase/functions/_shared/wrongNetworkOp';

const viemOps: ViemOps = { encodeFunctionData, encodeAbiParameters, keccak256 } as unknown as ViemOps;

/** Sign + send the operation that brings one find home. Resolves when the server has sent it. */
export const signAndBringBack = async (item: WrongNetworkItem): Promise<void> => {
   const q = item.quote;
   if (!q || !isRecoveryChain(item.chain)) throw new Error('Please try again in a minute.');
   const chain = RECOVERY_CHAINS[item.chain];

   const account = await ensureEmbeddedWalletReady();
   // Only ever their own address, owned by their own key.
   if (!sameAddress(account.address, item.wallet)) throw new Error('This money is on a different wallet. Our team will help you.');
   if (account.ownerAddress && !q.deployed && !sameAddress(account.ownerAddress, q.owner)) {
      throw new Error('Wallet check failed. Our team will help you.');
   }

   const unsigned: UserOpV06 = buildRecoveryOp(viemOps, {
      chain,
      account: item.wallet as Hex,
      amount: BigInt(q.amount),
      nonce: q.nonce,
      deployed: q.deployed,
      owner: q.owner,
      salt: q.salt,
      gas: q.gas
   });
   const hash = userOpHashV06(viemOps, unsigned, chain.id);
   const signature = (await signHashWithEmbeddedWallet(hash)) as Hex;
   const signer = await recoverMessageAddress({ message: { raw: hash }, signature });
   if (!sameAddress(signer, q.owner)) throw new Error('Wallet check failed. Our team will help you.');

   const r = await callWrongNetwork<{ ok?: boolean; error?: string }>({
      action: 'wrongnet_submit',
      id: item.id,
      op: { ...unsigned, signature }
   });
   if (!r.ok) {
      if (r.error === 'quote_expired' || r.error === 'not_ready') throw new Error('Please tap again.');
      throw new Error('We could not send it yet. Our team has been told and will help you.');
   }
};
