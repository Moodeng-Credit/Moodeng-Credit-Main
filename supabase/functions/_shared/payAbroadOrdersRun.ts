// Repay from abroad, the order: the doing. Rows of pay_abroad_orders, the reading of an order screenshot (Gemini), the
// receipt in storage and the post for the team. The rules (states, what the borrower sees) are payAbroadOrders.ts.
//
// Every number of an order is worked out HERE, from the loan and from Binance's list read again: the page only says which
// loan and which offer. Nothing here buys, confirms or sends anything on Binance.
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { toBase64 } from './base64.ts';
import { borrowerOwes } from './feeDiscountAmount.ts';
import { withFeeDiscount } from './feeDiscountRows.ts';
import { GEMINI_MODEL, geminiFetch } from './geminiModel.ts';
import { buyLink, type Choice, orderLink, realCost } from './payAbroad.ts';
import { sellerForAsk } from './payAbroadAsk.ts';
import { asksHandled } from './payAbroadAskRun.ts';
import type { BinanceOrder, Step } from './payAbroadBinance.ts';
import { floatReady, floatRetry, payFromFloat, type PayoutRow, payoutsOf } from './payAbroadFloat.ts';
import {
   appOf,
   binanceFresh,
   endOf,
   FILE_DAYS,
   fileFresh,
   fileMinutes,
   openedPost,
   sameAccount,
   SELLER_QUESTION,
   type SellerFile,
   SKIP_DAYS,
   skipFresh
} from './payAbroadKnown.ts';
import {
   type Card,
   cardFor,
   checkReceipt,
   isLive,
   mayMove,
   type OrderRow,
   type OrderState,
   payBy,
   type Problem,
   problemOf,
   readPayTo,
   readReceipt,
   readShot,
   READY_MINUTES,
   readySeconds,
   type Receipt,
   RECEIPT_PROMPT,
   receiptFits,
   type Shot,
   SHOT_PROMPT,
   shotFits,
   WIPED
} from './payAbroadOrders.ts';
import { openNow } from './payAbroadPlace.ts';
import { payFrom, type RefillLine, refillLinked, refillOrder, refillsOf } from './payAbroadRefill.ts';
import { closingByThemselves, findSellers } from './payAbroadRun.ts';
import { DAY_MIN, sayOnce, unsay } from './sayOnce.ts';
import { sendTelegramFiles, sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const BUCKET = 'income-docs';
const FIELDS =
   'id, user_id, loan_id, status, fiat, local_amount, usdt, owed_usd, loan_usd, cost, seller, adv_no, pay_apps, pay_minutes, seller_said_yes, pay_to_name, pay_to_number, pay_to_note, pay_by, receipt_path, ready_at, problem, binance_order_no, binance_status, app, from_file, created_at, updated_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const round2 = (n: number) => Math.round(n * 100) / 100;
const nowIso = () => new Date().toISOString();

/** Orders whose clock ran out become expired, and closed ones lose the seller's details. Never throws. */
const sweep = async (svc: Svc): Promise<void> => {
   try {
      await svc.rpc('wipe_pay_abroad_details');
   } catch (err) {
      console.warn('payAbroad sweep', err instanceof Error ? err.message : err);
   }
};

// --- What the borrower is told in Messenger -----------------------------------------------------------------------------
// Three short messages, each once an order. They never carry a name or an account number: those show in the app only, and
// every message says so, because "send money to this number" in a chat is exactly what a scammer writes.

const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';

/** The team picked a seller: are you at your phone? Pure. */
export const readyAskText = (name: string, minutes: number): string =>
   `Hi ${firstName(name)}! 🦛 We can take your payment now. Open the Moodeng app, tap Repay, and tap "I'm ready now" when you have ${minutes} minutes with your phone. The name and number to send to show only in the app. We never send them in a chat.`;

/**
 * The team is at Binance NOW and asks the borrower to come: the hurry is not the team's. Before this, the borrower's tap
 * started a 20-minute window in which a team member had to drop everything and open Binance. Pure.
 */
export const callText = (name: string, minutes: number): string =>
   `Hi ${firstName(name)}! 🦛 We are ready for your payment right now. Open the Moodeng app, tap Repay, and tap "I'm ready now" in the next ${minutes} minutes. The name and number to send to show only in the app. We never send them in a chat.`;

/** How long the team waits at Binance after asking the borrower to come. */
export const CALL_MINUTES = 15;

/** The seller's details are in: the clock runs. Pure. */
export const openText = (name: string, minutesLeft: number): string =>
   `${firstName(name)}, your payment details are in the Moodeng app now, on Repay. You have ${minutesLeft} minutes to send. They show only in the app, never in a chat.`;

/** Something about their payment needs them. Pure. */
export const problemText = (name: string, kind: Problem): string | null =>
   kind === 'receipt'
      ? `${firstName(name)}, we could not read your receipt. Please open the Moodeng app, tap Repay and add a clearer picture. Do not pay again.`
      : kind === 'amount'
        ? `${firstName(name)}, the amount that arrived is not the amount of your payment. Please open the Moodeng app and tap Repay. Do not pay again.`
        : null;

/**
 * One Messenger message to the borrower, through the team's own sending door (admin-messenger, action send), so it is
 * written down like every message the team sends. Once an order and kind. Never throws, and never stops the order: a
 * message that did not go out only means the team nudges by hand.
 */
/** What the Messenger door needs from one of our own functions: the gateway's bearer AND the team's server token. Pure. */
export const tellHeaders = (token: string, service: string): Record<string, string> => ({
   'Content-Type': 'application/json',
   Authorization: `Bearer ${service}`,
   apikey: service,
   'X-Admin-Token': token
});

export const tell = async (svc: Svc, userId: string, key: string, text: string): Promise<void> => {
   try {
      const token = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
      const base = (Deno.env.get('SUPABASE_URL') ?? '').trim();
      // admin-messenger sits behind the gateway's own check (verify_jwt): without the service key as the bearer the
      // gateway answers 401 before the function is reached. Found on the first real order: no message ever went out.
      const service = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
      if (!token || !base || !service) return;
      if (!(await sayOnce(svc, userId, key, DAY_MIN))) return;
      const res = await fetch(`${base}/functions/v1/admin-messenger`, {
         method: 'POST',
         headers: tellHeaders(token, service),
         body: JSON.stringify({ action: 'send', userId, text }),
         signal: AbortSignal.timeout(20_000)
      });
      const out = (await res.json().catch(() => null)) as { ok?: boolean; reason?: string } | null;
      if (!res.ok || out?.ok !== true) {
         console.warn('payAbroad tell', key, res.status, out?.reason ?? '');
         await unsay(svc, userId, key);
      }
   } catch (err) {
      console.warn('payAbroad tell', key, err instanceof Error ? err.message : err);
   }
};

export const nameOfUser = async (svc: Svc, userId: string): Promise<string> => {
   const { data } = await svc.from('users').select('display_name, username').eq('id', userId).maybeSingle();
   return String(data?.display_name || data?.username || 'there');
};

const oneOrder = async (svc: Svc, id: unknown): Promise<OrderRow | null> => {
   if (typeof id !== 'string' || !UUID.test(id)) return null;
   const { data } = await svc.from('pay_abroad_orders').select(FIELDS).eq('id', id).maybeSingle();
   return (data as OrderRow | null) ?? null;
};

// --- Sellers on file (payAbroadKnown.ts): an account a borrower paid into and the seller released for -------------------

const FILE_FIELDS = 'seller, fiat, app, pay_to_name, pay_to_number, pay_to_note, proven_at';

/**
 * Every file that is still good. The table is a handful of rows. Files past their days are deleted on the way: they hold
 * another person's account. Switch pay_abroad_known_sellers = off → none. Never throws.
 */
const freshFiles = async (svc: Svc, now = Date.now()): Promise<SellerFile[]> => {
   try {
      if ((await getSetting(svc, 'pay_abroad_known_sellers')) === 'off') return [];
      const { data } = await svc.from('pay_abroad_seller_details').select(FILE_FIELDS).limit(500);
      const all = (data ?? []) as SellerFile[];
      const good = all.filter((f) => fileFresh(f, now));
      if (good.length < all.length)
         await svc
            .from('pay_abroad_seller_details')
            .delete()
            .lt('proven_at', new Date(now - FILE_DAYS * 24 * 3600_000).toISOString());
      return good;
   } catch (err) {
      console.warn('payAbroad files', err instanceof Error ? err.message : err);
      return [];
   }
};

/** The file of this order's seller for its money and app; null = none, or nobody knows which app. */
const fileOf = (files: SellerFile[], order: Pick<OrderRow, 'seller' | 'fiat' | 'app' | 'pay_apps'>): SellerFile | null => {
   const app = appOf(order);
   return app ? (files.find((f) => f.seller === order.seller && f.fiat === order.fiat && f.app === app) ?? null) : null;
};

/** The sellers with a file for this money and app, by name. */
const sellersOnFile = async (svc: Svc, fiat: string, app: string | null): Promise<Set<string>> =>
   new Set(app ? (await freshFiles(svc)).filter((f) => f.fiat === fiat && f.app === app).map((f) => f.seller) : []);

/**
 * The seller released for a payment into this account: it goes on file, so the next order with them needs no screenshot
 * and no question. Only when it is known which app the account belongs to. Never throws.
 */
const rememberSeller = async (svc: Svc, order: OrderRow): Promise<void> => {
   try {
      const app = appOf(order);
      if (!app || !order.seller_said_yes || !order.pay_to_name || !order.pay_to_number) return;
      if ((await getSetting(svc, 'pay_abroad_known_sellers')) === 'off') return;
      const { error } = await svc.from('pay_abroad_seller_details').upsert(
         {
            seller: order.seller,
            fiat: order.fiat,
            app,
            pay_to_name: order.pay_to_name,
            pay_to_number: order.pay_to_number,
            pay_to_note: order.pay_to_note,
            proven_at: nowIso(),
            updated_at: nowIso()
         },
         { onConflict: 'seller,fiat,app' }
      );
      if (error) console.warn('payAbroad remember seller', error.message);
   } catch (err) {
      console.warn('payAbroad remember seller', err instanceof Error ? err.message : err);
   }
};

/** The account on file was not the one on the Binance order: the file is gone until the seller releases again. */
const dropFile = async (svc: Svc, order: OrderRow): Promise<void> => {
   try {
      const app = appOf(order);
      if (!app) return;
      await svc.from('pay_abroad_seller_details').delete().eq('seller', order.seller).eq('fiat', order.fiat).eq('app', app);
   } catch (err) {
      console.warn('payAbroad drop file', err instanceof Error ? err.message : err);
   }
};

/** The sellers left out for this money right now: their order was cancelled before anybody paid. Never throws. */
const skippedSellers = async (svc: Svc, fiat: string, now = Date.now()): Promise<Set<string>> => {
   try {
      if ((await getSetting(svc, 'pay_abroad_known_sellers')) === 'off') return new Set();
      const { data } = await svc.from('pay_abroad_seller_skips').select('seller, skipped_at').eq('fiat', fiat).limit(500);
      return new Set(
         ((data ?? []) as Array<{ seller: string; skipped_at: string }>).filter((s) => skipFresh(s.skipped_at, now)).map((s) => s.seller)
      );
   } catch (err) {
      console.warn('payAbroad skips', err instanceof Error ? err.message : err);
      return new Set();
   }
};

/**
 * Binance cancelled the order with this seller before anybody paid (they said no to a friend's payment, or never
 * answered): the seller is left out for a week, the next one is picked by itself, and when the borrower is still at
 * their phone the team gets the next Buy button at once. Nobody has to go to the page and choose. Never throws.
 */
const nextSeller = async (svc: Svc, order: OrderRow, now = Date.now()): Promise<void> => {
   try {
      if ((await getSetting(svc, 'pay_abroad_known_sellers')) === 'off') return;
      // Binance keeps showing the cancelled order: the work is done once, not at every look.
      if ((await skippedSellers(svc, order.fiat, now)).has(order.seller)) return;
      await svc
         .from('pay_abroad_seller_skips')
         .upsert({ seller: order.seller, fiat: order.fiat, skipped_at: new Date(now).toISOString() }, { onConflict: 'seller,fiat' });
      await svc
         .from('pay_abroad_seller_skips')
         .delete()
         .lt('skipped_at', new Date(now - SKIP_DAYS * 24 * 3600_000).toISOString());
      const fresh = await freshSeller(svc, order);
      if (!fresh.adv_no || fresh.adv_no === order.adv_no) return;
      const { data: saved } = await svc
         .from('pay_abroad_orders')
         .update({ ...fresh, updated_at: nowIso() })
         .eq('id', order.id)
         .eq('status', 'picked')
         .eq('adv_no', order.adv_no)
         .select(FIELDS)
         .maybeSingle();
      const current = (saved as OrderRow | null) ?? null;
      if (!current || readySeconds(current, now) <= 0) return;
      const chat = await getSetting(svc, 'team_group_chat_id');
      if (!chat) return;
      const onFile = Boolean(fileOf(await freshFiles(svc, now), current));
      await sendTelegramMessage(
         chat,
         readyPost(current, await nameOfUser(svc, order.user_id), onFile, order.seller, await dayOf(svc, order.user_id, now)),
         {
            inlineKeyboard: readyButtons(current, onFile),
            aboutUserIds: [order.user_id]
         }
      );
   } catch (err) {
      console.error('payAbroad next seller', err instanceof Error ? err.message : err);
   }
};

/**
 * Binance's own history shows a new order with this order's seller, nobody has paid into it yet, and that seller's account
 * is on file: the borrower's card opens by itself, with the clock the seller's limit leaves. The team is told which account
 * was shown, to compare once with the Binance order. Compare-and-set on `picked`, so the team's own button at the same
 * second wins. Never throws.
 */
export const openFromFile = async (
   svc: Svc,
   order: OrderRow,
   b: Pick<BinanceOrder, 'orderStatus' | 'createTime'>,
   now = Date.now()
): Promise<boolean> => {
   try {
      if (order.status !== 'picked' || !binanceFresh(b.orderStatus)) return false;
      const file = fileOf(await freshFiles(svc, now), order);
      const minutes = fileMinutes(b.createTime, order.pay_minutes, now);
      if (!file || !minutes) return false;
      const { data: saved } = await svc
         .from('pay_abroad_orders')
         .update({
            status: 'open',
            seller_said_yes: true,
            pay_to_name: file.pay_to_name,
            pay_to_number: file.pay_to_number,
            pay_to_note: file.pay_to_note,
            pay_by: payBy(now, minutes),
            receipt_path: null,
            sent_at: null,
            problem: null,
            from_file: true,
            updated_at: nowIso()
         })
         .eq('id', order.id)
         .eq('status', 'picked')
         .select(FIELDS)
         .maybeSingle();
      if (!saved) return false;
      console.log(JSON.stringify({ evt: 'pay_abroad_open_from_file', order: order.id, minutes }));
      const name = await nameOfUser(svc, order.user_id);
      await tell(svc, order.user_id, `pay_abroad_open:${order.id}:${(saved as OrderRow).pay_by}`, openText(name, minutes));
      try {
         const chat = await getSetting(svc, 'team_group_chat_id');
         if (chat)
            await sendTelegramMessage(chat, openedPost(order, name, file, minutes), {
               inlineKeyboard: [...orderButton(order), [{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]],
               aboutUserIds: [order.user_id]
            });
      } catch (err) {
         console.error('payAbroad opened post', err instanceof Error ? err.message : err);
      }
      return true;
   } catch (err) {
      console.error('payAbroad open from file', err instanceof Error ? err.message : err);
      return false;
   }
};

export type StartResult =
   | { ok: true; order: OrderRow }
   | {
        ok: false;
        why: 'no_loan' | 'loan_closed' | 'order_running' | 'seller_gone' | 'seller_refuses' | 'binance_down' | 'no_rate' | 'error';
     };

/** The team picked a seller for this loan: save the order with every number worked out here. */
export const startOrder = (svc: Svc, adminId: string, q: { loanId: unknown; fiat: unknown; advNo: unknown }): Promise<StartResult> =>
   startWith(svc, adminId, q.loanId, q.fiat, (choices) => choices.find((c) => c.advNo === q.advNo) ?? null, false);

/**
 * The borrower asked on their Repay screen to pay in local money with an app: the order starts by itself, with the seller
 * the team's page would put on top for that ask (the cheapest usable one that takes the app). No tap by the team. They are
 * in the app this second, so no message is sent: their card turns to "Ready to send your payment?" by itself.
 * No usable seller right now = the ask waits for the team, as before.
 */
export const startFromAsk = async (svc: Svc, userId: string): Promise<StartResult> => {
   const { data } = await svc
      .from('pay_abroad_asks')
      .select('loan_id, fiat, app, created_at')
      .eq('user_id', userId)
      .is('handled_at', null)
      .order('created_at', { ascending: false })
      .limit(1);
   const ask = data?.[0] as { loan_id: string; fiat: string; app: string; created_at: string } | undefined;
   if (!ask || Date.parse(ask.created_at) < Date.now() - 10 * 60_000) return { ok: false, why: 'no_loan' };
   const [onFile, skip] = await Promise.all([sellersOnFile(svc, ask.fiat, ask.app), skippedSellers(svc, ask.fiat)]);
   const pick = (choices: Choice[]) =>
      sellerForAsk(
         choices.filter((c) => !skip.has(c.seller)),
         ask.app,
         onFile
      );
   return startWith(svc, null, ask.loan_id, ask.fiat, pick, true, ask.app);
};

const startWith = async (
   svc: Svc,
   adminId: string | null,
   loanId: unknown,
   fiat: unknown,
   pick: (choices: Choice[]) => Choice | null,
   inApp: boolean,
   app: string | null = null
): Promise<StartResult> => {
   const q = { loanId, fiat };
   if (typeof q.loanId !== 'string' || !UUID.test(q.loanId)) return { ok: false, why: 'no_loan' };
   const { data: row } = await svc
      .from('loans')
      .select('id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, repayment_status, loan_status, refunded_at')
      .eq('id', q.loanId)
      .maybeSingle();
   const loan = await withFeeDiscount(svc, row as Record<string, unknown> | null);
   if (!loan || !loan.borrower_user_id) return { ok: false, why: 'no_loan' };
   const owedUsd = round2(borrowerOwes(loan as Parameters<typeof borrowerOwes>[0]));
   if (loan.loan_status !== 'Lent' || loan.repayment_status === 'Paid' || loan.refunded_at || !(owedUsd > 0))
      return { ok: false, why: 'loan_closed' };

   const found = await findSellers({ fiat: String(q.fiat ?? ''), owedUsd });
   if (!found.ok) return { ok: false, why: found.why === 'binance_down' ? 'binance_down' : found.why === 'no_rate' ? 'no_rate' : 'error' };
   const choice = pick(found.choices);
   if (!choice) return { ok: false, why: 'seller_gone' };
   // The same rule as the page: a seller whose terms refuse another person's payment is never given to a borrower.
   if (choice.rule !== 'silent') return { ok: false, why: 'seller_refuses' };

   await sweep(svc);
   const { data: live } = await svc
      .from('pay_abroad_orders')
      .select('id, status')
      .eq('loan_id', loan.id)
      .in('status', ['picked', 'open', 'sent', 'told_seller', 'arrived', 'problem']);
   for (const old of (live ?? []) as Array<{ id: string; status: OrderState }>) {
      // A seller picked and never bought from is replaced; anything further along has money moving.
      if (old.status !== 'picked') return { ok: false, why: 'order_running' };
      await svc
         .from('pay_abroad_orders')
         .update({ status: 'cancelled', closed_at: nowIso(), updated_at: nowIso() })
         .eq('id', old.id)
         .eq('status', 'picked');
   }
   const loanUsd = round2(Number(loan.loan_amount) || 0);
   const { data: made, error } = await svc
      .from('pay_abroad_orders')
      .insert({
         user_id: loan.borrower_user_id,
         loan_id: loan.id,
         status: 'picked',
         fiat: found.fiat,
         local_amount: choice.local,
         usdt: found.usdt,
         owed_usd: owedUsd,
         loan_usd: loanUsd,
         bank_rate: found.bankRate,
         cost: realCost(loanUsd, owedUsd, found.usdt, choice),
         seller: choice.seller,
         adv_no: choice.advNo,
         pay_apps: choice.apps,
         pay_minutes: choice.payMinutes,
         // The app they asked for, when the seller takes it: it says which of the seller's accounts this order is about.
         app: app && choice.apps.includes(app) ? app : null,
         created_by: adminId
      })
      .select(FIELDS)
      .maybeSingle();
   if (error || !made) {
      console.error('payAbroad start', error?.message ?? 'no row');
      return { ok: false, why: error?.code === '23505' ? 'order_running' : 'error' };
   }
   // Whoever asked on their Repay screen to pay this way has their answer: the order takes over.
   await asksHandled(svc, String(loan.id));
   // The team buys only when the borrower is at their phone: ask them to say so. (Not when they started it themselves in
   // the app a second ago: their card asks.)
   if (inApp) return { ok: true, order: made as OrderRow };
   const userId = String(loan.borrower_user_id);
   await tell(
      svc,
      userId,
      `pay_abroad_ready:${(made as OrderRow).id}`,
      readyAskText(await nameOfUser(svc, userId), Math.max(3, choice.payMinutes ?? 15))
   );
   return { ok: true, order: made as OrderRow };
};

export type TeamOrder = OrderRow & {
   name: string;
   wallet: string | null;
   receiptUrl: string | null;
   secondsLeft: number | null;
   /** Seconds the borrower's "I'm ready now" still counts for; 0 = they have not said so, or it ran out. */
   readySeconds: number;
   /** Auto-pay closes the loan by itself when the USDC lands; false = the borrower still has to tap Repay. */
   closes: boolean;
   /** The "open the app, say you are ready" message went out on Messenger; false = the team has to tell them. */
   toldReady: boolean;
   /** The float pays by itself when the USDT is marked arrived; false = the team sends the USDC from Binance by hand. */
   float: boolean;
   /** The borrower's USDC out of the float: how it stands. null = none (by hand, or not arrived yet). */
   payout: { state: PayoutRow['state']; amount: number; txHash: string | null; why: string | null; needsPerson: boolean } | null;
   /** The float's refill for this order (swap in Binance, withdraw to the float wallet): how it stands. null = none. */
   refill: RefillLine | null;
   /** This seller's account is on file: after Buy in Binance the card opens by itself, no screenshot. */
   onFile: boolean;
};

/**
 * The USDT of this order is in the owner's Binance: pay the borrower from the float, then put the same money back into
 * the float (payAbroadRefill.ts). The refill only runs with the owner's second Binance key; without it this is the payout
 * alone, as before. Never throws.
 */
const arrivedWork = async (svc: Svc, orderId: string): Promise<void> => {
   // Straight from Binance (the default, George 2027-01-02: "send directly to the person"): the order's USDT is swapped
   // and withdrawn on Base to the borrower's own wallet. It needs the owner's second Binance key; the database makes
   // sure the float can never pay the same order as well.
   try {
      if ((await payFrom(svc)) === 'binance' && refillLinked()) {
         const direct = await refillOrder(svc, orderId, { begin: true, direct: true });
         if (direct.state !== 'none') return;
         console.log(JSON.stringify({ evt: 'pay_abroad_direct_not_begun', order: orderId, why: direct.why }));
      }
   } catch (err) {
      console.error('payAbroad direct', err instanceof Error ? err.message : err);
   }
   // The float: it pays the borrower now, and the refill puts the same money back into it.
   try {
      await payFromFloat(svc, orderId, 'auto', orderCloses(svc));
   } catch (err) {
      console.error('payAbroad float', err instanceof Error ? err.message : err);
   }
   await refillOrder(svc, orderId, { begin: true });
};

const payoutOf = (p: PayoutRow | undefined): TeamOrder['payout'] =>
   p ? { state: p.state, amount: Number(p.amount), txHash: p.tx_hash, why: p.last_error, needsPerson: Boolean(p.needs_person_at) } : null;

/** Does auto-pay close this ORDER's loan by itself? For the float's "paid" post. Never throws. */
const orderCloses =
   (svc: Svc) =>
   async (orderId: string): Promise<boolean> => {
      const { data } = await svc.from('pay_abroad_orders').select('loan_id').eq('id', orderId).maybeSingle();
      const loanId = typeof data?.loan_id === 'string' ? data.loan_id : '';
      return loanId ? (await closingByThemselves(svc, [loanId])).has(loanId) : false;
   };

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/**
 * The loan was paid (auto-pay closed it, or they tapped Repay): the order is done, whatever step the team's taps were at.
 * Until now this only happened when the borrower opened their card; the team's page does it too, so a box closes by itself.
 */
const closePaid = async (svc: Svc, rows: OrderRow[]): Promise<OrderRow[]> => {
   const open = rows.filter((o) => o.status === 'sent' || o.status === 'told_seller' || o.status === 'arrived' || o.status === 'problem');
   if (!open.length) return rows;
   const { data } = await svc
      .from('loans')
      .select('id')
      .in('id', [...new Set(open.map((o) => o.loan_id))])
      .eq('repayment_status', 'Paid');
   const paid = new Set(((data ?? []) as Array<{ id: string }>).map((l) => l.id));
   if (!paid.size) return rows;
   const done = open.filter((o) => paid.has(o.loan_id));
   for (const o of done) {
      await svc
         .from('pay_abroad_orders')
         .update({ status: 'done', ...WIPED, closed_at: nowIso(), updated_at: nowIso() })
         .eq('id', o.id)
         .eq('status', o.status);
   }
   const ids = new Set(done.map((o) => o.id));
   return rows.map((o) => (ids.has(o.id) ? { ...o, status: 'done' as const } : o));
};

/** The orders that are running, and the newest closed ones, for the team's page. */
export const teamOrders = async (svc: Svc, now = Date.now()): Promise<TeamOrder[]> => {
   await sweep(svc);
   const { data } = await svc.from('pay_abroad_orders').select(FIELDS).order('created_at', { ascending: false }).limit(40);
   const rows = await closePaid(
      svc,
      ((data ?? []) as OrderRow[]).filter((o) => isLive(o.status) || Date.parse(o.updated_at) > now - 48 * 3600_000)
   );
   if (!rows.length) return [];
   const paidOut = rows.filter((o) => o.status === 'arrived' || o.status === 'done').map((o) => o.id);
   const [float, payouts, refills, files] = await Promise.all([
      floatReady(svc).catch(() => false),
      payoutsOf(svc, paidOut).catch(() => new Map<string, PayoutRow>()),
      refillsOf(svc, paidOut).catch(() => new Map<string, RefillLine>()),
      rows.some((o) => o.status === 'picked') ? freshFiles(svc, now) : Promise.resolve([] as SellerFile[])
   ]);
   const [{ data: users }, { data: loans }] = await Promise.all([
      svc
         .from('users')
         .select('id, display_name, username')
         .in('id', [...new Set(rows.map((o) => o.user_id))]),
      svc
         .from('loans')
         .select('id, borrower_wallet')
         .in('id', [...new Set(rows.map((o) => o.loan_id))])
   ]);
   const nameOf = new Map<string, string>(
      ((users ?? []) as Array<Record<string, unknown>>).map((u) => [String(u.id), String(u.display_name || u.username || 'No name')])
   );
   const closes = await closingByThemselves(
      svc,
      rows.map((o) => o.loan_id),
      now
   );
   // Who got the "say you are ready" message: somebody without Messenger linked did not, and the team has to tell them.
   const readyKeys = rows.filter((o) => o.status === 'picked').map((o) => `pay_abroad_ready:${o.id}`);
   const { data: said } = readyKeys.length ? await svc.from('messenger_said').select('key').in('key', readyKeys) : { data: [] };
   const told = new Set(((said ?? []) as Array<{ key: string }>).map((r) => r.key));
   const walletOf = new Map<string, string | null>(
      ((loans ?? []) as Array<Record<string, unknown>>).map((l) => [
         String(l.id),
         typeof l.borrower_wallet === 'string' ? l.borrower_wallet : null
      ])
   );
   return Promise.all(
      rows.map(async (o) => {
         let receiptUrl: string | null = null;
         if (o.receipt_path && isLive(o.status)) {
            const { data: signed } = await svc.storage.from(BUCKET).createSignedUrl(o.receipt_path, 900);
            receiptUrl = signed?.signedUrl ?? null;
         }
         const end = o.status === 'open' && o.pay_by ? Date.parse(o.pay_by) : NaN;
         return {
            ...o,
            name: nameOf.get(o.user_id) ?? 'No name',
            wallet: walletOf.get(o.loan_id) ?? null,
            receiptUrl,
            secondsLeft: Number.isFinite(end) ? Math.max(0, Math.floor((end - now) / 1000)) : null,
            readySeconds: o.status === 'picked' ? readySeconds(o, now) : 0,
            closes: closes.has(o.loan_id),
            toldReady: told.has(`pay_abroad_ready:${o.id}`),
            float,
            payout: payoutOf(payouts.get(o.id)),
            refill: refills.get(o.id) ?? null,
            onFile: o.status === 'picked' && Boolean(fileOf(files, o))
         };
      })
   );
};

const askShot = (key: string, file: { mime: string; bytes: Uint8Array }): Promise<Shot | null> =>
   askPicture(key, file, SHOT_PROMPT, 'pay_abroad_shot', 25_000).then(readShot);

/** One picture and one question to the model; its JSON answer, not yet checked. */
const askPicture = async (
   key: string,
   file: { mime: string; bytes: Uint8Array },
   prompt: string,
   label: string,
   timeoutMs: number
): Promise<unknown> => {
   const res = await geminiFetch(key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
         systemInstruction: { parts: [{ text: prompt }] },
         contents: [{ role: 'user', parts: [{ inlineData: { mimeType: file.mime, data: toBase64(file.bytes) } }] }],
         generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0,
            maxOutputTokens: 1200,
            thinkingConfig: { thinkingLevel: 'low' }
         }
      })
   });
   if (!res.ok) throw new Error(`gemini ${res.status}`);
   const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
   logAiUsage(label, GEMINI_MODEL, geminiTokens(json));
   const text = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
   return JSON.parse(text);
};

/** The borrower's receipt, read. Null = not a picture we read, not a receipt, or the model did not answer. Never throws. */
const askReceipt = async (svc: Svc, file: { mime: string; bytes: Uint8Array }): Promise<Receipt | null> => {
   try {
      if (!SHOT_TYPES.has(file.mime) || file.bytes.length > 6_000_000) return null;
      const { data: key } = await svc.rpc('gemini_api_key');
      if (typeof key !== 'string' || !key) return null;
      return readReceipt(await askPicture(key, file, RECEIPT_PROMPT, 'pay_abroad_receipt', 20_000));
   } catch (err) {
      console.warn('payAbroad receipt read', err instanceof Error ? err.message.slice(0, 160) : err);
      return null;
   }
};

const SHOT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * A screenshot of the Binance order → the seller's name and number, for the team to CHECK before saving: the picture is
 * never saved, and what was read is never given to the borrower by itself.
 */
export const readOrderShot = async (
   svc: Svc,
   orderId: unknown,
   file: { mime: string; bytes: Uint8Array }
): Promise<
   { ok: true; shot: Shot; fits: ReturnType<typeof shotFits> } | { ok: false; why: 'no_order' | 'not_a_picture' | 'too_big' | 'not_read' }
> => {
   const order = await oneOrder(svc, orderId);
   if (!order || !isLive(order.status)) return { ok: false, why: 'no_order' };
   if (!SHOT_TYPES.has(file.mime)) return { ok: false, why: 'not_a_picture' };
   if (file.bytes.length > 6_000_000) return { ok: false, why: 'too_big' };
   const { data: key } = await svc.rpc('gemini_api_key');
   if (typeof key !== 'string' || !key) return { ok: false, why: 'not_read' };
   try {
      const shot = await askShot(key, file);
      return shot ? { ok: true, shot, fits: shotFits(shot, order) } : { ok: false, why: 'not_read' };
   } catch (err) {
      console.warn('payAbroad shot', err instanceof Error ? err.message.slice(0, 160) : err);
      return { ok: false, why: 'not_read' };
   }
};

/**
 * "I'm at Binance now: ask them to come." One Messenger message to the borrower of an order that waits for their ready
 * tap. At most one every 10 minutes an order, however often it is tapped. `told` false = it did not go out (no Messenger
 * linked, or asked a moment ago): the team tells them another way.
 */
export const callBorrower = async (
   svc: Svc,
   orderId: unknown,
   now = Date.now()
): Promise<{ ok: true; told: boolean } | { ok: false; why: 'no_order' | 'not_now' }> => {
   const order = await oneOrder(svc, orderId);
   if (!order) return { ok: false, why: 'no_order' };
   if (order.status !== 'picked') return { ok: false, why: 'not_now' };
   const key = `pay_abroad_call:${order.id}:${Math.floor(now / (10 * 60_000))}`;
   const { data: before } = await svc.from('messenger_said').select('key').eq('key', key).maybeSingle();
   if (before) return { ok: true, told: true };
   await tell(svc, order.user_id, key, callText(await nameOfUser(svc, order.user_id), CALL_MINUTES));
   const { data: after } = await svc.from('messenger_said').select('key').eq('key', key).maybeSingle();
   return { ok: true, told: Boolean(after) };
};

/** The team bought and the seller said yes: save where to pay, start the borrower's clock. Also opens a card again. */
export const openOrder = async (
   svc: Svc,
   orderId: unknown,
   body: Record<string, unknown>
): Promise<{ ok: true; order: OrderRow } | { ok: false; why: string }> => {
   await sweep(svc);
   const order = await oneOrder(svc, orderId);
   if (!order) return { ok: false, why: 'no_order' };
   if (order.status !== 'open' && !mayMove(order.status, 'open')) return { ok: false, why: 'order_over' };
   const read = readPayTo(body, order.pay_minutes);
   if (!read.ok) return read;
   const { data: saved } = await svc
      .from('pay_abroad_orders')
      .update({
         status: 'open',
         seller_said_yes: true,
         pay_to_name: read.payTo.name,
         pay_to_number: read.payTo.number,
         pay_to_note: read.payTo.note || null,
         pay_by: payBy(Date.now(), read.payTo.minutesLeft),
         receipt_path: null,
         sent_at: null,
         problem: null,
         from_file: false,
         updated_at: nowIso()
      })
      .eq('id', order.id)
      .eq('status', order.status)
      .select(FIELDS)
      .maybeSingle();
   if (!saved) return { ok: false, why: 'changed' };
   // The card had opened with the account on file and the team gives another one: the file was wrong, it goes.
   if (order.from_file && !sameAccount(order.pay_to_number, read.payTo.number)) await dropFile(svc, order);
   // They are not staring at the app: tell them the clock runs. The key carries the time, so a card opened again tells again.
   await tell(
      svc,
      order.user_id,
      `pay_abroad_open:${order.id}:${(saved as OrderRow).pay_by}`,
      openText(await nameOfUser(svc, order.user_id), read.payTo.minutesLeft)
   );
   return { ok: true, order: saved as OrderRow };
};

/**
 * The team's own taps after the receipt: told the seller, the USDT arrived, done, stop, or "something is wrong" with which
 * one it is. A problem is never a dead end: from it the order goes on (told_seller, arrived), or stops.
 */
export const moveOrder = async (
   svc: Svc,
   orderId: unknown,
   to: unknown,
   problem: unknown = null
): Promise<{ ok: true; order: OrderRow } | { ok: false; why: string }> => {
   const order = await oneOrder(svc, orderId);
   if (!order) return { ok: false, why: 'no_order' };
   const next = (['told_seller', 'arrived', 'done', 'cancelled', 'problem'] as const).find((s) => s === to);
   if (!next || !mayMove(order.status, next)) return { ok: false, why: 'not_allowed' };
   const kind = next === 'problem' ? problemOf(problem) : null;
   if (next === 'problem' && !kind) return { ok: false, why: 'no_problem' };
   const over = next === 'done' || next === 'cancelled';
   const { data: saved } = await svc
      .from('pay_abroad_orders')
      .update({ status: next, problem: kind, updated_at: nowIso(), ...(over ? { ...WIPED, closed_at: nowIso() } : {}) })
      .eq('id', order.id)
      .eq('status', order.status)
      .select(FIELDS)
      .maybeSingle();
   if (!saved) return { ok: false, why: 'changed' };
   // The USDT is in the team's Binance: the borrower's USDC goes out of the float by itself, now. The tap does not wait
   // for Base: the box on the page shows how the payout stands, and a 5-minute job finishes what is open.
   if (next === 'arrived') {
      await rememberSeller(svc, order);
      const work = arrivedWork(svc, order.id);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
      else await work;
   }
   // Two of the three need the borrower: tell them. "The seller waits" needs nothing from them, so no message.
   const text = kind ? problemText(await nameOfUser(svc, order.user_id), kind) : null;
   if (text) await tell(svc, order.user_id, `pay_abroad_problem:${order.id}:${kind}`, text);
   return { ok: true, order: saved as OrderRow };
};

/** 19:04, in Bangkok, where the team is. Pure. */
export const clockBkk = (iso: string, plusMinutes = 0): string =>
   new Date(Date.parse(iso) + plusMinutes * 60_000).toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit'
   });
const nth = (n: number): string => (n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

/** How often they tried today, and how many orders bought on Binance came to nothing in the last day. */
export type Day = { tries: number; dropped: number };
const dayOf = async (svc: Svc, userId: string, now: number): Promise<Day | null> => {
   try {
      const since = new Date(now - 24 * 3600_000).toISOString();
      const { data } = await svc
         .from('pay_abroad_orders')
         .select('user_id, status, ready_at, binance_order_no, created_at')
         .gt('created_at', since)
         .limit(200);
      const rows = (data ?? []) as Array<{ user_id: string; status: string; ready_at: string | null; binance_order_no: string | null }>;
      return {
         tries: rows.filter((r) => r.user_id === userId && r.ready_at).length,
         dropped: rows.filter((r) => r.binance_order_no && (r.status === 'cancelled' || r.status === 'expired')).length
      };
   } catch {
      return null;
   }
};

/** The post for the team when the borrower says they are at their phone. Its first line is the rule in team_post_rules. Pure. */
export const readyPost = (o: OrderRow, name: string, onFile = false, after: string | null = null, day: Day | null = null): string =>
   [
      `✋ Ready to pay from abroad · ${name}`,
      // The owner, 2027-01-02: "I don't know if it is an old message being sent to me over and over". So: when, until when,
      // which try of theirs, and what a wasted Buy costs (Binance stops P2P for the day after three cancels).
      ...(o.ready_at
         ? [
              `🕒 Tapped at ${clockBkk(o.ready_at)}. Good until ${clockBkk(o.ready_at, READY_MINUTES)}, Bangkok time. After that this post is old: do not buy.`
           ]
         : []),
      ...(day && day.tries > 1 ? [`This is their ${nth(day.tries)} try today.`] : []),
      '👋 Look in Messenger first: the app asked them to say hi there. No hi = do not buy.',
      ...(day && day.dropped > 0
         ? [`⚠️ Binance orders dropped in the last 24 hours: ${day.dropped}. Binance allows 3 cancels a day.`]
         : []),
      ...(after ? [`The order with ${after} was cancelled on Binance before anybody paid. The next seller is picked: ${o.seller}.`] : []),
      `${name} is at their phone for the next ${READY_MINUTES} minutes and will send ${local(o)} by ${o.app || (o.pay_apps ?? []).join(' or ') || 'their app'}.`,
      onFile
         ? `Buy ${Number(o.usdt)} USDT from ${o.seller} on Binance now. That is all: their account is on file, so the card opens by itself within a minute.`
         : `Buy ${Number(o.usdt)} USDT from ${o.seller} on Binance now, ask the seller if a friend may pay, then add the order's screenshot on the page.`
   ].join('\n');

/**
 * The buttons under "ready": straight to the seller's ad, the amount to paste (nothing to type over), and for a seller we
 * have not been through it with, the question to paste into the order chat. Pure.
 */
export const readyButtons = (o: Pick<OrderRow, 'seller' | 'adv_no' | 'local_amount'>, onFile: boolean) => [
   // In the order they are used, and numbered (the owner, after the first real order: "copy the amount should come
   // before buy", "write step 1, step 2"): the amount is copied first, because Binance asks for it right after the tap.
   [{ text: `Step 1: Copy the amount: ${Number(o.local_amount)}`, copy_text: { text: String(Number(o.local_amount)) } }],
   [{ text: `Step 2: Buy from ${o.seller} in Binance`, url: buyLink(o.adv_no) }],
   ...(onFile
      ? [[{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]]
      : [
           [{ text: 'Step 3: Copy the question for the seller', copy_text: { text: SELLER_QUESTION } }],
           [{ text: 'Step 4: Add the seller’s details on our page', url: 'https://moodeng.app/admin/pay-abroad' }]
        ])
];

/** The button that opens this order in Binance itself, once Binance's history has shown which one it is. Pure. */
export const orderButton = (o: Pick<OrderRow, 'binance_order_no'>) =>
   o.binance_order_no ? [[{ text: 'Open the order in Binance', url: orderLink(o.binance_order_no) }]] : [];

/**
 * The seller for an order at the moment the borrower is ready. {} = nothing to change (Binance did not answer, or nobody
 * fits right now: the order keeps its seller and the team sees on the page if they are gone). Never throws.
 */
const freshSeller = async (svc: Svc, order: OrderRow): Promise<Record<string, unknown>> => {
   try {
      const owedUsd = Number(order.owed_usd);
      const found = await findSellers({ fiat: order.fiat, owedUsd });
      if (!found.ok) return {};
      const app = appOf(order);
      const [onFile, skip] = await Promise.all([sellersOnFile(svc, order.fiat, app), skippedSellers(svc, order.fiat)]);
      // A seller whose order was cancelled before anybody paid is out for a week, also the one this order has.
      const open = found.choices.filter((c) => !skip.has(c.seller));
      const usable = open.filter((c) => c.rule === 'silent');
      const stay = usable.find((c) => c.advNo === order.adv_no) ?? null;
      const best =
         (app ? [app] : (order.pay_apps ?? []))
            .map((a) => sellerForAsk(open, a, onFile))
            .filter((c): c is Choice => Boolean(c))
            .sort((a, b) => a.local - b.local)[0] ?? null;
      // The seller stays when they still fit. One thing beats that: a seller whose account is on file, at next to the same
      // price, when the one we have is not: the team then only taps Buy.
      const choice = best && onFile.has(best.seller) && !(stay && onFile.has(stay.seller)) ? best : (stay ?? best);
      if (!choice) return {};
      const loanUsd = Number(order.loan_usd);
      return {
         local_amount: choice.local,
         usdt: found.usdt,
         bank_rate: found.bankRate,
         cost: realCost(loanUsd, owedUsd, found.usdt, choice),
         seller: choice.seller,
         adv_no: choice.advNo,
         pay_apps: choice.apps,
         pay_minutes: choice.payMinutes
      };
   } catch (err) {
      console.warn('payAbroad fresh seller', err instanceof Error ? err.message : err);
      return {};
   }
};

/** "I'm ready now": the borrower is at their phone. The team is told, once for each time they say it. */
export const borrowerReady = async (
   svc: Svc,
   userId: string,
   orderId: unknown,
   now = Date.now()
): Promise<{ ok: true } | { ok: false; why: 'no_order' | 'not_now' }> => {
   const order = await oneOrder(svc, orderId);
   if (!order || order.user_id !== userId) return { ok: false, why: 'no_order' };
   if (order.status !== 'picked') return { ok: false, why: 'not_now' };
   // Night where that money is used: no money changer and no team member to buy. Their card says when it opens.
   if (!openNow(order.fiat, now)) return { ok: false, why: 'not_now' };
   const wasReady = readySeconds(order, now) > 0;
   // The seller was picked a while ago: read Binance again NOW, so the team is sent to a seller who is there, at today's
   // price. The seller stays when they still fit; else the cheapest usable one that takes one of the same apps.
   const fresh = wasReady ? {} : await freshSeller(svc, order);
   const { data: saved } = await svc
      .from('pay_abroad_orders')
      .update({ ...fresh, ready_at: new Date(now).toISOString(), updated_at: nowIso() })
      .eq('id', order.id)
      .eq('status', 'picked')
      .select(FIELDS)
      .maybeSingle();
   if (!saved) return { ok: false, why: 'not_now' };
   const current = saved as OrderRow;
   // A second tap while the first still counts only keeps it fresh: the team already knows.
   if (!wasReady) {
      try {
         const chat = await getSetting(svc, 'team_group_chat_id');
         if (chat) {
            const onFile = Boolean(fileOf(await freshFiles(svc, now), current));
            await sendTelegramMessage(
               chat,
               readyPost(current, await nameOfUser(svc, userId), onFile, null, await dayOf(svc, userId, now)),
               {
                  // The first button goes straight to that seller's ad in Binance: nothing to look up, nothing to type.
                  inlineKeyboard: readyButtons(current, onFile),
                  aboutUserIds: [userId]
               }
            );
         }
      } catch (err) {
         console.error('payAbroad ready post', err instanceof Error ? err.message : err);
      }
   }
   return { ok: true };
};

/** The card in the borrower's app: their newest order that is running, or one that closed their loan in the last hour. */
export const myCard = async (svc: Svc, userId: string, now = Date.now()): Promise<Card> => {
   await sweep(svc);
   const { data } = await svc
      .from('pay_abroad_orders')
      .select(FIELDS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(5);
   const rows = (data ?? []) as OrderRow[];
   let order =
      rows.find((o) => isLive(o.status) || o.status === 'expired') ??
      rows.find((o) => o.status === 'done' && Date.parse(o.updated_at) > now - 3600_000) ??
      null;
   if (!order) return { state: 'none' };
   if (order.status === 'expired' && Date.parse(order.updated_at) < now - 24 * 3600_000) return { state: 'none' };
   // The loan was paid (auto-pay closed it): the order is done, whatever step the team's taps were at.
   if (order.status === 'sent' || order.status === 'told_seller' || order.status === 'arrived' || order.status === 'problem') {
      const { data: loan } = await svc.from('loans').select('repayment_status').eq('id', order.loan_id).maybeSingle();
      if (loan?.repayment_status === 'Paid') {
         await svc
            .from('pay_abroad_orders')
            .update({ status: 'done', ...WIPED, closed_at: nowIso(), updated_at: nowIso() })
            .eq('id', order.id)
            .eq('status', order.status);
         order = { ...order, status: 'done' };
      }
   }
   // Does auto-pay close their loan by itself? If not, the card says that one tap on Repay is still theirs.
   const closes =
      order.status === 'sent' || order.status === 'told_seller' || order.status === 'arrived'
         ? (await closingByThemselves(svc, [order.loan_id], now)).has(order.loan_id)
         : true;
   return cardFor(order, now, closes);
};

const getSetting = async (svc: Svc, key: string): Promise<string | null> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return (data?.value as string | undefined) ?? null;
};

const MONEY_SIGN: Record<string, string> = { MOP: 'MOP$', HKD: 'HK$' };
const local = (o: Pick<OrderRow, 'fiat' | 'local_amount'>) =>
   `${MONEY_SIGN[o.fiat] ?? o.fiat} ${Number(o.local_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * What to paste into the seller's chat, ready to copy (Telegram takes 256 characters at most). The program can not write
 * there: Binance has no door for it. It says openly that a friend paid, because many sellers ask whose account it was.
 */
export const sellerPaidText = (o: Pick<OrderRow, 'fiat' | 'local_amount'>): string =>
   `Hello! The payment of ${local(o)} is sent, here is the receipt. A friend paid it for me from their own account. Is that OK? If not, please send it back to the same account. Thank you!`;

/** The seller has the money and does not release. Kind the first time, clear the second. Pure. */
export const sellerNudgeText = (o: Pick<OrderRow, 'fiat' | 'local_amount'>, turn: number): string =>
   turn <= 1
      ? `Hello! Could you please check your account? The payment of ${local(o)} was sent and the receipt is above. Please release when you see it. Thank you!`
      : `Hello again. The payment of ${local(o)} was sent and you have the receipt. Please release now, or tell me what is wrong. Thank you!`;

/** Minutes after "Transferred" at which the team is told that the seller has not released yet. */
export const NUDGE_AFTER = [5, 12];
/** Which nudge is due: 0 = none yet. Pure. */
export const nudgeTurn = (toldAtMs: number, now: number): number => NUDGE_AFTER.filter((m) => now - toldAtMs >= m * 60_000).length;

export const nudgePost = (o: OrderRow, name: string, turn: number, now: number): string =>
   [
      `🐢 Seller has not released yet · ${name}`,
      `🕒 ${clockBkk(new Date(now).toISOString())}, Bangkok time: ${o.seller} has had the payment of ${local(o)} for ${NUDGE_AFTER[turn - 1]} minutes or more.`,
      turn <= 1
         ? 'Copy the message below and paste it in the chat of the Binance order.'
         : 'Copy the message below and paste it in the chat. Still nothing after that: open an appeal in Binance, with the receipt. Do not cancel: the seller has the money.'
   ].join('\n');

/** The team is told once for each of the two moments. Never throws. */
export const nudgeSlowSellers = async (svc: Svc, orders: OrderRow[], now = Date.now()): Promise<number> => {
   let told = 0;
   for (const o of orders) {
      try {
         if (o.status !== 'told_seller') continue;
         const turn = nudgeTurn(Date.parse(o.updated_at), now);
         // An hour and more: an old order nobody closed, not a slow seller.
         if (turn < 1 || now - Date.parse(o.updated_at) > 60 * 60_000) continue;
         const key = `pay_abroad_slow:${o.id}:${turn}`;
         if (!(await sayOnce(svc, o.user_id, key, DAY_MIN))) continue;
         const chat = await getSetting(svc, 'team_group_chat_id');
         if (!chat) continue;
         try {
            await sendTelegramMessage(chat, nudgePost(o, await nameOfUser(svc, o.user_id), turn, now), {
               inlineKeyboard: [[{ text: 'Step 1: Copy the message', copy_text: { text: sellerNudgeText(o, turn) } }], ...orderButton(o)],
               aboutUserIds: [o.user_id]
            });
            told += 1;
         } catch (err) {
            await unsay(svc, o.user_id, key);
            throw err;
         }
      } catch (err) {
         console.error('payAbroad slow seller', err instanceof Error ? err.message : err);
      }
   }
   return told;
};

/** The post for the team when the receipt is in. Its first line is the rule in team_post_rules. Pure. */
export const receiptPost = (o: OrderRow, name: string, late = false, read: Receipt | null | undefined = undefined): string => {
   const limit = o.pay_minutes ? ` (the seller gives ${o.pay_minutes} minutes)` : '';
   const fits = read ? receiptFits(checkReceipt(read, o)) : false;
   return [
      `🧾 Paid from abroad · ${name}`,
      `${name} says they sent ${local(o)} to ${o.pay_to_name ?? 'the seller'}. Seller on Binance: ${o.seller}.`,
      ...(late ? ['The receipt came AFTER their clock ran out. Check that the Binance order is still open before you tap anything.'] : []),
      ...(read === undefined ? [] : receiptLines(o, read)),
      fits
         ? `Tap "Transferred, notify seller" in the Binance order${limit}. Then paste the receipt below and the message in the seller's chat.`
         : `Look at the receipt below. If it is right, tap "Transferred, notify seller" in the Binance order${limit}. Then paste the receipt and the message in the seller's chat.`
   ].join('\n');
};

/**
 * What the receipt shows, next to what the order says: what is printed, each fact once, no verdict on the person. `null` =
 * it could not be read, and the team looks at the picture as before. Pure.
 */
export const receiptLines = (o: Pick<OrderRow, 'fiat' | 'local_amount' | 'pay_to_number'>, read: Receipt | null): string[] => {
   if (!read) return ['The receipt could not be read by itself.'];
   const c = checkReceipt(read, o);
   const shown = [
      read.amount !== null ? local({ fiat: read.currency || o.fiat, local_amount: read.amount }) : null,
      read.toNumber ? `to the account ending ${endOf(read.toNumber)}` : read.toName ? `to ${read.toName}` : null,
      read.outcome === 'done' ? 'marked successful' : null
   ].filter(Boolean);
   const off = [
      c.amount === 'other' ? `The order is ${local(o)}: the receipt shows another amount.` : null,
      c.amount === 'unread' ? 'The amount could not be read.' : null,
      c.account === 'other' ? `The order's account ends in ${endOf(o.pay_to_number ?? '')}: the receipt shows another one.` : null,
      c.account === 'unread' ? 'The account number could not be read.' : null,
      c.outcome === 'waiting' ? 'The receipt says the transfer is still waiting.' : null,
      c.outcome === 'failed' ? 'The receipt says the transfer FAILED.' : null
   ].filter((l): l is string => Boolean(l));
   return [
      `The receipt reads: ${shown.join(', ') || 'nothing we can use'}.`,
      ...(off.length ? off : ['Same amount and same account as the order.'])
   ];
};

/** The borrower sent the money and added the receipt: keep it, tell the team with the picture. */
export const borrowerSent = async (
   svc: Svc,
   userId: string,
   orderId: unknown,
   path: unknown
): Promise<{ ok: true } | { ok: false; why: 'no_order' | 'time_up' | 'bad_receipt' | 'changed' }> => {
   await sweep(svc);
   const order = await oneOrder(svc, orderId);
   if (!order || order.user_id !== userId) return { ok: false, why: 'no_order' };
   if (order.status === 'sent' || order.status === 'told_seller' || order.status === 'arrived' || order.status === 'done')
      return { ok: true };
   // Open, or just run out: the money may already be with the seller, so the receipt is taken either way and the team is told.
   // Also a clearer receipt the team asked for (problem: receipt).
   const again = order.status === 'problem' && order.problem === 'receipt';
   if (order.status === 'problem' && !again) return { ok: true };
   if (
      (order.status !== 'open' && order.status !== 'expired' && !again) ||
      !order.seller_said_yes ||
      !order.pay_to_name ||
      !order.pay_to_number
   )
      return { ok: false, why: 'time_up' };
   const late = !again && cardFor(order, Date.now()).state !== 'pay';
   // Their own folder only, and a file that is really there.
   if (typeof path !== 'string' || !path.startsWith(`${userId}/pay-abroad/`) || path.includes('..') || path.length > 300)
      return { ok: false, why: 'bad_receipt' };
   const { data: file, error } = await svc.storage.from(BUCKET).download(path);
   if (error || !file) return { ok: false, why: 'bad_receipt' };
   const { data: saved } = await svc
      .from('pay_abroad_orders')
      // A second receipt keeps the time of the first: that is when they paid.
      .update({ status: 'sent', problem: null, receipt_path: path, ...(again ? {} : { sent_at: nowIso() }), updated_at: nowIso() })
      .eq('id', order.id)
      .eq('status', order.status)
      .select('id')
      .maybeSingle();
   if (!saved) return { ok: false, why: 'changed' };
   // A payment on its way must not make the loan late: when the deadline is near, the loan's due day moves one day (the
   // database decides, 20270102230000_pay_abroad_on_time.sql; an hourly job does the same while the order runs).
   try {
      const { error: keepError } = await svc.rpc('pay_abroad_keep_on_time', { p_order: order.id });
      if (keepError) console.warn('payAbroad keep on time', keepError.message ?? keepError);
   } catch (err) {
      console.warn('payAbroad keep on time', err instanceof Error ? err.message : err);
   }
   // The receipt is read and the team is told, with the picture and a button straight to the order in Binance. The borrower
   // does not wait for any of it: their "I sent it" is saved, and their card says we are checking.
   const post = async (): Promise<void> => {
      try {
         const [chat, { data: who }] = await Promise.all([
            getSetting(svc, 'team_group_chat_id'),
            svc.from('users').select('display_name, username').eq('id', userId).maybeSingle()
         ]);
         if (!chat) return;
         const name = String(who?.display_name || who?.username || 'A borrower');
         const bytes = new Uint8Array(await (file as Blob).arrayBuffer());
         const mime = (file as Blob).type || 'image/jpeg';
         const read = await askReceipt(svc, { mime, bytes });
         // Binance's history may have shown the order after ours was read: take the number as it is now.
         const now = (await oneOrder(svc, order.id)) ?? order;
         await sendTelegramMessage(chat, receiptPost(order, name, late, read), {
            // In the order they are used: what to paste with the receipt, then the order itself.
            inlineKeyboard: [
               [{ text: 'Step 1: Copy the message for the seller', copy_text: { text: sellerPaidText(order) } }],
               ...orderButton(now),
               [{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]
            ],
            aboutUserIds: [userId]
         });
         await sendTelegramFiles(chat, [{ name: path.split('/').pop() ?? 'receipt', mime, bytes }]);
      } catch (err) {
         // The order is saved and on the team's page either way.
         console.error('payAbroad receipt post', err instanceof Error ? err.message : err);
      }
   };
   const work = post();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   else await work;
   return { ok: true };
};

/** The team's "Try again now" for a payout that is waiting. Only for an order that is marked arrived. */
export const floatSendNow = async (svc: Svc, orderId: unknown): Promise<{ ok: boolean; status?: string; why?: string }> => {
   const order = await oneOrder(svc, orderId);
   if (!order) return { ok: false, why: 'no_order' };
   if (order.status !== 'arrived') return { ok: false, why: 'not_allowed' };
   // 'auto' first: an order that arrived while the float was off or empty has no payout yet, and gets its one now.
   const begun = await payFromFloat(svc, order.id, 'auto', orderCloses(svc));
   const got =
      begun.status === 'in_flight' || begun.status === 'pending' ? await payFromFloat(svc, order.id, 'admin', orderCloses(svc)) : begun;
   return { ok: got.status === 'sent', status: got.status, ...(got.error ? { why: got.error } : {}) };
};

/** The 5-minute job: payouts that are open. */
export const floatTick = (svc: Svc) => floatRetry(svc, orderCloses(svc));

/** The post when Binance cancelled an order the borrower had already paid into. Its first line is the rule in team_post_rules. Pure. */
export const cancelledPaidPost = (o: OrderRow, name: string): string =>
   [
      `🚨 Binance cancelled a paid order · ${name}`,
      `${name} says they sent ${local(o)} to ${o.pay_to_name ?? 'the seller'}, and the order with ${o.seller} is cancelled on Binance.`,
      'Open the order in Binance now and appeal with the receipt. Their card says we are checking, and not to pay again.'
   ].join('\n');

/**
 * What Binance's own history showed for one order (payAbroadBinance.ts, stepFor): move our order the same way, with no tap.
 * "arrived" pays the borrower from the float exactly as the team's tap does. Compare-and-set on the state we read, so a
 * tap by the team at the same second wins and nothing happens twice. Never throws.
 */
export const applyBinance = async (svc: Svc, order: OrderRow, step: Step): Promise<boolean> => {
   try {
      if (step.to === 'forget') {
         await svc
            .from('pay_abroad_orders')
            .update({ binance_order_no: null, binance_status: null, updated_at: nowIso() })
            .eq('id', order.id)
            .eq('status', order.status);
         await nextSeller(svc, { ...order, binance_order_no: null, binance_status: null });
         return true;
      }
      const set: Record<string, unknown> =
         step.to === 'expired'
            ? { status: 'expired', ...WIPED, closed_at: nowIso() }
            : step.to === 'problem'
              ? { status: 'problem', problem: step.problem }
              : { status: step.to, problem: null };
      const { data: saved } = await svc
         .from('pay_abroad_orders')
         .update({ ...set, updated_at: nowIso() })
         .eq('id', order.id)
         .eq('status', order.status)
         .select('id')
         .maybeSingle();
      if (!saved) return false;
      console.log(JSON.stringify({ evt: 'pay_abroad_binance_step', order: order.id, from: order.status, to: step.to }));
      if (step.to === 'arrived') {
         await rememberSeller(svc, order);
         await arrivedWork(svc, order.id);
      }
      if (step.to === 'problem') {
         const name = await nameOfUser(svc, order.user_id);
         if (step.paidThenCancelled) {
            const chat = await getSetting(svc, 'team_group_chat_id');
            if (chat)
               await sendTelegramMessage(chat, cancelledPaidPost(order, name), {
                  inlineKeyboard: [
                     ...orderButton(order),
                     [{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]
                  ],
                  aboutUserIds: [order.user_id]
               });
         }
         const text = problemText(name, step.problem);
         if (text) await tell(svc, order.user_id, `pay_abroad_problem:${order.id}:${step.problem}`, text);
      }
      return true;
   } catch (err) {
      console.error('payAbroad binance step', err instanceof Error ? err.message : err);
      return false;
   }
};

/** The orders Binance can say something about: every one that is running. */
export const ordersToWatch = async (svc: Svc): Promise<OrderRow[]> => {
   const { data } = await svc
      .from('pay_abroad_orders')
      .select(FIELDS)
      .in('status', ['picked', 'open', 'sent', 'told_seller', 'problem'])
      .order('created_at', { ascending: true })
      .limit(30);
   return (data ?? []) as OrderRow[];
};
