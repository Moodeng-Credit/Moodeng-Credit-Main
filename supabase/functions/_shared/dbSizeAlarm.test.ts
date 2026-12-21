import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   buildDbSizeMessage,
   dbSizeLevel,
   type DbSizeLevel,
   type DbSizeReport,
   DEFAULT_DB_SIZE_ALARM,
   parseDbSizeAlarmConfig,
   runDbSizeAlarm
} from './dbSizeAlarm.ts';

const MB = 1048576;
const report = (mb: number): DbSizeReport => ({
   db_bytes: Math.round(mb * MB),
   top: [
      { table: 'cron.job_run_details', bytes: 120 * MB },
      { table: 'public.users', bytes: 41.6 * MB },
      { table: 'public.base_lesson_attempts', bytes: 9.4 * MB },
      { table: 'public.loans', bytes: 3 * MB }
   ],
   swept: { guided_tour_events: 2 }
});

Deno.test('config: defaults when missing, broken or partial; text or JSON', () => {
   assertEquals(parseDbSizeAlarmConfig(null), DEFAULT_DB_SIZE_ALARM);
   assertEquals(parseDbSizeAlarmConfig('not json'), DEFAULT_DB_SIZE_ALARM);
   assertEquals(parseDbSizeAlarmConfig('[1,2]'), DEFAULT_DB_SIZE_ALARM);
   assertEquals(parseDbSizeAlarmConfig('{"enabled":true,"warn_mb":350,"urgent_mb":425}'), { enabled: true, warnMb: 350, urgentMb: 425 });
   assertEquals(parseDbSizeAlarmConfig({ warn_mb: '300' }), { enabled: true, warnMb: 300, urgentMb: 425 });
   assertEquals(parseDbSizeAlarmConfig({ enabled: false }), { enabled: false, warnMb: 350, urgentMb: 425 });
   assertEquals(parseDbSizeAlarmConfig({ warn_mb: -5, urgent_mb: 'x' }), DEFAULT_DB_SIZE_ALARM);
   // urgent below warn is lifted to warn (never an urgent without a warning level)
   assertEquals(parseDbSizeAlarmConfig({ warn_mb: 400, urgent_mb: 300 }), { enabled: true, warnMb: 400, urgentMb: 400 });
});

Deno.test('thresholds: under 350 nothing, 350 warn, 425 urgent, off never', () => {
   const cfg = DEFAULT_DB_SIZE_ALARM;
   assertEquals(dbSizeLevel(244, cfg), null);
   assertEquals(dbSizeLevel(349.9, cfg), null);
   assertEquals(dbSizeLevel(350, cfg), 'warn');
   assertEquals(dbSizeLevel(424.9, cfg), 'warn');
   assertEquals(dbSizeLevel(425, cfg), 'urgent');
   assertEquals(dbSizeLevel(499, cfg), 'urgent');
   assertEquals(dbSizeLevel(499, { ...cfg, enabled: false }), null);
   assertEquals(dbSizeLevel(Number.NaN, cfg), null);
});

Deno.test('message: plain words, size of the 500 MB plan, the top 3 tables only', () => {
   const warn = buildDbSizeMessage('warn', report(360), DEFAULT_DB_SIZE_ALARM);
   assertEquals(
      warn,
      [
         '⚠️ Database is getting big: 360 MB of the 500 MB free plan (140 MB left).',
         'Biggest tables:',
         '1. cron.job_run_details: 120 MB',
         '2. public.users: 42 MB',
         '3. public.base_lesson_attempts: 9.4 MB',
         'Look at the biggest tables this week. The next alarm is at 425 MB.'
      ].join('\n')
   );
   assert(!warn.includes('public.loans'));
   const urgent = buildDbSizeMessage('urgent', report(431.2), DEFAULT_DB_SIZE_ALARM);
   assertStringIncludes(urgent, '🚨 Database almost full: 431 MB of the 500 MB free plan (69 MB left).');
   assertStringIncludes(urgent, '1. cron.job_run_details: 120 MB');
   assertStringIncludes(urgent, 'today');
   const empty = buildDbSizeMessage('warn', { db_bytes: 360 * MB, top: [] }, DEFAULT_DB_SIZE_ALARM);
   assert(!empty.includes('Biggest tables'));
});

// A fake day: the claim store remembers (level, day) like public.db_size_alarm_claim.
const fakeDeps = (sizes: number[], cfg: unknown = null) => {
   const claimed = new Set<string>();
   const sent: string[] = [];
   let day = '2026-11-30';
   let i = 0;
   return {
      sent,
      nextDay: () => (day = '2026-12-01'),
      deps: {
         report: () => Promise.resolve(report(sizes[Math.min(i++, sizes.length - 1)])),
         config: () => Promise.resolve(cfg),
         claim: (level: DbSizeLevel) => {
            const k = `${level}:${day}`;
            if (claimed.has(k)) return Promise.resolve(false);
            claimed.add(k);
            return Promise.resolve(true);
         },
         send: (text: string) => {
            sent.push(text);
            return Promise.resolve();
         }
      }
   };
};

Deno.test('once a day per level: a second run the same day stays quiet; urgent still posts once; next day again', async () => {
   const f = fakeDeps([360, 361, 430, 431, 432]);
   const r1 = await runDbSizeAlarm(f.deps);
   assertEquals([r1.ok, r1.level, r1.posted, r1.mb], [true, 'warn', true, 360]);
   assertEquals(r1.swept, { guided_tour_events: 2 });
   const r2 = await runDbSizeAlarm(f.deps);
   assertEquals([r2.level, r2.posted], ['warn', false]);
   const r3 = await runDbSizeAlarm(f.deps);
   assertEquals([r3.level, r3.posted], ['urgent', true]);
   const r4 = await runDbSizeAlarm(f.deps);
   assertEquals([r4.level, r4.posted], ['urgent', false]);
   assertEquals(f.sent.length, 2);
   assert(f.sent[0].startsWith('⚠️'));
   assert(f.sent[1].startsWith('🚨'));
   f.nextDay();
   const r5 = await runDbSizeAlarm(f.deps);
   assertEquals([r5.level, r5.posted], ['urgent', true]);
   assertEquals(f.sent.length, 3);
});

Deno.test('under the line or switched off: nothing posted, nothing claimed', async () => {
   const low = fakeDeps([244]);
   const r = await runDbSizeAlarm(low.deps);
   assertEquals([r.ok, r.level, r.posted, r.mb], [true, null, false, 244]);
   const off = fakeDeps([480], '{"enabled":false}');
   const r2 = await runDbSizeAlarm(off.deps);
   assertEquals([r2.level, r2.posted], [null, false]);
   assertEquals(low.sent.length + off.sent.length, 0);
});

Deno.test('custom thresholds from the setting', async () => {
   const f = fakeDeps([300], { enabled: true, warn_mb: 250, urgent_mb: 290 });
   const r = await runDbSizeAlarm(f.deps);
   assertEquals([r.level, r.posted], ['urgent', true]);
   assertStringIncludes(f.sent[0], '300 MB');
});

Deno.test('never throws: report or send failures come back as ok=false', async () => {
   const f = fakeDeps([400]);
   const bad = await runDbSizeAlarm({ ...f.deps, report: () => Promise.reject(new Error('db_size_report: permission denied')) });
   assertEquals([bad.ok, bad.error], [false, 'db_size_report: permission denied']);
   const none = await runDbSizeAlarm({ ...f.deps, report: () => Promise.resolve(null) });
   assertEquals([none.ok, none.error], [false, 'no_report']);
   const sendFails = await runDbSizeAlarm({ ...f.deps, send: () => Promise.reject(new Error('no team chat id')) });
   assertEquals([sendFails.ok, sendFails.error], [false, 'no team chat id']);
});
