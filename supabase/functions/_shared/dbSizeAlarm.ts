// Daily database size alarm (migration 20261130170000_flood_guard.sql). The free plan stops at 500 MB.
// campaign-automations (pg_cron, daily 02:00 UTC = 09:00 Bangkok) calls runDbSizeAlarm once a run:
//   1. public.db_size_report(true): runs the flood-guard retention sweep, then reads the database size and
//      the 10 largest tables (service role only);
//   2. telegram_bot_settings.db_size_alarm {"enabled":true,"warn_mb":350,"urgent_mb":425} decides the level;
//   3. public.db_size_alarm_claim(level) is true once per Bangkok day per level, so a re-run never repeats;
//   4. one plain-words post to the team Telegram (team_group_chat_id, else TEAM_TELEGRAM_CHAT_ID) with the
//      top 3 tables.
// Only the highest level that applies is posted (an urgent day does not also post a warning).

export const PLAN_LIMIT_MB = 500;

export type DbSizeTable = { table: string; bytes: number; mb?: number };
export type DbSizeReport = { db_bytes: number; db_mb?: number; top: DbSizeTable[]; swept?: Record<string, unknown> };
export type DbSizeAlarmConfig = { enabled: boolean; warnMb: number; urgentMb: number };
export type DbSizeLevel = 'warn' | 'urgent';

export const DEFAULT_DB_SIZE_ALARM: DbSizeAlarmConfig = { enabled: true, warnMb: 350, urgentMb: 425 };

const num = (v: unknown): number | null => {
   const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
   return Number.isFinite(n) && n > 0 ? n : null;
};

/** The setting's value (text or JSON). Anything missing or odd falls back to the defaults, enabled. */
export const parseDbSizeAlarmConfig = (raw: unknown): DbSizeAlarmConfig => {
   let v: unknown = raw;
   if (typeof v === 'string') {
      try {
         v = JSON.parse(v);
      } catch {
         v = null;
      }
   }
   if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...DEFAULT_DB_SIZE_ALARM };
   const o = v as Record<string, unknown>;
   const warnMb = num(o.warn_mb) ?? DEFAULT_DB_SIZE_ALARM.warnMb;
   const urgentMb = num(o.urgent_mb) ?? DEFAULT_DB_SIZE_ALARM.urgentMb;
   return { enabled: o.enabled !== false && o.enabled !== 'false', warnMb, urgentMb: Math.max(urgentMb, warnMb) };
};

export const bytesToMb = (bytes: number) => bytes / 1048576;

/** urgent at or over urgent_mb, warn at or over warn_mb, else nothing. Off = nothing. */
export const dbSizeLevel = (mb: number, cfg: DbSizeAlarmConfig): DbSizeLevel | null => {
   if (!cfg.enabled || !Number.isFinite(mb)) return null;
   if (mb >= cfg.urgentMb) return 'urgent';
   if (mb >= cfg.warnMb) return 'warn';
   return null;
};

const mbText = (bytes: number) => {
   const mb = bytesToMb(bytes);
   return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
};

export const buildDbSizeMessage = (level: DbSizeLevel, report: DbSizeReport, cfg: DbSizeAlarmConfig): string => {
   const used = mbText(report.db_bytes);
   const left = Math.max(0, Math.round(PLAN_LIMIT_MB - bytesToMb(report.db_bytes)));
   const head =
      level === 'urgent'
         ? `🚨 Database almost full: ${used} of the ${PLAN_LIMIT_MB} MB free plan (${left} MB left). At ${PLAN_LIMIT_MB} MB the app stops saving.`
         : `⚠️ Database is getting big: ${used} of the ${PLAN_LIMIT_MB} MB free plan (${left} MB left).`;
   const top = report.top.slice(0, 3).map((t, i) => `${i + 1}. ${t.table}: ${mbText(t.bytes)}`);
   const next =
      level === 'urgent'
         ? 'Please clear old data from the biggest tables today, or move to a bigger plan.'
         : `Look at the biggest tables this week. The next alarm is at ${cfg.urgentMb} MB.`;
   return [head, top.length ? 'Biggest tables:' : null, ...top, next].filter(Boolean).join('\n');
};

export type DbSizeAlarmDeps = {
   report: () => Promise<DbSizeReport | null>;
   config: () => Promise<unknown>;
   claim: (level: DbSizeLevel) => Promise<boolean>;
   send: (text: string) => Promise<void>;
};

export type DbSizeAlarmResult = {
   ok: boolean;
   mb?: number;
   level?: DbSizeLevel | null;
   posted?: boolean;
   swept?: Record<string, unknown>;
   error?: string;
};

/** Never throws: a failure comes back as { ok: false, error }. */
export const runDbSizeAlarm = async (deps: DbSizeAlarmDeps): Promise<DbSizeAlarmResult> => {
   try {
      const report = await deps.report();
      if (!report || !Number.isFinite(report.db_bytes)) return { ok: false, error: 'no_report' };
      const cfg = parseDbSizeAlarmConfig(await deps.config());
      const mb = Math.round(bytesToMb(report.db_bytes) * 10) / 10;
      const level = dbSizeLevel(bytesToMb(report.db_bytes), cfg);
      if (!level) return { ok: true, mb, level: null, posted: false, swept: report.swept };
      if (!(await deps.claim(level))) return { ok: true, mb, level, posted: false, swept: report.swept };
      await deps.send(buildDbSizeMessage(level, report, cfg));
      return { ok: true, mb, level, posted: true, swept: report.swept };
   } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
   }
};

/** The real dependencies: the service-role client and a sender for the team chat. */
// deno-lint-ignore no-explicit-any
export const supabaseDbSizeDeps = (svc: any, send: (chatId: string, text: string) => Promise<unknown>): DbSizeAlarmDeps => ({
   report: async () => {
      const { data, error } = await svc.rpc('db_size_report', { p_sweep: true });
      if (error) throw new Error(`db_size_report: ${error.message}`);
      return (data ?? null) as DbSizeReport | null;
   },
   config: async () => {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'db_size_alarm').maybeSingle();
      return (data as { value?: unknown } | null)?.value ?? null;
   },
   claim: async (level) => {
      const { data, error } = await svc.rpc('db_size_alarm_claim', { p_level: level });
      if (error) throw new Error(`db_size_alarm_claim: ${error.message}`);
      return data === true;
   },
   send: async (text) => {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'team_group_chat_id').maybeSingle();
      const chat =
         String((data as { value?: unknown } | null)?.value ?? '')
            .replace(/"/g, '')
            .trim() || Deno.env.get('TEAM_TELEGRAM_CHAT_ID')?.trim();
      if (!chat) throw new Error('no team chat id');
      await send(chat, text);
   }
});
