import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { isServerCaller } from '../_shared/internalAuth.ts';
import {
   type AdRow,
   ASKS,
   dailyBudgetOf,
   itemsOf,
   MetaRefused,
   READ_AGAIN_DAYS,
   readMeta,
   rowsOf,
   saneThb
} from '../_shared/metaAds.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';

// Reads our Facebook ads (spend, clicks, sign-ups, who saw them) and saves them for Admin → Money → Facebook ads.
// Only reads: META_ADS_TOKEN has no right to change an ad.
//
// Called by pg_cron every hour, and by the page while it is open (an admin's session; at most one read in 5 minutes).
//   {}              read the last days and save them; everything since the first ad when nothing is saved yet
//   {"all": true}   scheduler only: read everything again
//   {"dry": true}   scheduler only: read, answer with what would be saved, save nothing
//
// Needs the secret META_ADS_TOKEN. The ad account is telegram_bot_settings.meta_ads_account, "act_" and its number.

const FRESH_MS = 5 * 60_000;
const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const bangkokDay = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

async function thbPerUsd(): Promise<number | null> {
   try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(8_000) });
      return saneThb(((await res.json()) as { rates?: Record<string, unknown> })?.rates?.THB);
   } catch {
      return null;
   }
}

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
   const url = Deno.env.get('SUPABASE_URL') ?? '';
   const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
   if (!url || !serviceKey) return json({ error: 'Not configured' }, 500);
   const svc = createClient(url, serviceKey, { auth: { persistSession: false } });

   const scheduled = await isServerCaller(svc, req);
   if (!scheduled) {
      const session = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!session) return json({ error: 'Missing authorization token' }, 401);
      const { data: who, error } = await svc.auth.getUser(session);
      if (error || !who?.user) return json({ error: 'Invalid session' }, 401);
      const { data: admin } = await svc
         .from('admin_users')
         .select('user_id')
         .eq('user_id', who.user.id)
         .eq('active', true)
         .in('role', ['owner', 'admin', 'support'])
         .maybeSingle();
      if (!admin) return json({ error: 'Forbidden: admin account required' }, 403);
      if (needsAuthenticatorCode(session, who.user.factors)) return json(MFA_REQUIRED, 403);
   }
   const body = (await req.json().catch(() => null)) as { all?: boolean; dry?: boolean; account?: string } | null;
   const dry = scheduled && body?.dry === true;

   const now = Date.now();
   const note = async (words: string) => {
      if (dry) return;
      const { error } = await svc.rpc('meta_ads_failed', { p_words: words });
      if (error) console.error('meta-ads: the failure is not saved', error.message);
   };
   try {
      const token = (Deno.env.get('META_ADS_TOKEN') ?? '').trim();
      let account = '';
      let state: { tried_at: string | null; thb_per_usd: number | null; read_at: string | null } | null = null;
      if (dry && body?.account) account = body.account;
      else {
         const [setting, saved] = await Promise.all([
            svc.from('telegram_bot_settings').select('value').eq('key', 'meta_ads_account').maybeSingle(),
            svc.from('ad_read_state').select('tried_at, thb_per_usd, read_at').maybeSingle()
         ]);
         if (setting.error || saved.error) throw new Error((setting.error ?? saved.error)!.message);
         account = String(setting.data?.value ?? '').trim();
         state = saved.data;
      }
      if (!token || !/^act_\d{5,}$/.test(account)) {
         await note('The Facebook key or the ad account is not set.');
         return json({ ok: false, error: 'Not set up' }, 503);
      }
      if (!scheduled && state?.tried_at && now - Date.parse(state.tried_at) < FRESH_MS) return json({ ok: true, read: false });

      const today = bangkokDay(now);
      const everything = !state?.read_at || (scheduled && body?.all === true);
      const from = everything ? null : bangkokDay(now - (READ_AGAIN_DAYS - 1) * 86_400_000);
      const range = from ? `time_range=${encodeURIComponent(JSON.stringify({ since: from, until: today }))}` : 'date_preset=maximum';
      const read = (path: string) => readMeta(`${account}/${path}`, token);
      const [answers, ads, campaigns, adsets, rate] = await Promise.all([
         Promise.all(ASKS.map((ask) => read(`insights?${ask.query}&time_increment=1&${range}`))),
         read('ads?fields=id,effective_status'),
         read('campaigns?fields=id,effective_status,daily_budget'),
         read('adsets?fields=id,campaign_id,effective_status,daily_budget'),
         thbPerUsd()
      ]);
      const rows: AdRow[] = ASKS.flatMap((ask, i) => rowsOf(ask.kinds, answers[i]));
      const save = {
         p_from: from,
         p_to: today,
         p_rows: rows,
         p_items: itemsOf(answers[ASKS.findIndex((ask) => ask.kinds[0] === 'ad')]),
         // The ads Meta still lists: running, paused, refused. One that is not in here any more was removed.
         p_statuses: Object.fromEntries(ads.map((ad) => [String(ad.id), String(ad.effective_status ?? '')])),
         p_daily_budget: dailyBudgetOf(campaigns, adsets),
         p_thb_per_usd: rate
      };
      if (dry) return json({ ok: true, dry: true, ...save });
      const { error } = await svc.rpc('meta_ads_save', save);
      if (error) throw new Error(error.message);
      return json({ ok: true, read: true, rows: rows.length });
   } catch (err) {
      const refused = err instanceof MetaRefused;
      // Only our own words: a message from Meta or from fetch can hold the key.
      console.error('meta-ads failed:', refused ? err.message : 'could not be read or saved');
      if (!refused) console.error((err instanceof Error ? err.message : '').replace(/EAA[A-Za-z0-9]{10,}/g, '[hidden]'));
      await note(refused ? err.message : 'The numbers could not be saved.');
      return json({ ok: false, error: refused ? err.message : 'The ads could not be read' }, 502);
   }
});
