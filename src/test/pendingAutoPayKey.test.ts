import type * as Viem from 'viem';
import { encodeFunctionData, type Hex, parseAbi } from 'viem';
import { entryPoint06Address, getUserOperationHash } from 'viem/account-abstraction';
import { privateKeyToAccount } from 'viem/accounts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { hashOfPendingKey, isPendingRegistrationError, type PendingAutoPayKey } from '@/lib/web3/openfort/pendingAutoPayKey';

// Made-up wallet, key and owner.
const hex = (b: string, n = 20) => `0x${b.repeat(n)}` as Hex;
const WALLET = hex('22');
const KEY = hex('11');
const VAULT = hex('77');
const owner = privateKeyToAccount(hex('5a', 32));
const stranger = privateKeyToAccount(hex('5b', 32));
const later = Math.floor(Date.now() / 1000) + 60 * 86_400;
const abi = parseAbi([
   'function registerSessionKey(address key, uint48 validAfter, uint48 validUntil, uint48 limit, address[] whitelist)',
   'function transfer(address to, uint256 amount)'
]);

const pendingKey = (o: { sender?: Hex; key?: Hex; list?: Hex[]; until?: number; callData?: Hex } = {}): PendingAutoPayKey => {
   const op = {
      sender: o.sender ?? WALLET,
      nonce: '0x1a0000000000000000',
      initCode: '0x',
      callData:
         o.callData ??
         encodeFunctionData({ abi, functionName: 'registerSessionKey', args: [o.key ?? KEY, 1, o.until ?? later, 4, o.list ?? [VAULT]] }),
      callGasLimit: '0x22b9d',
      verificationGasLimit: '0x14e11',
      preVerificationGas: '0xceec',
      maxFeePerGas: '0x813df0',
      maxPriorityFeePerGas: '0x127690',
      paymasterAndData: '0x',
      signature: ''
   };
   const n = (k: keyof typeof op) => BigInt(op[k]);
   const signableHash = getUserOperationHash({
      chainId: 8453,
      entryPointAddress: entryPoint06Address,
      entryPointVersion: '0.6',
      userOperation: {
         sender: op.sender,
         nonce: n('nonce'),
         initCode: '0x',
         callData: op.callData,
         callGasLimit: n('callGasLimit'),
         verificationGasLimit: n('verificationGasLimit'),
         preVerificationGas: n('preVerificationGas'),
         maxFeePerGas: n('maxFeePerGas'),
         maxPriorityFeePerGas: n('maxPriorityFeePerGas'),
         paymasterAndData: '0x',
         signature: '0x'
      }
   });
   return { id: 'ses_1', owner: owner.address, signableHash, userOp: op };
};
const want = { wallet: WALLET, sessionKey: KEY, vault: VAULT, chainId: 8453 };

const h = vi.hoisted(() => ({
   request: vi.fn(),
   signMessage: vi.fn(),
   submit: vi.fn(),
   logout: vi.fn(),
   pending: vi.fn(),
   read: vi.fn(),
   onChain: [0, 0, 0] as [number, number, number]
}));

vi.mock('viem', async (orig) => ({
   ...(await orig<typeof Viem>()),
   createPublicClient: () => ({
      getCode: () => Promise.resolve('0x01'),
      readContract: ({ functionName }: { functionName: string }) =>
         functionName === 'allowance' ? h.read() : Promise.resolve([...h.onChain, false, true, '0x0'])
   })
}));
vi.mock('@/lib/web3/baseAlchemy', () => ({ BASE_RPC_URLS: ['http://x.test'], pickBaseRpcUrl: () => Promise.resolve('http://x.test') }));
vi.mock('@/lib/web3/openfort/config', () => ({
   getOpenfortUsdcAddress: () => `0x${'99'.repeat(20)}`,
   OPENFORT_CHAIN_ID: 8453,
   OPENFORT_POLICY_ID: undefined
}));
vi.mock('@/lib/web3/openfort/shieldSession', () => ({
   createShieldEncryptionSession: () => Promise.resolve('s'),
   prepareInstantWalletGas: () => Promise.resolve('self'),
   fetchPendingAutoPayKey: h.pending
}));
vi.mock('@/lib/web3/openfort/client', async () => {
   const { AccountTypeEnum, EmbeddedState } = await import('@openfort/openfort-js');
   return {
      getOpenfortClient: () => ({
         auth: { logout: h.logout },
         proxy: { sendSignatureSessionRequest: h.submit },
         embeddedWallet: {
            getEmbeddedState: () => Promise.resolve(EmbeddedState.READY),
            get: () => Promise.resolve({ address: `0x${'22'.repeat(20)}`, accountType: AccountTypeEnum.SMART_ACCOUNT }),
            getEthereumProvider: () => Promise.resolve({ request: h.request, updateFeeSponsorship: () => undefined }),
            signMessage: h.signMessage
         }
      })
   };
});

const setUp = async () => {
   const { grantAutoRepaySession } = await import('@/lib/web3/openfort/embeddedWallet');
   return grantAutoRepaySession({
      vault: VAULT,
      owedUsd: 16.5,
      sessionAddress: KEY,
      validUntil: new Date(later * 1000),
      callLimit: 4,
      expectedAddress: WALLET
   });
};
const PENDING = new Error('A registration is pending for this session key address.');

describe('what may be signed', () => {
   it('knows the error', () => {
      expect(isPendingRegistrationError(PENDING)).toBe(true);
      expect(isPendingRegistrationError(new Error('execution reverted: SessionKey already registered'))).toBe(false);
   });
   it('our key, their wallet, the vault only', () => {
      const p = pendingKey();
      expect(hashOfPendingKey(p, want)).toBe(p.signableHash);
   });
   it('nothing else', () => {
      expect(() => hashOfPendingKey(pendingKey({ sender: hex('23') }), want)).toThrow('another wallet');
      expect(() => hashOfPendingKey(pendingKey({ key: hex('12') }), want)).toThrow('not our key');
      expect(() => hashOfPendingKey(pendingKey({ list: [] }), want)).toThrow('not vault only');
      expect(() => hashOfPendingKey(pendingKey({ list: [VAULT, hex('78')] }), want)).toThrow('not vault only');
      expect(() => hashOfPendingKey(pendingKey({ until: 1000 }), want)).toThrow('already ended');
      // a money transfer dressed up as a key
      const transfer = encodeFunctionData({ abi, functionName: 'transfer', args: [hex('66'), 5n] });
      expect(() => hashOfPendingKey(pendingKey({ callData: transfer }), want)).toThrow();
      // the right operation with the hash of another one
      const p = { ...pendingKey(), signableHash: pendingKey({ callData: transfer }).signableHash };
      expect(() => hashOfPendingKey(p, want)).toThrow('something else');
   });
});

describe('auto-pay setup that stopped halfway', () => {
   beforeEach(() => {
      vi.clearAllMocks();
      h.onChain = [0, 0, 0];
      h.read.mockResolvedValue(16_500_000n);
      h.logout.mockResolvedValue(undefined);
      h.pending.mockResolvedValue(pendingKey());
      h.signMessage.mockImplementation((hash: Hex) => owner.signMessage({ message: { raw: hash } }));
      h.submit.mockImplementation(() => {
         h.onChain = [1, later, 4];
         return Promise.resolve({});
      });
   });

   it('signs the key Openfort kept and reports it set up', async () => {
      h.request.mockRejectedValue(PENDING);
      const r = await setUp();
      expect(h.submit).toHaveBeenCalledTimes(1);
      expect(h.submit.mock.calls[0][0]).toBe('ses_1');
      expect(r).toEqual({ sessionId: `registered:${KEY}`, allowance: 16.5, validUntil: new Date(later * 1000) });
   });
   it('never submits a signature from another owner', async () => {
      h.request.mockRejectedValue(PENDING);
      h.signMessage.mockImplementation((hash: Hex) => stranger.signMessage({ message: { raw: hash } }));
      await expect(setUp()).rejects.toThrow('another owner');
      expect(h.submit).not.toHaveBeenCalled();
   });
   it('Openfort refuses the signature: the reason is kept for us', async () => {
      h.request.mockRejectedValue(PENDING);
      h.submit.mockRejectedValue(new Error('409 conflict'));
      await expect(setUp()).rejects.toThrow('409 conflict');
   });
   it('a normal setup never looks for a kept key', async () => {
      h.request.mockResolvedValue({ permissionsContext: 'ses_new' });
      expect((await setUp()).sessionId).toBe('ses_new');
      expect(h.pending).not.toHaveBeenCalled();
   });
   it('lost wallet connection: resets and tries once more, only once', async () => {
      h.request.mockRejectedValueOnce(new Error('Signer is not configured')).mockResolvedValue({ permissionsContext: 'ses_new' });
      expect((await setUp()).sessionId).toBe('ses_new');
      expect(h.logout).toHaveBeenCalledTimes(1);
      h.request.mockReset().mockRejectedValue(new Error('Signer is not configured'));
      await expect(setUp()).rejects.toThrow('Signer is not configured');
      expect(h.request).toHaveBeenCalledTimes(2);
   });
   it('any other failure is not retried', async () => {
      h.request.mockRejectedValue(new Error('Request aborted'));
      await expect(setUp()).rejects.toThrow('Request aborted');
      expect(h.request).toHaveBeenCalledTimes(1);
      expect(h.logout).not.toHaveBeenCalled();
   });
});
