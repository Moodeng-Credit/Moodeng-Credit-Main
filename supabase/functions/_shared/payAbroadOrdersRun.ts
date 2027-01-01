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
import { buyLink, type Choice, realCost } from './payAbroad.ts';
import { sellerForAsk } from './payAbroadAsk.ts';
import { asksHandled } from './payAbroadAskRun.ts';
import type { Step } from './payAbroadBinance.ts';
import { floatReady, floatRetry, payFromFloat, type PayoutRow, payoutsOf } from './payAbroadFloat.ts';
import {
   type Card,
   cardFor,
   isLive,
   mayMove,
   type OrderRow,
   type OrderState,
   payBy,
   type Problem,
   problemOf,
   readPayTo,
   readShot,
   READY_MINUTES,
   readySeconds,
   type Shot,
   SHOT_PROMPT,
   shotFits,
   WIPED
} from './payAbroadOrders.ts';
import { payFrom, type RefillLine, refillLinked, refillOrder, refillsOf } from './payAbroadRefill.ts';
import { closingByThemselves, findSellers } from './payAbroadRun.ts';
import { DAY_MIN, sayOnce, unsay } from './sayOnce.ts';
import { sendTelegramFiles, sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const BUCKET = 'income-docs';
const FIELDS =
   'id, user_id, loan_id, status, fiat, local_amount, usdt, owed_usd, loan_usd, cost, seller, adv_no, pay_apps, pay_minutes, seller_said_yes, pay_to_name, pay_to_number, pay_to_note, pay_by, receipt_path, ready_at, problem, binance_order_no, binance_status, created_at, updated_at';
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
export const tell = async (svc: Svc, userId: string, key: string, text: string): Promise<void> => {
   try {
      const token = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
      const base = (Deno.env.get('SUPABASE_URL') ?? '').trim();
      if (!token || !base) return;
      if (!(await sayOnce(svc, userId, key, DAY_MIN))) return;
      const res = await fetch(`${base}/functions/v1/admin-messenger`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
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
   return startWith(svc, null, ask.loan_id, ask.fiat, (choices) => sellerForAsk(choices, ask.app), true);
};

const startWith = async (
   svc: Svc,
   adminId: string | null,
   loanId: unknown,
   fiat: unknown,
   pick: (choices: Choice[]) => Choice | null,
   inApp: boolean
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
   const [float, payouts, refills] = await Promise.all([
      floatReady(svc).catch(() => false),
      payoutsOf(svc, paidOut).catch(() => new Map<string, PayoutRow>()),
      refillsOf(svc, paidOut).catch(() => new Map<string, RefillLine>())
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
            refill: refills.get(o.id) ?? null
         };
      })
   );
};

const askShot = async (key: string, file: { mime: string; bytes: Uint8Array }): Promise<Shot | null> => {
   const res = await geminiFetch(key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({
         systemInstruction: { parts: [{ text: SHOT_PROMPT }] },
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
   logAiUsage('pay_abroad_shot', GEMINI_MODEL, geminiTokens(json));
   const text = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
   return readShot(JSON.parse(text));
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
         updated_at: nowIso()
      })
      .eq('id', order.id)
      .eq('status', order.status)
      .select(FIELDS)
      .maybeSingle();
   if (!saved) return { ok: false, why: 'changed' };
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
      const work = arrivedWork(svc, order.id);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
      else await work;
   }
   // Two of the three need the borrower: tell them. "The seller waits" needs nothing from them, so no message.
   const text = kind ? problemText(await nameOfUser(svc, order.user_id), kind) : null;
   if (text) await tell(svc, order.user_id, `pay_abroad_problem:${order.id}:${kind}`, text);
   return { ok: true, order: saved as OrderRow };
};

/** The post for the team when the borrower says they are at their phone. Its first line is the rule in team_post_rules. Pure. */
export const readyPost = (o: OrderRow, name: string): string =>
   [
      `✋ Ready to pay from abroad · ${name}`,
      `${name} is at their phone for the next ${READY_MINUTES} minutes and will send ${local(o)} by ${(o.pay_apps ?? []).join(' or ') || 'their app'}.`,
      `Buy ${Number(o.usdt)} USDT from ${o.seller} on Binance now, ask the seller if a friend may pay, then add the order's screenshot on the page.`
   ].join('\n');

/**
 * The seller for an order at the moment the borrower is ready. {} = nothing to change (Binance did not answer, or nobody
 * fits right now: the order keeps its seller and the team sees on the page if they are gone). Never throws.
 */
const freshSeller = async (order: OrderRow): Promise<Record<string, unknown>> => {
   try {
      const owedUsd = Number(order.owed_usd);
      const found = await findSellers({ fiat: order.fiat, owedUsd });
      if (!found.ok) return {};
      const apps = order.pay_apps ?? [];
      const usable = found.choices.filter((c) => c.rule === 'silent');
      const choice =
         usable.find((c) => c.advNo === order.adv_no) ??
         apps
            .map((app) => sellerForAsk(found.choices, app))
            .filter((c): c is Choice => Boolean(c))
            .sort((a, b) => a.local - b.local)[0] ??
         null;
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
   const wasReady = readySeconds(order, now) > 0;
   // The seller was picked a while ago: read Binance again NOW, so the team is sent to a seller who is there, at today's
   // price. The seller stays when they still fit; else the cheapest usable one that takes one of the same apps.
   const fresh = wasReady ? {} : await freshSeller(order);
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
            await sendTelegramMessage(chat, readyPost(current, await nameOfUser(svc, userId)), {
               // The first button goes straight to that seller's ad in Binance: nothing to look up.
               inlineKeyboard: [
                  [{ text: `Buy from ${current.seller} in Binance`, url: buyLink(current.adv_no) }],
                  [{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]
               ],
               aboutUserIds: [userId]
            });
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

/** The post for the team when the receipt is in. Its first line is the rule in team_post_rules. Pure. */
export const receiptPost = (o: OrderRow, name: string, late = false): string =>
   [
      `🧾 Paid from abroad · ${name}`,
      `${name} says they sent ${local(o)} to ${o.pay_to_name ?? 'the seller'}. Seller on Binance: ${o.seller}.`,
      ...(late ? ['The receipt came AFTER their clock ran out. Check that the Binance order is still open before you tap anything.'] : []),
      `Look at the receipt below. If it is right, tap "Transferred, notify seller" in the Binance order${o.pay_minutes ? ` (the seller gives ${o.pay_minutes} minutes)` : ''}.`
   ].join('\n');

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
   try {
      const [chat, { data: who }] = await Promise.all([
         getSetting(svc, 'team_group_chat_id'),
         svc.from('users').select('display_name, username').eq('id', userId).maybeSingle()
      ]);
      if (chat) {
         const name = String(who?.display_name || who?.username || 'A borrower');
         await sendTelegramMessage(chat, receiptPost(order, name, late), {
            inlineKeyboard: [[{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]],
            aboutUserIds: [userId]
         });
         const bytes = new Uint8Array(await (file as Blob).arrayBuffer());
         const mime = (file as Blob).type || 'image/jpeg';
         await sendTelegramFiles(chat, [{ name: path.split('/').pop() ?? 'receipt', mime, bytes }]);
      }
   } catch (err) {
      // The order is saved and on the team's page either way.
      console.error('payAbroad receipt post', err instanceof Error ? err.message : err);
   }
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
      if (step.to === 'arrived') await arrivedWork(svc, order.id);
      if (step.to === 'problem') {
         const name = await nameOfUser(svc, order.user_id);
         if (step.paidThenCancelled) {
            const chat = await getSetting(svc, 'team_group_chat_id');
            if (chat)
               await sendTelegramMessage(chat, cancelledPaidPost(order, name), {
                  inlineKeyboard: [[{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]],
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
