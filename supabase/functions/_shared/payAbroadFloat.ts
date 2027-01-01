// Repay from abroad: the float. The moment the team marks an order "The USDT arrived", the borrower's USDC goes out
// of the float wallet by itself, so nobody waits for a Binance withdrawal (George, 2027-01-01: "people expect it
// immediate", "make this automatic").
//
// This file sends nothing by itself. The SENDER is the fee discount's (_shared/feeDiscountSender.ts, sendTopUp): the
// hash is saved before the transaction is broadcast, one attempt is alive at a time, and a second transfer is only
// allowed with proof that the first moved no money. The CHAIN is the fee discount's too (_shared/feeDiscountChain.ts,
// makeChain): the server's small wallet calls USDC transferFrom(float → the borrower's wallet) inside the amount the
// owner approved. No key of the float wallet is on the server. Here is only the payouts' own STORE (the database rules
// in 20270103050000_pay_abroad_float.sql: one payout an order, the order's own amount, the wallet on the loan, a max a
// payout and a cap a day) and what the team is told.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import {
   type Attempt,
   type ClaimResult,
   sendTopUp,
   type TopUpAlerts,
   type TopUpDeps,
   type TopUpMode,
   type TopUpResult,
   type TopUpState,
   type TopUpStore
} from './feeDiscountSender.ts';
import { sendTelegramMessage } from './telegram.ts';

/** Under this much approved or in the wallet, the team is told to refill (once in six hours). */
export const LOW_USD = 60;
const LOW_KEY = 'pay_abroad_float_low_alerted_at';
const LOW_EVERY_MS = 6 * 60 * 60 * 1000;
const PAGE = 'https://moodeng.app/admin/pay-abroad';

// Loaded when first needed: the chain file reads its settings from the environment as it loads.
const makeChain = async (svc: SupabaseClient) => (await import('./feeDiscountChain.ts')).makeChain(svc);

const usd = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const cap = (n: bigint) => Number(n > 9_000_000_000_000n ? 9_000_000_000_000n : n);

/** Why a payout is waiting, in the team's words. Pure. */
export const waitingReason = (why: string): string => {
   if (why === 'allowance_low') return 'the amount you approved has run out';
   if (why === 'balance_low') return 'the float wallet has too little USDC';
   if (why === 'daily_cap') return 'the cap for 24 hours was reached';
   if (why === 'over_max') return 'it is above the max for one payout';
   if (why === 'no_reserve') return 'no float wallet is set';
   if (why === 'off') return 'the float is switched off';
   if (why === 'spender_mismatch') return 'the server wallet is not the approved spender in settings';
   if (why === 'bad_destination') return 'the loan has no usable wallet';
   if (why === 'not_arrived') return 'the order is not marked "The USDT arrived"';
   if (why === 'busy') return 'the server wallet was busy; it is tried again in a few minutes';
   return why;
};

/** The three posts. The first line of each is the rule in team_post_rules. Pure. */
export const sentPost = (name: string, amount: number, txHash: string, closes: boolean): string =>
   [
      `💸 Paid from the float · ${name}`,
      `${usd(amount)} USDC went to ${name}'s Moodeng wallet by itself.`,
      closes ? 'Their loan closes by itself in a few minutes.' : `${name} still has to tap Repay in the app. Their card tells them so.`,
      `https://basescan.org/tx/${txHash}`
   ].join('\n');

export const waitingPost = (name: string, amount: number, why: string): string =>
   why.startsWith('needs a person')
      ? [
           `🧑‍🔧 Float payout needs a person · ${name}`,
           `We cannot tell whether ${usd(amount)} USDC reached ${name}'s wallet: ${why.replace(/^needs a person:\s*/, '')}.`,
           'Nothing more is sent for this order. Look at the float wallet on Basescan, then the owner closes it on the page.'
        ].join('\n')
      : [
           `⚠️ Float payout waiting · ${name}`,
           `${usd(amount)} USDC for ${name} was not sent: ${waitingReason(why)}.`,
           'It is tried again every 5 minutes. Or pay by hand from Binance, as before, and close it on the page.'
        ].join('\n');

export const lowPost = (approved: number, inWallet: number): string =>
   [
      '🪙 The float is low',
      `Approved: ${usd(approved)}. In the float wallet: ${usd(inWallet)}.`,
      'Move USDC from Binance into the float wallet, or approve more: Admin → Repay from abroad → The float.'
   ].join('\n');

const setting = async (svc: SupabaseClient, key: string): Promise<string> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return String((data as { value?: string } | null)?.value ?? '').trim();
};

const nameOf = async (svc: SupabaseClient, userId: string | null): Promise<string> => {
   if (!userId) return 'a borrower';
   const { data } = await svc.from('users').select('display_name, username').eq('id', userId).maybeSingle();
   return String(data?.display_name || data?.username || 'a borrower');
};

/** The sender's store, for payouts. The id the sender calls "loan" is the ORDER here. */
export const floatStore = (svc: SupabaseClient): TopUpStore => ({
   state: async (orderId) => {
      const { data, error } = await svc.rpc('pay_abroad_payout_state', { p_order: orderId });
      if (error) throw new Error(`pay_abroad_payout_state: ${error.message}`);
      if (!data) return null;
      const row = data as TopUpState & { attempt: (Attempt & { nonce: number | string | null }) | null };
      if (row.attempt && row.attempt.nonce !== null) row.attempt.nonce = Number(row.attempt.nonce);
      return row as TopUpState;
   },
   claim: async (orderId, allowance, balance, spender) => {
      const { data, error } = await svc.rpc('pay_abroad_payout_claim', {
         p_order: orderId,
         p_allowance_micros: cap(allowance),
         p_balance_micros: cap(balance),
         p_spender: spender
      });
      if (error) throw new Error(`pay_abroad_payout_claim: ${error.message}`);
      return (data ?? { error: 'claim_failed' }) as ClaimResult;
   },
   saveSigned: async (attemptId, hash, nonce, raw, block) => {
      const { data, error } = await svc.rpc('pay_abroad_payout_signed', {
         p_attempt: attemptId,
         p_tx_hash: hash,
         p_nonce: nonce,
         p_raw_tx: raw,
         p_block: block
      });
      if (error) throw new Error(`pay_abroad_payout_signed: ${error.message}`);
      return data === true;
   },
   result: async (attemptId, outcome, seen, detail, proof) => {
      const { data, error } = await svc.rpc('pay_abroad_payout_result', {
         p_attempt: attemptId,
         p_outcome: outcome,
         p_detail: detail ?? null,
         p_expect_outcome: seen.outcome,
         p_expect_tx_hash: seen.txHash,
         p_proof: proof ?? null
      });
      if (error) return { error: `rpc: ${error.message}` };
      const failed = (data as { error?: string } | null)?.error;
      return failed ? { error: failed } : { ok: true as const };
   },
   explained: async (hash, orderId) => {
      const { data, error } = await svc.rpc('pay_abroad_payout_explained', { p_hash: hash, p_order: orderId });
      if (error) throw new Error(`pay_abroad_payout_explained: ${error.message}`);
      return data === true;
   },
   needsPerson: async (orderId, note) => {
      const { data, error } = await svc.rpc('pay_abroad_payout_needs_person', { p_order: orderId, p_note: note });
      if (error) throw new Error(`pay_abroad_payout_needs_person: ${error.message}`);
      return data === true;
   },
   markAlerted: async (orderId, why) => {
      const { data, error } = await svc.rpc('pay_abroad_payout_mark_alerted', { p_order: orderId, p_error: why.slice(0, 300) });
      if (error) throw new Error(`pay_abroad_payout_mark_alerted: ${error.message}`);
      return data === true;
   }
});

/** What the team is told. `closes` = does auto-pay close that loan by itself (asked only when a payout went out). */
export const floatAlerts = (svc: SupabaseClient, closes: (loanOrderId: string) => Promise<boolean>): TopUpAlerts => {
   const post = async (text: string, userId: string | null) => {
      const chat = await setting(svc, 'team_group_chat_id');
      if (!chat) return;
      await sendTelegramMessage(chat, text, {
         inlineKeyboard: [[{ text: 'Open Repay from abroad', url: PAGE }]],
         ...(userId ? { aboutUserIds: [userId] } : {})
      }).catch((err) => console.error('[float] post failed', err instanceof Error ? err.message : err));
   };
   return {
      pending: async (info) => {
         console.error(JSON.stringify({ evt: 'pay_abroad_float_waiting', order: info.loanId, why: info.why }));
         await post(waitingPost(await nameOf(svc, info.borrowerUserId), info.amount, info.why), info.borrowerUserId);
      },
      sent: async (info) => {
         console.log(JSON.stringify({ evt: 'pay_abroad_float_sent', order: info.loanId, tx: info.txHash }));
         await post(
            sentPost(await nameOf(svc, info.borrowerUserId), info.amount, info.txHash, await closes(info.loanId).catch(() => false)),
            info.borrowerUserId
         );
      }
   };
};

/** serverWallet = the wallet that signs, as it IS (the owner approves this one; settings may lag behind it). */
export type FloatNumbers = { approvedUsd: number | null; inWalletUsd: number | null; gasEth: number | null; serverWallet: string | null };

/** What the float can pay right now, read on Base. null = could not read. Never throws. */
export const floatNumbers = async (svc: SupabaseClient, wallet: string | null): Promise<FloatNumbers> => {
   const none: FloatNumbers = { approvedUsd: null, inWalletUsd: null, gasEth: null, serverWallet: null };
   try {
      const chain = await makeChain(svc);
      const spender = await chain.spender();
      if (!wallet) return { ...none, serverWallet: spender, gasEth: Number(await chain.ethBalance()) / 1e18 };
      const [allowance, balance, eth] = await Promise.all([chain.allowance(wallet, spender), chain.balance(wallet), chain.ethBalance()]);
      return { approvedUsd: cap(allowance) / 1e6, inWalletUsd: Number(balance) / 1e6, gasEth: Number(eth) / 1e18, serverWallet: spender };
   } catch (err) {
      console.warn('[float] numbers', err instanceof Error ? err.message : err);
      return none;
   }
};

/** After a payout: is the float running low? The team is told once in six hours. Never throws. */
const warnIfLow = async (svc: SupabaseClient): Promise<void> => {
   try {
      const wallet = (await setting(svc, 'pay_abroad_float_wallet')).toLowerCase();
      // No float wallet: nothing to read (and nothing was paid from it).
      if (!/^0x[0-9a-f]{40}$/.test(wallet)) return;
      const n = await floatNumbers(svc, wallet);
      if (n.approvedUsd === null || n.inWalletUsd === null) return;
      if (n.approvedUsd >= LOW_USD && n.inWalletUsd >= LOW_USD) return;
      const last = Number.parseInt(await setting(svc, LOW_KEY), 10);
      if (Number.isFinite(last) && Date.now() - last < LOW_EVERY_MS) return;
      await svc.from('telegram_bot_settings').upsert({ key: LOW_KEY, value: String(Date.now()) }, { onConflict: 'key' });
      const chat = await setting(svc, 'team_group_chat_id');
      if (chat)
         await sendTelegramMessage(chat, lowPost(n.approvedUsd, n.inWalletUsd), {
            inlineKeyboard: [[{ text: 'Open Repay from abroad', url: PAGE }]]
         });
   } catch (err) {
      console.warn('[float] low check', err instanceof Error ? err.message : err);
   }
};

export type FloatResult = TopUpResult | { status: 'by_hand'; error: string };

/**
 * Pay one order's borrower from the float.
 *   'auto'  — right after the team's "The USDT arrived". Makes the order's one payout and sends it.
 *   'retry' — the 5-minute job: finishes what is open. Never starts a payout for an order that has none.
 *   'admin' — the team's "Try again now" on the page.
 * "by_hand" = the float is off or not set up: the team pays from Binance as before. Never throws.
 */
export const payFromFloat = async (
   svc: SupabaseClient,
   orderId: string,
   mode: TopUpMode,
   closes: (orderId: string) => Promise<boolean> = async () => false,
   deps?: TopUpDeps
): Promise<FloatResult> => {
   try {
      if (mode === 'auto') {
         const { data, error } = await svc.rpc('pay_abroad_payout_begin', { p_order: orderId });
         if (error) throw new Error(`pay_abroad_payout_begin: ${error.message}`);
         const why = (data as { error?: string } | null)?.error;
         if (why === 'off' || why === 'no_float') return { status: 'by_hand', error: why };
         if (why) {
            console.error(JSON.stringify({ evt: 'pay_abroad_float_not_begun', order: orderId, why }));
            return { status: 'by_hand', error: why };
         }
      }
      const result = await sendTopUp(
         deps ?? { store: floatStore(svc), chain: await makeChain(svc), alerts: floatAlerts(svc, closes) },
         orderId,
         mode
      );
      if (result.status === 'sent') await warnIfLow(svc);
      return result;
   } catch (err) {
      console.error('[float] payFromFloat', err instanceof Error ? err.message : err);
      return { status: 'needs_check', error: err instanceof Error ? err.message : String(err) };
   }
};

/** The 5-minute job: every payout that is open and not waiting for a person. One after the other. */
export const floatRetry = async (
   svc: SupabaseClient,
   closes: (orderId: string) => Promise<boolean> = async () => false
): Promise<Array<{ order: string; status: string; error?: string }>> => {
   const { data, error } = await svc.rpc('pay_abroad_payouts_waiting');
   if (error) throw new Error(`pay_abroad_payouts_waiting: ${error.message}`);
   const out: Array<{ order: string; status: string; error?: string }> = [];
   for (const order of (data ?? []) as string[]) {
      const got = await payFromFloat(svc, order, 'retry', closes);
      out.push({ order, status: got.status, ...(got.error ? { error: got.error } : {}) });
   }
   return out;
};

export type PayoutRow = {
   order_id: string;
   amount: number | string;
   /** direct = Binance pays the borrower straight (payAbroadRefill.ts); the float never touches that order. */
   state: 'pending' | 'claimed' | 'sent' | 'by_hand' | 'direct';
   tx_hash: string | null;
   last_error: string | null;
   needs_person_at: string | null;
   needs_person_note: string | null;
};

/** The payouts of these orders, for the team's boxes. */
export const payoutsOf = async (svc: SupabaseClient, orderIds: string[]): Promise<Map<string, PayoutRow>> => {
   if (!orderIds.length) return new Map();
   const { data } = await svc
      .from('pay_abroad_payouts')
      .select('order_id, amount, state, tx_hash, last_error, needs_person_at, needs_person_note')
      .in('order_id', orderIds);
   return new Map(((data ?? []) as PayoutRow[]).map((p) => [p.order_id, p]));
};

/** Can the float pay at all right now (switch on, a wallet set)? The page shows the by-hand steps when not. */
export const floatReady = async (svc: SupabaseClient): Promise<boolean> => {
   const [on, wallet] = await Promise.all([setting(svc, 'pay_abroad_float'), setting(svc, 'pay_abroad_float_wallet')]);
   return on.toLowerCase() !== 'off' && /^0x[0-9a-f]{40}$/.test(wallet.toLowerCase());
};
