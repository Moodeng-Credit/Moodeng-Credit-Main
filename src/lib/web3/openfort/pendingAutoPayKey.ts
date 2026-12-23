import { decodeFunctionData, type Hex, isAddressEqual, parseAbi } from 'viem';
import { entryPoint06Address, getUserOperationHash } from 'viem/account-abstraction';

/**
 * Auto-pay setup is "make the key" + "sign it". The app closed in between = Openfort keeps an unsigned key and
 * refuses a new one ("A registration is pending for this session key address"). The way out is to sign the one it
 * kept. Our server finds it (_shared/pendingAutoPayKey.ts); this file checks it before the wallet signs anything.
 */
export type PendingAutoPayKey = { id: string; owner: string; signableHash: string; userOp: Record<string, unknown> };

export const isPendingRegistrationError = (err: unknown): boolean =>
   /registration is pending/i.test(
      err instanceof Error ? err.message : String((err as { message?: unknown } | null)?.message ?? err ?? '')
   );

const REGISTER_ABI = parseAbi([
   'function registerSessionKey(address key, uint48 validAfter, uint48 validUntil, uint48 limit, address[] whitelist)'
]);

/**
 * The hash to sign, or an error saying what is wrong. Signs only: this wallet registering OUR key for the VAULT alone,
 * still valid. The hash is worked out here from the operation itself, so nothing else can hide behind it.
 */
export const hashOfPendingKey = (
   pending: PendingAutoPayKey,
   want: { wallet: string; sessionKey: string; vault: string; chainId: number },
   now: number = Date.now()
): Hex => {
   const op = pending.userOp as Record<string, string>;
   const sender = op.sender as Hex;
   if (!isAddressEqual(sender, want.wallet as Hex)) throw new Error('pending key: another wallet');
   const { args } = decodeFunctionData({ abi: REGISTER_ABI, data: op.callData as Hex });
   const [key, , validUntil, , whitelist] = args;
   if (!isAddressEqual(key, want.sessionKey as Hex)) throw new Error('pending key: not our key');
   if (whitelist.length !== 1 || !isAddressEqual(whitelist[0], want.vault as Hex)) throw new Error('pending key: not vault only');
   if (validUntil * 1000 <= now) throw new Error('pending key: already ended');
   const hash = getUserOperationHash({
      chainId: want.chainId,
      entryPointAddress: entryPoint06Address,
      entryPointVersion: '0.6',
      userOperation: {
         sender,
         nonce: BigInt(op.nonce),
         initCode: op.initCode as Hex,
         callData: op.callData as Hex,
         callGasLimit: BigInt(op.callGasLimit),
         verificationGasLimit: BigInt(op.verificationGasLimit),
         preVerificationGas: BigInt(op.preVerificationGas),
         maxFeePerGas: BigInt(op.maxFeePerGas),
         maxPriorityFeePerGas: BigInt(op.maxPriorityFeePerGas),
         paymasterAndData: op.paymasterAndData as Hex,
         signature: '0x'
      }
   });
   if (hash.toLowerCase() !== pending.signableHash.toLowerCase()) throw new Error('pending key: the hash is for something else');
   return hash;
};
