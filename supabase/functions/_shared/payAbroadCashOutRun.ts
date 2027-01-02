// Cash out abroad: the doing. Who is offered it, the ask, "my USDC is sent", "I got it", the team's taps, and what Binance's
// own history shows for a sale. The rules are payAbroadCashOut.ts.
//
// Nothing here sells anything and nothing here moves money: the borrower's own app sends their USDC to the owner's Binance
// (or to the float wallet), and the sale and the release are a person's taps in Binance. What this file does is check,
// remember and tell. Turning that USDC into the USDT that is sold is payAbroadCashIn.ts.
import { buyLink } from './payAbroad.ts';
import type { BinanceOrder } from './payAbroadBinance.ts';
import { binanceLinked, readHistory } from './payAbroadBinanceRun.ts';
import { binanceDeposit, type CoinDeps, coinStuckPost, coinTick } from './payAbroadCashIn.ts';
import {
   alikeSales,
   buyerFor,
   CASH_MAX_USD,
   CASH_WIPED,
   cashAskedPost,
   type CashCard,
   cashCard,
   cashGotPost,
   cashHeld,
   cashLive,
   cashLockedPost,
   cashMin,
   cashOffer,
   cashPaidText,
   type CashProblem,
   cashProblemOf,
   cashReleasedEarlyPost,
   type CashRow,
   type CashStep,
   cashStepFor,
   coinsReady,
   matchSell,
   mayCashMove,
   onSale,
   readCashAsk,
   sendMinutesLeft,
   type TeamMove
} from './payAbroadCashOut.ts';
import { nameOfUser, tell } from './payAbroadOrdersRun.ts';
import { CURRENCY_OF_COUNTRY, findSellers } from './payAbroadRun.ts';
import { sendTelegramFiles, sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const BUCKET = 'income-docs';
const PAGE = 'https://moodeng.app/admin/pay-abroad';
const WALLET = /^0x[0-9a-f]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS =
   'id, user_id, status, problem, fiat, usd, app, pay_to_name, pay_to_number, local_amount, extra_usd, buyer, adv_no, pay_minutes, from_wallet, float_wallet, tx_hash, locked_at, proof_path, binance_order_no, binance_status, coin_state, coin_error, coin_person_at, created_at, updated_at';
const nowIso = () => new Date().toISOString();
const floor2 = (n: number) => Math.floor(n * 100 + 1e-6) / 100;

// --- Base: read only --------------------------------------------------------------------------------------------------

export type Paid = { from: string; to: string; micros: bigint; txHash: string; spendHashes: string[]; unproven?: boolean };
export type Chain = {
   /** USDC in a wallet on Base, in dollars. null = could not read. */
   balanceUsd(wallet: string): Promise<number | null>;
   /** The USDC transfer this hash stands for. 'not_yet' = not on Base yet (ask again); 'bad' = it is not a payment. */
   verify(hash: string, to: string): Promise<Paid | 'not_yet' | 'bad'>;
   /** The hash of a USDC transfer from → to of exactly this many dollars since then; null = none seen. */
   find(from: string, to: string, usd: number, sinceIso: string): Promise<string | null>;
};

/** Base itself. Loaded when first needed: the chain file reads its settings from the environment as it loads. */
export const baseChain = (): Chain => {
   const lib = () => import('./usdcTransfer.ts');
   return {
      balanceUsd: async (wallet) => {
         try {
            const { RPC_URL, rpcCall, USDC_ADDRESS, hexToBigInt } = await lib();
            const data = `0x70a08231${wallet.slice(2).toLowerCase().padStart(64, '0')}`;
            const hex = await rpcCall(RPC_URL, 'eth_call', [{ to: USDC_ADDRESS, data }, 'latest']);
            return typeof hex === 'string' ? Number(hexToBigInt(hex)) / 1e6 : null;
         } catch {
            return null;
         }
      },
      verify: async (hash, to) => {
         const { verifyPayment, PaymentNotConfirmedError } = await lib();
         // A plain transfer first, then a smart-account payment (the same two looks as record-withdrawal).
         for (const method of ['wallet', 'base'] as const) {
            try {
               const paid = await verifyPayment(method, hash, to);
               return {
                  from: paid.from.toLowerCase(),
                  to: paid.to.toLowerCase(),
                  micros: paid.micros,
                  txHash: (paid.txHash ?? hash).toLowerCase(),
                  spendHashes: paid.spendHashes,
                  unproven: paid.unproven
               };
            } catch (err) {
               if (err instanceof PaymentNotConfirmedError) continue;
               if (method === 'base') return 'bad';
            }
         }
         return 'not_yet';
      },
      find: async (from, to, usd, sinceIso) => {
         try {
            const { ALCHEMY_BASE_URL, rpcCall, USDC_ADDRESS, hexToBigInt } = await lib();
            const { BLOCK_SECONDS } = await import('./baseRpc.ts');
            const ageMs = Math.max(0, Date.now() - Date.parse(sinceIso));
            if (!Number.isFinite(ageMs) || ageMs > 3 * 24 * 3600_000) return null;
            const head = Number(await rpcCall(ALCHEMY_BASE_URL, 'eth_blockNumber', []));
            if (!Number.isFinite(head) || head <= 0) return null;
            const fromBlock = Math.max(0, head - Math.ceil((ageMs / 1000 + 120) / BLOCK_SECONDS));
            const history = await rpcCall(ALCHEMY_BASE_URL, 'alchemy_getAssetTransfers', [
               {
                  fromBlock: `0x${fromBlock.toString(16)}`,
                  fromAddress: from,
                  toAddress: to,
                  contractAddresses: [USDC_ADDRESS],
                  category: ['erc20'],
                  order: 'desc',
                  maxCount: '0x32'
               }
            ]);
            const want = BigInt(Math.round(usd * 1_000_000));
            const hit = ((history?.transfers ?? []) as Array<{ hash: string; rawContract?: { value?: string } }>).find(
               (t) => hexToBigInt(t.rawContract?.value ?? '0x') === want
            );
            return hit?.hash?.toLowerCase() ?? null;
         } catch {
            return null;
         }
      }
   };
};

// --- small reads ------------------------------------------------------------------------------------------------------

const setting = async (svc: Svc, key: string): Promise<string> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return String((data as { value?: string } | null)?.value ?? '').trim();
};

/** The float wallet borrowers' USDC is sent to, when cash-outs are open at all. Null = not offered. */
const floatWallet = async (svc: Svc): Promise<string | null> => {
   const [on, wallet] = await Promise.all([setting(svc, 'pay_abroad_cash_out'), setting(svc, 'pay_abroad_float_wallet')]);
   if (on.toLowerCase() === 'off') return null;
   return WALLET.test(wallet.toLowerCase()) ? wallet.toLowerCase() : null;
};

type Place = { fiat: string; country: string; wallet: string };

/** Where their newest real sign-in is, the money of that country, and their own Moodeng wallet. Null = not offered. */
const placeOf = async (svc: Svc, userId: string, now: number): Promise<Place | null> => {
   const { data: user } = await svc.from('users').select('id, market, wallet_address').eq('id', userId).maybeSingle();
   const wallet = String(user?.wallet_address ?? '').toLowerCase();
   if (!user || user.market === 'ID' || !WALLET.test(wallet)) return null;
   const { data: seen } = await svc
      .from('auth_ip_log')
      .select('country_iso')
      .eq('user_id', userId)
      .eq('is_hosting', false)
      .not('country_iso', 'is', null)
      .gt('last_seen_at', new Date(now - 30 * 24 * 3600_000).toISOString())
      .order('last_seen_at', { ascending: false })
      .limit(1);
   const country = String(seen?.[0]?.country_iso ?? '').toUpperCase();
   // At home in the Philippines too since 2027-01-02 (the owner: "this is now the recommended one", "for everyone"). The
   // list itself stays without PH: it also feeds the team's list of people abroad. telegram_bot_settings
   // pay_abroad_cash_out_ph = off shuts it at home again, at once; no row = open.
   const fiat =
      country === 'PH'
         ? (await setting(svc, 'pay_abroad_cash_out_ph')).toLowerCase() === 'off'
            ? undefined
            : 'PHP'
         : CURRENCY_OF_COUNTRY[country];
   return fiat ? { fiat, country, wallet } : null;
};

const oneCashOut = async (svc: Svc, id: unknown): Promise<CashRow | null> => {
   if (typeof id !== 'string' || !UUID.test(id)) return null;
   const { data } = await svc.from('pay_abroad_cash_outs').select(FIELDS).eq('id', id).maybeSingle();
   return (data as CashRow | null) ?? null;
};

export const post = async (
   svc: Svc,
   text: string,
   userId: string,
   buttons: Array<Array<{ text: string; url: string }>> = [],
   /** The cash-out it is about: the button then opens that one alone, with everything about it (George, 2027-01-02). */
   cashId?: string
): Promise<string | null> => {
   try {
      const chat = await setting(svc, 'team_group_chat_id');
      if (!chat) return null;
      await sendTelegramMessage(chat, text, {
         inlineKeyboard: [
            ...buttons,
            [cashId ? { text: 'Open this cash-out', url: `${PAGE}?cash=${cashId}` } : { text: 'Open Repay and cash out', url: PAGE }]
         ],
         aboutUserIds: [userId]
      });
      return chat;
   } catch (err) {
      // The cash-out is saved and on the team's page either way.
      console.error('cashOut post', err instanceof Error ? err.message : err);
      return null;
   }
};

// --- their USDC reached the float -----------------------------------------------------------------------------------

/** Every cash-out that holds somebody's money: the ones this sale could be mistaken for are among them. */
const heldNow = async (svc: Svc): Promise<CashRow[]> => {
   const { data } = await svc
      .from('pay_abroad_cash_outs')
      .select(FIELDS)
      .in('status', ['locked', 'selling', 'paid', 'got', 'problem'])
      .order('created_at', { ascending: true })
      .limit(100);
   return (data ?? []) as CashRow[];
};

/**
 * It can be sold now: read the buyer again, because the one picked at the ask may be gone, and tell the team. A buyer who
 * is busy with a sale that looks the same is left out (payAbroadCashOut.ts, "one at a time"). With nobody else it waits
 * without a buyer, and nextInLine tries again every minute.
 */
const readyToSell = async (svc: Svc, row: CashRow): Promise<void> => {
   let waits = false;
   // The buyer for the moment the money is really there.
   let locked: CashRow = row;
   try {
      const found = await findSellers({ fiat: row.fiat, owedUsd: Number(row.usd), side: 'cash_out' });
      const alike = alikeSales(row, await heldNow(svc));
      const buyer = found.ok ? buyerFor(found.choices, row.app, new Set(alike.map((o) => String(o.adv_no)))) : null;
      waits = !buyer && found.ok && buyerFor(found.choices, row.app) !== null;
      const set = buyer
         ? {
              buyer: buyer.seller,
              adv_no: buyer.advNo,
              pay_minutes: buyer.payMinutes,
              local_amount: buyer.local,
              extra_usd: buyer.extraUsd,
              bank_rate: found.ok ? found.bankRate : null
           }
         : // Nobody for their app this minute, or the only one is busy with a sale like it.
           { buyer: null, adv_no: null, pay_minutes: null };
      await svc
         .from('pay_abroad_cash_outs')
         .update({ ...set, updated_at: nowIso() })
         .eq('id', row.id)
         .eq('status', 'locked');
      locked = {
         ...locked,
         ...(buyer ? { buyer: buyer.seller, adv_no: buyer.advNo, local_amount: buyer.local } : { buyer: null, adv_no: null })
      };
   } catch (err) {
      console.warn('cashOut buyer at lock', err instanceof Error ? err.message : err);
      // Never with the buyer of the ask: nobody looked whether that one is busy.
      locked = { ...locked, buyer: null, adv_no: null };
      await svc
         .from('pay_abroad_cash_outs')
         .update({ buyer: null, adv_no: null, pay_minutes: null })
         .eq('id', row.id)
         .eq('status', 'locked');
   }
   // Waiting for its turn is not something the team has to do: they hear of it when it can be sold.
   if (waits) return;
   await post(
      svc,
      cashLockedPost(await nameOfUser(svc, row.user_id), locked),
      row.user_id,
      locked.adv_no ? [[{ text: `Sell to ${locked.buyer} in Binance`, url: buyLink(locked.adv_no) }]] : [],
      row.id
   );
};

/**
 * The ones that wait without a buyer, the oldest first: does one have a buyer now? Told once, by the look that gave it the
 * buyer. Runs every minute. Never throws.
 */
export const nextInLine = async (svc: Svc, find: typeof findSellers = findSellers): Promise<number> => {
   let started = 0;
   try {
      const held = await heldNow(svc);
      for (const row of held) {
         if (row.status !== 'locked' || row.adv_no || !coinsReady(row.coin_state)) continue;
         const found = await find({ fiat: row.fiat, owedUsd: Number(row.usd), side: 'cash_out' });
         const buyer = found.ok ? buyerFor(found.choices, row.app, new Set(alikeSales(row, held).map((o) => String(o.adv_no)))) : null;
         if (!found.ok || !buyer) continue;
         const set = {
            buyer: buyer.seller,
            adv_no: buyer.advNo,
            pay_minutes: buyer.payMinutes,
            local_amount: buyer.local,
            extra_usd: buyer.extraUsd,
            bank_rate: found.bankRate
         };
         const { data: saved } = await svc
            .from('pay_abroad_cash_outs')
            .update({ ...set, updated_at: nowIso() })
            .eq('id', row.id)
            .eq('status', 'locked')
            .is('adv_no', null)
            .select('id')
            .maybeSingle();
         if (!saved) continue;
         // The next one in this same round must see that this buyer is busy now.
         Object.assign(row, set);
         started += 1;
         await post(
            svc,
            cashLockedPost(await nameOfUser(svc, row.user_id), row),
            row.user_id,
            [[{ text: `Sell to ${buyer.seller} in Binance`, url: buyLink(buyer.advNo) }]],
            row.id
         );
      }
   } catch (err) {
      console.error('cashOut next in line', err instanceof Error ? err.message : err);
   }
   return started;
};

/**
 * Lock a cash-out on a payment that Base shows: a USDC transfer of EXACTLY the amount, from THEIR own wallet, to the float
 * wallet on the ask (the owner's Binance, or the float). The database takes the hash once
 * (20270103130000_pay_abroad_cash_out.sql, pay_abroad_cash_out_lock). Then the team is told, when it can be sold.
 */
const lockOn = async (
   svc: Svc,
   row: CashRow,
   hash: string,
   chain: Chain
): Promise<'ok' | 'not_yet' | 'bad_payment' | 'used' | 'changed'> => {
   const paid = await chain.verify(hash, String(row.float_wallet));
   if (paid === 'not_yet') return 'not_yet';
   const want = BigInt(Math.round(Number(row.usd) * 1_000_000));
   if (paid === 'bad' || paid.unproven || paid.from !== row.from_wallet || paid.to !== row.float_wallet || paid.micros !== want)
      return 'bad_payment';
   const { data, error } = await svc.rpc('pay_abroad_cash_out_lock', {
      p_id: row.id,
      p_tx: paid.txHash,
      p_spend: [...new Set([paid.txHash, hash.toLowerCase(), ...paid.spendHashes.map((h) => h.toLowerCase())])]
   });
   const why = error?.message ?? (data as { error?: string } | null)?.error;
   if (why) return why === 'used' ? 'used' : 'changed';
   if ((data as { already?: boolean } | null)?.already) return 'ok';
   // Into Binance: the team hears of it when it is USDT and can be sold (watchCoins below), not a minute earlier.
   if (!coinsReady(row.coin_state)) return 'ok';
   await readyToSell(svc, { ...row, status: 'locked', tx_hash: paid.txHash });
   return 'ok';
};

/**
 * An ask whose USDC may have been sent without the app telling us (the phone closed, the answer got lost): look on Base
 * for the transfer itself. And an ask nobody paid in time is stopped, after one last look. Never throws.
 */
const settleAsked = async (svc: Svc, row: CashRow, chain: Chain, now: number): Promise<CashRow> => {
   try {
      if (row.status !== 'asked' || !row.from_wallet || !row.float_wallet) return row;
      const age = now - Date.parse(row.created_at);
      const over = sendMinutesLeft(row, now) === 0;
      if (age < 45_000 && !over) return row;
      const hash = await chain.find(row.from_wallet, row.float_wallet, Number(row.usd), row.created_at);
      if (hash && (await lockOn(svc, row, hash, chain)) === 'ok') return (await oneCashOut(svc, row.id)) ?? row;
      if (over && !hash) {
         await svc
            .from('pay_abroad_cash_outs')
            .update({ status: 'cancelled', ...CASH_WIPED, closed_at: nowIso(), updated_at: nowIso() })
            .eq('id', row.id)
            .eq('status', 'asked');
         return { ...row, status: 'cancelled' };
      }
   } catch (err) {
      console.warn('cashOut settle', err instanceof Error ? err.message : err);
   }
   return row;
};

// --- the borrower's side --------------------------------------------------------------------------------------------

/** The card on their Withdraw screen: a cash-out that is running, one that just ended, or the offer. */
export const myCashCard = async (svc: Svc, userId: string, chain: Chain = baseChain(), now = Date.now()): Promise<CashCard> => {
   try {
      const { data } = await svc
         .from('pay_abroad_cash_outs')
         .select(FIELDS)
         .eq('user_id', userId)
         .order('created_at', { ascending: false })
         .limit(4);
      const rows = (data ?? []) as CashRow[];
      const live = rows.find((r) => cashLive(r.status));
      if (live) {
         const card = cashCard(await settleAsked(svc, live, chain, now), now);
         if (card.state !== 'none') return card;
      }
      const ended = rows.find(
         (r) =>
            (r.status === 'done' && Date.parse(r.updated_at) > now - 3600_000) ||
            (r.status === 'given_back' && Date.parse(r.updated_at) > now - 24 * 3600_000)
      );
      if (ended && !live) return cashCard(ended, now);

      const float = await floatWallet(svc);
      if (!float) return { state: 'none' };
      const place = await placeOf(svc, userId, now);
      if (!place) return { state: 'none' };
      const balance = await chain.balanceUsd(place.wallet);
      if (balance === null || balance < cashMin(place.fiat)) return { state: 'none' };
      const usd = Math.min(CASH_MAX_USD, floor2(balance));
      const found = await findSellers({ fiat: place.fiat, owedUsd: usd, side: 'cash_out' });
      const apps = found.ok ? cashOffer(found.choices, place.fiat) : null;
      if (!apps) return { state: 'none' };
      return {
         state: 'offer',
         fiat: place.fiat,
         usd,
         balance: floor2(balance),
         least: cashMin(place.fiat),
         apps: apps.map((a) => ({ app: a.app, local: a.local, extraUsd: a.extraUsd }))
      };
   } catch (err) {
      console.warn('cashOut card', err instanceof Error ? err.message : err);
      return { state: 'none' };
   }
};

export type AskResult = { ok: true; card: CashCard } | { ok: false; why: string };

/** They chose the amount and the app and gave THEIR account. Nothing moves yet: the card now asks them to send their USDC. */
export const askCashOut = async (
   svc: Svc,
   userId: string,
   body: Record<string, unknown>,
   chain: Chain = baseChain(),
   now = Date.now(),
   deposit: (svc: Svc) => Promise<string | null> = binanceDeposit
): Promise<AskResult> => {
   const float = await floatWallet(svc);
   const place = float ? await placeOf(svc, userId, now) : null;
   if (!float || !place) return { ok: false, why: 'not_offered' };
   const balance = await chain.balanceUsd(place.wallet);
   if (balance === null) return { ok: false, why: 'no_balance' };
   const read = readCashAsk(body, balance, place.fiat);
   if (!read.ok) return read;
   const { data: running } = await svc
      .from('pay_abroad_cash_outs')
      .select('id, status')
      .eq('user_id', userId)
      .in('status', ['asked', 'locked', 'selling', 'paid', 'got', 'problem']);
   for (const old of (running ?? []) as Array<{ id: string; status: CashRow['status'] }>) {
      // An ask they never paid is replaced; anything further along has their money in it.
      if (old.status !== 'asked') return { ok: false, why: 'running' };
      await svc
         .from('pay_abroad_cash_outs')
         .update({ status: 'cancelled', ...CASH_WIPED, closed_at: nowIso(), updated_at: nowIso() })
         .eq('id', old.id)
         .eq('status', 'asked');
   }
   const found = await findSellers({ fiat: place.fiat, owedUsd: read.ask.usd, side: 'cash_out' });
   if (!found.ok) return { ok: false, why: found.why === 'binance_down' ? 'binance_down' : 'not_offered' };
   const buyer = buyerFor(found.choices, read.ask.app);
   if (!buyer) return { ok: false, why: 'not_offered' };
   // Straight into the owner's Binance, when that is on and Binance itself says where. Else the float wallet, as before.
   const toBinance = (await setting(svc, 'pay_abroad_cash_to')).toLowerCase() === 'binance' ? await deposit(svc) : null;
   const { data: made, error } = await svc
      .from('pay_abroad_cash_outs')
      .insert({
         user_id: userId,
         status: 'asked',
         fiat: place.fiat,
         country: place.country,
         usd: read.ask.usd,
         app: read.ask.app,
         pay_to_name: read.ask.name,
         pay_to_number: read.ask.number,
         local_amount: buyer.local,
         extra_usd: buyer.extraUsd,
         bank_rate: found.bankRate,
         buyer: buyer.seller,
         adv_no: buyer.advNo,
         pay_minutes: buyer.payMinutes,
         from_wallet: place.wallet,
         float_wallet: toBinance ?? float,
         coin_state: toBinance ? 'coming' : null
      })
      .select(FIELDS)
      .maybeSingle();
   if (error || !made) {
      console.error('cashOut ask', error?.message ?? 'no row');
      return { ok: false, why: error?.code === '23505' ? 'running' : 'error' };
   }
   const row = made as CashRow;
   await post(svc, cashAskedPost(await nameOfUser(svc, userId), row), userId, [], row.id);
   return { ok: true, card: cashCard(row, now) };
};

/** "My USDC is sent", with the transaction the app got back. Locked only on what Base itself shows. */
export const cashSent = async (
   svc: Svc,
   userId: string,
   id: unknown,
   txHash: unknown,
   chain: Chain = baseChain()
): Promise<{ ok: true } | { ok: false; why: string }> => {
   const row = await oneCashOut(svc, id);
   if (!row || row.user_id !== userId) return { ok: false, why: 'no_order' };
   if (cashHeld(row.status) || row.status === 'done') return { ok: true };
   if (row.status !== 'asked') return { ok: false, why: 'no_order' };
   if (typeof txHash !== 'string' || !HASH.test(txHash)) return { ok: false, why: 'bad_payment' };
   const got = await lockOn(svc, row, txHash, chain);
   return got === 'ok' ? { ok: true } : { ok: false, why: got };
};

/** "I got it", with a screenshot of the money in their account: now the team may release. */
export const cashGot = async (svc: Svc, userId: string, id: unknown, path: unknown): Promise<{ ok: true } | { ok: false; why: string }> => {
   const row = await oneCashOut(svc, id);
   if (!row || row.user_id !== userId) return { ok: false, why: 'no_order' };
   if (row.status === 'got' || row.status === 'done') return { ok: true };
   const early = row.status === 'problem' && row.problem === 'released_early';
   if (row.status !== 'locked' && row.status !== 'selling' && row.status !== 'paid' && !early) return { ok: false, why: 'not_now' };
   // Their own folder only, and a file that is really there.
   if (typeof path !== 'string' || !path.startsWith(`${userId}/pay-abroad/`) || path.includes('..') || path.length > 300)
      return { ok: false, why: 'bad_proof' };
   const { data: file, error } = await svc.storage.from(BUCKET).download(path);
   if (error || !file) return { ok: false, why: 'bad_proof' };
   const { data: saved } = await svc
      .from('pay_abroad_cash_outs')
      // Released already and now confirmed by them: that is the whole cash-out.
      .update(
         early
            ? {
                 status: 'done',
                 problem: null,
                 proof_path: path,
                 got_at: nowIso(),
                 ...CASH_WIPED,
                 closed_at: nowIso(),
                 updated_at: nowIso()
              }
            : { status: 'got', proof_path: path, got_at: nowIso(), updated_at: nowIso() }
      )
      .eq('id', row.id)
      .eq('status', row.status)
      .select('id')
      .maybeSingle();
   if (!saved) return { ok: false, why: 'changed' };
   try {
      const chat = await post(svc, cashGotPost(await nameOfUser(svc, userId), row), userId, [], row.id);
      if (chat) {
         const bytes = new Uint8Array(await (file as Blob).arrayBuffer());
         await sendTelegramFiles(chat, [{ name: path.split('/').pop() ?? 'proof', mime: (file as Blob).type || 'image/jpeg', bytes }]);
      }
   } catch (err) {
      console.error('cashOut proof post', err instanceof Error ? err.message : err);
   }
   return { ok: true };
};

// --- the team's side ------------------------------------------------------------------------------------------------

export type TeamCashOut = CashRow & {
   name: string;
   wallet: string | null;
   proofUrl: string | null;
   minutesLeft: number | null;
   /** It waits for its turn behind this person: a sale that looks the same. */
   waitsFor: string | null;
};

/** The cash-outs that are running and the ones closed in the last two days. */
export const teamCashOuts = async (svc: Svc, chain: Chain = baseChain(), now = Date.now()): Promise<TeamCashOut[]> => {
   const { data } = await svc.from('pay_abroad_cash_outs').select(FIELDS).order('created_at', { ascending: false }).limit(40);
   const all = ((data ?? []) as CashRow[]).filter((r) => cashLive(r.status) || Date.parse(r.updated_at) > now - 48 * 3600_000);
   const rows: CashRow[] = [];
   for (const r of all) rows.push(r.status === 'asked' ? await settleAsked(svc, r, chain, now) : r);
   if (!rows.length) return [];
   const { data: users } = await svc
      .from('users')
      .select('id, display_name, username')
      .in('id', [...new Set(rows.map((r) => r.user_id))]);
   const names = new Map<string, string>(
      ((users ?? []) as Array<Record<string, unknown>>).map((u) => [String(u.id), String(u.display_name || u.username || 'No name')])
   );
   const waitsFor = (r: CashRow): string | null => {
      if (r.status !== 'locked' || r.adv_no || !coinsReady(r.coin_state)) return null;
      const before = alikeSales(r, rows)[0];
      return before ? (names.get(before.user_id) ?? 'No name') : null;
   };
   return Promise.all(
      rows.map(async (r) => {
         let proofUrl: string | null = null;
         if (r.proof_path && cashLive(r.status)) {
            const { data: signed } = await svc.storage.from(BUCKET).createSignedUrl(r.proof_path, 900);
            proofUrl = signed?.signedUrl ?? null;
         }
         return {
            ...r,
            name: names.get(r.user_id) ?? 'No name',
            wallet: r.from_wallet,
            proofUrl,
            minutesLeft: r.status === 'asked' ? sendMinutesLeft(r, now) : null,
            waitsFor: waitsFor(r)
         };
      })
   );
};

const tellPaid = async (svc: Svc, row: CashRow): Promise<void> =>
   tell(svc, row.user_id, `cash_out_paid:${row.id}`, cashPaidText(await nameOfUser(svc, row.user_id), row.fiat, row.local_amount, row.app));

/**
 * The team's own taps: the sale is open, the buyer paid, they told us they got it, released, something is wrong, try
 * another buyer, stop. "refresh" reads the buyers again for a cash-out that waits to be sold.
 */
export const moveCashOut = async (
   svc: Svc,
   id: unknown,
   to: unknown,
   extra: { problem?: unknown; backTx?: unknown } = {}
): Promise<{ ok: true } | { ok: false; why: string }> => {
   const row = await oneCashOut(svc, id);
   if (!row) return { ok: false, why: 'no_order' };
   // "The USDT is ready": a person changed and moved it in Binance, because the program could not.
   if (to === 'coins_ready') {
      if (row.status !== 'locked' || coinsReady(row.coin_state)) return { ok: false, why: 'not_allowed' };
      const { data: saved } = await svc
         .from('pay_abroad_cash_outs')
         .update({ coin_state: 'by_hand', coin_error: null, coin_person_at: null, updated_at: nowIso() })
         .eq('id', row.id)
         .eq('status', 'locked')
         .eq('coin_state', row.coin_state)
         .select('id')
         .maybeSingle();
      if (!saved) return { ok: false, why: 'changed' };
      await readyToSell(svc, { ...row, coin_state: 'by_hand' });
      return { ok: true };
   }
   // "Try again by itself": the program stopped and called a person; now it starts again from where it stopped.
   if (to === 'coins_retry') {
      if (row.status !== 'locked' || coinsReady(row.coin_state) || !row.coin_person_at) return { ok: false, why: 'not_allowed' };
      const { data: saved } = await svc
         .from('pay_abroad_cash_outs')
         .update({ coin_person_at: null, coin_error: null, coin_attempts: 0, updated_at: nowIso() })
         .eq('id', row.id)
         .eq('status', 'locked')
         .eq('coin_state', row.coin_state)
         .select('id')
         .maybeSingle();
      return saved ? { ok: true } : { ok: false, why: 'changed' };
   }
   if (to === 'refresh') {
      if (row.status !== 'locked') return { ok: false, why: 'not_allowed' };
      const found = await findSellers({ fiat: row.fiat, owedUsd: Number(row.usd), side: 'cash_out' });
      if (!found.ok) return { ok: false, why: found.why === 'binance_down' ? 'binance_down' : 'error' };
      const busy = new Set(alikeSales(row, await heldNow(svc)).map((o) => String(o.adv_no)));
      const buyer = buyerFor(found.choices, row.app, busy);
      if (!buyer) return { ok: false, why: buyerFor(found.choices, row.app) ? 'waits' : 'no_buyer' };
      await svc
         .from('pay_abroad_cash_outs')
         .update({
            buyer: buyer.seller,
            adv_no: buyer.advNo,
            pay_minutes: buyer.payMinutes,
            local_amount: buyer.local,
            extra_usd: buyer.extraUsd,
            bank_rate: found.bankRate,
            binance_order_no: null,
            binance_status: null,
            updated_at: nowIso()
         })
         .eq('id', row.id)
         .eq('status', 'locked');
      return { ok: true };
   }
   const next = (['selling', 'paid', 'got', 'done', 'problem', 'locked', 'cancelled', 'given_back'] as TeamMove[]).find((s) => s === to);
   if (!next || !mayCashMove(row.status, next)) return { ok: false, why: 'not_allowed' };
   const kind: CashProblem | null = next === 'problem' ? cashProblemOf(extra.problem) : null;
   if (next === 'problem' && !kind) return { ok: false, why: 'no_problem' };
   const backTx = typeof extra.backTx === 'string' && HASH.test(extra.backTx.trim()) ? extra.backTx.trim().toLowerCase() : null;
   const over = next === 'done' || next === 'cancelled' || next === 'given_back';
   const { data: saved } = await svc
      .from('pay_abroad_cash_outs')
      .update({
         status: next,
         problem: kind,
         ...(next === 'locked' ? { binance_order_no: null, binance_status: null } : {}),
         ...(next === 'given_back' ? { back_tx: backTx } : {}),
         ...(over ? { ...CASH_WIPED, closed_at: nowIso() } : {}),
         updated_at: nowIso()
      })
      .eq('id', row.id)
      .eq('status', row.status)
      .select('id')
      .maybeSingle();
   if (!saved) return { ok: false, why: 'changed' };
   if (next === 'paid') await tellPaid(svc, row);
   return { ok: true };
};

// --- what Binance's own history shows for a sale ----------------------------------------------------------------------

const applyStep = async (svc: Svc, row: CashRow, step: CashStep): Promise<boolean> => {
   const set: Record<string, unknown> =
      step.to === 'problem'
         ? { status: 'problem', problem: step.problem }
         : step.to === 'locked'
           ? { status: 'locked', binance_order_no: null, binance_status: null }
           : step.to === 'done'
             ? { status: 'done', ...CASH_WIPED, closed_at: nowIso() }
             : { status: step.to };
   const { data: saved } = await svc
      .from('pay_abroad_cash_outs')
      .update({ ...set, updated_at: nowIso() })
      .eq('id', row.id)
      .eq('status', row.status)
      .select('id')
      .maybeSingle();
   if (!saved) return false;
   console.log(JSON.stringify({ evt: 'cash_out_binance_step', id: row.id, from: row.status, to: step.to }));
   if (step.to === 'paid') await tellPaid(svc, row);
   if (step.to === 'problem' && step.problem === 'released_early')
      await post(svc, cashReleasedEarlyPost(await nameOfUser(svc, row.user_id), row), row.user_id, [], row.id);
   return true;
};

/** Their USDC in Binance, on its way to being USDT: one round, then the team is told for each that can be sold now. */
export const watchCoins = (svc: Svc, deps: Partial<CoinDeps> = {}): Promise<number> =>
   coinTick(svc, {
      ...deps,
      ready: async (coin) => {
         const row = await oneCashOut(svc, coin.id);
         if (row?.status === 'locked') await readyToSell(svc, row);
      },
      stuck: async (coin, why) => {
         await post(svc, coinStuckPost(await nameOfUser(svc, coin.user_id), coin.usd, why), coin.user_id, [], coin.id);
      }
   });

let lastWatch = 0;

/**
 * One look at Binance's own history of SALES for every cash-out that is being sold. Read only, with the owner's reading key
 * (payAbroadBinanceRun.ts); without the key nothing is asked and the team's buttons do the same. Never throws.
 */
export const watchCashOuts = async (
   svc: Svc,
   opts: { gentle?: boolean; now?: number; read?: (since: number, now: number) => Promise<BinanceOrder[]> } = {}
): Promise<{ asked: boolean; moved: number }> => {
   const now = opts.now ?? Date.now();
   try {
      if (!opts.read && !binanceLinked()) return { asked: false, moved: 0 };
      if (opts.gentle && now - lastWatch < 15_000) return { asked: false, moved: 0 };
      lastWatch = now;
      const { data } = await svc
         .from('pay_abroad_cash_outs')
         .select(FIELDS)
         .in('status', ['locked', 'selling', 'paid', 'got'])
         .order('created_at', { ascending: true })
         .limit(30);
      const rows = ((data ?? []) as CashRow[]).filter((r) => onSale(r) && r.locked_at);
      if (!rows.length) return { asked: false, moved: 0 };
      const since = Math.min(...rows.map((r) => Date.parse(String(r.locked_at)))) - 3600_000;
      let list: BinanceOrder[];
      try {
         list = await (opts.read ?? ((s: number, n: number) => readHistory(s, n, 'SELL')))(since, now);
      } catch {
         return { asked: true, moved: 0 };
      }
      const taken = new Set(rows.map((r) => r.binance_order_no).filter((n): n is string => Boolean(n)));
      let moved = 0;
      for (const row of rows) {
         // Two that look the same with one buyer should not exist (see "one at a time"). If they do, nobody guesses whose
         // sale it is: the team's own taps on the page say it.
         if (!row.binance_order_no && alikeSales(row, rows).some((o) => !o.binance_order_no && o.adv_no === row.adv_no)) {
            console.warn(JSON.stringify({ evt: 'cash_out_alike', id: row.id }));
            continue;
         }
         const found = matchSell(row, list, taken);
         if (!found) continue;
         taken.add(found.orderNumber);
         if (row.binance_order_no !== found.orderNumber || row.binance_status !== found.orderStatus) {
            const { error } = await svc
               .from('pay_abroad_cash_outs')
               .update({
                  binance_order_no: found.orderNumber,
                  binance_status: found.orderStatus,
                  binance_seen_at: new Date(now).toISOString()
               })
               .eq('id', row.id);
            // Another cash-out holds that number (the unique index): it is not this one after all.
            if (error) continue;
         }
         const step = cashStepFor(row, found);
         if (step && (await applyStep(svc, row, step))) moved += 1;
      }
      return { asked: true, moved };
   } catch (err) {
      console.error('cashOut watch', err instanceof Error ? err.message : err);
      return { asked: false, moved: 0 };
   }
};
