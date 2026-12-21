import { decodeFunctionData, encodeAbiParameters, encodeFunctionData, getContractAddress, keccak256, recoverMessageAddress } from 'viem';
import { getUserOperationHash } from 'viem/account-abstraction';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';

import {
   ABI,
   BASE_DOMAIN,
   buildRecoveryOp,
   CCTP_STANDARD_FINALITY,
   CCTP_TOKEN_MESSENGER_V2,
   create2Address,
   CREATE2_DEPLOYER,
   ENTRY_POINT_V06,
   handleOpsGas,
   OPENFORT_FACTORY,
   RECOVERY_CHAINS,
   recoveryInitCode,
   requiredPrefund,
   usdcText,
   userOpHashV06,
   type ViemOps
} from '../../supabase/functions/_shared/wrongNetworkOp';

const v = { encodeFunctionData, encodeAbiParameters, keccak256 } as unknown as ViemOps;
const ACCOUNT = '0x1111111111111111111111111111111111111111' as const;
const SALT = `0x${'ab'.repeat(32)}` as const;
const GAS = {
   callGasLimit: '300000',
   verificationGasLimit: '650000',
   preVerificationGas: '60000',
   maxFeePerGas: '2000000000',
   maxPriorityFeePerGas: '100000000'
};

describe('wrong-network recovery operation', () => {
   const owner = privateKeyToAccount(generatePrivateKey());
   const op = buildRecoveryOp(v, {
      chain: RECOVERY_CHAINS.ethereum,
      account: ACCOUNT,
      amount: 16_654_800n,
      nonce: 0n,
      deployed: false,
      owner: owner.address,
      salt: SALT,
      gas: GAS
   });

   it('builds the account with the Openfort factory, owner and salt', () => {
      const initCode = recoveryInitCode(v, owner.address, SALT);
      expect(initCode.slice(0, 42)).toBe(OPENFORT_FACTORY.toLowerCase());
      const args = decodeFunctionData({ abi: ABI.factory, data: `0x${initCode.slice(42)}` }).args;
      expect(args[0].toLowerCase()).toBe(owner.address.toLowerCase());
      expect(args[1]).toBe(SALT);
      expect(op.initCode).toBe(initCode);
   });

   it('only approves + burns their USDC to the SAME address on Base', () => {
      const batch = decodeFunctionData({ abi: ABI.account, data: op.callData });
      expect(batch.functionName).toBe('executeBatch');
      const [targets, values, calls] = batch.args as unknown as [string[], bigint[], `0x${string}`[]];
      expect(targets.map((t) => t.toLowerCase())).toEqual([
         RECOVERY_CHAINS.ethereum.usdc.toLowerCase(),
         CCTP_TOKEN_MESSENGER_V2.toLowerCase()
      ]);
      expect(values).toEqual([0n, 0n]);
      const approve = decodeFunctionData({ abi: ABI.erc20, data: calls[0] }).args as unknown as [string, bigint];
      expect(approve[0].toLowerCase()).toBe(CCTP_TOKEN_MESSENGER_V2.toLowerCase());
      expect(approve[1]).toBe(16_654_800n);
      const burn = decodeFunctionData({ abi: ABI.tokenMessenger, data: calls[1] }).args as unknown as [
         bigint,
         number,
         string,
         string,
         string,
         bigint,
         number
      ];
      expect(burn[0]).toBe(16_654_800n);
      expect(burn[1]).toBe(BASE_DOMAIN);
      expect(burn[2]).toBe(`0x${ACCOUNT.slice(2).padStart(64, '0')}`);
      expect(burn[3].toLowerCase()).toBe(RECOVERY_CHAINS.ethereum.usdc.toLowerCase());
      expect(burn[5]).toBe(0n); // no fee
      expect(burn[6]).toBe(CCTP_STANDARD_FINALITY);
   });

   it('drops initCode once the account exists there', () => {
      const deployedOp = buildRecoveryOp(v, {
         chain: RECOVERY_CHAINS.polygon,
         account: ACCOUNT,
         amount: 1n,
         nonce: 3n,
         deployed: true,
         owner: owner.address,
         salt: SALT,
         gas: GAS
      });
      expect(deployedOp.initCode).toBe('0x');
      expect(deployedOp.nonce).toBe('0x3');
   });

   it('hashes exactly like viem’s EntryPoint v0.6 hash, and the owner signature recovers', async () => {
      const ours = userOpHashV06(v, op, 1);
      const viems = getUserOperationHash({
         chainId: 1,
         entryPointAddress: ENTRY_POINT_V06,
         entryPointVersion: '0.6',
         userOperation: {
            sender: op.sender,
            nonce: BigInt(op.nonce),
            initCode: op.initCode,
            callData: op.callData,
            callGasLimit: BigInt(op.callGasLimit),
            verificationGasLimit: BigInt(op.verificationGasLimit),
            preVerificationGas: BigInt(op.preVerificationGas),
            maxFeePerGas: BigInt(op.maxFeePerGas),
            maxPriorityFeePerGas: BigInt(op.maxPriorityFeePerGas),
            paymasterAndData: '0x',
            signature: '0x'
         }
      });
      expect(ours).toBe(viems);
      const signature = await owner.signMessage({ message: { raw: ours } });
      expect(await recoverMessageAddress({ message: { raw: ours }, signature })).toBe(owner.address);
      // Different chain = different hash: a signature for Ethereum can't be replayed on Polygon.
      expect(userOpHashV06(v, op, 137)).not.toBe(ours);
   });

   it('prefund = all gas limits × max fee', () => {
      expect(requiredPrefund(op)).toBe((300_000n + 650_000n + 60_000n) * 2_000_000_000n);
      expect(usdcText(16_654_800n)).toBe('16.65');
   });
});

describe('setting up a network without the Openfort contracts (World Chain)', () => {
   it('create2Address = CREATE2 of the standard deployer for salt ++ init code', () => {
      const salt = `0x${'05'.repeat(32)}` as const;
      const init = '0x6080604052348015600f57600080fd5b50603f80601d6000396000f3fe' as const;
      const expected = getContractAddress({ opcode: 'CREATE2', from: CREATE2_DEPLOYER, salt, bytecode: init });
      expect(create2Address(v, `${salt}${init.slice(2)}`).toLowerCase()).toBe(expected.toLowerCase());
   });
   it('World Chain is a recovery network on CCTP domain 14', () => {
      expect(RECOVERY_CHAINS.worldchain).toMatchObject({ id: 480, domain: 14, native: 'ETH' });
   });
});

describe('handleOpsGas: our bundle never runs out of gas before the call (AA95)', () => {
   // EntryPoint v0.6: after validation (up to verificationGasLimit), it needs callGasLimit + verificationGasLimit + 5000
   // left or the whole handleOps reverts. 2026-12-03: a fixed 800k reverted for a new account, another bundler landed it.
   const need = (g: { callGasLimit: string; verificationGasLimit: string }) =>
      BigInt(g.verificationGasLimit) + BigInt(g.callGasLimit) + BigInt(g.verificationGasLimit) + 5000n;
   it('new account (650k verify + 300k call): well above what the EntryPoint demands, and above the old 800k', () => {
      const g = { callGasLimit: '300000', verificationGasLimit: '650000', preVerificationGas: '60000' };
      expect(handleOpsGas(g)).toBeGreaterThan(need(g) + 100_000n);
      expect(handleOpsGas(g)).toBeGreaterThan(800_000n);
      expect(handleOpsGas(g)).toBeLessThan(3_000_000n);
   });
   it('deployed account (150k verify): still covered', () => {
      const g = { callGasLimit: '300000', verificationGasLimit: '150000', preVerificationGas: '60000' };
      expect(handleOpsGas(g)).toBeGreaterThan(need(g) + 100_000n);
   });
});
