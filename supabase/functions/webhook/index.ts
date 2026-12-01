// Chain push (George, 2026-12-01): Alchemy "Address Activity" webhook on Base. When USDC lands in a
// borrower's Instant Wallet, run auto-pay and the "money arrived, tap Repay" job right away instead of
// waiting for their crons (auto-repay every 2 min, wallet-arrival every 5). Both jobs re-read the chain and
// claim what they act on, so a push only makes them run sooner: it can never pay or message twice.
//
//   Alchemy → POST here with X-Alchemy-Signature (HMAC-SHA256 of the raw body, signing key in the DB vault
//   as ALCHEMY_WEBHOOK_SIGNING_KEY). The watched addresses are kept by pg_cron 'alchemy-webhook-sync'
//   (private.alchemy_webhook_sync): Instant Wallets of borrowers with a requested or unpaid loan.
//
// Anything else (the old Telegram setWebhook that pointed here until 2026-09-29) gets the same empty 200
// as before and does nothing: that handler had no secret check, so nothing here acts on unsigned calls.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { alchemyUsdcDeposits, verifyAlchemySignature } from '../_shared/alchemyPush.ts';
import { USDC_ADDRESS } from '../_shared/usdcTransfer.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const ok = (body: Record<string, unknown> = { ok: true }, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const runJob = async (action: string) => {
   const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
   const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/admin-messenger`, {
      method: 'POST',
      headers: {
         'Content-Type': 'application/json',
         Authorization: `Bearer ${key}`,
         apikey: key,
         'X-Admin-Token': (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim()
      },
      body: JSON.stringify({ action }),
      signal: AbortSignal.timeout(120_000)
   });
   const text = await res.text().catch(() => '');
   console.log(`[alchemy-push] ${action} → ${res.status} ${text.slice(0, 300)}`);
};

// pg_cron 'alchemy-webhook-sync' (private.alchemy_webhook_sync) hands us the address list it wants watched.
// Alchemy has no "replace": read what the webhook watches now, then PATCH the difference (≤500 per list per
// call; the PATCH is idempotent). Only once Alchemy accepted do we record it (table + hash).
const ALCHEMY_API = 'https://dashboard.alchemy.com/api';

const alchemyWatched = async (token: string, webhookId: string): Promise<string[] | null> => {
   const out: string[] = [];
   let after: string | null = null;
   for (let page = 0; page < 50; page++) {
      const url = `${ALCHEMY_API}/webhook-addresses?webhook_id=${encodeURIComponent(webhookId)}&limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`;
      const res = await fetch(url, { headers: { 'X-Alchemy-Token': token }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return null;
      const body = (await res.json().catch(() => null)) as { data?: unknown[]; pagination?: { cursors?: { after?: string } } } | null;
      for (const a of body?.data ?? []) {
         const addr = (typeof a === 'string' ? a : ((a as { address?: string })?.address ?? '')).toLowerCase();
         if (addr) out.push(addr);
      }
      after = body?.pagination?.cursors?.after ?? null;
      if (!after || !(body?.data ?? []).length) break;
   }
   return out;
};

const syncAddresses = async (svc: Svc, body: { webhookId?: string; addresses?: string[]; hash?: string }) => {
   const wanted = [...new Set((body.addresses ?? []).map((a) => a.toLowerCase()).filter((a) => /^0x[0-9a-f]{40}$/.test(a)))];
   if (!body.webhookId || !body.hash) return ok({ ok: false, reason: 'bad_body' }, 400);
   const { data: token } = await svc.rpc('read_chain_secret', { secret_name: 'ALCHEMY_NOTIFY_TOKEN' });
   if (!token) return ok({ ok: false, reason: 'no_token' }, 500);

   // What it watches now: Alchemy's own list, else what we last recorded.
   let current = await alchemyWatched(String(token), body.webhookId);
   if (!current) {
      const { data } = await svc.from('alchemy_watch_addresses').select('address');
      current = ((data ?? []) as Array<{ address: string }>).map((r) => r.address);
   }
   const now = new Set(current);
   const keep = new Set(wanted);
   const toAdd = wanted.filter((a) => !now.has(a));
   const toRemove = [...now].filter((a) => !keep.has(a));

   for (let i = 0; i < Math.max(toAdd.length, toRemove.length); i += 500) {
      const res = await fetch(`${ALCHEMY_API}/update-webhook-addresses`, {
         method: 'PATCH',
         headers: { 'Content-Type': 'application/json', 'X-Alchemy-Token': String(token) },
         body: JSON.stringify({
            webhook_id: body.webhookId,
            addresses_to_add: toAdd.slice(i, i + 500),
            addresses_to_remove: toRemove.slice(i, i + 500)
         }),
         signal: AbortSignal.timeout(20_000)
      });
      if (!res.ok) {
         const text = await res.text().catch(() => '');
         console.error(`[alchemy-push] sync failed ${res.status} ${text.slice(0, 300)}`);
         return ok({ ok: false, status: res.status, detail: text.slice(0, 300) }, 502);
      }
   }

   const { data: recorded } = await svc.from('alchemy_watch_addresses').select('address');
   const stale = ((recorded ?? []) as Array<{ address: string }>).map((r) => r.address).filter((a) => !keep.has(a));
   if (stale.length) await svc.from('alchemy_watch_addresses').delete().in('address', stale);
   if (wanted.length)
      await svc.from('alchemy_watch_addresses').upsert(
         wanted.map((address) => ({ address })),
         { onConflict: 'address', ignoreDuplicates: true }
      );
   await svc.from('telegram_bot_settings').upsert({ key: 'alchemy_watch_hash', value: body.hash }, { onConflict: 'key' });
   console.log(`[alchemy-push] sync ok: watching ${wanted.length} (+${toAdd.length} −${toRemove.length})`);
   return ok({ ok: true, watching: wanted.length, added: toAdd.length, removed: toRemove.length });
};

serve(async (req) => {
   if (req.method === 'POST' && new URL(req.url).searchParams.get('sync')) {
      const expected = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
      if (!expected || (req.headers.get('x-admin-token') ?? '').trim() !== expected) return ok({ ok: false }, 401);
      const svc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      return syncAddresses(svc, await req.json().catch(() => ({})));
   }

   const signature = req.headers.get('x-alchemy-signature');
   if (req.method !== 'POST' || !signature) return ok();

   const raw = await req.text();
   const svc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
   const { data: signingKey } = await svc.rpc('read_chain_secret', { secret_name: 'ALCHEMY_WEBHOOK_SIGNING_KEY' });
   if (!signingKey || !(await verifyAlchemySignature(raw, String(signature), String(signingKey)))) {
      console.warn('[alchemy-push] bad or unconfigured signature');
      return ok({ ok: false }, 401);
   }

   let payload: unknown = null;
   try {
      payload = JSON.parse(raw);
   } catch {
      return ok({ ok: false, reason: 'bad_json' }, 400);
   }
   const deposits = alchemyUsdcDeposits(payload, USDC_ADDRESS);
   if (!deposits.length) return ok({ ok: true, deposits: 0 });

   // Only wallets on our watch list (what the sync gave Alchemy: borrowers' Instant Wallets, lowercase).
   const { data: watched } = await svc
      .from('alchemy_watch_addresses')
      .select('address')
      .in(
         'address',
         deposits.map((d) => d.to)
      );
   const known = new Set(((watched ?? []) as Array<{ address: string }>).map((w) => w.address));
   const ours = deposits.filter((d) => known.has(d.to));
   console.log(
      `[alchemy-push] ${deposits.length} USDC deposit(s), ${ours.length} to borrower wallets: ${ours.map((d) => `${d.to.slice(0, 8)}… +${d.amount}`).join(', ')}`
   );
   if (!ours.length) return ok({ ok: true, deposits: deposits.length, ours: 0 });

   // Answer Alchemy now (it retries slow endpoints); run the jobs in the background, auto-pay first so the
   // "tap Repay" job sees who auto-pay covers.
   const work = (async () => {
      try {
         await runJob('auto_repay_run');
      } catch (err) {
         console.error('[alchemy-push] auto_repay_run failed', err instanceof Error ? err.message : err);
      }
      try {
         await runJob('wallet_arrival_run');
      } catch (err) {
         console.error('[alchemy-push] wallet_arrival_run failed', err instanceof Error ? err.message : err);
      }
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   else await work;
   return ok({ ok: true, deposits: deposits.length, ours: ours.length });
});
