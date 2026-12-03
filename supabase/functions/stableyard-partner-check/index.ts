import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { isInternalRequest } from '../_shared/internalAuth.ts';
import { watchPayouts } from '../_shared/payoutWatch.ts';
import { stableyard } from '../_shared/stableyard.ts';

// Stableyard credential check — step 1 of their integration flow (GET /v2/partners/config; the
// "/v2/partners/me" in their onboarding email doesn't exist). An active admin calls this to confirm
// STABLEYARD_APP_ID / STABLEYARD_APP_SECRET work against production, and to see which modules and
// deposit networks are live for our app. Never returns the credentials.
// POST { banks: 'PH' } lists the bank codes Stableyard accepts for a Philippine bank payout.
// POST { raw: true } returns the full config instead of the summary.
// POST { payment: 'payment_…' } returns one Payment as Stableyard sees it.
// POST { kycReusePolicy: true } returns the Reusable KYC policy (is ID-check sharing on for our app?).
// POST { kyc: 'acct_…', importId?: 'kyc_import_…' } returns one account's ID-check state as Stableyard sees it
// (and one shared-ID import), for support: why a share is stuck. Read-only; Stableyard returns no documents here.
// POST { account: 'acct_…' } returns one account's linked wallets, payment source and capabilities (read-only).
// POST { watchPayouts: true } (cron, every 5 min) checks recent peso payouts and tells the team about
// failed, refunded or stuck ones (_shared/payoutWatch.ts).

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-notification-secret',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

   const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

   // ---- Auth: caller must be an active admin (or our own server / pg_net with the internal secret) --
   if (!(await isInternalRequest(admin, req))) {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'Missing authorization token' }, 401);

      const { data: userData, error: userError } = await admin.auth.getUser(token);
      const callerId = userData?.user?.id;
      if (userError || !callerId) return json({ error: 'Invalid session' }, 401);

      const { data: adminRow } = await admin
         .from('admin_users')
         .select('user_id')
         .eq('user_id', callerId)
         .eq('active', true)
         .in('role', ['owner', 'admin'])
         .maybeSingle();
      if (!adminRow) return json({ error: 'Forbidden: admin account required' }, 403);
   }

   // ---- POST { banks: 'PH' | 'VN' } → the bank codes accepted for an external_bank payout -------
   const body = await req.json().catch(() => ({}));
   if (body?.watchPayouts === true) {
      const result = await watchPayouts(admin);
      return json(result, result.ok ? 200 : 500);
   }
   const banksCountry = String(body?.banks ?? '').toUpperCase();
   if (banksCountry === 'PH' || banksCountry === 'VN') {
      const banks = await stableyard.listBeneficiaryBanks(banksCountry);
      return banks.ok
         ? json({ ok: true, stableyardStatus: banks.status, country: banksCountry, banks: banks.data })
         : json({ ok: false, stableyardStatus: banks.status, error: banks.error, code: banks.code ?? null }, 502);
   }

   // ---- POST { payment: 'payment_…' } → read one Payment (support: why a payout is stuck) ------
   const paymentId = String(body?.payment ?? '').trim();
   if (paymentId) {
      if (!/^payment_[A-Za-z0-9_-]+$/.test(paymentId)) return json({ error: 'Invalid payment ID.' }, 400);
      const payment = await stableyard.getPayment(paymentId);
      return payment.ok
         ? json({ ok: true, stableyardStatus: payment.status, payment: payment.data })
         : json({ ok: false, stableyardStatus: payment.status, error: payment.error, code: payment.code ?? null }, 502);
   }

   // ---- POST { kyc: 'acct_…', importId? } → GET /v2/accounts/{id}/kyc (+ /kyc/imports/{importId}) (read-only) ----
   const kycAccountId = String(body?.kyc ?? '').trim();
   if (kycAccountId) {
      const importId = String(body?.importId ?? '').trim();
      if (!/^acct_[A-Za-z0-9_-]+$/.test(kycAccountId)) return json({ error: 'Invalid account ID.' }, 400);
      if (importId && !/^kyc_import_[A-Za-z0-9_-]+$/.test(importId)) return json({ error: 'Invalid import ID.' }, 400);
      const [kyc, kycImport] = await Promise.all([
         stableyard.getKyc(kycAccountId),
         importId ? stableyard.getKycImport(kycAccountId, importId) : Promise.resolve(null)
      ]);
      const view = (r: Awaited<ReturnType<typeof stableyard.getKyc>>) =>
         r.ok
            ? { ok: true, stableyardStatus: r.status, data: r.data }
            : { ok: false, stableyardStatus: r.status, error: r.error, code: r.code ?? null, requestId: r.requestId ?? null };
      return json({ ok: true, accountId: kycAccountId, kyc: view(kyc), import: kycImport ? view(kycImport) : null });
   }

   // ---- POST { account: 'acct_…' } → linked wallets + payment source + capabilities (read-only) ----
   // Support: why one account's QR / bank payments never get a price while another's do.
   const accountId = String(body?.account ?? '').trim();
   if (accountId) {
      if (!/^acct_[A-Za-z0-9_-]+$/.test(accountId)) return json({ error: 'Invalid account ID.' }, 400);
      const [bundle, source, capabilities] = await Promise.all([
         stableyard.getAccountBundle(accountId),
         stableyard.getPaymentSource(accountId),
         stableyard.listCapabilities(accountId)
      ]);
      const view = (r: Awaited<ReturnType<typeof stableyard.getPaymentSource>>) =>
         r.ok
            ? { ok: true, stableyardStatus: r.status, data: r.data }
            : { ok: false, stableyardStatus: r.status, error: r.error, code: r.code ?? null, requestId: r.requestId ?? null };
      return json({ ok: true, accountId, account: view(bundle), paymentSource: view(source), capabilities: view(capabilities) });
   }

   // ---- POST { kycReusePolicy: true } → GET /v2/partners/kyc-reuse-policy (read-only) ----------
   if (body?.kycReusePolicy === true) {
      const policy = await stableyard.getKycReusePolicy();
      return policy.ok
         ? json({ ok: true, stableyardStatus: policy.status, policy: policy.data })
         : json(
              {
                 ok: false,
                 stableyardStatus: policy.status,
                 error: policy.error,
                 code: policy.code ?? null,
                 requestId: policy.requestId ?? null
              },
              502
           );
   }

   // ---- GET /v2/partners/config -------------------------------------------------------------
   const result = await stableyard.partnerConfig();
   if (!result.ok) {
      return json({ ok: false, stableyardStatus: result.status, error: result.error, code: result.code ?? null }, 502);
   }
   // POST { raw: true } → the whole config (bank access + payment permissions aren't in the summary).
   if (body?.raw === true) return json({ ok: true, stableyardStatus: result.status, partner: result.data });

   type Module = { id: string; available: boolean; disabledReason: string | null };
   type Network = { code: string; chainId: number; depositAddresses?: { operational?: boolean; disabledReason?: string | null } };
   const config = result.data as {
      appId?: string;
      apiVersion?: string;
      credentialType?: string;
      status?: string;
      modules?: Module[];
      networks?: Network[];
      fees?: { totalFeePercent?: number };
      compliance?: { partnerKyb?: { status?: string } };
      capabilities?: { webhooks?: { signatures?: unknown } };
   };
   return json({
      ok: true,
      stableyardStatus: result.status,
      partner: {
         appId: config.appId,
         apiVersion: config.apiVersion,
         credentialType: config.credentialType,
         status: config.status,
         partnerKyb: config.compliance?.partnerKyb?.status ?? null,
         totalFeePercent: config.fees?.totalFeePercent ?? null,
         modules: (config.modules ?? []).map((m) => ({ id: m.id, available: m.available, disabledReason: m.disabledReason })),
         depositNetworks: (config.networks ?? [])
            .filter((n) => n.depositAddresses)
            .map((n) => ({
               code: n.code,
               chainId: n.chainId,
               live: Boolean(n.depositAddresses?.operational),
               disabledReason: n.depositAddresses?.disabledReason ?? null
            })),
         webhookSignatures: config.capabilities?.webhooks?.signatures ?? null
      }
   });
});
