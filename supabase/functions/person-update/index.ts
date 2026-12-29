import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { runAnswerCopies } from '../_shared/answerCopyRun.ts';
import { isInternalRequest, isServerCaller } from '../_shared/internalAuth.ts';
import { draftUpdate, sendUpdate } from '../_shared/personUpdateSend.ts';
import { runQuietCheck } from '../_shared/quietCheckRun.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import { answerStillInterested, askOne, runStillInterested } from '../_shared/stillInterestedRun.ts';

// Admin → Stuck people: "Send an update". Tells one stuck person what is done, what we are checking and what comes next.
// `draft` and `send` only ever because somebody on the team pressed the button: nothing scheduled calls those two.
//   {"action": "draft", "userId"}                the words and the ways, nothing sent
//   {"action": "send", "userId", "step", "text"} sends what the team saw (and may have changed), once in 12 hours
// Also the check on quiet applications: a reminder, a warning, then a pause (_shared/quietCheckRun.ts). For the timer (pg_cron
// 'quiet-check-30min') and our server only, never for the browser, and never as a person's reply.
//   {"quiet_check": true}  "start": true = answer at once, "dry": true = send nothing, with "ids" for these people only
// Also "are you still interested?" on Messenger, before the chat closes to us (_shared/stillInterestedRun.ts). The same callers:
//   {"still_interested": true}  the timer (pg_cron 'still-interested-10min'), with `start`, `dry` and `ids` as above
//   ... "ask": "<user id>"      that person now (loan-access, in place of the 2nd sign-up reminder)
//   ... "answered": "<id>", "answer": "yes" | "no", "first_no"   they answered (sendpulse-events): what we say back
// Also a copy of what they answered in the app, into their Messenger chat (_shared/answerCopyRun.ts). The same callers:
//   {"app_answers": true}  the timer (pg_cron 'app-answers-5min'), with `start`, `dry` and `ids` as above
// The words: _shared/personUpdate.ts. What was sent: public.person_updates (migration 20261227100000).

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

type Body = {
   action?: string;
   userId?: string;
   step?: string;
   text?: string;
   quiet_check?: boolean;
   still_interested?: boolean;
   app_answers?: boolean;
   ask?: string;
   answered?: string;
   answer?: string;
   first_no?: boolean;
   start?: boolean;
   dry?: boolean;
   ids?: unknown;
};

const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
   try {
      const url = Deno.env.get('SUPABASE_URL') ?? '';
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      if (!url || !serviceKey) return json({ error: 'Not configured' }, 500);
      const svc = createClient(url, serviceKey, { auth: { persistSession: false } });
      const body = (await req.json().catch(() => null)) as Body | null;

      if (body?.quiet_check === true) {
         if (!(await isInternalRequest(svc, req))) return json({ error: 'unauthorized' }, 401);
         const work = runQuietCheck(svc, { dry: body.dry === true, ids: body.ids });
         if (body.start !== true || typeof EdgeRuntime === 'undefined') return json(await work);
         EdgeRuntime.waitUntil(work.then((r) => console.log('[quiet check]', JSON.stringify(r))));
         return json({ ok: true, started: true });
      }

      if (body?.still_interested === true) {
         if (!(await isServerCaller(svc, req))) return json({ error: 'unauthorized' }, 401);
         if (typeof body.ask === 'string') return json({ ok: true, asked: (await askOne(svc, body.ask)).asked });
         if (typeof body.answered === 'string' && (body.answer === 'yes' || body.answer === 'no'))
            return json(await answerStillInterested(svc, body.answered, body.answer, body.first_no === true));
         const work = runStillInterested(svc, { dry: body.dry === true, ids: body.ids });
         if (body.start !== true || typeof EdgeRuntime === 'undefined') return json(await work);
         EdgeRuntime.waitUntil(work.then((r) => console.log('[still interested]', JSON.stringify(r))));
         return json({ ok: true, started: true });
      }

      if (body?.app_answers === true) {
         if (!(await isServerCaller(svc, req))) return json({ error: 'unauthorized' }, 401);
         const work = runAnswerCopies(svc, { dry: body.dry === true, ids: body.ids });
         if (body.start !== true || typeof EdgeRuntime === 'undefined') return json(await work);
         EdgeRuntime.waitUntil(work.then((r) => console.log('[app answers]', JSON.stringify(r))));
         return json({ ok: true, started: true });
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

      const userId = typeof body?.userId === 'string' && /^[0-9a-f-]{36}$/i.test(body.userId) ? body.userId : '';
      if (!userId) return json({ error: 'userId is missing' }, 400);
      if (body?.action === 'draft') return json(await draftUpdate(svc, userId));
      if (body?.action === 'send') {
         if (typeof body.text !== 'string' || typeof body.step !== 'string') return json({ error: 'text and step are missing' }, 400);
         const { data: me } = await svc.from('users').select('display_name, username').eq('id', who.user.id).maybeSingle();
         const name = (me?.display_name?.trim() || me?.username || '').split(/\s+/)[0] || null;
         return json(await sendUpdate(svc, userId, { step: body.step, text: body.text }, { id: who.user.id, name }));
      }
      return json({ error: 'unknown_action' }, 400);
   } catch (err) {
      console.error('person-update failed', err instanceof Error ? err.message : err);
      return json({ error: 'It did not work. Nothing more was sent.' }, 500);
   }
});
