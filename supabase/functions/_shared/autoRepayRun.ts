// Auto-pay: the side effects (pure parts + words in autoRepay.ts; the why in migration
// 20261202013000_auto_repay.sql). admin-messenger { action: 'auto_repay_run', dry? } every 10 min, and
// { action: 'auto_repay_setup' } (makes the session key, returns its address only).
//
// Per open loan of an Instant Wallet borrower:
//   1. One Multicall3 read of every wallet's USDC; only wallets whose balance moved since the last run
//      (auto_repay_watch) go further. A real run only looks at loans with an active grant.
//   2. Their newest USDC deposit after funding that isn't the loan money or ours, and not handled yet.
//   3. decidePay: pay all / pay the current part / wait for their window / short.
//   4. pay: active grant + vault allowance → Openfort transaction intent signed by OUR session key
//      (vault.repay), then confirm-loan-payment's admin replay records it (level-up, streaks, notices).
//      No grant / no allowance / not a vault loan → nothing here: the wallet-arrival job (#1958,
//      walletArrivalRun.ts) tells them "money arrived, tap Repay". It skips borrowers this job covers
//      (autoPayUserIds), so nobody hears "tap Repay" for money we're about to pay.
//   'waiting' rows are paid on a later run once their window opens.
// Messages: Messenger text inside 24h → WhatsApp moodeng_follow_up (+ a web push). A failed payment that
// never went out falls back to "tap Repay" (moodeng_repay_reminder template outside 24h). Pays any
// time (every 2 min); at night (22:00–07:59 Manila) the borrower gets a web push only. Dry run reads only.
import {
   autoRepayLang,
   decidePay,
   freshDeposit,
   fromMicros,
   type Inbound,
   nudgeText,
   ownMoney,
   paidText,
   screenSaysFunded,
   toMicros,
   usd,
   waitText,
   whatsAppLine
} from './autoRepay.ts';
import { callBaseRpc, inboundUsdcFromLogs } from './baseRpc.ts';
import { DEFAULT_CASHOUT_ALERT_CHAT_ID } from './cashoutAlert.ts';
import { checkinFirstName, isCheckinSendHour } from './cashoutCheckin.ts';
import type { MetaPsidForContact, ResolveMessengerContact } from './cashoutCheckinRun.ts';
import { pickNextRepay } from './cashoutRepayReminder.ts';
import { withFeeDiscounts } from './feeDiscountRows.ts';
import { isEarly, loanTimingFor, openLoanOwed, payFromAt } from './messengerLoanTiming.ts';
import { cleanTemplateParam, sendUtilityTemplate } from './metaMessenger.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { prepareGas } from './selfGas.ts';
import { FOLLOW_UP_TEMPLATE, isInsideMessagingWindow, sendMessengerMessage, sendWhatsAppTemplateTo } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { ALCHEMY_BASE_URL, USDC_ADDRESS } from './usdcTransfer.ts';
import { VAULT_ADDRESS, VAULT_OPERATOR } from './vaultWatch.ts';

/** Page utility template (APPROVED): "Hi {{1}}, we received your Moodeng payment of {{2}}. Thank you for paying." */
export const PAYMENT_RECEIVED_TEMPLATE = 'moodeng_payment_received';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Mode = 'off' | 'test' | 'on';

const BASE_CHAIN_ID = 8453;
const OPENFORT_API = 'https://api.openfort.io';
const OPENFORT_TIMEOUT_MS = 30_000;

const loadViem = async () => {
   const viem = await import('npm:viem@2');
   const accounts = await import('npm:viem@2/accounts');
   const chains = await import('npm:viem@2/chains');
   return { viem, accounts, chains };
};

const readSetting = async (svc: Svc, key: string): Promise<string> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return String(data?.value ?? '').trim();
};

const readMode = async (svc: Svc): Promise<Mode> => {
   const v = (await readSetting(svc, 'auto_repay')).toLowerCase();
   return v === 'on' || v === 'test' ? v : 'off';
};

// ---------------------------------------------------------------------------------------------------------
// Session key: made here on first use, stored in the DB vault, never returned or logged.

const getSessionAccount = async (svc: Svc, create: boolean) => {
   const { accounts } = await loadViem();
   const read = async () => {
      const { data, error } = await svc.rpc('auto_repay_key');
      if (error) throw new Error(`auto_repay_key: ${error.message}`);
      return typeof data === 'string' && /^0x[0-9a-fA-F]{64}$/.test(data.trim()) ? (data.trim() as `0x${string}`) : null;
   };
   let key = await read();
   if (!key && create) {
      const fresh = accounts.generatePrivateKey();
      const { error } = await svc.rpc('set_auto_repay_key', { p_key: fresh, p_address: accounts.privateKeyToAccount(fresh).address });
      if (error) throw new Error(`set_auto_repay_key: ${error.message}`);
      key = await read();
   }
   return key ? accounts.privateKeyToAccount(key) : null;
};

/** admin-messenger auto_repay_setup: make the key if there isn't one; returns the public address only. */
export const setupAutoRepayKey = async (svc: Svc) => {
   const account = await getSessionAccount(svc, true);
   return { ok: Boolean(account), address: account?.address ?? null };
};

// ---------------------------------------------------------------------------------------------------------
// Openfort (same project secret as the Indonesia payout wallet: OPENFORT_PAYOUT vault JSON).

const openfortSecret = async (svc: Svc): Promise<string | null> => {
   const { data } = await svc.rpc('openfort_payout_secret');
   try {
      const j = JSON.parse(String(data ?? ''));
      return typeof j?.secretKey === 'string' && j.secretKey.startsWith('sk_') ? j.secretKey : null;
   } catch {
      return null;
   }
};

const openfortFetch = async (secret: string, path: string, init: { method?: string; body?: unknown } = {}) => {
   const res = await fetch(`${OPENFORT_API}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(OPENFORT_TIMEOUT_MS)
   });
   const text = await res.text();
   let json: Record<string, unknown> | null = null;
   try {
      json = JSON.parse(text);
   } catch {
      // keep text
   }
   if (!res.ok) {
      const msg = (json?.error as { message?: string } | undefined)?.message ?? text.slice(0, 300);
      throw new Error(`openfort ${path.split('?')[0]} ${res.status}: ${msg}`);
   }
   return json ?? {};
};

const openfortAccountId = async (secret: string, address: string): Promise<string | null> => {
   const j = await openfortFetch(secret, `/v1/accounts?address=${address}&chainId=${BASE_CHAIN_ID}&limit=5`);
   const rows = (j.data ?? []) as Array<{ id?: string; accountType?: string; address?: string }>;
   const hit = rows.find((r) => r.address?.toLowerCase() === address.toLowerCase() && /smart/i.test(r.accountType ?? '')) ?? rows[0];
   return hit?.id ?? null;
};

/**
 * vault.repay(loanId, amount) from the borrower's smart account, signed by our session key. The account pays
 * its own gas (no policy), topped up first by the self-gas drip. Returns the on-chain tx hash.
 */
const sendVaultRepay = async (
   svc: Svc,
   p: {
      secret: string;
      accountId: string;
      userId: string;
      loanId: string;
      micros: bigint;
      signer: Awaited<ReturnType<typeof getSessionAccount>>;
   },
   stage: { submitted: boolean },
   saveIntent: (intentId: string) => Promise<void>
): Promise<{ intentId: string; txHash: string | null; detail: string }> => {
   const { viem } = await loadViem();
   const gas = await prepareGas(svc, p.userId);
   if (gas.mode !== 'self') throw new Error('gas: self-paid gas is off for this user (needs openfort_self_gas)');
   const data = viem.encodeFunctionData({
      abi: viem.parseAbi(['function repay(string loanId, uint256 amount, bytes data)']),
      functionName: 'repay',
      args: [p.loanId, p.micros, '0x']
   });
   const intent = await openfortFetch(p.secret, '/v1/transaction_intents', {
      method: 'POST',
      body: { chainId: BASE_CHAIN_ID, account: p.accountId, optimistic: false, interactions: [{ to: VAULT_ADDRESS, data }] }
   });
   const intentId = String(intent.id ?? '');
   const hash = (intent.nextAction as { payload?: { signableHash?: string } } | undefined)?.payload?.signableHash;
   if (!intentId || !hash) throw new Error(`openfort intent: no hash to sign (${JSON.stringify(intent).slice(0, 200)})`);
   // Openfort smart accounts check an EIP-191 signature over the 32-byte hash (same as openfort-js sign()).
   const signature = await p.signer!.signMessage({ message: { raw: hash as `0x${string}` } });
   // Saved before signing, so a lost answer still leaves the intent to look up.
   await saveIntent(intentId);
   // From here the payment may go out even if the answer is lost: never tell them to pay again.
   stage.submitted = true;
   const signed = await openfortFetch(p.secret, `/v1/transaction_intents/${intentId}/signature`, {
      method: 'POST',
      body: { signature, optimistic: false }
   });
   const r = (signed.response ?? {}) as { status?: number; transactionHash?: string; error?: { reason?: string } };
   if (r.status === 0) throw new Error(`on-chain: ${r.error?.reason ?? 'reverted'} (intent ${intentId})`);
   return { intentId, txHash: r.transactionHash ?? null, detail: gas.topped_up ? 'gas topped up' : '' };
};

/**
 * admin-messenger auto_repay_probe { userId }: the no-money proof (migration 20261202030000). After that user's
 * app granted the session, send vault.approve(0xdead, 0) — a vault-share approval of nothing — from their
 * account, signed by our session key. No gas drip here: the session grant just topped their wallet up.
 */
export const runAutoRepayProbe = async (svc: Svc, userId: string) => {
   const { data: u } = await svc.from('users').select('wallet_address, wallet_provider').eq('id', userId).maybeSingle();
   const wallet = String(u?.wallet_address ?? '');
   if (u?.wallet_provider !== 'openfort' || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) return { ok: false, reason: 'not an Instant Wallet user' };
   const secret = await openfortSecret(svc);
   if (!secret) return { ok: false, reason: 'no Openfort secret' };
   const signer = await getSessionAccount(svc, false);
   if (!signer) return { ok: false, reason: 'no session key' };
   const accountId = await openfortAccountId(secret, wallet);
   if (!accountId) return { ok: false, reason: 'Openfort account not found' };
   const { viem } = await loadViem();
   const data = viem.encodeFunctionData({
      abi: viem.parseAbi(['function approve(address spender, uint256 value) returns (bool)']),
      functionName: 'approve',
      args: ['0x000000000000000000000000000000000000dEaD', 0n]
   });
   try {
      const intent = await openfortFetch(secret, '/v1/transaction_intents', {
         method: 'POST',
         body: { chainId: BASE_CHAIN_ID, account: accountId, optimistic: false, interactions: [{ to: VAULT_ADDRESS, data }] }
      });
      const hash = (intent.nextAction as { payload?: { signableHash?: string } } | undefined)?.payload?.signableHash;
      if (!intent.id || !hash) return { ok: false, stage: 'intent', intent: JSON.stringify(intent).slice(0, 800) };
      const signature = await signer.signMessage({ message: { raw: hash as `0x${string}` } });
      const signed = await openfortFetch(secret, `/v1/transaction_intents/${intent.id}/signature`, {
         method: 'POST',
         body: { signature, optimistic: false }
      });
      const r = (signed.response ?? {}) as { status?: number; transactionHash?: string; error?: unknown };
      return {
         ok: r.status === 1,
         accountId,
         intentId: intent.id,
         txHash: r.transactionHash ?? null,
         response: JSON.stringify(signed.response ?? signed).slice(0, 800)
      };
   } catch (err) {
      return { ok: false, accountId, reason: err instanceof Error ? err.message : String(err) };
   }
};

/** Is this payment already recorded on this loan? (record_loan_payment saves the hash and the loan together.) */
const isRecorded = async (svc: Svc, loanId: string, hash: string): Promise<boolean> => {
   try {
      const { data } = await svc
         .from('used_payment_hashes')
         .select('hash')
         .eq('hash', hash.toLowerCase())
         .eq('loan_id', loanId)
         .maybeSingle();
      return Boolean(data);
   } catch {
      return false; // unknown: the next look (or reconcilePaid) decides
   }
};

/**
 * Record it exactly like the app would (verifies the vault Repaid event on-chain, runs all follow-ups). Never
 * throws: the money is already on its way. The recording commits early and the follow-ups can outlast our
 * timeout (2026-12-03: database stall), so after a failure the database says whether it was recorded; asking
 * again would only answer "already used".
 */
const recordRepay = async (svc: Svc, loanId: string, userId: string, hash: string) => {
   // The chain may lag the bundler by a few seconds: confirm-loan-payment then answers retry.
   const startedAt = Date.now();
   let last = { ok: false, detail: '' };
   for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 6000 * attempt));
      try {
         last = await recordRepayOnce(loanId, userId, hash);
      } catch (err) {
         last = { ok: false, detail: err instanceof Error ? err.message : String(err) };
      }
      if (last.ok) return last;
      if (await isRecorded(svc, loanId, hash)) return { ok: true, detail: '' };
      // The whole run must end before the function is stopped; reconcilePaid picks up a late recording.
      if (Date.now() - startedAt > 45_000) break;
   }
   return last;
};

const recordRepayOnce = async (loanId: string, userId: string, hash: string) => {
   const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/confirm-loan-payment`;
   const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
   const res = await fetch(url, {
      method: 'POST',
      headers: {
         'Content-Type': 'application/json',
         Authorization: `Bearer ${key}`,
         apikey: key,
         'X-Admin-Token': (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim()
      },
      body: JSON.stringify({ loanId, hash, method: 'wallet', action: 'repay', onBehalfOf: userId }),
      signal: AbortSignal.timeout(60_000)
   });
   const body = await res.json().catch(() => ({}));
   return { ok: res.ok && !body?.error, detail: body?.error ? String(body.error) : '' };
};

// ---------------------------------------------------------------------------------------------------------
// Chain reads.

/** One read. null = it failed, which every caller treats as "don't know" (never as 0). */
const readChain = (method: string, params: unknown[]): Promise<unknown> =>
   callBaseRpc(ALCHEMY_BASE_URL, method, params, 20_000).catch((err) => {
      console.error('[auto-repay] chain read failed', method, err instanceof Error ? err.message : err);
      return null;
   });

const pad = (addr: string) => addr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const hexMicros = (v: unknown) => (typeof v === 'string' && v.startsWith('0x') && v.length > 2 ? BigInt(v) : 0n);

// Multicall3 (same address on every chain): every wallet's USDC in ONE eth_call, so a run costs one Alchemy call.
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

/** USDC balances in micros. A wallet whose read failed is left out (the run then skips it this time). */
const usdcBalances = async (wallets: string[]) => {
   const out = new Map<string, bigint>();
   if (!wallets.length) return out;
   const { viem } = await loadViem();
   const abi = viem.parseAbi([
      'struct Call3 { address target; bool allowFailure; bytes callData; }',
      'struct Result { bool success; bytes returnData; }',
      'function aggregate3(Call3[] calls) payable returns (Result[] returnData)'
   ]);
   for (let i = 0; i < wallets.length; i += 200) {
      const chunk = wallets.slice(i, i + 200);
      const data = viem.encodeFunctionData({
         abi,
         functionName: 'aggregate3',
         args: [
            chunk.map((w) => ({
               target: USDC_ADDRESS as `0x${string}`,
               allowFailure: true,
               callData: `0x70a08231${pad(w)}` as `0x${string}`
            }))
         ]
      });
      const r = await readChain('eth_call', [{ to: MULTICALL3, data }, 'latest']);
      if (typeof r !== 'string' || r === '0x') continue;
      const results = viem.decodeFunctionResult({ abi, functionName: 'aggregate3', data: r as `0x${string}` }) as ReadonlyArray<{
         success: boolean;
         returnData: `0x${string}`;
      }>;
      results.forEach((res, j) => {
         if (res.success) out.set(chunk[j].toLowerCase(), hexMicros(res.returnData));
      });
   }
   return out;
};

const vaultAllowance = async (wallet: string) => {
   const r = await readChain('eth_call', [{ to: USDC_ADDRESS, data: `0xdd62ed3e${pad(wallet)}${pad(VAULT_ADDRESS)}` }, 'latest']);
   return hexMicros(r);
};

const vaultDueLeft = async (loanId: string): Promise<bigint | null> => {
   const { viem } = await loadViem();
   const abi = viem.parseAbi([
      'function getLoan(string loanId) view returns (uint256 loanPrincipal, uint256 interest, uint256 dueDate, bool pastDue, uint256 totalDueLeft)'
   ]);
   const r = await readChain('eth_call', [
      { to: VAULT_ADDRESS, data: viem.encodeFunctionData({ abi, functionName: 'getLoan', args: [loanId] }) },
      'latest'
   ]);
   if (typeof r !== 'string' || r === '0x') return null;
   const out = viem.decodeFunctionResult({ abi, functionName: 'getLoan', data: r as `0x${string}` }) as readonly unknown[];
   return out[4] as bigint;
};

/**
 * USDC that came into the wallet. Only Alchemy has the ready-made list; without it, Base's own logs since the
 * loan was funded (all the caller looks at). Throws when neither can be read: never "nothing came in".
 */
const inboundUsdc = async (wallet: string, fundedAt: string | null, balanceReadAt: number): Promise<Inbound[]> => {
   const r = await readChain('alchemy_getAssetTransfers', [
      {
         fromBlock: '0x0',
         toBlock: 'latest',
         toAddress: wallet,
         contractAddresses: [USDC_ADDRESS],
         category: ['erc20'],
         withMetadata: true,
         order: 'desc',
         maxCount: '0x32'
      }
   ]);
   if (!Array.isArray((r as { transfers?: unknown[] } | null)?.transfers)) {
      if (!fundedAt) throw new Error('no deposit list');
      return inboundUsdcFromLogs({ wallet, usdc: USDC_ADDRESS, sinceIso: fundedAt, freshAfterMs: balanceReadAt });
   }
   const transfers = ((r as { transfers?: unknown[] } | null)?.transfers ?? []) as Array<{
      hash?: string;
      from?: string;
      value?: number | null;
      metadata?: { blockTimestamp?: string };
   }>;
   return transfers
      .filter((t) => t.hash && t.from && typeof t.value === 'number')
      .map((t) => ({
         hash: t.hash!.toLowerCase(),
         from: t.from!.toLowerCase(),
         amount: t.value as number,
         at: t.metadata?.blockTimestamp ?? ''
      }));
};

// ---------------------------------------------------------------------------------------------------------
// Telling them + the team.

type Who = {
   id: string;
   username: string | null;
   display_name: string | null;
   facebook_name: string | null;
   preferred_locale: string | null;
   is_test: boolean | null;
   messenger_psid: string | null;
   messenger_verified_at: string | null;
   whatsapp_contact_id: string | null;
   notif_whatsapp: boolean | null;
   wallet_address: string | null;
   wallet_provider: string | null;
};
const USER_COLUMNS =
   'id, username, display_name, facebook_name, preferred_locale, is_test, messenger_psid, messenger_verified_at, whatsapp_contact_id, notif_whatsapp, wallet_address, wallet_provider';

const whoLabel = (u: Who) => {
   const name = u.display_name?.trim();
   const handle = u.username?.trim() ? `@${u.username.trim()}` : null;
   const who = [name, handle].filter(Boolean).join(' · ') || u.id.slice(0, 8);
   return u.is_test ? `${who} (test)` : who;
};

const postTeam = async (svc: Svc, userId: string, text: string) => {
   try {
      const chat =
         (await readSetting(svc, 'auto_repay_chat_id')) ||
         (await readSetting(svc, 'cashout_alert_chat_id')) ||
         DEFAULT_CASHOUT_ALERT_CHAT_ID;
      await sendTelegramMessage(chat, text, { aboutUserIds: [userId] });
   } catch (err) {
      console.error('[auto-repay] team post failed', err instanceof Error ? err.message : err);
   }
};

const tellBorrower = async (
   svc: Svc,
   u: Who,
   resolveContact: ResolveMessengerContact,
   metaPsid: MetaPsidForContact,
   msg: {
      text: string;
      nudge?: { amountText: string; dueText: string };
      /** We paid: if Messenger text and WhatsApp both fail, the approved Page template "payment received". */
      paid?: { amountText: string };
   }
): Promise<{ channel: string | null; detail: string }> => {
   const details: string[] = [];
   let channel: string | null = null;
   const name = checkinFirstName(u);
   // At night (22:00–07:59 Manila) we still pay, but only a web push: no Messenger / WhatsApp pings.
   const night = !isCheckinSendHour();
   const contact = !night && u.messenger_verified_at ? await resolveContact(svc, u.id, u.messenger_psid).catch(() => null) : null;
   if (contact && isInsideMessagingWindow(contact.contact)) {
      const r = await sendMessengerMessage(contact.id, { text: msg.text, answers: true });
      if (r.ok) channel = 'messenger';
      else details.push(`messenger: ${r.reason}`);
   }
   if (!channel && !night && u.whatsapp_contact_id && u.notif_whatsapp !== false) {
      const r = await sendWhatsAppTemplateTo(
         { contactId: u.whatsapp_contact_id },
         {
            name: FOLLOW_UP_TEMPLATE.name,
            language: FOLLOW_UP_TEMPLATE.language,
            params: [cleanTemplateParam(name), cleanTemplateParam(whatsAppLine(msg.text))]
         }
      );
      if (r.ok) channel = 'whatsapp';
      else details.push(`whatsapp: ${r.reason}`);
   }
   if (!channel && msg.nudge && contact) {
      const psid = await metaPsid(svc, contact.id);
      if (psid) {
         const r = await sendUtilityTemplate(svc, psid, {
            name: 'moodeng_repay_reminder',
            params: [name, msg.nudge.amountText, msg.nudge.dueText],
            answers: true
         });
         if (r.ok) channel = 'messenger template';
         else details.push(`messenger template: ${r.reason}`);
      }
   }
   // Paid, but neither Messenger text nor WhatsApp went out (SendPulse down, Dec 2026: two auto-pays in a row
   // told nobody): the Page's own approved utility template, any time of day inside our send hours.
   if (!channel && msg.paid && contact) {
      const psid = await metaPsid(svc, contact.id);
      if (psid) {
         const r = await sendUtilityTemplate(svc, psid, {
            name: PAYMENT_RECEIVED_TEMPLATE,
            params: [name, msg.paid.amountText],
            answers: true
         });
         if (r.ok) channel = 'messenger template';
         else details.push(`messenger template: ${r.reason}`);
      } else details.push('messenger template: no page id');
   }
   await sendPushToUser(svc, u.id, () => ({
      type: 'auto_repay',
      title: 'Moodeng',
      body: msg.text.replace(/^✅\s*/, '').slice(0, 180),
      url: 'https://moodeng.app/repay',
      tag: 'auto-repay'
   })).catch(() => undefined);
   return { channel, detail: details.join(' · ') };
};

/**
 * Of these borrowers, the ones auto-pay looks after right now (switch on for them + an active grant on an
 * open loan). The wallet-arrival job skips them. Fails open (empty set): worst case they also hear "tap Repay".
 */
export const autoPayUserIds = async (svc: Svc, userIds: string[]): Promise<Set<string>> => {
   try {
      const mode = await readMode(svc);
      if (mode === 'off' || !userIds.length) return new Set();
      const { data } = await svc
         .from('auto_repay_grants')
         .select('user_id, users!inner(is_test), loans!inner(repaid_at)')
         .in('user_id', userIds)
         .eq('status', 'active')
         .gt('valid_until', new Date().toISOString())
         .is('loans.repaid_at', null);
      const rows = (data ?? []) as Array<{ user_id: string; users: { is_test: boolean | null } }>;
      return new Set(rows.filter((r) => mode === 'on' || r.users?.is_test).map((r) => r.user_id));
   } catch {
      return new Set();
   }
};

// ---------------------------------------------------------------------------------------------------------
// The run.

/**
 * Rows left 'failed' after signing (or stuck in 'paying') whose payment IS recorded on the loan: mark them paid and
 * take the 🚨 back. Read-only on money: it never sends anything, only looks the saved tx up. Once per row (the
 * status guard on the update).
 */
const reconcilePaid = async (svc: Svc) => {
   const now = Date.now();
   const { data } = await svc
      .from('auto_repays')
      .select('id, user_id, loan_id, amount, tx_hash, status, detail, updated_at')
      .in('status', ['failed', 'paying'])
      .not('tx_hash', 'is', null)
      .gt('updated_at', new Date(now - 3 * 86_400_000).toISOString());
   for (const r of (data ?? []) as Array<{
      id: number;
      user_id: string;
      loan_id: string;
      amount: number | string | null;
      tx_hash: string;
      status: string;
      detail: string | null;
      updated_at: string;
   }>) {
      // A 'paying' row may still be going out in another run: leave it until that run must be over.
      if (r.status === 'paying' && now - Date.parse(r.updated_at) < 10 * 60_000) continue;
      if (!(await isRecorded(svc, r.loan_id, r.tx_hash))) continue;
      const { data: moved } = await svc
         .from('auto_repays')
         .update({
            status: 'paid',
            detail: `recorded; was ${r.status}${r.detail ? `: ${r.detail}` : ''}`.slice(0, 500),
            updated_at: new Date().toISOString()
         })
         .eq('id', r.id)
         .eq('status', r.status)
         .select('id');
      if (!moved?.length) continue;
      const { data: u } = await svc.from('users').select(USER_COLUMNS).eq('id', r.user_id).maybeSingle();
      await postTeam(
         svc,
         r.user_id,
         `✅ Auto-pay for ${u ? whoLabel(u as Who) : r.user_id} (${usd(Number(r.amount ?? 0))}) did go through and is recorded on the loan. ${r.status === 'failed' ? 'Ignore the 🚨 about it: nobody' : 'Nobody'} needs to pay again.\nhttps://basescan.org/tx/${r.tx_hash}`
      );
   }
};

type LoanRow = {
   id: string;
   borrower_user_id: string;
   borrower_wallet: string | null;
   lender_wallet: string | null;
   vault_address: string | null;
   total_repayment_amount: number | string;
   repaid_amount: number | string | null;
   repayment_schedule: unknown;
   funded_at: string | null;
   due_date: string | null;
   due_timezone: string | null;
   on_hold_since: string | null;
   market: string | null;
};

type Line = { loan: string; who: string; note: string };

export const runAutoRepay = async (
   svc: Svc,
   resolveContact: ResolveMessengerContact,
   metaPsid: MetaPsidForContact,
   opts: { dry?: boolean } = {}
) => {
   const dry = Boolean(opts.dry);
   const mode = await readMode(svc);
   if (!dry && mode === 'off') return { ok: false, reason: 'switched_off' };
   if (!dry) await reconcilePaid(svc);
   const quiet = !isCheckinSendHour(); // paying goes on at night; messages are push-only then (tellBorrower)

   const { data: loanRows, error } = await svc
      .from('loans')
      .select('*' /* the fee discount is merged on below (loan_fee_discounts), like the Repay screen */)
      .not('funded_at', 'is', null)
      .is('repaid_at', null)
      .is('refunded_at', null)
      .is('offplatform_settled_at', null);
   if (error) return { ok: false, reason: error.message };
   const loans = ((await withFeeDiscounts(svc, (loanRows ?? []) as LoanRow[])) as LoanRow[]).filter(
      (l) => l.borrower_user_id && l.borrower_wallet && l.market !== 'ID' && !l.on_hold_since
   );
   const userIds = [...new Set(loans.map((l) => l.borrower_user_id))];
   const { data: userRows } = userIds.length ? await svc.from('users').select(USER_COLUMNS).in('id', userIds) : { data: [] };
   const users = new Map(((userRows ?? []) as Who[]).map((u) => [u.id, u]));

   // Instant Wallet borrowers only (their own loan wallet), test accounts only in test mode.
   let mine = loans.filter((l) => {
      const u = users.get(l.borrower_user_id);
      if (!u || u.wallet_provider !== 'openfort' || u.wallet_address?.toLowerCase() !== l.borrower_wallet?.toLowerCase()) return false;
      return mode === 'on' || (mode === 'test' && Boolean(u.is_test)) || dry;
   });
   const payAllowed = (u: Who) => mode === 'on' || (mode === 'test' && Boolean(u.is_test));
   // A real run only looks at loans auto-pay set up (or one waiting for its day); dry run shows everyone.
   const allIds = mine.map((l) => l.id);
   const { data: liveGrantRows } = allIds.length
      ? await svc
           .from('auto_repay_grants')
           .select('loan_id, created_at')
           .in('loan_id', allIds)
           .eq('status', 'active')
           .gt('valid_until', new Date().toISOString())
      : { data: [] };
   const { data: waitingRows } = allIds.length
      ? await svc.from('auto_repays').select('loan_id').in('loan_id', allIds).eq('status', 'waiting')
      : { data: [] };
   const grantedAt = new Map<string, string>();
   for (const g of (liveGrantRows ?? []) as Array<{ loan_id: string; created_at: string }>) {
      if (!grantedAt.has(g.loan_id) || g.created_at > grantedAt.get(g.loan_id)!) grantedAt.set(g.loan_id, g.created_at);
   }
   const waitingLoans = new Set(((waitingRows ?? []) as Array<{ loan_id: string }>).map((r) => r.loan_id));
   if (!dry) mine = mine.filter((l) => grantedAt.has(l.id) || waitingLoans.has(l.id));
   const walletsToRead = [...new Set(mine.map((l) => l.borrower_wallet!.toLowerCase()))];
   const balancesReadAt = Date.now();
   const balances = await usdcBalances(walletsToRead);
   // Last balance seen per wallet: a wallet that didn't move (and has no new grant / waiting row) is skipped.
   const { data: watchRows } = walletsToRead.length
      ? await svc.from('auto_repay_watch').select('wallet, balance, seen_at').in('wallet', walletsToRead)
      : { data: [] };
   const watch = new Map(
      ((watchRows ?? []) as Array<{ wallet: string; balance: number | string; seen_at: string }>).map((w) => [w.wallet, w])
   );

   const loanIds = mine.map((l) => l.id);
   const { data: doneRows } = loanIds.length
      ? await svc.from('auto_repays').select('id, loan_id, deposit_hash, deposit_amount, status, pay_from').in('loan_id', loanIds)
      : { data: [] };
   const done = (doneRows ?? []) as Array<{
      id: number;
      loan_id: string;
      deposit_hash: string;
      deposit_amount: number | null;
      status: string;
      pay_from: string | null;
   }>;
   const { data: grantRows } = loanIds.length
      ? await svc
           .from('auto_repay_grants')
           .select('id, loan_id, openfort_account_id, valid_until')
           .in('loan_id', loanIds)
           .eq('status', 'active')
           .gt('valid_until', new Date().toISOString())
           .order('created_at', { ascending: false })
      : { data: [] };
   const grants = new Map<string, { id: number; openfort_account_id: string | null }>();
   for (const g of (grantRows ?? []) as Array<{ id: number; loan_id: string; openfort_account_id: string | null }>) {
      if (!grants.has(g.loan_id)) grants.set(g.loan_id, g);
   }

   // A run that died mid-send leaves 'paying' behind: tell the team once, never resend on its own.
   if (!dry) {
      const { data: stuck } = await svc
         .from('auto_repays')
         .update({ status: 'failed', detail: '[stuck in paying] check the wallet / vault by hand', updated_at: new Date().toISOString() })
         .eq('status', 'paying')
         .lt('updated_at', new Date(Date.now() - 30 * 60_000).toISOString())
         .select('id, user_id, loan_id, amount, intent_id');
      for (const r of (stuck ?? []) as Array<{ user_id: string; loan_id: string; amount: number | null; intent_id: string | null }>) {
         await postTeam(
            svc,
            r.user_id,
            `🚨 Auto-pay stuck (loan ${r.loan_id.slice(0, 8)}, ${usd(Number(r.amount ?? 0))}${r.intent_id ? `, intent ${r.intent_id}` : ''}): it may or may not have gone out. Check the wallet / vault before anyone pays again.`
         );
      }
   }

   // Self-test before the first real payment (nobody ran the probe by hand): the first borrower whose app set
   // auto-pay up gets the no-money call (vault.approve(0xdead, 0)) signed by our key, after the usual gas top-up.
   // Pass → auto_repay_proven = true and payments start. Fail → auto_repay off + 🚨 to the team. No money moves.
   if (!dry && (await readSetting(svc, 'auto_repay_proven')) !== 'true') {
      const { data: first } = await svc
         .from('auto_repay_grants')
         .select('user_id')
         .eq('status', 'active')
         .gt('valid_until', new Date().toISOString())
         .order('created_at', { ascending: true })
         .limit(1)
         .maybeSingle();
      if (!first?.user_id) return { ok: true, mode, proven: false, reason: 'waiting for the first borrower to set auto-pay up' };
      await prepareGas(svc, first.user_id).catch(() => null);
      const probe = await runAutoRepayProbe(svc, first.user_id);
      if (!probe.ok) {
         await svc.from('telegram_bot_settings').upsert({ key: 'auto_repay', value: 'off' }, { onConflict: 'key' });
         await postTeam(
            svc,
            first.user_id,
            `🚨 Auto-pay self-test FAILED, so auto-pay switched itself off. No money moved.\n${JSON.stringify(probe).slice(0, 600)}`
         );
         return { ok: false, mode, proven: false, probe };
      }
      await svc.from('telegram_bot_settings').upsert({ key: 'auto_repay_proven', value: 'true' }, { onConflict: 'key' });
      await postTeam(
         svc,
         first.user_id,
         `✅ Auto-pay self-test passed: our key sent a no-money call from a borrower's Instant Wallet (tx ${probe.txHash ?? '?'}). Auto-pay now pays when money arrives.`
      );
   }

   let secret: string | null = null;
   let signer: Awaited<ReturnType<typeof getSessionAccount>> = null;
   const lines: Line[] = [];
   let paid = 0;
   // Loans whose wallet looks funded on the Repay screen but that we are NOT paying now (their own money is
   // short, it's too early, no fresh deposit, the payment failed). The Repay screen reads these
   // (rpc auto_repay_not_paying) and shows the Pay button instead of "Auto-pay is paying it…".
   const notPaying: Array<{ loan_id: string; user_id: string; balance: number; reason: string; seen_at: string }> = [];

   for (const loan of mine) {
      const u = users.get(loan.borrower_user_id)!;
      const wallet = loan.borrower_wallet!.toLowerCase();
      const balance = balances.get(wallet) ?? 0n;
      const who = whoLabel(u);
      const waiting = done.find((d) => d.loan_id === loan.id && d.status === 'waiting');
      if (!balances.has(wallet)) continue; // read failed this run
      if (balance <= 0n && !waiting) continue;
      const seen = watch.get(wallet);
      const grantTime = grantedAt.get(loan.id);
      const unchanged = seen && toMicros(Number(seen.balance)) === balance && !(grantTime && grantTime > seen.seen_at);
      if (!dry && unchanged && !waiting) continue;

      // What the Repay screen asks (fee discount included), never more.
      const owedDb = toMicros(openLoanOwed(loan as never));
      const isVault = Boolean(loan.vault_address);
      const vaultLeft = isVault ? await vaultDueLeft(loan.id).catch(() => null) : null;
      const owed = vaultLeft !== null && vaultLeft < owedDb ? vaultLeft : owedDb;
      const next = pickNextRepay([loan as never]);
      const ruleAndTier = await loanTimingFor(svc, u.id, loan.funded_at).catch(() => null);
      const timing = {
         funded_at: loan.funded_at,
         due_date: loan.due_date,
         due_timezone: loan.due_timezone,
         due_moved_days: (loan as { due_moved_days?: number | null }).due_moved_days ?? 0,
         owed: fromMicros(owed),
         rule: ruleAndTier?.rule ?? undefined,
         group: ruleAndTier?.group ?? null
      };
      const early = isEarly(timing, Date.now());
      // Only money THEY sent in since funding (minus what's been repaid) can pay: never the loan money
      // still sitting in the wallet. One inbound read per wallet that holds anything.
      let inbound: Inbound[];
      try {
         inbound = await inboundUsdc(wallet, loan.funded_at, balancesReadAt);
      } catch (err) {
         // Forget the balance too: saved as "seen", this deposit would be skipped on every later run.
         console.error('[auto-repay] deposits unreadable, trying again next run', loan.id, err instanceof Error ? err.message : err);
         balances.delete(wallet);
         if (dry) lines.push({ loan: loan.id, who, note: 'deposits unreadable this run' });
         continue;
      }
      const ours = [VAULT_ADDRESS, VAULT_OPERATOR, loan.lender_wallet ?? '', loan.vault_address ?? ''];
      const own = ownMoney(inbound, { fundedAt: loan.funded_at, ours, repaid: Number(loan.repaid_amount ?? 0) });
      const usable = own < balance ? own : balance;
      const decision = decidePay({ balance: usable, owed, partLeft: next ? toMicros(next.amount) : null, early });
      const skip = (reason: string) => {
         if (!screenSaysFunded(balance, owed)) return;
         notPaying.push({
            loan_id: loan.id,
            user_id: u.id,
            balance: fromMicros(balance),
            reason: reason.slice(0, 200),
            seen_at: new Date().toISOString()
         });
         if (dry)
            lines.push({
               loan: loan.id,
               who,
               note: `not paying, wallet looks funded (balance ${usd(fromMicros(balance))}, their own ${usd(fromMicros(usable))}, owed ${usd(fromMicros(owed))}): ${reason}`
            });
      };

      // A deposit we already said we'd pay on its day.
      let deposit: Inbound | null = null;
      let rowId: number | null = null;
      if (waiting) {
         if (decision.kind !== 'pay') {
            if (decision.kind === 'settled' || decision.kind === 'short') {
               if (!dry)
                  await svc
                     .from('auto_repays')
                     .update({ status: 'failed', detail: `no longer covered (${decision.kind})`, updated_at: new Date().toISOString() })
                     .eq('id', waiting.id);
               lines.push({ loan: loan.id, who, note: `waiting row closed: ${decision.kind}` });
            }
            skip(decision.kind === 'wait' ? 'too early, waiting for their day' : `their own money: ${decision.kind}`);
            continue;
         }
         deposit = { hash: waiting.deposit_hash, from: '', amount: Number(waiting.deposit_amount ?? 0), at: '' };
         rowId = waiting.id;
      } else {
         const handled = new Set(done.filter((d) => d.loan_id === loan.id).map((d) => d.deposit_hash.toLowerCase()));
         deposit = freshDeposit(inbound, { fundedAt: loan.funded_at, ours, handled });
         if (!deposit || decision.kind === 'short' || decision.kind === 'settled') {
            skip(decision.kind === 'short' ? 'their own money is short (the rest is loan money or ours)' : 'no fresh deposit of their own');
            continue;
         }
      }

      const lang = autoRepayLang(u.preferred_locale);
      const name = checkinFirstName(u);
      const grant = grants.get(loan.id) ?? null;
      const amount = 'micros' in decision ? decision.micros : 0n;
      const allowance = isVault && grant ? await vaultAllowance(wallet).catch(() => 0n) : 0n;
      const canAutoPay = payAllowed(u) && isVault && Boolean(grant) && allowance >= amount;
      const payFrom = payFromAt(timing);

      // What we'd do.
      const action: 'pay' | 'wait' | 'nudge' = !canAutoPay ? 'nudge' : decision.kind === 'pay' ? 'pay' : 'wait';
      const why = !payAllowed(u)
         ? `auto-pay ${mode} for them`
         : !isVault
           ? 'not a vault loan'
           : !grant
             ? 'no auto-pay grant'
             : allowance < amount
               ? `allowance ${usd(fromMicros(allowance))}`
               : '';
      if (dry) {
         lines.push({
            loan: loan.id,
            who,
            note: `would ${action} ${usd(fromMicros(amount))} (deposit ${usd(deposit.amount)}, balance ${usd(fromMicros(balance))}, their own ${usd(fromMicros(usable))}, owed ${usd(fromMicros(owed))}${early ? ', early' : ''}${why ? `; ${why}` : ''})`
         });
         continue;
      }
      // Not ours to pay (no grant / allowance / vault loan): the wallet-arrival job says "tap Repay".
      if (action === 'nudge') {
         skip(why || 'not ours to pay');
         continue;
      }

      // One payment per loan at a time: the cron and the Alchemy push can run side by side, and a second
      // deposit must not start a payment while the first one is still going out (fresh read, not the start-of-run list).
      if (action === 'pay') {
         const { count: inFlight } = await svc
            .from('auto_repays')
            .select('id', { count: 'exact', head: true })
            .eq('loan_id', loan.id)
            .eq('status', 'paying');
         if ((inFlight ?? 0) > 0) continue;
      }

      // Claim the deposit (unique per loan + deposit: two runs never both act).
      if (!rowId) {
         const { data: claimed } = await svc
            .from('auto_repays')
            .upsert(
               {
                  loan_id: loan.id,
                  user_id: u.id,
                  deposit_hash: deposit.hash,
                  deposit_amount: deposit.amount,
                  deposit_at: deposit.at || null,
                  status: action === 'pay' ? 'paying' : 'waiting',
                  amount: fromMicros(amount),
                  pay_from: action === 'wait' ? (payFrom?.toISOString() ?? null) : null
               },
               { onConflict: 'loan_id,deposit_hash', ignoreDuplicates: true }
            )
            .select('id');
         rowId = (claimed as Array<{ id: number }> | null)?.[0]?.id ?? null;
         if (!rowId) continue;
      } else {
         const { data: moved } = await svc
            .from('auto_repays')
            .update({ status: 'paying', amount: fromMicros(amount), updated_at: new Date().toISOString() })
            .eq('id', rowId)
            .eq('status', 'waiting')
            .select('id');
         if (!moved?.length) continue;
      }

      if (action === 'wait') {
         const told = await tellBorrower(svc, u, resolveContact, metaPsid, {
            text: waitText(name, deposit.amount, (payFrom ?? new Date()).toISOString(), loan.due_timezone, lang)
         });
         await svc
            .from('auto_repays')
            .update({ channel: told.channel, detail: told.detail || null })
            .eq('id', rowId);
         await postTeam(
            svc,
            u.id,
            `⏳ Auto-pay waiting: ${who} put ${usd(deposit.amount)} in their wallet early; we pay ${usd(fromMicros(amount))} on ${payFrom?.toISOString().slice(0, 10) ?? '?'} (2nd half of the loan).`
         );
         lines.push({ loan: loan.id, who, note: `waiting until ${payFrom?.toISOString()}` });
         skip('too early, waiting for their day');
         continue;
      }

      // Pay. The screen goes back to "Auto-pay is paying it…" (a tap now would send the money twice).
      await svc.from('auto_repay_not_paying').delete().eq('loan_id', loan.id);
      const stage = { submitted: false };
      try {
         secret ??= await openfortSecret(svc);
         if (!secret) throw new Error('no Openfort secret (OPENFORT_PAYOUT)');
         signer ??= await getSessionAccount(svc, false);
         if (!signer) throw new Error('no auto-pay session key (run auto_repay_setup)');
         let accountId = grant!.openfort_account_id;
         if (!accountId) {
            accountId = await openfortAccountId(secret, wallet);
            if (!accountId) throw new Error('Openfort account not found for wallet');
            await svc.from('auto_repay_grants').update({ openfort_account_id: accountId }).eq('id', grant!.id);
         }
         // Re-read right before sending: they may have tapped Repay themselves meanwhile.
         const leftNow = await vaultDueLeft(loan.id);
         const sendMicros = leftNow !== null && leftNow < amount ? leftNow : amount;
         if (sendMicros <= 0n) throw new Error('already paid');
         const sent = await sendVaultRepay(
            svc,
            { secret, accountId, userId: u.id, loanId: loan.id, micros: sendMicros, signer },
            stage,
            async (intentId) => {
               await svc.from('auto_repays').update({ intent_id: intentId }).eq('id', rowId);
            }
         );
         await svc
            .from('auto_repays')
            .update({ intent_id: sent.intentId, tx_hash: sent.txHash, updated_at: new Date().toISOString() })
            .eq('id', rowId);
         if (!sent.txHash) throw new Error(`sent but no tx hash yet (intent ${sent.intentId}) — check Openfort before retrying`);
         const rec = await recordRepay(svc, loan.id, u.id, sent.txHash);
         const paidUsd = fromMicros(sendMicros);
         // Left = what the database still owes, not the vault: after a paid extension the vault can be paid in full
         // while the extension fee is still owed (never say "fully paid" then).
         const left = Math.max(0, fromMicros(owedDb) - paidUsd);
         // Their extra money still in the wallet after paying (read fresh; the payment just left it).
         const walletLeft = fromMicros((await usdcBalances([wallet]).catch(() => new Map<string, bigint>())).get(wallet) ?? 0n);
         const told = await tellBorrower(svc, u, resolveContact, metaPsid, {
            text: paidText(name, paidUsd, left, lang, walletLeft),
            paid: { amountText: `${paidUsd.toFixed(2)} USDC` }
         });
         await svc
            .from('auto_repays')
            .update({
               status: 'paid',
               amount: paidUsd,
               channel: told.channel,
               detail: [rec.ok ? '' : `record: ${rec.detail}`, sent.detail, told.detail].filter(Boolean).join(' · ') || null,
               updated_at: new Date().toISOString()
            })
            .eq('id', rowId);
         await postTeam(
            svc,
            u.id,
            `🤖 Auto-paid ${usd(paidUsd)} for ${who} from their Instant Wallet (deposit ${usd(deposit.amount)}).${left > 0.005 ? ` Left: ${usd(left)}.` : ' Loan fully paid.'}${walletLeft >= 0.1 ? ` ${usd(walletLeft)} still in their wallet (told them).` : ''}${rec.ok ? '' : `\n⚠️ Not recorded: ${rec.detail} — replay confirm-loan-payment with tx ${sent.txHash}`}`
         );
         paid++;
         lines.push({
            loan: loan.id,
            who,
            note: `paid ${usd(paidUsd)} tx ${sent.txHash}${rec.ok ? '' : ` (record failed: ${rec.detail})`}`
         });
      } catch (err) {
         const reason = err instanceof Error ? err.message : String(err);
         // Never retried automatically: a send that may have gone out must be checked by a person first.
         await svc
            .from('auto_repays')
            .update({
               status: 'failed',
               detail: `${stage.submitted ? '[submitted] ' : ''}${reason}`.slice(0, 500),
               updated_at: new Date().toISOString()
            })
            .eq('id', rowId);
         // Only when nothing was sent: otherwise they might pay twice. The team checks those by hand.
         const told = stage.submitted
            ? { channel: null }
            : await tellBorrower(svc, u, resolveContact, metaPsid, {
                 text: nudgeText(name, deposit.amount, lang, early ? (payFrom?.toISOString() ?? null) : null, loan.due_timezone),
                 nudge: {
                    amountText: usd(fromMicros(owed)),
                    dueText: loan.due_date ? new Date(loan.due_date).toISOString().slice(0, 10) : 'soon'
                 }
              });
         await postTeam(
            svc,
            u.id,
            stage.submitted
               ? `🚨 Auto-pay for ${who} (${usd(fromMicros(amount))}) was SIGNED but the result is unclear: ${reason}\nCheck the wallet / vault before anyone pays again. Borrower not told to pay.`
               : `⚠️ Auto-pay failed for ${who} (${usd(fromMicros(amount))}): ${reason}\nTold them to tap Repay${told.channel ? ` on ${told.channel}` : ''}.`
         );
         lines.push({ loan: loan.id, who, note: `failed: ${reason}` });
         // Nothing went out: the Pay button is theirs again. A signed send stays on the wait (never pay twice).
         if (!stage.submitted) skip(`failed: ${reason}`);
      }
   }

   if (!dry && balances.size) {
      const now = new Date().toISOString();
      await svc.from('auto_repay_watch').upsert(
         [...balances.entries()].map(([wallet, b]) => ({ wallet, balance: fromMicros(b), seen_at: now })),
         { onConflict: 'wallet' }
      );
   }
   if (!dry && notPaying.length) {
      // Never while a payment is (or may be) going out: another run can be sending this loan's money right
      // now (cron + Alchemy push side by side), or a send was signed with an unclear result. A Pay button
      // then would send the money twice. Fresh read, not the start-of-run list.
      const { data: live } = await svc
         .from('auto_repays')
         .select('loan_id, status, detail')
         .in(
            'loan_id',
            notPaying.map((n) => n.loan_id)
         )
         .in('status', ['paying', 'failed'])
         .gt('updated_at', new Date(Date.now() - 86_400_000).toISOString());
      const busy = new Set(
         ((live ?? []) as Array<{ loan_id: string; status: string; detail: string | null }>)
            .filter((r) => r.status === 'paying' || (r.detail ?? '').startsWith('[submitted]'))
            .map((r) => r.loan_id)
      );
      const rows = notPaying.filter((n) => !busy.has(n.loan_id));
      const { error } = rows.length ? await svc.from('auto_repay_not_paying').upsert(rows, { onConflict: 'loan_id' }) : { error: null };
      if (error) console.error('[auto-repay] not-paying save failed', error.message);
   }

   return { ok: true, dry, mode, quiet, checked: mine.length, withMoney: [...balances.values()].filter((b) => b > 0n).length, paid, lines };
};
