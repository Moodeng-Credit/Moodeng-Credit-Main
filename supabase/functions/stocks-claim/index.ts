import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { postDiscord } from '../_shared/discord.ts';

// moodeng.app/stocks prize-wheel claim.
//
// The money-lesson page lets a visitor spin a wheel after each right quiz answer (pandesal points
// or a golden ticket). At the end they type their TikTok @handle and press "Claim". The page POSTs
// { handle, spins, points, tickets, lang } here and we drop it in the team's Discord so someone can
// follow up on TikTok. Public endpoint (no JWT) — the wheel runs in the browser, so the numbers are
// only sanity-checked against what the wheel can actually produce, never trusted for a payout.
//
// Who is claiming: a logged-in Moodeng account (Authorization: Bearer <user JWT> — TikTok, LINE, email, any
// sign-in) is a VERIFIED claim tied to that user. Without it, a typed TikTok @handle is accepted as an
// UNVERIFIED fallback, so the team knows which rows to double-check.
//
// Storage first: every valid claim is saved in public.stocks_prize_claims (one row per handle,
// case-insensitive), so a claim is never lost. That row is the source of truth; the Discord ping is
// a best-effort heads-up (DISCORD_PRIZES_WEBHOOK_URL, falling back to DISCORD_TEAM_WEBHOOK_URL) and
// is skipped silently when no webhook is configured. A repeat claim for the same handle is answered
// OK without a second row or ping.

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const MAX_SPINS = 4; // one per quiz on the page
const TICKETS_NEEDED = 2; // golden tickets that unlock the Grab draw
const MAX_BODY_BYTES = 2_000;

type Claim = { handle: string | null; spins: number; points: number; tickets: number; lang: 'fil' | 'en' };

// TikTok handles: letters, digits, "." and "_", up to 24 chars. A leading "@" is optional.
export const cleanHandle = (raw: unknown): string | null => {
   if (typeof raw !== 'string') return null;
   const h = raw.trim().replace(/^@/, '');
   return /^[A-Za-z0-9._]{2,24}$/.test(h) ? h : null;
};

// Can the wheel actually have produced this? tickets + point-spins = spins, and every point spin is
// worth 5/10/15/20 on the wheel, so points are a multiple of 5 and bounded by the best case.
export const parseClaim = (body: unknown, opts: { requireHandle?: boolean } = { requireHandle: true }): Claim | null => {
   if (!body || typeof body !== 'object') return null;
   const b = body as Record<string, unknown>;
   const handle = cleanHandle(b.handle);
   const { spins, points, tickets } = b as Record<'spins' | 'points' | 'tickets', unknown>;
   if (opts.requireHandle && !handle) return null;
   if (typeof spins !== 'number' || typeof points !== 'number' || typeof tickets !== 'number') return null;
   if (![spins, points, tickets].every(Number.isInteger)) return null;
   if (spins < 1 || spins > MAX_SPINS || tickets < 0 || tickets > spins) return null;
   const pointSpins = spins - tickets;
   const [minPts, maxPts] = [pointSpins * 5, pointSpins * 20];
   if (points < minPts || points > maxPts || points % 5 !== 0) return null;
   if (pointSpins === 0 && points !== 0) return null;
   return { handle, spins, points, tickets, lang: b.lang === 'en' ? 'en' : 'fil' };
};

// Every claim is saved; only the Discord posts for typed, unverified handles slow down in a flood. Per worker, so a
// brake and not an exact limit. No limit per address: many phones in the Philippines share one.
const UNVERIFIED_POSTS_PER_HOUR = 60;
let posts = { start: Date.now(), count: 0 };
const postTurn = (): 'post' | 'notice' | 'quiet' => {
   if (Date.now() - posts.start > 3_600_000) posts = { start: Date.now(), count: 0 };
   posts.count += 1;
   if (posts.count <= UNVERIFIED_POSTS_PER_HOUR) return 'post';
   return posts.count === UNVERIFIED_POSTS_PER_HOUR + 1 ? 'notice' : 'quiet';
};

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

   const raw = await req.text();
   if (raw.length > MAX_BODY_BYTES) return json({ error: 'too_large' }, 413);

   let body: unknown;
   try {
      body = JSON.parse(raw);
   } catch {
      return json({ error: 'bad_json' }, 400);
   }
   const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

   // A bearer token, if sent, must be a valid user session — a bad one is rejected, not silently downgraded.
   const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
   let account: { id: string; provider: string; name: string } | null = null;
   if (jwt) {
      const { data, error: authError } = await supabase.auth.getUser(jwt);
      if (authError || !data.user) return json({ error: 'not_logged_in' }, 401);
      const u = data.user;
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
      const appMeta = (u.app_metadata ?? {}) as Record<string, unknown>;
      account = {
         id: u.id,
         provider: appMeta.tiktok_open_id ? 'tiktok' : String(meta.provider ?? appMeta.provider ?? 'email').slice(0, 20),
         name: String(meta.name ?? meta.full_name ?? meta.display_name ?? '').slice(0, 100)
      };
   }

   const claim = parseClaim(body, { requireHandle: !account });
   if (!claim) return json({ error: 'invalid_claim' }, 400);

   const { error } = await supabase.from('stocks_prize_claims').insert({
      tiktok_handle: claim.handle,
      user_id: account?.id ?? null,
      provider: account?.provider ?? null,
      display_name: account?.name || null,
      spins: claim.spins,
      points: claim.points,
      tickets: claim.tickets,
      lang: claim.lang
   });
   if (error) {
      // 23505 = this handle already claimed. Say OK so the page shows "claimed" and nothing is re-sent.
      if (error.code === '23505') return json({ ok: true, duplicate: true });
      console.error('[stocks-claim] insert failed:', error.code, error.message);
      return json({ error: 'store_failed' }, 500);
   }

   const turn = account ? 'post' : postTurn();
   if (turn !== 'post') {
      console.warn('[stocks-claim] post skipped, claim saved');
      if (turn === 'notice') {
         await postDiscord(
            {
               content:
                  'Many prize wheel claims are coming in. They are all saved in stocks_prize_claims; posts for typed handles pause for up to an hour.'
            },
            { prefer: ['DISCORD_PRIZES_WEBHOOK_URL'] }
         );
      }
      return json({ ok: true });
   }

   const grab = claim.tickets >= TICKETS_NEEDED;
   await postDiscord(
      {
         embeds: [
            {
               title: grab ? '🎟️ Prize wheel: Grab draw claim' : '🥯 Prize wheel: pandesal points claim',
               color: grab ? 0x1aa45b : 0x8336f0,
               fields: [
                  account
                     ? { name: 'Account (verified)', value: `${account.name || 'no name'} via ${account.provider}`, inline: true }
                     : { name: 'TikTok (typed, unverified)', value: `[@${claim.handle}](https://www.tiktok.com/@${claim.handle})`, inline: true },
                  { name: 'Pandesal points', value: String(claim.points), inline: true },
                  { name: 'Golden tickets', value: `${claim.tickets}/${TICKETS_NEEDED}${grab ? ' (Grab draw)' : ''}`, inline: true },
                  { name: 'Spins', value: `${claim.spins}/${MAX_SPINS}`, inline: true },
                  { name: 'Language', value: claim.lang === 'en' ? 'English' : 'Taglish', inline: true }
               ],
               timestamp: new Date().toISOString()
            }
         ]
      },
      { prefer: ['DISCORD_PRIZES_WEBHOOK_URL'] }
   );
   return json({ ok: true });
});
