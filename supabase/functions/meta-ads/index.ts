import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { isServerCaller } from '../_shared/internalAuth.ts';
import {
   type AdPoster,
   type AdRow,
   ASKS,
   dailyBudgetOf,
   isMetaPicture,
   itemsOf,
   MetaRefused,
   POSTER_FIELDS,
   posterOf,
   posterPath,
   reachOf,
   READ_AGAIN_DAYS,
   readMeta,
   rowsOf,
   saneThb
} from '../_shared/metaAds.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import { keepSpendPost } from '../_shared/spendPostRun.ts';

// Reads our Facebook ads (spend, clicks, sign-ups, who saw them) and saves them for Admin → Money → Facebook ads.
// Only reads: META_ADS_TOKEN has no right to change an ad.
//
// Called by pg_cron every hour, and by the page while it is open (an admin's session; at most one read in 5 minutes).
//   {}              read the last days and save them; everything since the first ad when nothing is saved yet
//   {"all": true}   scheduler only: read everything again
//   {"dry": true}   scheduler only: read, answer with what would be saved, save nothing
// After the numbers it saves the ads as people see them (a copy of the poster in the bucket spend-posters) and the reach.
// Last it posts or edits the post of today in our Discord channel (secret DISCORD_FACEBOOK_ADS_WEBHOOK_URL; not set = no post).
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

const BUCKET = 'spend-posters';
const PICTURES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** A copy of one poster in our private bucket. The address Meta gives stops working after a while. Null = no picture. */
async function keepPicture(svc: SupabaseClient, address: string, place: string): Promise<string | null> {
   if (!isMetaPicture(address)) return null;
   const res = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
   const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
   if (!res.ok || !PICTURES[type]) return null;
   const bytes = new Uint8Array(await res.arrayBuffer());
   if (!bytes.length || bytes.length > 8_000_000) return null;
   const path = `${place}.${PICTURES[type]}`;
   const { error } = await svc.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: true });
   return error ? null : path;
}

/**
 * The ads as people see them, and how many different people saw them. Extra: whatever fails here is left as it was and
 * never stops the numbers.
 */
async function saveExtras(svc: SupabaseClient, account: string, token: string, now: number) {
   const today = bangkokDay(now);
   const reach = async (days: number | null) => {
      const since = days ? bangkokDay(now - (days - 1) * 86_400_000) : null;
      const range = since ? `time_range=${encodeURIComponent(JSON.stringify({ since, until: today }))}` : 'date_preset=maximum';
      return reachOf(await readMeta(`${account}/insights?fields=reach,impressions&${range}`, token));
   };
   const [week, month, all, posters] = await Promise.all([
      reach(7),
      reach(30),
      reach(null),
      // Few at a time: with its text and pictures one ad is a long answer.
      readMeta(`${account}/ads?fields=${encodeURIComponent(POSTER_FIELDS)}`, token, fetch, 25).then((ads) => ads.map(posterOf))
   ]);

   const { data: kept, error } = await svc.from('ad_items').select('id, poster_path');
   if (error) throw new Error(error.message);
   const had = new Map((kept as Array<{ id: string; poster_path: string | null }>).map((ad) => [ad.id, ad.poster_path]));
   const ours = posters.filter((poster) => had.has(poster.id));
   const isNew = (poster: AdPoster) => {
      const place = posterPath(poster);
      return place !== null && !had.get(poster.id)?.startsWith(`${place}.`);
   };
   const fresh = ours.filter(isNew).slice(0, 20);
   const hashes = [...new Set(fresh.map((poster) => poster.hash).filter((hash): hash is string => hash !== null))];
   const full = hashes.length
      ? await readMeta(`${account}/adimages?fields=hash,url&hashes=${encodeURIComponent(JSON.stringify(hashes))}`, token).catch(() => [])
      : [];
   const addresses = new Map(full.map((image) => [String(image.hash), String(image.url ?? '')]));
   const paths = new Map(
      await Promise.all(
         fresh.map(async (poster): Promise<[string, string | null]> => {
            const address = (poster.hash && addresses.get(poster.hash)) || poster.url || '';
            return [poster.id, await keepPicture(svc, address, posterPath(poster)!).catch(() => null)];
         })
      )
   );
   const saved = await svc.rpc('meta_ads_extras_save', {
      p_posters: ours.map(({ id, headline, words, button }) => ({ id, headline, words, button, poster_path: paths.get(id) ?? null })),
      p_reach: { '7': week, '30': month, all }
   });
   if (saved.error) throw new Error(saved.error.message);
   return { posters: ours.length, pictures: [...paths.values()].filter(Boolean).length };
}

/**
 * The post of today in Discord. Extra too: whatever goes wrong never stops the answer. Only after the hourly read: the
 * report is worked out twice for it, so it gets 25 seconds, and the page's "Look again" must not wait that long (nor post a
 * second time in the same minute).
 */
async function keepPost(svc: SupabaseClient) {
   let timer: ReturnType<typeof setTimeout> | undefined;
   const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), 25_000);
   });
   try {
      const post = await Promise.race([keepSpendPost(svc), late]);
      if (post === 'late') console.error('meta-ads: the Discord post took too long');
      return post;
   } catch {
      console.error('meta-ads: the Discord post failed');
      return 'failed';
   } finally {
      clearTimeout(timer);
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
      const extras = await saveExtras(svc, account, token, now).catch((err) => {
         console.error(
            'meta-ads: posters and reach stay as they were:',
            err instanceof MetaRefused ? err.message : 'not read or not saved'
         );
         return null;
      });
      const post = scheduled ? await keepPost(svc) : 'not_now';
      return json({ ok: true, read: true, rows: rows.length, extras, post });
   } catch (err) {
      const refused = err instanceof MetaRefused;
      // Only our own words: a message from Meta or from fetch can hold the key.
      console.error('meta-ads failed:', refused ? err.message : 'could not be read or saved');
      if (!refused) console.error((err instanceof Error ? err.message : '').replace(/EAA[A-Za-z0-9]{10,}/g, '[hidden]'));
      await note(refused ? err.message : 'The numbers could not be saved.');
      return json({ ok: false, error: refused ? err.message : 'The ads could not be read' }, 502);
   }
});
