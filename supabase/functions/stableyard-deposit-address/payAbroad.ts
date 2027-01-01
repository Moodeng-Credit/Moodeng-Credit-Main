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
//      (with problem: seller_waits | amount | receipt)
//
// Team only: a signed-in admin with their authenticator code. Nothing is bought here and nothing is sent anywhere: the page
// shows a link, and the team member opens the order in their own Binance.
//
// The borrower's own two (any signed-in account, only ever their own order):
// POST { payAbroadMine: 'card' }                  → what their card shows now (payAbroadOrders.ts, cardFor)
// POST { payAbroadMine: 'sent', orderId, path }   → "I sent it", with the receipt they uploaded to their own folder
// POST { payAbroadMine: 'ask', app }              → they ask to pay in the money of the country they are in, with that app
// POST { payAbroadMine: 'ready', orderId }        → "I'm ready now": they are at their phone, the team may buy
import { fromBase64 } from '../_shared/base64.ts';
import { askToPay, myChoice, waitingAsks } from '../_shared/payAbroadAskRun.ts';
import { borrowerReady, borrowerSent, moveOrder, myCard, openOrder, readOrderShot, startOrder, teamOrders } from '../_shared/payAbroadOrdersRun.ts';
import { findSellers, peopleAbroad } from '../_shared/payAbroadRun.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;
type Json = (body: Record<string, unknown>, status?: number) => Response;

const ACTIONS = new Set(['people', 'sellers', 'orders', 'order_start', 'order_shot', 'order_open', 'order_move']);
const MINE = new Set(['card', 'sent', 'ask', 'ready']);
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
   if (body.payAbroad === 'orders') return json({ orders: await teamOrders(svc) });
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
   const found = await findSellers({
      fiat: String(body.fiat ?? ''),
      owedUsd: Number(body.owedUsd),
      side: body.side === 'cash_out' ? 'cash_out' : 'pay_in'
   });
   // Always 200: the page shows `why` ("Binance did not answer"), and a failed status would hide it.
   return json(found);
};

export const handlePayAbroadMine = async (
   svc: SupabaseClient,
   userId: string,
   body: Record<string, unknown>,
   json: Json
): Promise<Response> => {
   if (body.payAbroadMine === 'sent') return json(await borrowerSent(svc, userId, body.orderId, body.path));
   if (body.payAbroadMine === 'ask') return json(await askToPay(svc, userId, body.app));
   if (body.payAbroadMine === 'ready') return json(await borrowerReady(svc, userId, body.orderId));
   const card = await myCard(svc, userId);
   // No order: an ask that waits, or the offer to pay in the money of the country they are in (payAbroadAsk.ts).
   return json({ card: card.state === 'none' ? await myChoice(svc, userId) : card });
};
