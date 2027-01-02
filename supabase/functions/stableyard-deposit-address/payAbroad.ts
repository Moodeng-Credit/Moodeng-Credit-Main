// Admin → Repay from abroad: the `payAbroad` actions of stableyard-deposit-address. They live here because the repay actions
// do and the project is at its edge-function cap (see index.ts).
//
// POST { payAbroad: 'people' }                                   → borrowers abroad with an open loan
// POST { payAbroad: 'sellers', fiat: 'MOP', owedUsd: 38.5, side } → the Binance P2P sellers that can take that order, with
//      the local amount, what it costs over the bank rate, and whether the seller's terms refuse another person's payment
//
// POST { payAbroad: 'orders' }                                    → the orders that are running, and the newest closed ones
// POST { payAbroad: 'order_start', loanId, fiat, advNo }           → the team picked that seller for that loan
// POST { payAbroad: 'order_shot', orderId, mime, image (base64) }  → a screenshot of the Binance order, read for the team to check
// POST { payAbroad: 'order_open', orderId, sellerSaidYes, name, number, note, minutesLeft } → the borrower's card opens
// POST { payAbroad: 'order_move', orderId, to, problem? }          → told_seller | arrived | done | cancelled | problem
// POST { payAbroad: 'order_call', orderId }                        → "I'm at Binance now": the borrower is asked to come
//      (with problem: seller_waits | amount | receipt)
//
// POST { payAbroad: 'float' }                                     → the float: its wallet, what is approved and in it, its payouts
// POST { payAbroad: 'float_send', orderId }                       → "Try again now" for a payout that is waiting
// POST { payAbroadTick: 'float' } + X-Admin-Token                 → the 5-minute job: finishes open payouts (never begins one)
// POST { payAbroadTick: 'binance' } + X-Admin-Token               → the 1-minute job: what Binance's own history shows
// POST { payAbroadTick: 'binance_test' | 'refill_test' | 'cash_in_test' } + X-Admin-Token → reads only: does Binance take the key
// POST { payAbroadTick: 'stableyard_test' } + X-Admin-Token       → reads only: does Stableyard answer again (stableyardProbe.ts)
//
// Team only: a signed-in admin with their authenticator code. Nothing is bought here: the page shows a link, and the team
// member opens the order in their own Binance. The ONE thing that is sent from here is the borrower's USDC out of the float,
// after the team's "The USDT arrived" (../_shared/payAbroadFloat.ts).
//
// The borrower's own two (any signed-in account, only ever their own order):
// POST { payAbroadMine: 'card' }                  → what their card shows now (payAbroadOrders.ts, cardFor)
// POST { payAbroadMine: 'sent', orderId, path }   → "I sent it", with the receipt they uploaded to their own folder
// POST { payAbroadMine: 'ask', app }              → they ask to pay in the money of the country they are in, with that app
// POST { payAbroadMine: 'ready', orderId }        → "I'm ready now": they are at their phone, the team may buy
//
// Cash out abroad, the other direction (../_shared/payAbroadCashOut.ts):
// POST { payAbroadMine: 'cash_card' }                       → what their card on the Withdraw screen shows now
// POST { payAbroadMine: 'cash_ask', usd, app, name, number } → they ask, with THEIR account to be paid into
// POST { payAbroadMine: 'cash_sent', id, txHash }            → their USDC is sent to the float: checked on Base, then locked
// POST { payAbroadMine: 'cash_got', id, path }               → "I got it", with a screenshot in their own folder
// POST { payAbroad: 'cash_orders' }                          → team: the cash-outs that are running
// POST { payAbroad: 'cash_move', id, to, problem?, backTx? } → team: selling | paid | got | done | problem | locked |
//      cancelled | given_back | refresh
import { fromBase64 } from '../_shared/base64.ts';
import { askToPay, cashOnly, myChoice, waitingAsks } from '../_shared/payAbroadAskRun.ts';
import { binanceState, testBinance, watchBinance, watchFast } from '../_shared/payAbroadBinanceRun.ts';
import { testCashIn } from '../_shared/payAbroadCashIn.ts';
import {
   askCashOut,
   cashGot,
   cashSent,
   moveCashOut,
   myCashCard,
   teamCashOuts,
   nextInLine,
   post as postCashOut,
   watchCashOuts,
   watchCoins
} from '../_shared/payAbroadCashOutRun.ts';
import { floatNumbers } from '../_shared/payAbroadFloat.ts';
import {
   borrowerReady,
   borrowerSent,
   callBorrower,
   floatSendNow,
   floatTick,
   moveOrder,
   myCard,
   openOrder,
   readOrderShot,
   startFromAsk,
   startOrder,
   teamOrders
} from '../_shared/payAbroadOrdersRun.ts';
import { refillLinked, refillTick, serverAddress, testRefill } from '../_shared/payAbroadRefill.ts';
import { findSellers, peopleAbroad } from '../_shared/payAbroadRun.ts';
import { tryChange } from '../_shared/payAbroadTryChange.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import { stableyardProbe } from '../_shared/stableyardProbe.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;
type Json = (body: Record<string, unknown>, status?: number) => Response;

const ACTIONS = new Set([
   'people',
   'sellers',
   'orders',
   'order_start',
   'order_shot',
   'order_open',
   'order_move',
   'order_call',
   'float',
   'float_send',
   'cash_orders',
   'cash_move'
]);
const MINE = new Set(['card', 'sent', 'ask', 'ready', 'cash_card', 'cash_ask', 'cash_sent', 'cash_got']);
/** The borrower's own three: what their card shows, "I sent it" with the receipt, and asking to pay in local money. */
export const isPayAbroadMine = (value: unknown) => typeof value === 'string' && MINE.has(value);
export const isPayAbroadAction = (value: unknown) => typeof value === 'string' && ACTIONS.has(value);

export const handlePayAbroad = async (svc: SupabaseClient, token: string, body: Record<string, unknown>, json: Json): Promise<Response> => {
   const { data: who, error } = await svc.auth.getUser(token);
   if (error || !who?.user) return json({ error: 'Invalid session' }, 401);
   const { data: admin } = await svc
      .from('admin_users')
      .select('user_id')
      .eq('user_id', who.user.id)
      .eq('active', true)
      .in('role', ['owner', 'admin', 'support'])
      .maybeSingle();
   if (!admin) return json({ error: 'Forbidden: admin account required' }, 403);
   if (needsAuthenticatorCode(token, who.user.factors)) return json(MFA_REQUIRED, 403);

   if (body.payAbroad === 'people') {
      try {
         const people = await peopleAbroad(svc);
         // Who asked on their Repay screen to pay in local money, and with which app: they come first.
         const asks = await waitingAsks(
            svc,
            people.map((p) => p.loanId)
         );
         const withAsks = people.map((p) => ({ ...p, asked: asks.get(p.loanId) ?? null }));
         return json({ people: [...withAsks.filter((p) => p.asked), ...withAsks.filter((p) => !p.asked)] });
      } catch (err) {
         console.error('payAbroad people', err instanceof Error ? err.message : err);
         return json({ error: 'The list could not be read.' }, 500);
      }
   }
   if (body.payAbroad === 'orders') {
      // While the page is open it is also what looks at Binance (every 15 seconds at most), so a box moves on within seconds.
      await watchBinance(svc, { gentle: true });
      // `move` = the second key (swap + withdraw): is it set, and the address the owner has to give Binance for it.
      const move = { linked: refillLinked(), address: refillLinked() ? null : await serverAddress(svc) };
      return json({ orders: await teamOrders(svc), binance: { ...(await binanceState(svc)), move } });
   }
   if (body.payAbroad === 'order_start')
      return json(await startOrder(svc, who.user.id, { loanId: body.loanId, fiat: body.fiat, advNo: body.advNo }));
   if (body.payAbroad === 'order_shot') {
      const image = typeof body.image === 'string' && body.image.length < 9_000_000 ? body.image : '';
      let bytes: Uint8Array;
      try {
         bytes = fromBase64(image);
      } catch {
         return json({ ok: false, why: 'not_a_picture' });
      }
      return json(await readOrderShot(svc, body.orderId, { mime: String(body.mime ?? ''), bytes }));
   }
   if (body.payAbroad === 'order_open') return json(await openOrder(svc, body.orderId, body));
   if (body.payAbroad === 'order_move') return json(await moveOrder(svc, body.orderId, body.to, body.problem));
   if (body.payAbroad === 'order_call') return json(await callBorrower(svc, body.orderId));
   if (body.payAbroad === 'float') {
      const { data, error: readError } = await svc.rpc('pay_abroad_float_overview');
      if (readError || !data) return json({ error: 'The float could not be read.' }, 500);
      const float = data as { wallet: string | null; spender: string | null };
      // The server wallet as it IS (not as settings say): the owner approves this one, and the page warns if they differ.
      const numbers = await floatNumbers(svc, float.wallet);
      return json({ float: { ...float, ...numbers, owner: await isOwner(svc, who.user.id) } });
   }
   if (body.payAbroad === 'float_send') return json(await floatSendNow(svc, body.orderId));
   // Cash out abroad (../_shared/payAbroadCashOutRun.ts): the cash-outs that are running, and the team's taps on one.
   if (body.payAbroad === 'cash_orders') {
      await watchCashOuts(svc, { gentle: true });
      const link = await binanceState(svc);
      return json({ cashOuts: await teamCashOuts(svc), binance: { linked: link.linked, ok: link.ok } });
   }
   // The owner's own few cents, changed the way a borrower's are (../_shared/payAbroadTryChange.ts). Only on his press.
   if (body.payAbroad === 'try_change') {
      const owner = who.user.id;
      if (!(await isOwner(svc, owner))) return json({ ok: false, why: 'not_owner' });
      return json(await tryChange(svc, owner, { post: (text) => postCashOut(svc, text, owner) }));
   }
   if (body.payAbroad === 'cash_move')
      return json(await moveCashOut(svc, body.id, body.to, { problem: body.problem, backTx: body.backTx }));
   const found = await findSellers({
      fiat: String(body.fiat ?? ''),
      owedUsd: Number(body.owedUsd),
      side: body.side === 'cash_out' ? 'cash_out' : 'pay_in'
   });
   // Always 200: the page shows `why` ("Binance did not answer"), and a failed status would hide it.
   return json(found);
};

const isOwner = async (svc: SupabaseClient, userId: string): Promise<boolean> => {
   const { data } = await svc
      .from('admin_users')
      .select('user_id')
      .eq('user_id', userId)
      .eq('active', true)
      .eq('role', 'owner')
      .maybeSingle();
   return Boolean(data);
};

/**
 * The 5-minute job (pg_cron → private.pay_abroad_float_tick): finishes payouts that are open. It never begins one. Closed
 * to everybody without the team's server token, and closed when that token is not set at all: this path moves money.
 */
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/** Up to three Stableyard accounts that were paid out to a bank before, newest first: what the probe asks about. */
const paidOutAccounts = async (svc: SupabaseClient): Promise<string[]> => {
   const { data: sent } = await svc
      .from('withdrawals')
      .select('borrower_user_id, created_at')
      .ilike('exchange', '%via Stableyard%')
      .order('created_at', { ascending: false })
      .limit(20);
   const users = [...new Set(((sent ?? []) as Array<{ borrower_user_id: string }>).map((r) => r.borrower_user_id))].slice(0, 3);
   if (!users.length) return [];
   const { data: accounts } = await svc.from('stableyard_accounts').select('account_id').in('user_id', users);
   return ((accounts ?? []) as Array<{ account_id: string }>).map((r) => r.account_id);
};

export const isPayAbroadTick = (value: unknown) =>
   value === 'float' ||
   value === 'binance' ||
   value === 'binance_test' ||
   value === 'refill_test' ||
   value === 'cash_in_test' ||
   value === 'stableyard_test';
export const handlePayAbroadTick = async (
   svc: SupabaseClient,
   presented: string,
   json: Json,
   which: unknown = 'float'
): Promise<Response> => {
   const expected = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
   if (!expected || presented.trim() !== expected) return json({ error: 'unauthorized' }, 401);
   try {
      // The one-minute job: what Binance's own history shows for the orders that are running (payAbroadBinanceRun.ts).
      if (which === 'binance') {
         // Both directions in one look: orders paid in (bought) and cash-outs (sold).
         const paidIn = await watchBinance(svc);
         const cashOuts = await watchCashOuts(svc);
         // Their USDC in Binance becomes the USDT that is sold (payAbroadCashIn.ts).
         const coins = await watchCoins(svc);
         // Who waited for a buyer, or for a sale that looks the same, may be next now.
         const next = await nextInLine(svc);
         // While money is moving, keep looking every few seconds until the next minute's job: nobody waits a minute.
         const more = watchFast(svc);
         if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(more);
         return json({ ok: true, ...paidIn, cashOuts, coins, next });
      }
      // The two tests: reads only, to know a key works before a real payment needs it.
      if (which === 'binance_test') return json({ ok: true, test: await testBinance(svc) });
      if (which === 'refill_test') return json({ ok: true, test: await testRefill(svc) });
      if (which === 'cash_in_test') return json({ ok: true, test: await testCashIn(svc) });
      // A look at Stableyard with the stored app secrets: three read-only questions, no money, nothing created.
      if (which === 'stableyard_test') return json({ ok: true, test: await stableyardProbe(await paidOutAccounts(svc)) });
      // Payouts first (the borrower), then the refills (the float itself).
      const done = await floatTick(svc);
      return json({ ok: true, done, refills: await refillTick(svc).catch(() => []) });
   } catch (err) {
      console.error('payAbroad float tick', err instanceof Error ? err.message : err);
      return json({ ok: false }, 500);
   }
};

export const handlePayAbroadMine = async (
   svc: SupabaseClient,
   userId: string,
   body: Record<string, unknown>,
   json: Json
): Promise<Response> => {
   if (body.payAbroadMine === 'sent') return json(await borrowerSent(svc, userId, body.orderId, body.path));
   if (body.payAbroadMine === 'ask') {
      const asked = await askToPay(svc, userId, body.app);
      // The order starts by itself, with the seller the team's page would put on top. No usable seller right now = the ask
      // waits for the team, as before (they got the post either way).
      if (asked.ok) {
         const started = await startFromAsk(svc, userId).catch(() => null);
         if (started && !started.ok) console.log(JSON.stringify({ evt: 'pay_abroad_ask_not_started', why: started.why }));
      }
      return json(asked);
   }
   if (body.payAbroadMine === 'ready') return json(await borrowerReady(svc, userId, body.orderId));
   // Cash out abroad: their card on the Withdraw screen, the ask, "my USDC is sent", "I got it".
   if (body.payAbroadMine === 'cash_card') return json({ card: await myCashCard(svc, userId) });
   if (body.payAbroadMine === 'cash_ask') return json(await askCashOut(svc, userId, body));
   if (body.payAbroadMine === 'cash_sent') return json(await cashSent(svc, userId, body.id, body.txHash));
   if (body.payAbroadMine === 'cash_got') return json(await cashGot(svc, userId, body.id, body.path));
   const card = await myCard(svc, userId);
   // No order: an ask that waits, or the offer to pay in the money of the country they are in (payAbroadAsk.ts).
   const [shown, only] = await Promise.all([card.state === 'none' ? myChoice(svc, userId) : card, cashOnly(svc)]);
   return json({ card: shown, cashOnly: only });
};
