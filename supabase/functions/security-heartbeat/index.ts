import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { checkCronAuth } from '../_shared/cronAuth.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { callTelegramApi, sendTelegramMessage } from '../_shared/telegram.ts';
import { postForDatabase } from '../_shared/databasePost.ts';
import { buildHeartbeat, HeartbeatInput } from '../_shared/securityHeartbeat.ts';
import { recordJobRun } from '../_shared/securityJobRuns.ts';
import { deliverSecurityAlert, resolveSecurityChatId } from '../_shared/securityAlerts.ts';
import { adminUserUrl, type AskingKind } from '../_shared/adminCards.ts';
import { closePosts, readCloseIds } from '../_shared/closePosts.ts';
import { sendAsking } from '../_shared/postedCard.ts';
import { assessOldWallets, type OldWalletWatchState, pickOldWallets } from '../_shared/oldWalletWatch.ts';
import { readOpenLoanBorrowers, readUsdcBalances } from '../_shared/oldWalletWatchRead.ts';
import { ALCHEMY_BASE_URL } from '../_shared/usdcTransfer.ts';
import { assessVault, type VaultWatchState } from '../_shared/vaultWatch.ts';
import { readVaultSnapshot } from '../_shared/vaultWatchRead.ts';

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const JOB_NAME = 'security-heartbeat';

type AdminSupabase = ReturnType<typeof createClient>;

const countSince = async (supabase: AdminSupabase, table: string, column: string, cutoffIso: string): Promise<number> => {
   const { count } = await supabase.from(table).select('*', { count: 'exact', head: true }).gte(column, cutoffIso);
   return count ?? 0;
};

serve(async (req) => {
   if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
   }
   if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
   }

   // Default verify_jwt accepts the public anon key; the shared cron secret is what stops
   // anyone from firing heartbeat messages into the team group at will.
   const auth = checkCronAuth(req, Deno.env.get('ADMIN_API_TOKEN'), corsHeaders);
   if (!auth.ok) return auth.response;

   const startedAt = new Date().toISOString();
   const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
   const now = new Date();

   const body = await req.json().catch(() => ({}));
   // An alert the database sends itself (private.telegram_outbox), posted with this function's bot key.
   if (body?.action === 'team_post') {
      const posted = await postForDatabase(body, Deno.env.get('ADMIN_API_TOKEN'), async ({ chatId, text, about }) => {
         if (!about) return await sendTelegramMessage(chatId, text);
         // It asks for someone: kept, so it can be closed when that is done.
         return await sendAsking(supabase, { ...about, kind: about.kind as AskingKind }, chatId, text, about.user ? { aboutUserIds: [about.user] } : {});
      });
      if (!posted.body.ok) console.warn('team_post failed', posted.status, posted.body.description);
      return new Response(JSON.stringify(posted.body), { status: posted.status, headers: corsHeaders });
   }
   // Posts that asked for someone, and the thing is done (app_private.close_team_posts). The same lock as the door above.
   if (body?.action === 'close_posts') {
      if (!Deno.env.get('ADMIN_API_TOKEN')?.trim()) return new Response(JSON.stringify({ ok: false }), { status: 503, headers: corsHeaders });
      const done = await closePosts(supabase, readCloseIds(body));
      return new Response(JSON.stringify(done), { status: done.ok ? 200 : 502, headers: corsHeaders });
   }
   // Every 5 minutes (cron vault-watch-5min): BitRepo vault vs our recorded Vault Lend loans (_shared/vaultWatch.ts).
   if (body?.action === 'vault_watch') return await runVaultWatch(supabase, startedAt);
   // Hourly (cron old-wallet-watch-hourly): money a borrower sent to a wallet their account no longer points at
   // (_shared/oldWalletWatch.ts). dryRun reports what it would flag without alerting or remembering it.
   if (body?.action === 'old_wallet_watch') {
      return await runOldWalletWatch(supabase, startedAt, {
         dryRun: body?.dryRun === true,
         minUsd: typeof body?.minUsd === 'number' && body.minUsd > 0 ? body.minUsd : undefined
      });
   }

   // --- Gather facts -------------------------------------------------------
   const { data: lastScan } = await supabase
      .from('security_job_runs')
      .select('started_at, finished_at')
      .eq('job_name', 'fraud-signal-scan')
      .eq('ok', true)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   const scanRow = lastScan as { started_at?: string; finished_at?: string } | null;
   const scanLastOkAt = scanRow?.finished_at ?? scanRow?.started_at ?? null;

   const { data: lastRiskBatch } = await supabase
      .from('security_job_runs')
      .select('started_at, finished_at')
      .eq('job_name', 'risk-score-recompute')
      .eq('ok', true)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   const riskBatchRow = lastRiskBatch as { started_at?: string; finished_at?: string } | null;
   const riskBatchLastOkAt = riskBatchRow?.finished_at ?? riskBatchRow?.started_at ?? null;

   const ipCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
   const riskCutoff = new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString();
   const backlogCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

   const ipLogins24h = await countSince(supabase, 'auth_ip_log', 'last_seen_at', ipCutoff);
   const riskScores26h = await countSince(supabase, 'risk_scores', 'computed_at', riskCutoff);

   const { count: backlogCount } = await supabase
      .from('fraud_signal_alerts')
      .select('*', { count: 'exact', head: true })
      .eq('review_status', 'open')
      .lt('created_at', backlogCutoff);
   const openFindingsOver7d = backlogCount ?? 0;

   // Config presence.
   const has = (name: string) => (Deno.env.get(name)?.trim() ?? '') !== '';
   const missingCriticalEnv: string[] = [];
   if (!has('IP_HASH_SALT')) missingCriticalEnv.push('IP_HASH_SALT');
   if (!has('RESEND_API_KEY')) missingCriticalEnv.push('RESEND_API_KEY');
   if (!has('TELEGRAM_API_TOKEN') && !has('TELEGRAM_BOT_TOKEN')) missingCriticalEnv.push('TELEGRAM_API_TOKEN');
   const missingDegradedEnv: string[] = [];
   if (!has('MAXMIND_ACCOUNT_ID')) missingDegradedEnv.push('MAXMIND_ACCOUNT_ID');
   if (!has('MAXMIND_LICENSE_KEY')) missingDegradedEnv.push('MAXMIND_LICENSE_KEY');

   const chatId = await resolveSecurityChatId(supabase);
   const fraudChatIdConfigured = !!chatId;

   let telegramTokenWorks = false;
   try {
      await callTelegramApi('getMe', {});
      telegramTokenWorks = true;
   } catch (_err) {
      telegramTokenWorks = false;
   }

   // Alerts the database sends itself that have not arrived for over an hour (null = could not check).
   const { data: waiting, error: waitingError } = await supabase.rpc('telegram_outbox_waiting');
   if (waitingError) console.warn('telegram_outbox_waiting failed', waitingError.message);

   const input: HeartbeatInput = {
      scanLastOkAt,
      ipLogins24h,
      riskScores26h,
      riskBatchLastOkAt,
      missingCriticalEnv,
      missingDegradedEnv,
      fraudChatIdConfigured,
      telegramTokenWorks,
      databaseAlertsWaiting: typeof waiting === 'number' ? waiting : null,
      openFindingsOver7d,
      now
   };

   const { ok, title, detail } = buildHeartbeat(input);

   // dryRun: what it would say, without posting or recording it.
   if (body?.dryRun === true) {
      return new Response(JSON.stringify({ dryRun: true, heartbeat_ok: ok, title, detail }), { status: 200, headers: corsHeaders });
   }

   // Deliver through the unified dispatcher (Phase 3). It always attempts Telegram and,
   // per its channel matrix, emails whenever the heartbeat is red (severity critical) OR
   // Telegram could not deliver — so the dead-man's switch can never fail silently.
   const delivery = await deliverSecurityAlert(supabase, {
      source: 'heartbeat',
      severity: ok ? 'info' : 'critical',
      title,
      body: detail
   });

   await recordJobRun(supabase, JOB_NAME, {
      startedAt,
      ok: ok && (delivery.discord_ok || delivery.telegram_ok || delivery.email_ok),
      signalCount: input.missingCriticalEnv.length,
      detail: { heartbeat_ok: ok, delivery, facts: { ...input, now: undefined } }
   });

   return new Response(JSON.stringify({ heartbeat_ok: ok, delivery }), { status: 200, headers: corsHeaders });
});

const VAULT_JOB = 'vault-watch';

// deno-lint-ignore no-explicit-any
async function runVaultWatch(supabase: any, startedAt: string): Promise<Response> {
   // The last successful run's state: the snapshot to compare against, and any unrecorded money it saw.
   const { data: last } = await supabase
      .from('security_job_runs')
      .select('detail')
      .eq('job_name', VAULT_JOB)
      .eq('ok', true)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   const previous = ((last as { detail?: { state?: VaultWatchState } } | null)?.detail?.state ?? null) as VaultWatchState | null;

   try {
      const snapshot = await readVaultSnapshot(supabase, Deno.env.get('BASE_RPC_URL')?.trim() || ALCHEMY_BASE_URL);
      const { findings, state } = assessVault(snapshot, previous);
      const deliveries = [];
      for (const f of findings) {
         deliveries.push(await deliverSecurityAlert(supabase, { source: 'vault', severity: f.severity, title: f.title, body: f.body }));
      }
      await recordJobRun(supabase, VAULT_JOB, { startedAt, ok: true, signalCount: findings.length, detail: { state, findings: findings.map((f) => f.title) } });
      return new Response(JSON.stringify({ ok: true, findings: findings.map((f) => f.title), state }), { status: 200, headers: corsHeaders });
   } catch (err) {
      // A failed read is recorded (ok=false) so the next run still compares against the last good state.
      const message = err instanceof Error ? err.message : String(err);
      await recordJobRun(supabase, VAULT_JOB, { startedAt, ok: false, detail: { error: message } });
      return new Response(JSON.stringify({ ok: false, error: message }), { status: 500, headers: corsHeaders });
   }
}

const OLD_WALLET_JOB = 'old-wallet-watch';

async function runOldWalletWatch(
   // deno-lint-ignore no-explicit-any
   supabase: any,
   startedAt: string,
   opts: { dryRun: boolean; minUsd?: number }
): Promise<Response> {
   // What the last good run already told the team about, so the same money is flagged once.
   const { data: last } = await supabase
      .from('security_job_runs')
      .select('detail')
      .eq('job_name', OLD_WALLET_JOB)
      .eq('ok', true)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   const previous = ((last as { detail?: { state?: OldWalletWatchState } } | null)?.detail?.state ?? null) as OldWalletWatchState | null;

   try {
      const candidates = pickOldWallets(await readOpenLoanBorrowers(supabase));
      const wallets = [...new Set(candidates.map((c) => c.wallet))];
      const { balances, failed } = await readUsdcBalances(Deno.env.get('BASE_RPC_URL')?.trim() || ALCHEMY_BASE_URL, wallets);
      const { findings, state } = assessOldWallets(candidates, balances, previous, { minUsd: opts.minUsd, adminUrl: adminUserUrl });
      // A wallet we could not read keeps what we knew, so one flaky read never repeats an alert.
      for (const wallet of failed) if (previous?.[wallet]) state[wallet] = previous[wallet];

      const summary = findings.map((f) => ({ userId: f.userId, wallet: f.wallet, balance: f.balance }));
      if (opts.dryRun) {
         return new Response(
            JSON.stringify({ ok: true, dryRun: true, walletsChecked: wallets.length, failed: failed.length, findings: summary }),
            {
               status: 200,
               headers: corsHeaders
            }
         );
      }
      for (const f of findings) {
         await deliverSecurityAlert(supabase, { source: 'old-wallet', severity: f.severity, title: f.title, body: f.body });
      }
      await recordJobRun(supabase, OLD_WALLET_JOB, {
         startedAt,
         ok: true,
         signalCount: findings.length,
         detail: { state, walletsChecked: wallets.length, failed: failed.length, findings: summary }
      });
      return new Response(JSON.stringify({ ok: true, walletsChecked: wallets.length, failed: failed.length, findings: summary }), {
         status: 200,
         headers: corsHeaders
      });
   } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!opts.dryRun) await recordJobRun(supabase, OLD_WALLET_JOB, { startedAt, ok: false, detail: { error: message } });
      return new Response(JSON.stringify({ ok: false, error: message }), { status: 500, headers: corsHeaders });
   }
}
