// Outside-the-database alarm (loan-access action=db_ping). The database stalled twice on 2026-11-30
// (RAM/swap starvation: queries took 10–80 s, pg_cron could not start jobs), so alarms that run INSIDE
// the database never fired. A launchd job on George's Mac calls this every 3 minutes with the public
// key; the function times one tiny read and, if it fails or takes over 5 s, posts to the team Telegram
// straight from the edge function — no database needed for the alert itself.
//
// State. Edge workers are short-lived, so the function's own memory is only a second layer. The real
// state is a signed token the function hands back during a bad stretch ("<badSince>.<lastAlertAt>.
// <goodStreak>.<hmac>"); the Mac keeps it in a file and sends it on the next call. The HMAC (keyed with
// the service role key, never revealed) means a caller cannot fake "an alert already went out" or "it
// was down", so nobody can skip the 30-minute limit or trigger a "recovered" post. Without a token (cold
// start, state unknown) the function only ever posts when it measures the database bad itself.
//
// A stretch only ends after RECOVER_AFTER good checks in a row: a starved database flaps (one read slow,
// the next fast), and ending on the first good read would post ⚠️ ✅ ⚠️ ✅ every 3 minutes.
//
// Posts, all fixed text with only measured numbers filled in (no caller text ever reaches Telegram):
//   ⚠️ not answering   — measured bad; at most once per 30 min for the whole stretch
//   ✅ answering again  — 2 good checks in a row, and the token proves an alert went out this stretch;
//                        once per alert (claimed in telegram_bot_settings.db_alarm_recovered_for)
//   ⚠️ did not answer  — prev_timeout: the Mac's previous call got no answer at all, but now the
//                        database is fine; at most once per 30 min (claimed in db_alarm_noanswer_at),
//                        since anyone can send that flag

import { withoutBotKey } from './withoutBotKey.ts';

export const SLOW_MS = 5000;
export const ALERT_EVERY_MS = 30 * 60_000;
export const RECOVER_AFTER = 2;
const MAX_TOKEN_AGE_MS = 7 * 86_400_000;

export type PingResult = { ms: number; error: 'timeout' | 'error' | null };
/** A bad stretch: when it started, the last alert posted in it (0 = none yet), good checks since the last bad one. */
export type DbPingState = { badSince: number; lastAlertAt: number; goodStreak: number };
export type DbPingMemory = { stretch: DbPingState | null };

export type DbPingDeps = {
   now: () => number;
   /** One trivial database read, timed. Never throws. */
   ping: () => Promise<PingResult>;
   /** Posts to the team Telegram. Never throws; false if it did not go out. */
   send: (text: string) => Promise<boolean>;
   /** True once per alert time (alertAt = the alert this "recovered" answers). Throws if the DB call fails. */
   claimRecovered: (alertAt: number) => Promise<boolean>;
   /** True at most once per 30 min. Throws if the DB call fails. */
   claimNoAnswer: (now: number) => Promise<boolean>;
   sign: (payload: string) => Promise<string>;
};

export type DbPingInput = { state?: unknown; prev_timeout?: unknown };
export type DbPingResponse = {
   ok: boolean;
   ms: number;
   alerted?: boolean;
   recovered?: boolean;
   /** Hand back on the next call during a bad stretch; null = nothing to keep. */
   state: string | null;
};

export const newDbPingMemory = (): DbPingMemory => ({ stretch: null });

const secs = (ms: number) => (ms < 10_000 ? (Math.round(ms / 100) / 10).toFixed(1) : String(Math.round(ms / 1000)));

export const alertText = (ping: PingResult, prevTimeout: boolean): string => {
   const how =
      ping.error === 'timeout'
         ? `timed out after ${secs(ping.ms)} s`
         : ping.error === 'error'
           ? `failed after ${secs(ping.ms)} s`
           : `took ${secs(ping.ms)} s`;
   return [
      `⚠️ Database is not answering (${how}) — the app may be failing. Check Supabase.`,
      prevTimeout ? 'The check before this one got no answer at all.' : null,
      'I will post again in 30 min if it is still bad, and once when it is back.'
   ]
      .filter(Boolean)
      .join('\n');
};

export const recoveredText = (ms: number, badSince: number, now: number): string => {
   const mins = Math.max(1, Math.round((now - badSince) / 60_000));
   return `✅ Database answering again (${Math.round(ms)} ms). It was slow or down for about ${mins} min.`;
};

export const noAnswerText = (ms: number): string =>
   `⚠️ The app's server did not answer a health check for 20 s. It answers again now (database ${Math.round(ms)} ms). If this keeps happening, check Supabase.`;

const payloadOf = (s: DbPingState) => `db_ping:${s.badSince}.${s.lastAlertAt}.${s.goodStreak}`;

export const encodeState = async (s: DbPingState, sign: DbPingDeps['sign']): Promise<string> =>
   `${s.badSince}.${s.lastAlertAt}.${s.goodStreak}.${await sign(payloadOf(s))}`;

/** The caller's token, only if it is ours (signature), well-formed and recent. Anything else = unknown. */
export const decodeState = async (raw: unknown, now: number, sign: DbPingDeps['sign']): Promise<DbPingState | null> => {
   if (typeof raw !== 'string' || raw.length > 200) return null;
   const m = /^(\d{10,15})\.(\d{1,15})\.(\d{1,2})\.([0-9a-f]{64})$/.exec(raw);
   if (!m) return null;
   const s: DbPingState = { badSince: Number(m[1]), lastAlertAt: Number(m[2]), goodStreak: Number(m[3]) };
   if (s.badSince > now + 60_000 || now - s.badSince > MAX_TOKEN_AGE_MS) return null;
   if (s.lastAlertAt > now + 60_000 || (s.lastAlertAt !== 0 && s.lastAlertAt < s.badSince)) return null;
   const expected = await sign(payloadOf(s));
   return expected === m[4] ? s : null;
};

export const runDbPing = async (input: DbPingInput, deps: DbPingDeps, mem: DbPingMemory): Promise<DbPingResponse> => {
   const ping = await deps.ping();
   const now = deps.now();
   const token = await decodeState(input.state, now, deps.sign);
   const prevTimeout = input.prev_timeout === true;
   const bad = ping.error !== null || ping.ms > SLOW_MS;

   // The current bad stretch, if any. The token is trusted (our signature); memory is this worker's own.
   const known = token ?? mem.stretch;

   if (bad) {
      const badSince = known?.badSince ?? now;
      const last = Math.max(token?.lastAlertAt ?? 0, mem.stretch?.lastAlertAt ?? 0);
      let lastAlertAt = last;
      let alerted = false;
      if (now - last >= ALERT_EVERY_MS) {
         alerted = await deps.send(alertText(ping, prevTimeout));
         if (alerted) lastAlertAt = now;
      }
      mem.stretch = { badSince, lastAlertAt, goodStreak: 0 };
      return { ok: false, ms: ping.ms, alerted, state: await encodeState(mem.stretch, deps.sign) };
   }

   if (known && known.goodStreak + 1 < RECOVER_AFTER) {
      // Good, but one good read after a bad one is not "back" yet — keep the stretch (and its alert time).
      mem.stretch = { ...known, goodStreak: known.goodStreak + 1 };
      return { ok: true, ms: ping.ms, state: await encodeState(mem.stretch, deps.sign) };
   }

   // Good, and either no stretch at all or enough good checks in a row to call it over.
   const stretch = known;
   mem.stretch = null;

   if (stretch && stretch.lastAlertAt > 0) {
      let claimed: boolean;
      try {
         claimed = await deps.claimRecovered(stretch.lastAlertAt);
      } catch {
         // The DB just answered the ping, so this is rare; the stretch is proven by our own signature,
         // so a rare duplicate beats a missing "back" message.
         claimed = true;
      }
      const recovered = claimed ? await deps.send(recoveredText(ping.ms, stretch.badSince, now)) : false;
      return { ok: true, ms: ping.ms, recovered, state: null };
   }

   if (prevTimeout) {
      // Anyone can send this flag, so the 30-minute claim must succeed; a failed claim posts nothing.
      let claimed = false;
      try {
         claimed = await deps.claimNoAnswer(now);
      } catch {
         claimed = false;
      }
      const alerted = claimed ? await deps.send(noAnswerText(ping.ms)) : false;
      return { ok: true, ms: ping.ms, alerted, state: null };
   }

   return { ok: true, ms: ping.ms, state: null };
};

// ---- Live wiring (loan-access) ----------------------------------------------------------------

// deno-lint-ignore no-explicit-any
type Svc = any;

const withTimeout = async <T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
   const ctl = new AbortController();
   let timer: number | undefined;
   const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
         ctl.abort();
         reject(new Error('timeout'));
      }, ms);
   });
   try {
      return await Promise.race([work(ctl.signal), timeout]);
   } finally {
      clearTimeout(timer);
   }
};

const SETTINGS = 'telegram_bot_settings';

/** Update the row if its value is older than `olderThan`, else insert it; false when someone else has it. */
const claimSetting = async (svc: Svc, key: string, value: string, olderThan: string): Promise<boolean> =>
   await withTimeout(3000, async (signal) => {
      const { data, error } = await svc
         .from(SETTINGS)
         .update({ value, updated_at: new Date().toISOString() })
         .eq('key', key)
         .lt('value', olderThan)
         .select('key')
         .abortSignal(signal);
      if (error) throw new Error(error.message);
      if (Array.isArray(data) && data.length > 0) return true;
      const { error: insertError } = await svc
         .from(SETTINGS)
         .insert({ key, value, description: 'db_ping alarm (loan-access): last claim, ISO time' })
         .abortSignal(signal);
      if (!insertError) return true;
      if (insertError.code === '23505') return false;
      throw new Error(insertError.message);
   });

/**
 * Posts straight to the Bot API with its own timeout. Deliberately NOT sendTelegramMessage /
 * callTelegramApi: those run teamPost first, which reads the database (teamChatIds) with no timeout,
 * and this post must work while the database is down. No borrower is named, so the Facebook line
 * those add is not needed. Same URL choice as callTelegramApi (TELEGRAM_API_URL for sendMessage).
 * Chat: TEAM_TELEGRAM_CHAT_ID (env, = the team group; not team_group_chat_id, which lives in the DB).
 */
export const sendTeamTelegramNoDb = async (text: string, fetcher: typeof fetch = fetch): Promise<boolean> => {
   const chatId = Deno.env.get('TEAM_TELEGRAM_CHAT_ID');
   const apiUrl = Deno.env.get('TELEGRAM_API_URL');
   const token = Deno.env.get('TELEGRAM_API_TOKEN') ?? Deno.env.get('TELEGRAM_BOT_TOKEN');
   const url = apiUrl || (token ? `https://api.telegram.org/bot${token}/sendMessage` : null);
   if (!chatId || !url) {
      console.error('db_ping: no TEAM_TELEGRAM_CHAT_ID or Telegram token — alert not sent');
      return false;
   }
   try {
      return await withTimeout(6000, async (signal) => {
         const res = await fetcher(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
            signal
         });
         const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
         if (!res.ok || !body?.ok) console.error('db_ping: telegram send failed', res.status, body?.description ?? '');
         return res.ok && body?.ok === true;
      });
   } catch (err) {
      console.error('db_ping: telegram send failed', withoutBotKey(err));
      return false;
   }
};

const hmacSigner = (secret: string) => {
   let key: Promise<CryptoKey> | null = null;
   return async (payload: string): Promise<string> => {
      key ??= crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await key, new TextEncoder().encode(payload)));
      return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
   };
};

export const liveDbPingDeps = (svc: Svc, signingSecret: string): DbPingDeps => ({
   now: () => Date.now(),
   ping: async () => {
      // Times the database read only — not the cold start, not Telegram.
      const started = performance.now();
      try {
         const { error } = await withTimeout(
            SLOW_MS,
            async (signal) => await svc.from(SETTINGS).select('key').limit(1).abortSignal(signal)
         );
         const ms = Math.round(performance.now() - started);
         if (error) {
            console.error('db_ping: database read failed', error.message ?? error);
            return { ms, error: 'error' };
         }
         return { ms, error: null };
      } catch (err) {
         const ms = Math.round(performance.now() - started);
         const timedOut = (err instanceof Error && err.message === 'timeout') || ms >= SLOW_MS;
         return { ms, error: timedOut ? 'timeout' : 'error' };
      }
   },
   send: (text) => sendTeamTelegramNoDb(text),
   claimRecovered: (alertAt) => {
      const iso = new Date(alertAt).toISOString();
      return claimSetting(svc, 'db_alarm_recovered_for', iso, iso);
   },
   claimNoAnswer: (now) =>
      claimSetting(svc, 'db_alarm_noanswer_at', new Date(now).toISOString(), new Date(now - ALERT_EVERY_MS).toISOString()),
   sign: hmacSigner(`db_ping:${signingSecret}`)
});
