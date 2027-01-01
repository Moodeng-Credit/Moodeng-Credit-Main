import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { askAbout, sendDraft, turnsOf } from '../_shared/closeAsk.ts';
import { lookAtAll, queueOnly, runFollows, savedBoard, startFollow, stopFollow } from '../_shared/closeWork.ts';
import { readKeptQuiet, withKeptQuiet } from '../_shared/queuePost.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';

// Admin → Home, "Who is close to a loan". Two doors:
//   a person of the team (their session, with the authenticator code):
//     {"action": "board"}                     what the last look found, at once
//     {"action": "check"}                     looks at everybody again
//     {"action": "start", "userId", "text"}   "Let the AI do it": sends the words they saw, then follows up
//     {"action": "stop", "userId"}
//     {"action": "ask", "userId", "turns"}    a question about one person; sends nothing
//     {"action": "send", "userId", "text"}    sends a message they read first
//     {"action": "start", …, "everyone": true}  "Write to everyone": the same, but never to somebody who heard from us lately
//   our own timers (X-Admin-Token):
//     {"run": "board"} every 6 hours, {"run": "follow"} the next messages. "dry": true saves and sends nothing.
//     The 6-hour one also posts the queue of the last 48 hours on Telegram (_shared/queuePost.ts). {"run": "queue"} = only that.
//     With "dry": true, "ready": true it also shows the part "Ready, no loan yet" while that is switched off.
//     {"run": "send", "userId", "text"}       Claude on George's Mac, after his yes to the words. The rules of "Write to everyone".
// The rules: _shared/closeBoard.ts, closeWork.ts, closeAsk.ts. Docs: docs/CLOSE_TO_A_LOAN.md.

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-admin-token',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

type Body = { action?: string; run?: string; dry?: boolean; userId?: string; text?: string; turns?: unknown; everyone?: boolean; ready?: boolean };
const idOf = (body: Body): string => (typeof body.userId === 'string' && /^[0-9a-f-]{36}$/i.test(body.userId) ? body.userId : '');

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
   try {
      const url = Deno.env.get('SUPABASE_URL') ?? '';
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      if (!url || !serviceKey) return json({ error: 'Not configured' }, 500);
      const svc = createClient(url, serviceKey, { auth: { persistSession: false } });
      const body = ((await req.json().catch(() => null)) ?? {}) as Body;

      const presented = (req.headers.get('X-Admin-Token') ?? '').trim();
      if (presented) {
         const expected = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
         if (!expected || presented !== expected) return json({ error: 'unauthorized' }, 401);
         if (body.run === 'board') {
            const board = await lookAtAll(svc, { planned: true, save: body.dry !== true });
            return json(body.dry ? board : { people: board.people.length });
         }
         if (body.run === 'queue') {
            const queue = await queueOnly(svc, body.dry === true, Date.now(), body.ready === true);
            // Dry: the post as it would go out, with the line that postQueue adds when it sends.
            return json({ queue: queue && typeof queue === 'object' ? withKeptQuiet(queue, await readKeptQuiet(svc)) : queue });
         }
         if (body.run === 'follow') return json({ did: await runFollows(svc, { dry: body.dry === true }) });
         if (body.run === 'send') {
            const id = idOf(body);
            if (!id || typeof body.text !== 'string') return json({ error: 'userId or text is missing' }, 400);
            const did = await sendDraft(svc, id, body.text, { id: null, name: 'Claude' }, undefined, undefined, { everyone: true, dry: body.dry === true });
            return json({ userId: id, ...did });
         }
         return json({ error: 'unknown_run' }, 400);
      }

      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'Missing authorization token' }, 401);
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

      if (body.action === 'board') {
         // Where Claude is on this person's own computer (claude_folders: {"<admin id>": "/path"}): only they get it.
         const { data: row } = await svc.from('telegram_bot_settings').select('value').eq('key', 'claude_folders').maybeSingle();
         let folder: string | null = null;
         try {
            folder = (JSON.parse(row?.value ?? '{}') as Record<string, string>)[who.user.id] ?? null;
         } catch {
            folder = null;
         }
         return json({ board: await savedBoard(svc), folder });
      }
      if (body.action === 'check') return json({ board: await lookAtAll(svc) });

      const userId = idOf(body);
      if (!userId) return json({ error: 'userId is missing' }, 400);
      if (body.action === 'stop') return json(await stopFollow(svc, userId));
      if (body.action === 'ask') {
         const turns = turnsOf(body.turns);
         return turns ? json(await askAbout(svc, userId, turns)) : json({ error: 'The question is missing or too long.' }, 400);
      }
      if (body.action === 'start' || body.action === 'send') {
         if (typeof body.text !== 'string') return json({ error: 'text is missing' }, 400);
         const { data: me } = await svc.from('users').select('display_name, username').eq('id', who.user.id).maybeSingle();
         const by = { id: who.user.id, name: (me?.display_name?.trim() || me?.username || '').split(/\s+/)[0] || null };
         return json(body.action === 'start' ? await startFollow(svc, userId, body.text, by, undefined, undefined, body.everyone === true) : await sendDraft(svc, userId, body.text, by));
      }
      return json({ error: 'unknown_action' }, 400);
   } catch (err) {
      console.error('close-people failed', err instanceof Error ? err.message : err);
      return json({ error: 'It did not work. Please try again.' }, 500);
   }
});
