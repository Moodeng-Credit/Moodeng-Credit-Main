// The imperative operations on a borrower's Openfort embedded smart account.
//
// Everything here goes through the Openfort EIP-1193 provider, which is configured with
// `feeSponsorship` (our gas policy) so the borrower never needs ETH — the paymaster covers
// gas, including the very first send that also deploys the smart account. None of it touches
// wagmi/RainbowKit, so the Base rail is untouched.
import { AccountTypeEnum, ChainTypeEnum, type EmbeddedAccount, EmbeddedState, type Provider, RecoveryMethod } from '@openfort/openfort-js';
import {
   type Chain,
   createPublicClient,
   createWalletClient,
   custom,
   erc20Abi,
   fallback,
   http,
   isAddressEqual,
   parseAbi,
   parseUnits,
   recoverMessageAddress
} from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { BASE_RPC_URLS, pickBaseRpcUrl } from '@/lib/web3/baseAlchemy';
import { autoRepaySessionPlan, readRegisteredSession } from '@/lib/web3/openfort/autoRepaySession';
import { getOpenfortClient } from '@/lib/web3/openfort/client';
import { getOpenfortUsdcAddress, OPENFORT_CHAIN_ID, OPENFORT_POLICY_ID } from '@/lib/web3/openfort/config';
import { hashOfPendingKey, isPendingRegistrationError } from '@/lib/web3/openfort/pendingAutoPayKey';
import { InstantWalletReconnectError, isLostSignerError, VaultRepayNotSentError } from '@/lib/web3/openfort/sendErrors';
import { createShieldEncryptionSession, fetchPendingAutoPayKey, prepareInstantWalletGas } from '@/lib/web3/openfort/shieldSession';
import type { WalletSetupPhase } from '@/lib/web3/openfort/walletKit';

// The viem chain the embedded wallet transacts on, resolved from config so test mode (Base
// Sepolia) and prod (Base mainnet) both build a correctly-chained wallet client.
const openfortChain: Chain = OPENFORT_CHAIN_ID === baseSepolia.id ? baseSepolia : base;

// How the wallet reaches Base: our Alchemy endpoint, then public ones (baseAlchemy.ts). The library holds ONE
// url for the life of the tab and every send starts by asking it for the network, so a dead url fails every
// send ("could not detect network": the placeholder key once, the used-up monthly limit on 2026-12-23).
// So the url is checked before the library gets it.
const openfortChains = async (): Promise<Record<number, string> | undefined> =>
   OPENFORT_CHAIN_ID === base.id ? { [base.id]: await pickBaseRpcUrl() } : undefined;

// Dedupe concurrent provisioning: both the connect tap and an on-demand send can trigger it, and
// a rapid connect-then-pay must not mint two Shield sessions or run configure() twice. Callers
// racing while one is in flight share its promise.
let provisionInFlight: Promise<EmbeddedAccount> | null = null;

/**
 * Ensure the signed-in Supabase user has a ready non-custodial smart account and return it.
 * Idempotent: `configure` recovers the user's existing account when there is one, or creates
 * it on first use. Recovery is AUTOMATIC (self-custodial, no password for the user to lose),
 * unlocked by a one-time Shield session minted server-side.
 */
export const provisionEmbeddedWallet = async (onPhase?: (phase: WalletSetupPhase) => void): Promise<EmbeddedAccount> => {
   if (provisionInFlight) return provisionInFlight;

   provisionInFlight = (async () => {
      const openfort = getOpenfortClient();
      onPhase?.('securing');
      const encryptionSession = await createShieldEncryptionSession();
      onPhase?.('creating');
      return openfort.embeddedWallet.configure({
         chainId: OPENFORT_CHAIN_ID,
         chainType: ChainTypeEnum.EVM,
         accountType: AccountTypeEnum.SMART_ACCOUNT,
         recoveryParams: { recoveryMethod: RecoveryMethod.AUTOMATIC, encryptionSession }
      });
   })();

   try {
      return await provisionInFlight;
   } finally {
      provisionInFlight = null;
   }
};

/**
 * Return the ready smart account, provisioning (recovering) it only if the SDK isn't already
 * in the READY state. This lets the send path work after a page reload without another connect
 * tap, and avoids minting a fresh Shield session on every send when one is already live.
 */
export const ensureEmbeddedWalletReady = async (): Promise<EmbeddedAccount> => {
   const openfort = getOpenfortClient();
   const state = await openfort.embeddedWallet.getEmbeddedState();
   if (state === EmbeddedState.READY) {
      return openfort.embeddedWallet.get();
   }
   return provisionEmbeddedWallet();
};

/** Sign a 32-byte hash with their key (as bytes, not as text). */
export const signHashWithEmbeddedWallet = (hash: string): Promise<string> =>
   getOpenfortClient().embeddedWallet.signMessage(hash, { arrayifyMessage: true });

/** The address of a wallet that is already live in this tab, or null. Read-only: never creates or recovers one. */
export const readReadyWalletAddress = async (): Promise<string | null> => {
   const openfort = getOpenfortClient();
   if ((await openfort.embeddedWallet.getEmbeddedState()) !== EmbeddedState.READY) return null;
   return (await openfort.embeddedWallet.get()).address;
};

/** The sponsored EIP-1193 provider for the (already-configured) embedded wallet. */
export const getEmbeddedProvider = async (): Promise<Provider> => {
   const openfort = getOpenfortClient();
   const chains = await openfortChains();
   return openfort.embeddedWallet.getEthereumProvider({
      feeSponsorship: OPENFORT_POLICY_ID || undefined,
      chains,
      // The SDK announces this provider over EIP-6963 by default, so wagmi picked it up as an
      // injected "Openfort" wallet and auto-connected it mid-send. useWalletSync then saw a
      // borrower on a non-Base wallet, toasted "Use your Instant Wallet or a Base Account" at
      // someone already paying from their Instant Wallet, and disconnected it. We only ever use
      // this provider directly, so keep it out of wagmi entirely.
      announceProvider: false
   });
};

// The SDK's logout tears the signer iframe down in the background (its ON_LOGOUT handler isn't
// awaited) and can spend up to its 10s logout RPC flushing the iframe. Rebuilding before that
// finishes would configure against the iframe being destroyed, so wait for it to leave the DOM.
const SIGNER_TEARDOWN_TIMEOUT_MS = 12_000;
const SIGNER_TEARDOWN_POLL_MS = 100;

const waitForSignerTeardown = async (): Promise<void> => {
   if (typeof document === 'undefined') return;
   const deadline = Date.now() + SIGNER_TEARDOWN_TIMEOUT_MS;
   while (document.getElementById('openfort-iframe') && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, SIGNER_TEARDOWN_POLL_MS));
   }
};

// One reset at a time: auto-pay setup in the background and a tap on Pay can both find the signer gone, and a second
// logout would tear down the signer the first one is rebuilding.
let resetInFlight: Promise<void> | null = null;

/**
 * Throw away this tab's Openfort session — the stored account, the third-party login it cached,
 * and the signer iframe with its persisted state — so the next provision starts as clean as a
 * fresh login. That's what got the stuck Safari borrower paid; doing it here means they don't
 * have to find it themselves. Does not touch the wallet itself or the Moodeng session.
 */
const resetEmbeddedSigner = (): Promise<void> => {
   resetInFlight ??= (async () => {
      await getOpenfortClient()
         .auth.logout()
         .catch(() => undefined);
      await waitForSignerTeardown();
   })().finally(() => {
      resetInFlight = null;
   });
   return resetInFlight;
};

const sendUsdcOnce = async ({ to, usdAmount }: { to: string; usdAmount: string }): Promise<`0x${string}`> => {
   const usdc = getOpenfortUsdcAddress();
   if (!usdc) throw new Error('USDC is not configured for the active chain.');

   const account = await ensureEmbeddedWalletReady();
   // Self-paid gas (2026-11-23): when the server says so, the smart account pays its own gas in
   // ETH (the server has just topped it up) instead of Openfort's paymaster. The SDK caches one
   // provider and getEthereumProvider can't clear a policy, so set it on the instance every send.
   const gasMode = await prepareInstantWalletGas();
   const provider = await getEmbeddedProvider();
   (provider as unknown as { updateFeeSponsorship?: (id: string | undefined) => void }).updateFeeSponsorship?.(
      gasMode === 'self' ? undefined : OPENFORT_POLICY_ID || undefined
   );
   const walletClient = createWalletClient({
      account: account.address as `0x${string}`,
      chain: openfortChain,
      transport: custom(provider)
   });

   // USDC is 6 decimals. The provider turns this eth_sendTransaction into an ERC-4337 userOp
   // (paymaster-sponsored, or self-paid in ETH — see above), deploying the account on the first send.
   return walletClient.writeContract({
      address: usdc,
      abi: erc20Abi,
      functionName: 'transfer',
      args: [to as `0x${string}`, parseUnits(usdAmount, 6)]
   });
};

const VAULT_REPAY_ABI = parseAbi([
   'function repay(string loanId, uint256 amount, bytes data)',
   'function getLoan(string loanId) view returns (uint256 loanPrincipal, uint256 interest, uint256 dueDate, bool pastDue, uint256 totalDueLeft)'
]);

// With backups: a failed read here sends a vault loan's repayment to the lending wallet instead of the vault.
const vaultReader = () =>
   createPublicClient({
      chain: openfortChain,
      transport: openfortChain.id === base.id ? fallback(BASE_RPC_URLS.map((url) => http(url))) : http()
   });

/**
 * Whether the vault still owes at least `usdAmount` on this loan. The vault reverts a repay on a loan it
 * already counts as settled and only takes what it's owed, so when it owes less (someone already paid it
 * in from the lending wallet) the repay goes to the lending wallet as before. A failed read says no.
 */
export const vaultOwesAtLeast = async ({
   vault,
   loanId,
   usdAmount
}: {
   vault: string;
   loanId: string;
   usdAmount: string;
}): Promise<boolean> => {
   try {
      const [, , , , totalDueLeft] = await vaultReader().readContract({
         address: vault as `0x${string}`,
         abi: VAULT_REPAY_ABI,
         functionName: 'getLoan',
         args: [loanId]
      });
      return totalDueLeft >= parseUnits(usdAmount, 6);
   } catch {
      return false;
   }
};

/** A wallet client for the next send, gas set up the same way as sendUsdcOnce (paymaster or own ETH). */
const sendingWalletClient = async (address: `0x${string}`) => {
   const gasMode = await prepareInstantWalletGas();
   const provider = await getEmbeddedProvider();
   (provider as unknown as { updateFeeSponsorship?: (id: string | undefined) => void }).updateFeeSponsorship?.(
      gasMode === 'self' ? undefined : OPENFORT_POLICY_ID || undefined
   );
   return createWalletClient({ account: address, chain: openfortChain, transport: custom(provider) });
};

// Repays a BitRepo vault loan straight into the vault: approve exactly the amount (skipped when the
// allowance already covers it, e.g. a retry after the approve landed), then vault.repay(loanId). Two
// sends, each with its own gas prep. Returns the repay tx hash; confirm-loan-payment finds the vault's
// Repaid event for this loan in it.
const repayVaultOnce = async ({
   vault,
   loanId,
   usdAmount
}: {
   vault: string;
   loanId: string;
   usdAmount: string;
}): Promise<`0x${string}`> => {
   const usdc = getOpenfortUsdcAddress();
   if (!usdc) throw new Error('USDC is not configured for the active chain.');
   const account = await ensureEmbeddedWalletReady();
   const owner = account.address as `0x${string}`;
   const spender = vault as `0x${string}`;
   const amount = parseUnits(usdAmount, 6);
   let payer: Awaited<ReturnType<typeof sendingWalletClient>>;
   try {
      const reader = vaultReader();
      const allowance = await reader.readContract({ address: usdc, abi: erc20Abi, functionName: 'allowance', args: [owner, spender] });
      if (allowance < amount) {
         const approver = await sendingWalletClient(owner);
         const approveHash = await approver.writeContract({
            address: usdc,
            abi: erc20Abi,
            functionName: 'approve',
            args: [spender, amount]
         });
         const approved = await reader.waitForTransactionReceipt({ hash: approveHash });
         if (approved.status !== 'success') throw new Error('The approval failed on-chain.');
      }
      payer = await sendingWalletClient(owner);
   } catch (err) {
      throw isLostSignerError(err) ? err : new VaultRepayNotSentError(err);
   }
   return payer.writeContract({ address: spender, abi: VAULT_REPAY_ABI, functionName: 'repay', args: [loanId, amount, '0x'] });
};

/** Like sendUsdcFromEmbeddedWallet (incl. the one lost-signer reset), but pays a vault loan into the vault. */
export const repayVaultFromEmbeddedWallet = async (args: { vault: string; loanId: string; usdAmount: string }): Promise<`0x${string}`> => {
   try {
      return await repayVaultOnce(args);
   } catch (err) {
      if (!isLostSignerError(err)) throw err;
      console.warn('[openfort] signer lost before the vault repay; resetting the wallet session and retrying once', err);
   }
   await resetEmbeddedSigner();
   try {
      return await repayVaultOnce(args);
   } catch (err) {
      throw isLostSignerError(err) ? new InstantWalletReconnectError(err) : err;
   }
};

/**
 * Send USDC from the embedded smart account as a gasless, sponsored userOp.
 * Returns the transaction/userOp hash to store as the loan/withdrawal `hash`, matching
 * the shape the wagmi and Base Pay paths return.
 *
 * If the tab has lost its signer (see sendErrors.ts) the session is reset and the send retried
 * once — safe, because that failure happens before anything is signed or submitted. Still lost
 * after the reset → {@link InstantWalletReconnectError}, so the caller can say what actually helps.
 */
export const sendUsdcFromEmbeddedWallet = async (args: { to: string; usdAmount: string }): Promise<`0x${string}`> => {
   try {
      return await sendUsdcOnce(args);
   } catch (err) {
      if (!isLostSignerError(err)) throw err;
      console.warn('[openfort] signer lost before sending; resetting the wallet session and retrying once', err);
   }

   await resetEmbeddedSigner();
   try {
      return await sendUsdcOnce(args);
   } catch (err) {
      throw isLostSignerError(err) ? new InstantWalletReconnectError(err) : err;
   }
};

/**
 * Ask the server whether this account may use its embedded wallet right now, throwing a
 * WalletGateError (code `CASHOUT_FACE_REQUIRED`) if it may not.
 *
 * Implemented as a Shield-session mint whose result is discarded, deliberately: that mint IS the
 * server-side boundary (openfort-shield-session runs cashout_gate_holds_wallet), so probing it
 * asks the authoritative question instead of duplicating the rule client-side and letting the two
 * drift. Costs one Shield session. The alternative — clearing the signer to force a real
 * re-provision — risks leaving a working wallet unusable if that re-provision then fails, which
 * isn't a trade worth making on a money path.
 *
 * Needed because a signer already READY in this tab never hits the server again, so a warm
 * session would otherwise sail straight past the hold.
 */
export const assertEmbeddedWalletAccess = async (): Promise<void> => {
   await createShieldEncryptionSession();
};

/**
 * Export the embedded wallet's private key so the borrower can leave Moodeng entirely
 * (import into MetaMask/Trust). This is what makes the wallet genuinely self-custodial —
 * surfaced in the wallet settings UI, never logged.
 *
 * Revalidates with the server first. Without that this is a one-tap bypass of every cash-out
 * control: reveal the key, import it into MetaMask, and the money leaves without the withdraw
 * flow — or its face check — ever running.
 */
export const exportEmbeddedPrivateKey = async (): Promise<string> => {
   await assertEmbeddedWalletAccess();
   const openfort = getOpenfortClient();
   return openfort.embeddedWallet.exportPrivateKey();
};

/** Clears the embedded signer + Openfort auth for this device (does not delete the wallet). */
export const logoutEmbeddedWallet = async (): Promise<void> => {
   const openfort = getOpenfortClient();
   await openfort.auth.logout();
};

// Openfort smart account: what a session key may still do (registerSessionKey reverts while validUntil is set).
const SESSION_KEYS_ABI = parseAbi([
   'function sessionKeys(address key) view returns (uint48 validAfter, uint48 validUntil, uint48 limit, bool masterSessionKey, bool whitelisting, address registrarAddress)'
]);

type AutoRepayGrantArgs = {
   vault: string;
   owedUsd: number;
   sessionAddress: string;
   validUntil: Date;
   callLimit: number;
   /** Their saved wallet: never set anything up on a different account. */
   expectedAddress: string;
};
type AutoRepayGrant = { sessionId: string; allowance: number; validUntil: Date };

/** Sign the key Openfort kept from a setup that stopped halfway (pendingAutoPayKey.ts checks it first). */
const finishPendingAutoPayKey = async (args: AutoRepayGrantArgs): Promise<void> => {
   const pending = await fetchPendingAutoPayKey();
   if (!pending) throw new Error('pending key: Openfort shows none');
   const hash = hashOfPendingKey(pending, {
      wallet: args.expectedAddress,
      sessionKey: args.sessionAddress,
      vault: args.vault,
      chainId: openfortChain.id
   });
   const openfort = getOpenfortClient();
   const signature = await openfort.embeddedWallet.signMessage(hash, { hashMessage: true, arrayifyMessage: true });
   const signer = await recoverMessageAddress({ message: { raw: hash }, signature: signature as `0x${string}` });
   if (!isAddressEqual(signer, pending.owner as `0x${string}`)) throw new Error('pending key: signed by another owner');
   await openfort.proxy.sendSignatureSessionRequest(pending.id, signature);
};

/**
 * Auto-pay setup for one vault loan (migration 20261202013000_auto_repay.sql). Runs silently: the wallet is
 * unlocked the same way a send does it (automatic recovery, no prompt), and only if it is the borrower's own:
 *   1. approve the vault for what's still owed (skipped when the allowance already covers it);
 *   2. grant Moodeng's session key an Openfort session that may call the VAULT CONTRACT ONLY, a few times,
 *      until `validUntil`. It can't touch USDC directly, so the most it can ever do with their money is
 *      vault.repay, up to the allowance from step 1. The key is registered once per wallet: a later loan uses
 *      the same registration, and it is renewed when it can't do this loan (autoRepaySession.ts).
 * Returns the session id and how long it lasts. Throws on any failure (the caller records it and tries again another day).
 */
const grantAutoRepaySessionOnce = async (args: AutoRepayGrantArgs): Promise<AutoRepayGrant> => {
   const account = await ensureEmbeddedWalletReady();
   if (account.address.toLowerCase() !== args.expectedAddress.toLowerCase())
      throw new Error('wallet on this device is not their saved wallet');
   if (account.accountType !== AccountTypeEnum.SMART_ACCOUNT) throw new Error(`unsupported account type ${account.accountType}`);
   const usdc = getOpenfortUsdcAddress();
   if (!usdc) throw new Error('USDC is not configured for the active chain.');
   const owner = account.address as `0x${string}`;
   const spender = args.vault as `0x${string}`;
   const amount = parseUnits(args.owedUsd.toFixed(6), 6);

   const reader = vaultReader();
   const allowance = await reader.readContract({ address: usdc, abi: erc20Abi, functionName: 'allowance', args: [owner, spender] });
   if (allowance < amount) {
      const approver = await sendingWalletClient(owner);
      const approveHash = await approver.writeContract({ address: usdc, abi: erc20Abi, functionName: 'approve', args: [spender, amount] });
      const approved = await reader.waitForTransactionReceipt({ hash: approveHash });
      if (approved.status !== 'success') throw new Error('The approval failed on-chain.');
   }

   const allowed = Number(amount > allowance ? amount : allowance) / 1e6;
   const sessionKey = args.sessionAddress as `0x${string}`;
   const registered = async () => {
      // No contract yet = nothing registered. Any other read error must stop here, not look like "nothing there".
      if (!(await reader.getCode({ address: owner }))) return null;
      return readRegisteredSession(
         await reader.readContract({ address: owner, abi: SESSION_KEYS_ABI, functionName: 'sessionKeys', args: [sessionKey] })
      );
   };
   const session = await registered();
   const plan = autoRepaySessionPlan(session, args);
   if (session && plan === 'reuse') return { sessionId: `registered:${sessionKey}`, allowance: allowed, validUntil: session.validUntil };

   // Same gas setup as a send: the session registration is a userOp from their account.
   const gasMode = await prepareInstantWalletGas();
   const provider = await getEmbeddedProvider();
   (provider as unknown as { updateFeeSponsorship?: (id: string | undefined) => void }).updateFeeSponsorship?.(
      gasMode === 'self' ? undefined : OPENFORT_POLICY_ID || undefined
   );
   if (plan === 'renew') {
      try {
         await provider.request({ method: 'wallet_revokePermissions', params: [{ permissionContext: sessionKey }] });
      } catch (err) {
         // Still there and still working for now: better than no auto-pay. Setup renews it once it has ended.
         const left = await registered();
         if (left && left.callsLeft > 0 && left.validUntil.getTime() > Date.now())
            return { sessionId: `registered:${sessionKey}`, allowance: allowed, validUntil: left.validUntil };
         throw err;
      }
      for (let i = 0; i < 10 && (await registered()); i++) await new Promise((r) => setTimeout(r, 2000));
   }
   const expiry = Math.max(3600, Math.floor((args.validUntil.getTime() - Date.now()) / 1000));
   let granted: { permissionsContext?: string } | null;
   try {
      granted = (await provider.request({
         method: 'wallet_grantPermissions',
         params: [
            {
               signer: { type: 'account', data: { id: args.sessionAddress } },
               expiry,
               permissions: [
                  {
                     type: 'contract-call',
                     data: { address: spender, calls: [] },
                     policies: [{ type: { custom: 'call-limit' }, data: { limit: args.callLimit } }]
                  }
               ]
            }
         ]
      })) as { permissionsContext?: string } | null;
   } catch (err) {
      if (!isPendingRegistrationError(err)) throw err;
      let failed: unknown = null;
      await finishPendingAutoPayKey(args).catch((e) => (failed = e));
      // The wallet itself says whether the key is there (another tab may have finished it).
      let now = await registered();
      for (let i = 0; i < 10 && !now && !failed; i++) {
         await new Promise((r) => setTimeout(r, 2000));
         now = await registered();
      }
      if (now && now.callsLeft > 0 && now.validUntil.getTime() > Date.now())
         return { sessionId: `registered:${sessionKey}`, allowance: allowed, validUntil: now.validUntil };
      throw failed ?? new Error('pending key: signed, but not on the wallet yet');
   }
   const sessionId = granted?.permissionsContext ?? '';
   if (!sessionId) throw new Error('Openfort returned no session id');
   return { sessionId, allowance: allowed, validUntil: args.validUntil };
};

/** As above, with one more try after a reset when this tab has lost its signer (nothing was signed then), like a send. */
export const grantAutoRepaySession = async (args: AutoRepayGrantArgs): Promise<AutoRepayGrant> => {
   try {
      return await grantAutoRepaySessionOnce(args);
   } catch (err) {
      if (!isLostSignerError(err)) throw err;
   }
   await resetEmbeddedSigner();
   return grantAutoRepaySessionOnce(args);
};
