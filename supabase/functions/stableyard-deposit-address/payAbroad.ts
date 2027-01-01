// Admin → Repay from abroad: the `payAbroad` actions of stableyard-deposit-address. They live here because the repay actions
// do and the project is at its edge-function cap (see index.ts).
//
// POST { payAbroad: 'people' }                                   → borrowers abroad with an open loan
// POST { payAbroad: 'sellers', fiat: 'MOP', owedUsd: 38.5, side } → the Binance P2P sellers that can take that order, with
//      the local amount, what it costs over the bank rate, and whether the seller's terms refuse another person's payment
//
// Team only: a signed-in admin with their authenticator code. Nothing is bought here and nothing is sent anywhere: the page
// shows a link, and the team member opens the order in their own Binance.
import { findSellers, peopleAbroad } from '../_shared/payAbroadRun.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;
type Json = (body: Record<string, unknown>, status?: number) => Response;

const ACTIONS = new Set(['people', 'sellers']);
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
         return json({ people: await peopleAbroad(svc) });
      } catch (err) {
         console.error('payAbroad people', err instanceof Error ? err.message : err);
         return json({ error: 'The list could not be read.' }, 500);
      }
   }
   const found = await findSellers({
      fiat: String(body.fiat ?? ''),
      owedUsd: Number(body.owedUsd),
      side: body.side === 'cash_out' ? 'cash_out' : 'pay_in'
   });
   // Always 200: the page shows `why` ("Binance did not answer"), and a failed status would hide it.
   return json(found);
};
