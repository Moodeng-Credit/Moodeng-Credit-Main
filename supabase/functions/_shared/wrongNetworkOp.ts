// Wrong-network recovery: the ONE transaction a borrower's Instant Wallet signs to bring USDC home.
//
// Why this works (checked on-chain 2026-12-02, a borrower's USDC sent from GCrypto on Ethereum):
//   * An Instant Wallet is an Openfort smart account made by OPENFORT_FACTORY through ERC-4337
//     EntryPoint v0.6. The factory, the account code and the EntryPoint sit at the SAME addresses on
//     Ethereum, Polygon, Arbitrum, Optimism and Avalanche (World Chain: we deploy the factory + account code
//     there ourselves, OPENFORT_CONTRACTS below), and the same factory call there gives the
//     SAME address as on Base. So USDC sent "on the wrong network" landed at the borrower's own address;
//     the account just isn't built there yet. Anyone can build it (initCode); only the owner key can move
//     the money.
//   * The owner signs personal_sign(raw userOpHash bytes) — recovered from a real Base userOp — which is
//     Openfort's embeddedWallet.signMessage(hashBytes, { arrayifyMessage: true }).
//   * The money goes home through Circle CCTP v2 (standard finality = no fee): approve + depositForBurn
//     with the mint recipient = the SAME address on Base (domain 6). Our gas wallet then calls
//     receiveMessage on Base and the USDC appears in their Moodeng app.
//
// This file has NO imports so the app (src/lib/web3/openfort/wrongNetwork.ts), the edge function
// (_shared/wrongNetwork.ts) and vitest all use the same code; each passes in its own viem.

export type Hex = `0x${string}`;

export type RecoveryChainKey = 'ethereum' | 'polygon' | 'arbitrum' | 'optimism' | 'avalanche' | 'worldchain';

export type RecoveryChain = {
   key: RecoveryChainKey;
   name: string;
   id: number;
   /** Circle CCTP domain */
   domain: number;
   usdc: Hex;
   native: string;
   rpc: string;
   /** Smallest balance (USDC units, 6 decimals) worth bringing back: below this the gas costs more. */
   minUnits: bigint;
};

export const RECOVERY_CHAINS: Record<RecoveryChainKey, RecoveryChain> = {
   ethereum: {
      key: 'ethereum',
      name: 'Ethereum',
      id: 1,
      domain: 0,
      usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      native: 'ETH',
      rpc: 'https://ethereum-rpc.publicnode.com',
      minUnits: 5_000_000n
   },
   polygon: {
      key: 'polygon',
      name: 'Polygon',
      id: 137,
      domain: 7,
      usdc: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
      native: 'POL',
      rpc: 'https://polygon-bor-rpc.publicnode.com',
      minUnits: 500_000n
   },
   arbitrum: {
      key: 'arbitrum',
      name: 'Arbitrum',
      id: 42161,
      domain: 3,
      usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      native: 'ETH',
      rpc: 'https://arbitrum-one-rpc.publicnode.com',
      minUnits: 500_000n
   },
   optimism: {
      key: 'optimism',
      name: 'Optimism',
      id: 10,
      domain: 2,
      usdc: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
      native: 'ETH',
      rpc: 'https://optimism-rpc.publicnode.com',
      minUnits: 500_000n
   },
   avalanche: {
      key: 'avalanche',
      name: 'Avalanche',
      id: 43114,
      domain: 1,
      usdc: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E',
      native: 'AVAX',
      rpc: 'https://avalanche-c-chain-rpc.publicnode.com',
      minUnits: 500_000n
   },
   // PDAX lists World Chain next to Base (2026-12-03). Circle CCTP v2 is there (domain 14, same contract
   // addresses); the Openfort factory + account code are not, so ensureOpenfortContracts deploys them first.
   worldchain: {
      key: 'worldchain',
      name: 'World Chain',
      id: 480,
      domain: 14,
      usdc: '0x79A02482A880bCE3F13e09Da970dC34db4CD24d1',
      native: 'ETH',
      rpc: 'https://worldchain-mainnet.g.alchemy.com/public',
      minUnits: 500_000n
   }
};

export const isRecoveryChain = (key: unknown): key is RecoveryChainKey => typeof key === 'string' && key in RECOVERY_CHAINS;

export const OPENFORT_FACTORY: Hex = '0x2fcb244d49f712c38109ba0bfc21433a4dd4452d';

/** The standard CREATE2 deployer (same address on every EVM network): salt (32 bytes) + init code in, contract out. */
export const CREATE2_DEPLOYER: Hex = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
/**
 * What an Instant Wallet needs on a network, in deploy order, and the Ethereum transaction that deployed each one
 * through CREATE2_DEPLOYER (checked 2026-12-03). Sending the same input to CREATE2_DEPLOYER on another network
 * gives the same address, so a network without them (World Chain) can get them from us. Account code first: the
 * factory's constructor points at it.
 */
export const OPENFORT_CONTRACTS: { name: string; address: Hex; ethereumTx: Hex }[] = [
   {
      name: 'account code',
      address: '0x6e4a235c5f72a1054abFeb24c7eE6b48AcDe90ab',
      ethereumTx: '0x20230051e7db80cb1ff2a84671e40a09d3d7c3adbcb914f75866a0c18ca04849'
   },
   { name: 'factory', address: OPENFORT_FACTORY, ethereumTx: '0x13ebef690b6e0e5f48338deffdc08ce01a50cbe8eb5b7c6347fbd5a7b6544c71' }
];

/** CREATE2 address of a CREATE2_DEPLOYER call (input = salt ++ init code). Pure. */
export const create2Address = (v: Pick<ViemOps, 'keccak256'>, input: Hex): Hex => {
   const salt = input.slice(2, 66);
   const initHash = v.keccak256(`0x${input.slice(66)}` as Hex).slice(2);
   return `0x${v.keccak256(`0xff${CREATE2_DEPLOYER.slice(2).toLowerCase()}${salt}${initHash}` as Hex).slice(-40)}` as Hex;
};
export const ENTRY_POINT_V06: Hex = '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789';
export const CCTP_TOKEN_MESSENGER_V2: Hex = '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d';
export const CCTP_MESSAGE_TRANSMITTER_V2: Hex = '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64';
export const BASE_DOMAIN = 6;
export const BASE_USDC: Hex = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
/** CCTP v2 "standard" transfer: waits for finality, no fee. */
export const CCTP_STANDARD_FINALITY = 2000;
export const MULTICALL3: Hex = '0xcA11bde05977b3631167028862bE2a173976CA11';

export const ABI = {
   factory: [
      {
         type: 'function',
         name: 'createAccountWithNonce',
         stateMutability: 'nonpayable',
         inputs: [
            { name: '_admin', type: 'address' },
            { name: '_nonce', type: 'bytes32' },
            { name: '_initializeGuardian', type: 'bool' }
         ],
         outputs: [{ name: 'account', type: 'address' }]
      }
   ],
   account: [
      {
         type: 'function',
         name: 'executeBatch',
         stateMutability: 'payable',
         inputs: [
            { name: '_target', type: 'address[]' },
            { name: '_value', type: 'uint256[]' },
            { name: '_calldata', type: 'bytes[]' }
         ],
         outputs: []
      },
      { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] }
   ],
   erc20: [
      {
         type: 'function',
         name: 'approve',
         stateMutability: 'nonpayable',
         inputs: [
            { name: 'spender', type: 'address' },
            { name: 'amount', type: 'uint256' }
         ],
         outputs: [{ name: '', type: 'bool' }]
      },
      {
         type: 'function',
         name: 'balanceOf',
         stateMutability: 'view',
         inputs: [{ name: 'a', type: 'address' }],
         outputs: [{ name: '', type: 'uint256' }]
      }
   ],
   tokenMessenger: [
      {
         type: 'function',
         name: 'depositForBurn',
         stateMutability: 'nonpayable',
         inputs: [
            { name: 'amount', type: 'uint256' },
            { name: 'destinationDomain', type: 'uint32' },
            { name: 'mintRecipient', type: 'bytes32' },
            { name: 'burnToken', type: 'address' },
            { name: 'destinationCaller', type: 'bytes32' },
            { name: 'maxFee', type: 'uint256' },
            { name: 'minFinalityThreshold', type: 'uint32' }
         ],
         outputs: []
      }
   ],
   messageTransmitter: [
      {
         type: 'function',
         name: 'receiveMessage',
         stateMutability: 'nonpayable',
         inputs: [
            { name: 'message', type: 'bytes' },
            { name: 'attestation', type: 'bytes' }
         ],
         outputs: [{ name: 'success', type: 'bool' }]
      }
   ],
   entryPoint: [
      {
         type: 'function',
         name: 'handleOps',
         stateMutability: 'nonpayable',
         inputs: [
            {
               name: 'ops',
               type: 'tuple[]',
               components: [
                  { name: 'sender', type: 'address' },
                  { name: 'nonce', type: 'uint256' },
                  { name: 'initCode', type: 'bytes' },
                  { name: 'callData', type: 'bytes' },
                  { name: 'callGasLimit', type: 'uint256' },
                  { name: 'verificationGasLimit', type: 'uint256' },
                  { name: 'preVerificationGas', type: 'uint256' },
                  { name: 'maxFeePerGas', type: 'uint256' },
                  { name: 'maxPriorityFeePerGas', type: 'uint256' },
                  { name: 'paymasterAndData', type: 'bytes' },
                  { name: 'signature', type: 'bytes' }
               ]
            },
            { name: 'beneficiary', type: 'address' }
         ],
         outputs: []
      },
      { type: 'function', name: 'depositTo', stateMutability: 'payable', inputs: [{ name: 'account', type: 'address' }], outputs: [] },
      {
         type: 'function',
         name: 'balanceOf',
         stateMutability: 'view',
         inputs: [{ name: 'account', type: 'address' }],
         outputs: [{ name: '', type: 'uint256' }]
      },
      {
         type: 'function',
         name: 'getNonce',
         stateMutability: 'view',
         inputs: [
            { name: 'sender', type: 'address' },
            { name: 'key', type: 'uint192' }
         ],
         outputs: [{ name: 'nonce', type: 'uint256' }]
      }
   ]
} as const;

/** The bits of viem we need, passed in so this file stays import-free. */
export type ViemOps = {
   // deno-lint-ignore no-explicit-any
   encodeFunctionData: (args: any) => Hex;
   // deno-lint-ignore no-explicit-any
   encodeAbiParameters: (params: any, values: any) => Hex;
   keccak256: (value: Hex) => Hex;
};

/** Gas numbers the server quotes; the app copies them into the operation unchanged. Decimal strings. */
export type GasQuote = {
   callGasLimit: string;
   verificationGasLimit: string;
   preVerificationGas: string;
   maxFeePerGas: string;
   maxPriorityFeePerGas: string;
};

/** ERC-4337 v0.6 user operation, every number as a 0x hex string (JSON-safe). */
export type UserOpV06 = {
   sender: Hex;
   nonce: Hex;
   initCode: Hex;
   callData: Hex;
   callGasLimit: Hex;
   verificationGasLimit: Hex;
   preVerificationGas: Hex;
   maxFeePerGas: Hex;
   maxPriorityFeePerGas: Hex;
   paymasterAndData: Hex;
   signature: Hex;
};

const toHexNum = (n: bigint | string): Hex => `0x${BigInt(n).toString(16)}` as Hex;
const addressToBytes32 = (a: Hex): Hex => `0x${a.slice(2).toLowerCase().padStart(64, '0')}` as Hex;

export const isAddress = (a: unknown): a is Hex => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
export const isBytes32 = (a: unknown): a is Hex => typeof a === 'string' && /^0x[0-9a-fA-F]{64}$/.test(a);
export const sameAddress = (a: string | null | undefined, b: string | null | undefined) =>
   !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** factory ++ createAccountWithNonce(owner, salt, false): builds the account on a network where it doesn't exist yet. */
export const recoveryInitCode = (v: ViemOps, owner: Hex, salt: Hex): Hex => {
   const data = v.encodeFunctionData({ abi: ABI.factory, functionName: 'createAccountWithNonce', args: [owner, salt, false] });
   return `${OPENFORT_FACTORY.toLowerCase()}${data.slice(2)}` as Hex;
};

/** executeBatch([USDC.approve(messenger, amount), messenger.depositForBurn(amount → same address on Base)]). */
export const recoveryCallData = (v: ViemOps, chain: RecoveryChain, account: Hex, amount: bigint): Hex => {
   const approve = v.encodeFunctionData({ abi: ABI.erc20, functionName: 'approve', args: [CCTP_TOKEN_MESSENGER_V2, amount] });
   const burn = v.encodeFunctionData({
      abi: ABI.tokenMessenger,
      functionName: 'depositForBurn',
      args: [amount, BASE_DOMAIN, addressToBytes32(account), chain.usdc, `0x${'0'.repeat(64)}`, 0n, CCTP_STANDARD_FINALITY]
   });
   return v.encodeFunctionData({
      abi: ABI.account,
      functionName: 'executeBatch',
      args: [
         [chain.usdc, CCTP_TOKEN_MESSENGER_V2],
         [0n, 0n],
         [approve, burn]
      ]
   });
};

/** The unsigned operation. `deployed` = the account already exists on that network (then no initCode). */
export const buildRecoveryOp = (
   v: ViemOps,
   p: {
      chain: RecoveryChain;
      account: Hex;
      amount: bigint;
      nonce: bigint | string;
      deployed: boolean;
      owner: Hex;
      salt: Hex;
      gas: GasQuote;
   }
): UserOpV06 => ({
   sender: p.account,
   nonce: toHexNum(p.nonce),
   initCode: p.deployed ? '0x' : recoveryInitCode(v, p.owner, p.salt),
   callData: recoveryCallData(v, p.chain, p.account, p.amount),
   callGasLimit: toHexNum(p.gas.callGasLimit),
   verificationGasLimit: toHexNum(p.gas.verificationGasLimit),
   preVerificationGas: toHexNum(p.gas.preVerificationGas),
   maxFeePerGas: toHexNum(p.gas.maxFeePerGas),
   maxPriorityFeePerGas: toHexNum(p.gas.maxPriorityFeePerGas),
   paymasterAndData: '0x',
   signature: '0x'
});

/** EntryPoint v0.6 getUserOpHash, computed off-chain. */
export const userOpHashV06 = (v: ViemOps, op: UserOpV06, chainId: number): Hex => {
   const packed = v.encodeAbiParameters(
      ['address', 'uint256', 'bytes32', 'bytes32', 'uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'bytes32'].map((type) => ({
         type
      })),
      [
         op.sender,
         BigInt(op.nonce),
         v.keccak256(op.initCode),
         v.keccak256(op.callData),
         BigInt(op.callGasLimit),
         BigInt(op.verificationGasLimit),
         BigInt(op.preVerificationGas),
         BigInt(op.maxFeePerGas),
         BigInt(op.maxPriorityFeePerGas),
         v.keccak256(op.paymasterAndData)
      ]
   );
   return v.keccak256(
      v.encodeAbiParameters(
         [{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }],
         [v.keccak256(packed), ENTRY_POINT_V06, BigInt(chainId)]
      )
   );
};

/** What the EntryPoint takes up front: (call + verification + preVerification gas) × max fee. */
export const requiredPrefund = (
   op: Pick<UserOpV06, 'callGasLimit' | 'verificationGasLimit' | 'preVerificationGas' | 'maxFeePerGas'>
): bigint => (BigInt(op.callGasLimit) + BigInt(op.verificationGasLimit) + BigInt(op.preVerificationGas)) * BigInt(op.maxFeePerGas);

/**
 * Gas limit for our handleOps transaction. EntryPoint v0.6 spends up to verificationGasLimit validating (deploying a
 * new account), then reverts the WHOLE transaction with "AA95 out of gas" unless callGasLimit + verificationGasLimit
 * + 5000 is still left. A fixed 800k did exactly that for every not-yet-deployed account (650k + 300k): ours
 * reverted, our signed op was then public, and another bundler landed it a block later (2026-12-02 and 12-03).
 * Only the gas used is paid, so the limit leaves room for the worst case.
 */
export const HANDLE_OPS_OVERHEAD = 250_000n;
export const handleOpsGas = (op: Pick<UserOpV06, 'callGasLimit' | 'verificationGasLimit' | 'preVerificationGas'>): bigint =>
   BigInt(op.verificationGasLimit) * 2n + BigInt(op.callGasLimit) + BigInt(op.preVerificationGas) + HANDLE_OPS_OVERHEAD;

/** USDC units (6 decimals) as dollars, e.g. 16654800n → "16.65". */
export const usdcText = (units: bigint | string | number): string => (Number(BigInt(units)) / 1e6).toFixed(2);
