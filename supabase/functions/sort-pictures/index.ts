import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { lookAtPicture, sha256 } from '../_shared/pictureLook.ts';

// The sorter of the loan form's papers step: they add all their pictures at once, each one is uploaded to their own folder
// (income-docs/<user id>/…) and looked at here once (_shared/pictureLook.ts). The look is kept in picture_looks, so a reload
// finds the pictures again (my_unsent_pictures). Nothing is sent to the team here: that is submit_my_paper, on their tap.
//
//   { path, name }          → { ok, look: { path, name, mime, size, hash, kind, app, from, to, have } }
//                             have = the very same file is in a paper of theirs that we read and kept
//   { drop: [path, …] }     → takes these pictures away again, the file too. Never one that is part of a paper
//   { drop: 'all' }         → all that were not sent
//   { try: [path, …] }      → X-Admin-Token only: what a look says about pictures we already hold. Saves nothing
//
// verify_jwt is off because the admin token is no JWT: every caller is checked here.

const cors = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-admin-token',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const BUCKET = 'income-docs';
const MAX_BYTES = 10 * 1024 * 1024;
/** Looks per person per day: three sittings of a hundred. */
const MAX_A_DAY = 300;

/** By its first bytes, never by its name. */
const mimeOf = (b: Uint8Array, said: string): string => {
   const head = String.fromCharCode(...b.subarray(0, 12));
   if (head.startsWith('%PDF')) return 'application/pdf';
   if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
   if (head.startsWith('\x89PNG')) return 'image/png';
   if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
   return said || 'application/octet-stream';
};

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
   if (req.method !== 'POST') return json({ error: 'method' }, 405);
   try {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const body = (await req.json().catch(() => ({}))) as { path?: unknown; name?: unknown; drop?: unknown; try?: unknown };
      const open = async (path: string) => {
         const { data } = await svc.storage.from(BUCKET).download(path);
         if (!data || data.size > MAX_BYTES) return null;
         const bytes = new Uint8Array(await data.arrayBuffer());
         return { bytes, mime: mimeOf(bytes, data.type) };
      };
      const gemini = async (): Promise<string | null> => {
         const { data } = await svc.rpc('gemini_api_key');
         return typeof data === 'string' && data ? data : null;
      };

      if (Array.isArray(body.try)) {
         const token = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
         if (!token || req.headers.get('x-admin-token') !== token) return json({ error: 'not allowed' }, 401);
         const key = await gemini();
         const paths = body.try.filter((p): p is string => typeof p === 'string').slice(0, 12);
         return json({
            ok: true,
            looks: await Promise.all(
               paths.map(async (path) => {
                  const from = Date.now();
                  const file = await open(path);
                  return { path, ...(file ? await lookAtPicture(key, file) : { kind: 'no_file' }), ms: Date.now() - from };
               })
            )
         });
      }

      const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '').trim();
      const { data: auth } = token ? await svc.auth.getUser(token) : { data: null };
      const user = auth?.user?.id;
      if (!user) return json({ error: 'signin' }, 401);
      const mine = (p: unknown): p is string => typeof p === 'string' && p.startsWith(`${user}/`) && !p.includes('..');

      if (body.drop !== undefined) {
         const { data: unsent } = await svc.rpc('unsent_pictures_of', { p_user: user });
         const paths = ((unsent ?? []) as Array<{ path: string }>).map((p) => p.path);
         const wanted = body.drop === 'all' ? paths : Array.isArray(body.drop) ? paths.filter((p) => (body.drop as unknown[]).includes(p)) : [];
         if (wanted.length) {
            const { error } = await svc.storage.from(BUCKET).remove(wanted);
            if (error) throw new Error(error.message);
            await svc.from('picture_looks').delete().eq('user_id', user).in('path', wanted);
         }
         return json({ ok: true, dropped: wanted.length });
      }

      if (!mine(body.path)) return json({ error: 'path' }, 400);
      const path = body.path;
      const name = (typeof body.name === 'string' ? body.name : 'photo').slice(0, 200);
      const { count } = await svc
         .from('picture_looks')
         .select('path', { count: 'exact', head: true })
         .eq('user_id', user)
         .gt('created_at', new Date(Date.now() - 86_400_000).toISOString());
      const file = await open(path);
      if (!file) return json({ error: 'file' }, 404);
      const hash = await sha256(file.bytes);
      const { data: have } = await svc.rpc('picture_is_in', { p_user: user, p_hash: hash });
      // Over the day's number the picture still goes in, only not sorted.
      const look = have === true || (count ?? 0) >= MAX_A_DAY ? null : await lookAtPicture(await gemini(), file);
      const row = {
         path,
         user_id: user,
         name,
         mime: file.mime,
         size: file.bytes.length,
         hash,
         kind: look?.kind ?? 'unknown',
         app: look?.app ?? null,
         day_from: look?.from ?? null,
         day_to: look?.to ?? null
      };
      const { error } = await svc.from('picture_looks').upsert(row, { onConflict: 'path' });
      if (error) throw new Error(error.message);
      return json({
         ok: true,
         look: { path, name, mime: row.mime, size: row.size, hash, kind: row.kind, app: row.app, from: row.day_from, to: row.day_to, have: have === true }
      });
   } catch (err) {
      console.error('[sort-pictures]', err instanceof Error ? err.message : err);
      return json({ error: 'failed' }, 500);
   }
});
