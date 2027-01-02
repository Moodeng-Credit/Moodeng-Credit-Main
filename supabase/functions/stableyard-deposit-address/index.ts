import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { handleCashOut, handleCashOutTick, isCashOutAction, isCashOutTick } from './cashOut.ts';
import {
   handlePayAbroad,
   handlePayAbroadMine,
   handlePayAbroadTick,
   isPayAbroadAction,
   isPayAbroadMine,
   isPayAbroadTick
} from './payAbroad.ts';
import { handleRelay, isRelayAction } from './relay.ts';

// The Relay bridge for cash-outs and repayments that leave Base: Walt (Indonesia track, BNB Chain)
// and Send to Maya (Philippines, Solana). See ./relay.ts.
//
// POST { relay: 'cashout_quote' | 'cashout_sent' | 'repay_quote' | 'status' | 'latest' | 'maya_save' | ... }
// POST { payAbroad: 'people' | 'sellers', ... } → Admin → Repay from abroad, team only. See ./payAbroad.ts.
// POST { payAbroadMine: 'card' | 'sent', ... } → the borrower's own card of such an order. See ./payAbroad.ts.
// POST { payAbroadTick: 'float' } + X-Admin-Token → the 5-minute job of the float. See ./payAbroad.ts.
// POST { cashOut: 'status' | 'setup' | 'bank_create' | ... } → cash out to a Philippine bank account. See ./cashOut.ts.
// POST { cashOutTick: 'payouts' } + X-Admin-Token → the 5-minute job of its alerts. See ./cashOut.ts.
//
// The name is historical: this function first served Stableyard's deposit addresses. Those, their webhook and the first
// bank and bank-QR cash-out were removed on 2026-12-11 (the bank cash-out came back redesigned as `cashOut`); the name
// stays because the app calls the relay by it (src/lib/relayWalt.ts) and the project is at its edge-function cap.
//
// Apps installed before the removal still send the old Stableyard requests. They get the same answers
// the switched-off integration gave, so they hide the cash-out or show their "Cash-out is paused" card:
//   { qr: … } / { onboarding: … } → 403 { code: 'not_tester' }
//   anything else (deposit addresses, Stableyard's webhook deliveries) → 200 { enabled: false }
//
// verify_jwt is off in config.toml; relay requests are authenticated below with getUser().

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

   const body = await req.json().catch(() => ({}));

   if (isPayAbroadTick(body?.payAbroadTick)) {
      const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return handlePayAbroadTick(admin, req.headers.get('X-Admin-Token') ?? '', json, body.payAbroadTick);
   }

   if (isCashOutTick(body?.cashOutTick)) {
      const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return handleCashOutTick(admin, req.headers.get('X-Admin-Token') ?? '', json);
   }

   if (isCashOutAction(body?.cashOut)) {
      const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'Missing authorization token' }, 401);
      const { data: userData, error: userError } = await admin.auth.getUser(token);
      if (userError || !userData?.user?.id) return json({ error: 'Authentication required' }, 401);
      return handleCashOut(admin, userData.user, token, body, json);
   }

   if (isPayAbroadAction(body?.payAbroad)) {
      const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'Missing authorization token' }, 401);
      return handlePayAbroad(admin, token, body, json);
   }

   if (isPayAbroadMine(body?.payAbroadMine)) {
      const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'Missing authorization token' }, 401);
      const { data: userData, error: userError } = await admin.auth.getUser(token);
      if (userError || !userData?.user?.id) return json({ error: 'Authentication required' }, 401);
      return handlePayAbroadMine(admin, userData.user.id, body, json);
   }

   if (isRelayAction(body?.relay)) {
      const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'Missing authorization token' }, 401);
      const { data: userData, error: userError } = await admin.auth.getUser(token);
      if (userError || !userData?.user?.id) return json({ error: 'Authentication required' }, 401);
      return handleRelay(admin, userData.user.id, String(body.relay), body, json);
   }

   // Old apps only: the removed bank / bank-QR cash-out and its email + ID setup.
   if (body?.qr != null || body?.onboarding != null) {
      return json({ error: 'Cash-out is paused right now.', code: 'not_tester' }, 403);
   }
   // Old apps asking for deposit addresses, and any webhook Stableyard still delivers.
   return json({ enabled: false, addresses: [], deposits: [] });
});
