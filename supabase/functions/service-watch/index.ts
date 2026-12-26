import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { isServerCaller } from '../_shared/internalAuth.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import { type Facts, READERS, readService } from '../_shared/serviceReads.ts';
import { bangkokDay, type Before, judge, postText, type ServiceRow, type Told, toTell } from '../_shared/serviceRules.ts';
import { sendTelegramMessage, type TelegramButton } from '../_shared/telegram.ts';

// Paid services: looks at every service we depend on (is it up, what credit is left, when is it paid next), saves what
// it saw for Admin → Money → Paid services, and tells the team chat once about what needs us.
//
// Called by pg_cron every 15 minutes, and by the page itself while it is open (an admin's session). Looks at most once a
// minute, however many people have the page open. The page's calls never post: only the scheduled ones do.
//   {}                 look, save, post what is new (scheduler) / look and save (admin)
//   {"again": true}    admin: look now even if the last look was under a minute ago (after a change on the page)
//   {"dry": true}      scheduler only: look and answer with what would be saved and posted, change nothing
//
// Switch for the posts: telegram_bot_settings.service_watch_posts = 'off' (anything else = on).

const CHAT_KEY = 'kyc_alert_chat_id';
const POSTS_KEY = 'service_watch_posts';
const PAGE_URL = 'https://moodeng.app/admin/services';
const FRESH_MS = 60_000;
const AGAIN_MS = 10_000;

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

type SavedCheck = NonNullable<Before> & { key: string; checked_at: string };

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
   try {
      const url = Deno.env.get('SUPABASE_URL') ?? '';
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      if (!url || !serviceKey) return json({ error: 'Not configured' }, 500);
      const svc = createClient(url, serviceKey, { auth: { persistSession: false } });

      const scheduled = await isServerCaller(svc, req);
      if (!scheduled) {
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
      }
      const body = (await req.json().catch(() => null)) as { dry?: boolean; again?: boolean } | null;
      const dry = scheduled && body?.dry === true;

      const now = Date.now();
      const today = bangkokDay(now);
      const twoWeeksAgo = bangkokDay(now - 14 * 86_400_000);
      const [services, checks, days, settings, facts] = await Promise.all([
         svc.from('company_services').select('*'),
         svc.from('company_service_checks').select('*'),
         svc.from('company_service_days').select('key, day, balance').gte('day', twoWeeksAgo),
         svc.from('telegram_bot_settings').select('key, value').in('key', [CHAT_KEY, POSTS_KEY]),
         svc.rpc('service_watch_facts')
      ]);
      // Without what we knew, everything would look new and be posted again.
      for (const read of [services, checks, days, settings, facts]) if (read.error) throw new Error(read.error.message);

      const rows = ((services.data ?? []) as ServiceRow[]).filter((row) => READERS[row.key] || row.next_on || row.seen_balance !== null);
      const saved = new Map(((checks.data ?? []) as SavedCheck[]).map((check) => [check.key, check]));
      const newest = Math.max(0, ...[...saved.values()].map((check) => Date.parse(check.checked_at)));
      if (!scheduled && now - newest < (body?.again === true ? AGAIN_MS : FRESH_MS)) return json({ ok: true, looked: false });

      const readings = await Promise.all(
         rows.map((row) => readService(row.key, { svc, facts: (facts.data ?? {}) as Facts, now, scheduled }))
      );
      const hour = Number(new Date(now + 7 * 3_600_000).toISOString().slice(11, 13));
      const looked = rows.map((row, i) => {
         const before = saved.get(row.key) ?? null;
         const mine = ((days.data ?? []) as Array<{ key: string; day: string; balance: number }>)
            .filter((d) => d.key === row.key && d.day !== today)
            .map((d) => ({ day: d.day, balance: Number(d.balance) }));
         if (readings[i].balance !== undefined) mine.push({ day: today, balance: readings[i].balance! });
         const checked = judge(row, readings[i], before, mine, now);
         return { row, checked, tell: toTell(row, checked, (before?.told ?? {}) as Told, hour >= 8 && hour < 21) };
      });

      const setting = (key: string) =>
         ((settings.data ?? []) as Array<{ key: string; value: string | null }>).find((s) => s.key === key)?.value?.trim() ?? '';
      const text = postText(looked.map((l) => l.tell));
      if (dry) return json({ ok: true, dry: true, text, looked: looked.map((l) => ({ key: l.row.key, ...l.checked })) });

      // Saved before posting: a save that fails must not mean the same post every 15 minutes. `told` is left alone here:
      // only the scheduler changes it, below.
      const at = new Date(now).toISOString();
      const { error: unsaved } = await svc.from('company_service_checks').upsert(
         looked.map((l) => ({ key: l.row.key, checked_at: at, ...l.checked })),
         { onConflict: 'key' }
      );
      if (unsaved) throw new Error(unsaved.message);
      const readNow = looked
         .filter((_, i) => readings[i].balance !== undefined)
         .map((l) => ({ key: l.row.key, day: today, balance: l.checked.balance }));
      if (readNow.length) {
         const { error } = await svc.from('company_service_days').upsert(readNow, { onConflict: 'key,day' });
         if (error) console.error('service-watch: the reading of the day is not saved', error.message);
      }
      if (!scheduled) return json({ ok: true, looked: true });

      const chatId = setting(CHAT_KEY);
      if (setting(POSTS_KEY) === 'off' || !chatId) return json({ ok: true, looked: true, posted: false });
      // What stopped being true is forgotten, so it can be told again another time.
      const remember = async () => {
         for (const { row, tell } of looked) {
            if (JSON.stringify(saved.get(row.key)?.told ?? {}) === JSON.stringify(tell.told)) continue;
            const { error } = await svc.from('company_service_checks').update({ told: tell.told }).eq('key', row.key);
            if (error) throw new Error(error.message);
         }
      };
      await remember();
      if (text) {
         const pay: TelegramButton[][] = looked
            .filter((l) => l.tell.needs.some((n) => n.kind !== 'down' && n.kind !== 'unread') && l.tell.pay_url)
            .slice(0, 4)
            .map((l) => [{ text: `Open ${l.row.name}`, url: l.tell.pay_url! }]);
         try {
            await sendTelegramMessage(chatId, text, { inlineKeyboard: [[{ text: 'See all services', url: PAGE_URL }], ...pay] });
         } catch (err) {
            // Not sent: put back what the chat really knows, so the next look tries again.
            for (const { row } of looked)
               await svc
                  .from('company_service_checks')
                  .update({ told: saved.get(row.key)?.told ?? {} })
                  .eq('key', row.key);
            throw err;
         }
      }
      return json({ ok: true, looked: true, posted: Boolean(text) });
   } catch (err) {
      console.error('service-watch failed', err instanceof Error ? err.message : err);
      return json({ error: 'The services could not be checked' }, 500);
   }
});
