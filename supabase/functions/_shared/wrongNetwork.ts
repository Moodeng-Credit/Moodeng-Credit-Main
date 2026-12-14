// Wrong-network recovery, server side (runs inside openfort-shield-session; the project is at its edge-function cap).
//
//   scan   (cron, every 15 min): every Instant Wallet with a live loan is checked for USDC on Ethereum, Polygon,
//          Arbitrum, Optimism, Avalanche and World Chain. A find becomes a wrong_network_funds row, a team Telegram alert and
//          (when the switch is on for them) a Messenger nudge to tap "Get my money back" in the app.
//   quote  (borrower, from the dashboard card): fresh balance, nonce and gas for each find. The app builds the
//          operation itself (_shared/wrongNetworkOp.ts) and signs it with their key.
//   submit (borrower): we rebuild the operation, refuse anything that differs, check the signature, then our gas
//          wallet pays: EntryPoint.depositTo(their account) + handleOps. The USDC is burned toward Base.
//   finish (cron): when Circle's attestation is ready our gas wallet calls receiveMessage on Base and the USDC lands
//          in their Moodeng app.
//
// Switch: telegram_bot_settings.wrong_network_recovery {"mode":"off"|"test"|"on","user_ids":[...],"scan":true}
//   scan:false stops the hourly look; mode decides who sees the card / gets the Messenger nudge / may submit.
//   Team alerts go out for every find while scan is on.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { supabaseTurnStore, takeTurn } from './gasWalletTurn.ts';
import { getGasAccount } from './selfGas.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import {
   ABI,
   BASE_USDC,
   buildRecoveryOp,
   CCTP_MESSAGE_TRANSMITTER_V2,
   CREATE2_DEPLOYER,
   create2Address,
   ENTRY_POINT_V06,
   type GasQuote,
   handleOpsGas,
   type Hex,
   isAddress,
   isBytes32,
   isRecoveryChain,
   MULTICALL3,
   OPENFORT_CONTRACTS,
   OPENFORT_FACTORY,
   RECOVERY_CHAINS,
   type RecoveryChain,
   type RecoveryChainKey,
   requiredPrefund,
   sameAddress,
   usdcText,
   userOpHashV06,
   type UserOpV06,
   type ViemOps
} from './wrongNetworkOp.ts';

const SETTING_KEY = 'wrong_network_recovery';
const BASE_RPC = 'https://base-rpc.publicnode.com';
const OPEN_STATUSES = ['found', 'quoted', 'sending', 'burned'];
const QUOTE_TTL_MS = 15 * 60 * 1000;
const APP_URL = 'https://moodeng.app/dashboard';

// Gas for one recovery: deploy the account + approve + depositForBurn. Measured with simulateHandleOp on
// Ethereum (2026-12-03: deploy+verify used ~436k, call well under 300k); limits leave headroom. Unused prefund stays as the account's EntryPoint deposit.
const GAS_LIMITS = { call: 300_000n, verifyNew: 650_000n, verifyDeployed: 150_000n, preVerification: 60_000n };
const PRIORITY_FEE: Record<RecoveryChainKey, bigint> = {
   ethereum: 100_000_000n, // 0.1 gwei
   polygon: 30_000_000_000n, // 30 gwei (Polygon's minimum tip)
   arbitrum: 0n,
   optimism: 1_000_000n,
   avalanche: 1_000_000_000n,
   worldchain: 1_000_000n
};
// Our handleOps gas limit comes from the op itself (handleOpsGas in wrongNetworkOp.ts): a fixed 800k made every
// not-yet-deployed account revert with AA95 out of gas.
// How far past our failed try to look for the same op landing in someone else's bundle. Public RPCs refuse
// log ranges far behind the head, and the copy lands within a few blocks anyway.
const LANDED_LOOKAHEAD = 1_000n;

export type WrongNetConfig = { mode: 'off' | 'test' | 'on'; userIds: string[]; scan: boolean };

export const parseWrongNetConfig = (raw: string | null | undefined): WrongNetConfig => {
   let j: Record<string, unknown> = {};
   try {
      const parsed = JSON.parse(raw ?? '');
      if (parsed && typeof parsed === 'object') j = parsed as Record<string, unknown>;
   } catch {
      // missing/broken → off, but still scan (team alerts only)
   }
   const mode = j.mode === 'on' || j.mode === 'test' ? j.mode : 'off';
   return {
      mode,
      userIds: Array.isArray(j.user_ids) ? j.user_ids.filter((id): id is string => typeof id === 'string') : [],
      scan: j.scan !== false
   };
};

export const userEnabled = (cfg: WrongNetConfig, userId: string) =>
   cfg.mode === 'on' || (cfg.mode === 'test' && cfg.userIds.includes(userId));

type Row = {
   id: string;
   user_id: string;
   wallet: string;
   chain: RecoveryChainKey;
   amount_units: string | number;
   status: string;
   quote: Quote | null;
   quoted_at: string | null;
   burn_tx: string | null;
   tries: number;
   user_notified_at: string | null;
};

type Quote = { amount: string; nonce: string; deployed: boolean; owner: Hex; salt: Hex; gas: GasQuote };

const ZERO32: Hex = `0x${'0'.repeat(64)}`;

/**
 * Owner key + factory salt of their Instant Wallet, from Openfort's API (same as the Base deployment's initCode),
 * then proved: the factory on THIS network must give exactly their address for that owner + salt. Already built
 * there → the on-chain owner() is the answer.
 */
// deno-lint-ignore no-explicit-any
const accountSetup = async (svc: SupabaseClient, client: any, account: Hex, deployed: boolean): Promise<{ owner: Hex; salt: Hex }> => {
   if (deployed) {
      const owner = (await client.readContract({ address: account, abi: ABI.account, functionName: 'owner' })) as Hex;
      return { owner, salt: ZERO32 };
   }
   const { data: secretJson } = await svc.rpc('openfort_payout_secret');
   const secretKey = String((typeof secretJson === 'string' ? JSON.parse(secretJson) : secretJson)?.secretKey ?? '');
   if (!secretKey) throw new Error('openfort secret missing');
   // Openfort's address filter is case-sensitive: our rows store the wallet lowercase, so send the checksummed form.
   const { getAddress } = await loadViem();
   const res = await fetch(`https://api.openfort.io/v2/accounts?address=${getAddress(account)}&limit=5`, {
      headers: { Authorization: `Bearer ${secretKey}` }
   });
   if (!res.ok) throw new Error(`openfort accounts ${res.status}`);
   const j = (await res.json()) as {
      data?: { address?: string; ownerAddress?: string; smartAccount?: { salt?: string; factoryAddress?: string } }[];
   };
   const a = (j.data ?? []).find((x) => sameAddress(x.address, account));
   const owner = a?.ownerAddress;
   const salt = a?.smartAccount?.salt;
   if (!isAddress(owner) || !isBytes32(salt) || !sameAddress(a?.smartAccount?.factoryAddress, OPENFORT_FACTORY)) {
      throw new Error('openfort account setup not found');
   }
   const { result } = await client.simulateContract({
      address: OPENFORT_FACTORY,
      abi: ABI.factory,
      functionName: 'createAccountWithNonce',
      args: [owner, salt, false]
   });
   if (!sameAddress(result as string, account)) throw new Error('factory gives a different address');
   return { owner, salt };
};

const getSetting = async (svc: SupabaseClient, key: string): Promise<string> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return ((data as { value?: string } | null)?.value ?? '').trim();
};

const loadViem = async () => {
   const viem = await import('npm:viem@2');
   return viem;
};

const publicClientFor = async (rpc: string) => {
   const viem = await loadViem();
   return viem.createPublicClient({ transport: viem.http(rpc, { timeout: 20_000 }) });
};

const teamChat = (svc: SupabaseClient) => getSetting(svc, 'kyc_alert_chat_id');

const teamAlert = async (svc: SupabaseClient, text: string, userId?: string) => {
   const chatId = await teamChat(svc);
   if (!chatId) return;
   await sendTelegramMessage(chatId, text, userId ? { aboutUserIds: [userId] } : {}).catch((err) =>
      console.error('[wrongNetwork] team alert failed', err)
   );
};

const userLabel = async (svc: SupabaseClient, userId: string) => {
   const { data } = await svc.from('users').select('username, email, messenger_psid').eq('id', userId).maybeSingle();
   const u = (data ?? {}) as { username?: string | null; email?: string | null; messenger_psid?: string | null };
   return { label: u.username ? `@${u.username}` : (u.email ?? userId), psid: u.messenger_psid ?? null };
};

/** Native balance of the gas wallet on each network (and Base), for alerts and the status call. */
export const relayerBalances = async (svc: SupabaseClient) => {
   const viem = await loadViem();
   const account = await getGasAccount(svc);
   const out: Record<string, string> = {};
   for (const c of [...Object.values(RECOVERY_CHAINS), { key: 'base', rpc: BASE_RPC, native: 'ETH' }]) {
      try {
         const client = await publicClientFor(c.rpc);
         out[c.key] = `${viem.formatEther(await client.getBalance({ address: account.address }))} ${c.native}`;
      } catch {
         out[c.key] = '?';
      }
   }
   return { address: account.address, balances: out };
};

// ── scan ─────────────────────────────────────────────────────────────────────────────

const balancesOn = async (chain: RecoveryChain, wallets: Hex[]): Promise<Map<string, bigint>> => {
   const viem = await loadViem();
   const client = await publicClientFor(chain.rpc);
   const out = new Map<string, bigint>();
   for (let i = 0; i < wallets.length; i += 300) {
      const slice = wallets.slice(i, i + 300);
      const res = await client.multicall({
         multicallAddress: MULTICALL3,
         allowFailure: true,
         contracts: slice.map((w) => ({ address: chain.usdc, abi: ABI.erc20, functionName: 'balanceOf', args: [w] }) as const)
      });
      res.forEach((r, j) => {
         if (r.status === 'success') out.set(slice[j].toLowerCase(), r.result as bigint);
      });
   }
   void viem;
   return out;
};

export const scanWrongNetwork = async (svc: SupabaseClient) => {
   const cfg = parseWrongNetConfig(await getSetting(svc, SETTING_KEY));
   if (!cfg.scan) return { skipped: 'scan off' };
   const { data: cands, error } = await svc.rpc('wrongnet_candidates');
   if (error) throw new Error(`wrongnet_candidates: ${error.message}`);
   const people = ((cands ?? []) as { user_id: string; wallet: string }[]).filter((c) => isAddress(c.wallet));
   const byWallet = new Map(people.map((p) => [p.wallet.toLowerCase(), p.user_id]));
   const wallets = [...byWallet.keys()] as Hex[];

   const { data: openRows } = await svc.from('wrong_network_funds').select('*').in('status', OPEN_STATUSES);
   const open = new Map(((openRows ?? []) as Row[]).map((r) => [`${r.wallet.toLowerCase()}|${r.chain}`, r]));

   const found: string[] = [];
   const errors: string[] = [];
   for (const chain of Object.values(RECOVERY_CHAINS)) {
      let bal: Map<string, bigint>;
      try {
         bal = await balancesOn(chain, wallets);
      } catch (err) {
         errors.push(`${chain.key}: ${err instanceof Error ? err.message : String(err)}`);
         continue;
      }
      for (const wallet of wallets) {
         const amount = bal.get(wallet) ?? 0n;
         const key = `${wallet}|${chain.key}`;
         const row = open.get(key);
         if (row) {
            if (row.status === 'found' || row.status === 'quoted') {
               if (amount < chain.minUnits) {
                  if (!(await reconcileMissing(svc, chain, row)))
                     await svc
                        .from('wrong_network_funds')
                        .update({ status: 'gone', updated_at: new Date().toISOString() })
                        .eq('id', row.id);
               } else if (amount.toString() !== String(row.amount_units)) {
                  await svc
                     .from('wrong_network_funds')
                     .update({ amount_units: amount.toString(), last_seen_at: new Date().toISOString() })
                     .eq('id', row.id);
               }
            }
            continue;
         }
         if (amount < chain.minUnits) continue;
         const userId = byWallet.get(wallet)!;
         const { data: inserted, error: insErr } = await svc
            .from('wrong_network_funds')
            .insert({ user_id: userId, wallet, chain: chain.key, amount_units: amount.toString() })
            .select('id')
            .single();
         if (insErr || !inserted) {
            errors.push(`insert ${chain.key}: ${insErr?.message}`);
            continue;
         }
         found.push(`${chain.key}:${usdcText(amount)}`);
         await announceFind(svc, cfg, { id: (inserted as { id: string }).id, userId, wallet, chain, amount });
      }
   }
   return { checked: wallets.length, found, errors };
};

const announceFind = async (
   svc: SupabaseClient,
   cfg: WrongNetConfig,
   f: { id: string; userId: string; wallet: string; chain: RecoveryChain; amount: bigint }
) => {
   const who = await userLabel(svc, f.userId);
   const relayer = await relayerBalances(svc).catch(() => null);
   const enabled = userEnabled(cfg, f.userId);
   await teamAlert(
      svc,
      `🧭 Money on the wrong network\n${who.label} has $${usdcText(f.amount)} USDC on ${f.chain.name} (their Moodeng address, not Base).\n` +
         (enabled
            ? `They can tap "Get my money back" in the app; it comes back to Base by itself.\n`
            : `Recovery is OFF for them (wrong_network_recovery switch). Add them to user_ids to let them tap it back.\n`) +
         (relayer ? `Gas wallet on ${f.chain.name}: ${relayer.balances[f.chain.key]} (needs a few dollars) — ${relayer.address}` : ''),
      f.userId
   );
   if (enabled && who.psid) {
      const r = await sendMessengerMessage(who.psid, {
         text:
            `We found $${usdcText(f.amount)} you sent on the ${f.chain.name} network by mistake 🙌\n` +
            `Open Moodeng and tap "Get my money back". It comes back to your Moodeng app, you don't need to pay again.\n${APP_URL}`
      });
      if (r.ok) await svc.from('wrong_network_funds').update({ user_notified_at: new Date().toISOString() }).eq('id', f.id);
   }
};

// ── network setup ────────────────────────────────────────────────────────────────────

const hasCode = async (client: { getCode: (a: { address: Hex }) => Promise<Hex | undefined> }, address: Hex) => {
   const code = await client.getCode({ address });
   return !!code && code !== '0x';
};

/**
 * The Openfort factory + account code on this network (World Chain has neither): anything missing is deployed by our
 * gas wallet through CREATE2_DEPLOYER with the input of the original Ethereum deployment, which lands at the same
 * address (checked before sending). dry: only check + estimate gas. Safe to run again.
 */
export const ensureOpenfortContracts = async (svc: SupabaseClient, chain: RecoveryChain, opts: { dry?: boolean } = {}) => {
   const viem = await loadViem();
   const client = await publicClientFor(chain.rpc);
   const steps: string[] = [];
   const missing: typeof OPENFORT_CONTRACTS = [];
   for (const c of OPENFORT_CONTRACTS) {
      if (await hasCode(client, c.address)) steps.push(`${c.name}: already there`);
      else missing.push(c);
   }
   if (!missing.length) return { ok: true, chain: chain.key, steps };
   if (!(await hasCode(client, CREATE2_DEPLOYER)))
      return { ok: false, chain: chain.key, steps, error: 'no CREATE2 deployer on this network' };
   const eth = await publicClientFor(RECOVERY_CHAINS.ethereum.rpc);
   // A dry run never loads the gas wallet's key: it estimates from a placeholder address.
   const gasAccount = opts.dry ? null : await getGasAccount(svc);
   const from = gasAccount?.address ?? ('0x000000000000000000000000000000000000dEaD' as Hex);
   const chainObj = viem.defineChain({
      id: chain.id,
      name: chain.name,
      nativeCurrency: { name: chain.native, symbol: chain.native, decimals: 18 },
      rpcUrls: { default: { http: [chain.rpc] } }
   });
   // Dry run: a contract "deployed" in an earlier step is lent its Ethereum code, so the factory (whose constructor
   // checks the account code exists) can be estimated too.
   const pretend: { address: Hex; code: Hex }[] = [];
   for (const c of missing) {
      const tx = await eth.getTransaction({ hash: c.ethereumTx });
      if (!sameAddress(tx.to, CREATE2_DEPLOYER))
         return { ok: false, chain: chain.key, steps, error: `${c.name}: source tx is not a CREATE2 deploy` };
      if (!sameAddress(create2Address(viem, tx.input), c.address))
         return { ok: false, chain: chain.key, steps, error: `${c.name}: address math does not match` };
      const gas = await client.estimateGas({
         account: from,
         to: CREATE2_DEPLOYER,
         data: tx.input,
         ...(pretend.length ? { stateOverride: pretend } : {})
      });
      if (!gasAccount) {
         const code = await eth.getCode({ address: c.address });
         if (code) pretend.push({ address: c.address, code });
         const price = await client.getGasPrice();
         steps.push(`${c.name}: would deploy (~${gas} gas, ~${viem.formatEther(gas * price)} ${chain.native} + data fee)`);
         continue;
      }
      const walletClient = viem.createWalletClient({
         account: gasAccount,
         chain: chainObj,
         transport: viem.http(chain.rpc, { timeout: 30_000 })
      });
      const hash = await walletClient.sendTransaction({ to: CREATE2_DEPLOYER, data: tx.input, gas: (gas * 12n) / 10n });
      const rc = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (rc.status !== 'success' || !(await hasCode(client, c.address)))
         return { ok: false, chain: chain.key, steps, error: `${c.name}: deploy failed (${hash})` };
      steps.push(`${c.name}: deployed (${hash})`);
   }
   if (!opts.dry)
      await teamAlert(
         svc,
         `🛠 Instant Wallet contracts set up on ${chain.name}, so money sent there by mistake can now come back.
${steps.join('\n')}`
      );
   return { ok: true, chain: chain.key, steps, dry: opts.dry === true };
};

// ── quote ────────────────────────────────────────────────────────────────────────────

const myWallet = async (svc: SupabaseClient, userId: string): Promise<Hex | null> => {
   const { data } = await svc.from('users').select('wallet_address, wallet_provider').eq('id', userId).maybeSingle();
   const u = data as { wallet_address?: string | null; wallet_provider?: string | null } | null;
   return u?.wallet_provider === 'openfort' && isAddress(u.wallet_address) ? (u.wallet_address as Hex) : null;
};

const gasQuote = async (chain: RecoveryChain, deployed: boolean): Promise<GasQuote> => {
   const client = await publicClientFor(chain.rpc);
   const block = await client.getBlock();
   const tip = PRIORITY_FEE[chain.key];
   const base = block.baseFeePerGas ?? (await client.getGasPrice());
   // 1.25× base fee: lands in the next block or two while keeping the unused prefund small.
   const maxFee = (base * 125n) / 100n + tip;
   return {
      callGasLimit: GAS_LIMITS.call.toString(),
      verificationGasLimit: (deployed ? GAS_LIMITS.verifyDeployed : GAS_LIMITS.verifyNew).toString(),
      preVerificationGas: GAS_LIMITS.preVerification.toString(),
      maxFeePerGas: maxFee.toString(),
      maxPriorityFeePerGas: tip.toString()
   };
};

export type QuoteItem = {
   id: string;
   chain: RecoveryChainKey;
   chain_name: string;
   wallet: string;
   amount_units: string;
   status: string;
   quote?: Quote;
};

/** The borrower's finds, with a fresh quote for each one they can bring back now. */
export const quoteForUser = async (svc: SupabaseClient, userId: string): Promise<{ enabled: boolean; items: QuoteItem[] }> => {
   const cfg = parseWrongNetConfig(await getSetting(svc, SETTING_KEY));
   if (!userEnabled(cfg, userId)) return { enabled: false, items: [] };
   const since = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
   const { data } = await svc
      .from('wrong_network_funds')
      .select('*')
      .eq('user_id', userId)
      .or(`status.in.(found,quoted,sending,burned),and(status.eq.done,done_at.gte.${since})`)
      .order('found_at');
   const wallet = await myWallet(svc, userId);
   const viem = await loadViem();
   const items: QuoteItem[] = [];
   for (const r of (data ?? []) as Row[]) {
      const chain = RECOVERY_CHAINS[r.chain];
      const item: QuoteItem = {
         id: r.id,
         chain: r.chain,
         chain_name: chain.name,
         wallet: r.wallet,
         amount_units: String(r.amount_units),
         status: r.status
      };
      if ((r.status === 'found' || r.status === 'quoted') && wallet && sameAddress(wallet, r.wallet)) {
         try {
            const client = await publicClientFor(chain.rpc);
            const account = r.wallet as Hex;
            const [amount, code, nonce] = await Promise.all([
               client.readContract({ address: chain.usdc, abi: ABI.erc20, functionName: 'balanceOf', args: [account] }),
               client.getCode({ address: account }),
               client.readContract({ address: ENTRY_POINT_V06, abi: ABI.entryPoint, functionName: 'getNonce', args: [account, 0n] })
            ]);
            if (amount < chain.minUnits) {
               // Money gone right after one of our tries: if their op landed in another bundle, it's on its way.
               if (await reconcileMissing(svc, chain, r)) {
                  item.status = 'burned';
                  items.push(item);
                  continue;
               }
               await svc.from('wrong_network_funds').update({ status: 'gone', updated_at: new Date().toISOString() }).eq('id', r.id);
               // Gone and not found on-chain as their op: ask a human.
               if (r.burn_tx)
                  await teamAlert(
                     svc,
                     `⚠️ Wrong-network money on ${chain.name} is gone after a failed try (tx ${r.burn_tx}). Check the chain before telling the borrower anything.`,
                     userId
                  );
               continue;
            }
            const deployed = !!code && code !== '0x';
            // A network without the Openfort factory (World Chain) gets it now, before the factory check below.
            if (!deployed && !(await hasCode(client, OPENFORT_FACTORY))) {
               const setupResult = await ensureOpenfortContracts(svc, chain);
               if (!setupResult.ok) throw new Error(`network setup: ${setupResult.error}`);
            }
            const setup = await accountSetup(svc, client, account, deployed);
            const quote: Quote = {
               amount: amount.toString(),
               nonce: nonce.toString(),
               deployed,
               ...setup,
               gas: await gasQuote(chain, deployed)
            };
            await svc
               .from('wrong_network_funds')
               .update({ status: 'quoted', quote, quoted_at: new Date().toISOString(), amount_units: amount.toString() })
               .eq('id', r.id);
            item.status = 'quoted';
            item.amount_units = amount.toString();
            item.quote = quote;
         } catch (err) {
            console.error('[wrongNetwork] quote failed', r.chain, err instanceof Error ? err.message : err);
         }
      }
      items.push(item);
   }
   void viem;
   return { enabled: true, items };
};

const USER_OP_EVENT = {
   type: 'event',
   name: 'UserOperationEvent',
   inputs: [
      { name: 'userOpHash', type: 'bytes32', indexed: true },
      { name: 'sender', type: 'address', indexed: true },
      { name: 'paymaster', type: 'address', indexed: true },
      { name: 'nonce', type: 'uint256', indexed: false },
      { name: 'success', type: 'bool', indexed: false },
      { name: 'actualGasCost', type: 'uint256', indexed: false },
      { name: 'actualGasUsed', type: 'uint256', indexed: false }
   ]
} as const;

/**
 * Did their op succeed in ANY bundle, ours or another bundler's? Looks from a little before our try up to
 * LANDED_LOOKAHEAD blocks after it (never past the head). Returns the transaction that burned the money.
 * 2026-12-03: ours reverted in block N and another bundler landed the same signed op in N+1; the old check only
 * looked backwards from N, so the row was marked failed and then 'gone' while the money was on its way to Base.
 */
// deno-lint-ignore no-explicit-any
const findLandedOp = async (client: any, sender: Hex, nearBlock: bigint, userOpHash?: Hex): Promise<Hex | null> => {
   const head = (await client.getBlockNumber()) as bigint;
   const fromBlock = nearBlock > 20n ? nearBlock - 20n : 0n;
   const toBlock = nearBlock + LANDED_LOOKAHEAD < head ? nearBlock + LANDED_LOOKAHEAD : head;
   const logs = (await client.getLogs({
      address: ENTRY_POINT_V06,
      event: USER_OP_EVENT,
      args: userOpHash ? { userOpHash, sender } : { sender },
      fromBlock,
      toBlock
   })) as Array<{ args: { success?: boolean }; transactionHash: Hex }>;
   const hit = logs.filter((l) => l.args.success === true).pop();
   return hit ? hit.transactionHash : null;
};

/**
 * The money left their wrong-network address after one of our tries (row.burn_tx). If their op landed anywhere, the
 * USDC is on its way to Base: record the real burn and let finishBurns mint it. Returns true when it did that.
 */
const reconcileMissing = async (svc: SupabaseClient, chain: RecoveryChain, row: Row): Promise<boolean> => {
   if (!row.burn_tx) return false;
   try {
      const client = await publicClientFor(chain.rpc);
      const ours = await client.getTransactionReceipt({ hash: row.burn_tx as Hex });
      const landed = await findLandedOp(client, row.wallet as Hex, ours.blockNumber);
      if (!landed) return false;
      const now = new Date().toISOString();
      await svc
         .from('wrong_network_funds')
         .update({
            status: 'burned',
            burn_tx: landed,
            burned_at: now,
            updated_at: now,
            error: `our try ${row.burn_tx} reverted; their op landed in ${landed}`
         })
         .eq('id', row.id);
      await teamAlert(
         svc,
         `🧭 Wrong-network money on ${chain.name}: our try failed but their op landed in another bundle (tx ${landed}). It lands on Base in ~15–20 min, nothing to do.`,
         row.user_id
      );
      return true;
   } catch (err) {
      console.error('[wrongNetwork] reconcile failed', row.id, err instanceof Error ? err.message : err);
      return false;
   }
};

// ── submit ───────────────────────────────────────────────────────────────────────────

const SIM_ABI = [
   {
      type: 'function',
      name: 'simulateHandleOp',
      stateMutability: 'nonpayable',
      inputs: [
         { name: 'op', type: 'tuple', components: ABI.entryPoint[0].inputs[0].components },
         { name: 'target', type: 'address' },
         { name: 'targetCallData', type: 'bytes' }
      ],
      outputs: []
   },
   {
      type: 'error',
      name: 'ExecutionResult',
      inputs: [
         { name: 'preOpGas', type: 'uint256' },
         { name: 'paid', type: 'uint256' },
         { name: 'validAfter', type: 'uint48' },
         { name: 'validUntil', type: 'uint48' },
         { name: 'targetSuccess', type: 'bool' },
         { name: 'targetResult', type: 'bytes' }
      ]
   },
   {
      type: 'error',
      name: 'FailedOp',
      inputs: [
         { name: 'opIndex', type: 'uint256' },
         { name: 'reason', type: 'string' }
      ]
   }
] as const;

const opArgs = (op: UserOpV06) => ({
   ...op,
   nonce: BigInt(op.nonce),
   callGasLimit: BigInt(op.callGasLimit),
   verificationGasLimit: BigInt(op.verificationGasLimit),
   preVerificationGas: BigInt(op.preVerificationGas),
   maxFeePerGas: BigInt(op.maxFeePerGas),
   maxPriorityFeePerGas: BigInt(op.maxPriorityFeePerGas)
});

const errorHex = (e: unknown): Hex | null => {
   // deno-lint-ignore no-explicit-any
   const anyE = e as any;
   const found = anyE?.walk?.((x: { data?: unknown }) => typeof x?.data === 'string' && (x.data as string).startsWith('0x'));
   const d = found?.data ?? anyE?.cause?.data ?? anyE?.data;
   return typeof d === 'string' && d.startsWith('0x') ? (d as Hex) : null;
};

/**
 * Dry-run the op on-chain with the account given its prefund (state override): proves the signature, the build and
 * the burn work, and that afterwards the account holds 0 USDC. Throws with a readable reason otherwise.
 */
const simulate = async (chain: RecoveryChain, op: UserOpV06, relayer: Hex) => {
   const viem = await loadViem();
   const client = await publicClientFor(chain.rpc);
   const data = viem.encodeFunctionData({
      abi: SIM_ABI,
      functionName: 'simulateHandleOp',
      args: [opArgs(op), chain.usdc, viem.encodeFunctionData({ abi: ABI.erc20, functionName: 'balanceOf', args: [op.sender] })]
   });
   try {
      await client.request({
         method: 'eth_call',
         params: [
            { from: relayer, to: ENTRY_POINT_V06, data },
            'latest',
            { [op.sender]: { balance: viem.toHex(requiredPrefund(op) * 2n) } }
         ]
      } as never);
   } catch (e) {
      const hex = errorHex(e);
      if (!hex) throw new Error(`simulation: ${e instanceof Error ? e.message : String(e)}`);
      const dec = viem.decodeErrorResult({ abi: SIM_ABI, data: hex });
      if (dec.errorName === 'FailedOp') throw new Error(`simulation refused: ${(dec.args as readonly unknown[])[1]}`);
      const [, , , , ok, res] = dec.args as unknown as [bigint, bigint, number, number, boolean, Hex];
      if (!ok || BigInt(res) !== 0n) throw new Error(`simulation: USDC not burned (left ${ok ? BigInt(res).toString() : 'unknown'})`);
      return;
   }
   throw new Error('simulation returned without a result');
};

export type SubmitBody = { id?: unknown; op?: unknown };

export const submitForUser = async (svc: SupabaseClient, userId: string, body: SubmitBody) => {
   const cfg = parseWrongNetConfig(await getSetting(svc, SETTING_KEY));
   if (!userEnabled(cfg, userId)) return { ok: false, error: 'not_enabled' };
   if (typeof body.id !== 'string') return { ok: false, error: 'bad_request' };
   const { data } = await svc.from('wrong_network_funds').select('*').eq('id', body.id).eq('user_id', userId).maybeSingle();
   const row = data as Row | null;
   if (!row || row.status !== 'quoted' || !row.quote || !row.quoted_at) return { ok: false, error: 'not_ready' };
   if (Date.now() - Date.parse(row.quoted_at) > QUOTE_TTL_MS) return { ok: false, error: 'quote_expired' };
   if (!isRecoveryChain(row.chain)) return { ok: false, error: 'bad_chain' };
   const chain = RECOVERY_CHAINS[row.chain];
   const wallet = await myWallet(svc, userId);
   if (!wallet || !sameAddress(wallet, row.wallet)) return { ok: false, error: 'wallet_changed' };

   const op = body.op as UserOpV06 | undefined;
   if (!op || typeof op !== 'object' || typeof op.signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(op.signature)) {
      return { ok: false, error: 'bad_op' };
   }
   const viem = await loadViem();
   const v = viem as unknown as ViemOps;
   const client = await publicClientFor(chain.rpc);

   // Owner + salt were fixed (and checked against the factory) when the quote was made.
   const { owner, salt } = row.quote;
   if (!isAddress(owner) || !isBytes32(salt)) return { ok: false, error: 'bad_owner' };

   // Rebuild exactly what they were allowed to sign; any difference is refused.
   const expected = buildRecoveryOp(v, {
      chain,
      account: wallet,
      amount: BigInt(row.quote.amount),
      nonce: row.quote.nonce,
      deployed: row.quote.deployed,
      owner,
      salt,
      gas: row.quote.gas
   });
   const fields: (keyof UserOpV06)[] = [
      'sender',
      'nonce',
      'initCode',
      'callData',
      'callGasLimit',
      'verificationGasLimit',
      'preVerificationGas',
      'maxFeePerGas',
      'maxPriorityFeePerGas',
      'paymasterAndData'
   ];
   for (const f of fields) {
      if (String(op[f]).toLowerCase() !== String(expected[f]).toLowerCase()) return { ok: false, error: `op_mismatch:${f}` };
   }
   const signed: UserOpV06 = { ...expected, signature: op.signature as Hex };
   const hash = userOpHashV06(v, signed, chain.id);
   const signer = await viem.recoverMessageAddress({ message: { raw: hash }, signature: signed.signature });
   if (!sameAddress(signer, owner)) return { ok: false, error: 'bad_signature' };

   // Claim the row so a double tap can't send twice.
   const { data: claimed } = await svc
      .from('wrong_network_funds')
      .update({ status: 'sending', tries: (row.tries ?? 0) + 1, updated_at: new Date().toISOString(), error: null })
      .eq('id', row.id)
      .eq('status', 'quoted')
      .select('id');
   if (!claimed?.length) return { ok: false, error: 'busy' };

   const fail = async (msg: string) => {
      await svc
         .from('wrong_network_funds')
         .update({ status: 'found', error: msg.slice(0, 500), updated_at: new Date().toISOString() })
         .eq('id', row.id);
      const who = await userLabel(svc, userId);
      await teamAlert(
         svc,
         `⚠️ Wrong-network recovery failed for ${who.label} ($${usdcText(row.quote!.amount)} on ${chain.name}):\n${msg.slice(0, 300)}`,
         userId
      );
      return { ok: false, error: 'send_failed', detail: msg.slice(0, 200) };
   };

   try {
      const gasAccount = await getGasAccount(svc);
      await simulate(chain, signed, gasAccount.address);

      const walletClient = viem.createWalletClient({ account: gasAccount, transport: viem.http(chain.rpc, { timeout: 30_000 }) });
      const chainObj = viem.defineChain({
         id: chain.id,
         name: chain.name,
         nativeCurrency: { name: chain.native, symbol: chain.native, decimals: 18 },
         rpcUrls: { default: { http: [chain.rpc] } }
      });

      // Prefund: top up the account's EntryPoint deposit to what the op needs (a retry reuses what's there).
      const prefund = requiredPrefund(signed);
      const deposit = (await client.readContract({
         address: ENTRY_POINT_V06,
         abi: ABI.entryPoint,
         functionName: 'balanceOf',
         args: [wallet]
      })) as bigint;
      const gasPrice = await client.getGasPrice();
      const bundleGas = handleOpsGas(signed);
      const need = (prefund > deposit ? prefund - deposit : 0n) + bundleGas * gasPrice + 100_000n * gasPrice;
      const have = await client.getBalance({ address: gasAccount.address });
      if (have < need) {
         return await fail(
            `Gas wallet needs ${viem.formatEther(need)} ${chain.native} on ${chain.name}, has ${viem.formatEther(have)}. Send ${chain.native} on ${chain.name} to ${gasAccount.address}, then they tap again.`
         );
      }
      let depositTx: Hex | null = null;
      if (prefund > deposit) {
         depositTx = await walletClient.writeContract({
            chain: chainObj,
            address: ENTRY_POINT_V06,
            abi: ABI.entryPoint,
            functionName: 'depositTo',
            args: [wallet],
            value: prefund - deposit
         });
         await svc.from('wrong_network_funds').update({ deposit_tx: depositTx }).eq('id', row.id);
         const r = await client.waitForTransactionReceipt({ hash: depositTx, timeout: 90_000 });
         if (r.status !== 'success') return await fail(`depositTo reverted (${depositTx})`);
      }

      const handleTx = await walletClient.writeContract({
         chain: chainObj,
         address: ENTRY_POINT_V06,
         abi: ABI.entryPoint,
         functionName: 'handleOps',
         args: [[opArgs(signed)], gasAccount.address],
         gas: bundleGas
      });
      await svc.from('wrong_network_funds').update({ burn_tx: handleTx }).eq('id', row.id);
      const receipt = await client.waitForTransactionReceipt({ hash: handleTx, timeout: 90_000 });
      const opEvent = viem
         .parseEventLogs({ abi: [USER_OP_EVENT], logs: receipt.logs })
         .find((l) => sameAddress((l.args as { sender?: string }).sender, wallet));
      let burnTx: Hex = handleTx;
      if (receipt.status !== 'success' || !(opEvent?.args as { success?: boolean } | undefined)?.success) {
         // Another bundler can land the same signed op, before ours (copied from the mempool) or AFTER ours reverted
         // (2026-12-03: ours in block N, theirs in N+1). Look both ways, giving a later copy a few blocks to appear;
         // if it lands even later, reconcileMissing (scan / next quote) still finds it.
         let landed: Hex | null = null;
         for (let i = 0; i < 4 && !landed; i++) {
            if (i > 0) await new Promise((r) => setTimeout(r, 12_000));
            landed = await findLandedOp(client, wallet as Hex, receipt.blockNumber, hash).catch(() => null);
         }
         if (!landed) return await fail(`handleOps did not burn (${handleTx})`);
         burnTx = landed;
         await svc.from('wrong_network_funds').update({ burn_tx: burnTx }).eq('id', row.id);
      }

      await svc
         .from('wrong_network_funds')
         .update({ status: 'burned', burned_at: new Date().toISOString(), updated_at: new Date().toISOString() })
         .eq('id', row.id);
      const who = await userLabel(svc, userId);
      await teamAlert(
         svc,
         `🧭 ${who.label} tapped "Get my money back": $${usdcText(row.quote.amount)} left ${chain.name} (tx ${burnTx}). It lands on Base in ~15–20 min.`,
         userId
      );
      return { ok: true, status: 'burned', tx: burnTx };
   } catch (err) {
      return await fail(err instanceof Error ? err.message : String(err));
   }
};

// ── finish ───────────────────────────────────────────────────────────────────────────

export const finishBurns = async (svc: SupabaseClient) => {
   const { data } = await svc.from('wrong_network_funds').select('*').eq('status', 'burned').not('burn_tx', 'is', null);
   const rows = (data ?? []) as Row[];
   const done: string[] = [];
   if (!rows.length) return { pending: 0, done };
   const viem = await loadViem();
   const chains = await import('npm:viem@2/chains');
   const base = await publicClientFor(BASE_RPC);
   const gasAccount = await getGasAccount(svc);
   const walletClient = viem.createWalletClient({ account: gasAccount, chain: chains.base, transport: viem.http(BASE_RPC) });
   for (const r of rows) {
      const chain = RECOVERY_CHAINS[r.chain];
      try {
         const res = await fetch(`https://iris-api.circle.com/v2/messages/${chain.domain}?transactionHash=${r.burn_tx}`);
         if (!res.ok) continue; // 404 until Circle sees the burn
         const j = (await res.json()) as { messages?: { status?: string; message?: Hex; attestation?: Hex }[] };
         const m = j.messages?.[0];
         if (!m || m.status !== 'complete' || !m.message || !m.attestation || m.attestation === '0x') continue;
         let mintTx: Hex | null = null;
         try {
            const { request } = await base.simulateContract({
               account: gasAccount,
               address: CCTP_MESSAGE_TRANSMITTER_V2,
               abi: ABI.messageTransmitter,
               functionName: 'receiveMessage',
               args: [m.message, m.attestation]
            });
            // Base nonces are shared with the gas drips: take the wallet's turn (_shared/gasWalletTurn.ts).
            const release = await takeTurn(supabaseTurnStore(svc), { tries: 30, waitMs: 500 });
            try {
               const nonce = await base.getTransactionCount({ address: gasAccount.address, blockTag: 'pending' });
               mintTx = await walletClient.writeContract({ ...request, nonce });
            } finally {
               await release?.();
            }
            const rc = await base.waitForTransactionReceipt({ hash: mintTx, timeout: 60_000 });
            if (rc.status !== 'success') throw new Error(`receiveMessage reverted ${mintTx}`);
         } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            // Someone (Circle's forwarder, or a retry) already minted it: that's fine.
            if (!/nonce already used/i.test(msg)) throw err;
         }
         await svc
            .from('wrong_network_funds')
            .update({ status: 'done', mint_tx: mintTx, done_at: new Date().toISOString(), updated_at: new Date().toISOString() })
            .eq('id', r.id);
         done.push(r.id);
         const who = await userLabel(svc, r.user_id);
         const balance = (await base.readContract({
            address: BASE_USDC,
            abi: ABI.erc20,
            functionName: 'balanceOf',
            args: [r.wallet as Hex]
         })) as bigint;
         await teamAlert(
            svc,
            `✅ ${who.label}'s $${usdcText(r.amount_units)} is back on Base. Their Moodeng app now holds $${usdcText(balance)} USDC.`,
            r.user_id
         );
         if (who.psid) {
            await sendMessengerMessage(who.psid, {
               text: `Your $${usdcText(r.amount_units)} is back in your Moodeng app ✅ You can use it to pay your loan now.\n${APP_URL}`
            });
         }
      } catch (err) {
         console.error('[wrongNetwork] finish failed', r.id, err instanceof Error ? err.message : err);
      }
   }
   return { pending: rows.length - done.length, done };
};
