import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { ensureAuthUser, mintSession } from '../_shared/mintSession.ts';

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

const LINE_TOKEN_URL = 'https://api.line.me/oauth2/v2.1/token';
const LINE_VERIFY_URL = 'https://api.line.me/oauth2/v2.1/verify';

const cleanEnv = (key: string) => (Deno.env.get(key) ?? '').trim().replace(/^["']|["']$/g, '');

interface LineIdTokenPayload {
   sub: string;
   name?: string;
   picture?: string;
   email?: string;
}

Deno.serve(async (req) => {
   if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
   }

   try {
      const body = await req.json();
      const { code, redirectUri } = body;

      if (!code || !redirectUri) {
         return new Response(JSON.stringify({ error: 'Missing authorization code or redirect URI.' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      }

      const channelId = cleanEnv('LINE_CHANNEL_ID');
      const channelSecret = cleanEnv('LINE_CHANNEL_SECRET');
      if (!channelId || !channelSecret) {
         throw new Error('LINE_CHANNEL_ID / LINE_CHANNEL_SECRET are not configured.');
      }

      // 1. Exchange the authorization code for tokens.
      const tokenRes = await fetch(LINE_TOKEN_URL, {
         method: 'POST',
         headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
         body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
            client_id: channelId,
            client_secret: channelSecret
         })
      });

      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.id_token) {
         return new Response(JSON.stringify({ error: tokenJson.error_description || 'LINE token exchange failed.' }), {
            status: 401,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      }

      // 2. Verify the id_token with LINE (validates signature, audience and expiry
      //    server-side). This replaces Telegram's HMAC check.
      const verifyRes = await fetch(LINE_VERIFY_URL, {
         method: 'POST',
         headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
         body: new URLSearchParams({
            id_token: tokenJson.id_token,
            client_id: channelId
         })
      });

      const payload: LineIdTokenPayload = await verifyRes.json();
      if (!verifyRes.ok || !payload.sub) {
         return new Response(JSON.stringify({ error: 'Invalid LINE id_token.' }), {
            status: 401,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
         });
      }

      const lineId = payload.sub;
      const lineName = payload.name ?? '';
      const linePicture = payload.picture ?? '';

      // 3. Mint / fetch a Supabase session via the service-role admin API.
      const supabaseAdmin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
         auth: { autoRefreshToken: false, persistSession: false }
      });

      const { data: existingProfile, error: existingProfileError } = await supabaseAdmin
         .from('users')
         .select('id, email')
         .eq('line_id', lineId)
         .maybeSingle();

      if (existingProfileError) {
         throw existingProfileError;
      }

      // Prefer the verified LINE email if the user granted the `email` scope,
      // otherwise fall back to a synthetic, deterministic address.
      // users.line_id is client-writable, so only trust a profile that really is this LINE user's
      // login account (their verified LINE email or the synthetic one); otherwise someone could tag their
      // own account with a victim's LINE id and the victim's first LINE login would land in it.
      // Auth stores emails lowercased, but LINE ids start with a capital "U" (then lowercase hex, so
      // folding case can't make two ids collide): compare both sides lowercased.
      const ownLineEmails = [`line_${lineId}@moodeng.app`.toLowerCase(), ...(payload.email ? [String(payload.email).toLowerCase()] : [])];
      let trustedProfile =
         existingProfile && ownLineEmails.includes(String(existingProfile.email ?? '').toLowerCase()) ? existingProfile : null;
      // Also their own account if the login function recorded this LINE id on it (app_metadata is
      // server-set, unlike users.line_id), e.g. after they changed their email in settings.
      let trustedEmail: string | null = trustedProfile?.email ?? null;
      if (existingProfile && !trustedProfile) {
         const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(existingProfile.id);
         if (String(authUser?.user?.app_metadata?.line_id ?? '').toLowerCase() === String(lineId).toLowerCase() && authUser?.user?.email) {
            trustedProfile = existingProfile;
            trustedEmail = authUser.user.email;
         }
      }
      const email = trustedEmail ?? payload.email ?? `line_${lineId}@moodeng.app`;
      // The LINE id is already on an account that signs in some other way (email, Google): don't
      // create a second, empty account for it. Tell them how to get in.
      if (existingProfile && !trustedProfile) {
         return new Response(
            JSON.stringify({
               error: 'This LINE account is linked to a Moodeng account that signs in with email. Log in with your email instead.',
               code: 'LINKED_TO_EMAIL_ACCOUNT'
            }),
            // 200 so the login page shows this message (functions.invoke hides the body of a non-2xx).
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
         );
      }

      const lineMetadata = {
         line_id: lineId,
         name: lineName,
         photo_url: linePicture,
         provider: 'line'
      };

      const syncLineProfile = async (userId: string) => {
         const { error } = await supabaseAdmin.from('users').update({ line_id: lineId }).eq('id', userId);
         if (error) throw error;
      };

      // No password: the provider's signature was verified above, so mint the session server-side
      // (_shared/mintSession.ts). Passwords derived from the provider id were guessable.
      const created = await ensureAuthUser(supabaseAdmin, email, lineMetadata);
      // An account that already existed must be this LINE user's, or it gets locked down first.
      const session = await mintSession(supabaseAdmin, email, created ? undefined : { key: 'line_id', value: String(lineId) });
      // Always refresh metadata so the photo (and name changes) stay current
      await supabaseAdmin.auth.admin.updateUserById(session.user.id, {
         user_metadata: lineMetadata,
         // Server-set record of who this login belongs to: trusted by this function (above) and by the
         // database when the app first creates the profile row (check_provider_ids_on_insert).
         app_metadata: { ...(session.user.app_metadata ?? {}), line_id: String(lineId) }
      });
      await syncLineProfile(session.user.id);

      return new Response(JSON.stringify({ session }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
   } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected LINE login error';

      return new Response(JSON.stringify({ error: message }), {
         status: 500,
         headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
   }
});
