import { describe, expect, it } from 'vitest';

import { buildHeartbeat, HeartbeatInput, readDatabaseTelegram } from '../../supabase/functions/_shared/securityHeartbeat';

const NOW = new Date('2026-07-22T09:00:00.000Z');

const healthy = (): HeartbeatInput => ({
   scanLastOkAt: new Date(NOW.getTime() - 5 * 60 * 60 * 1000).toISOString(), // 5h ago
   ipLogins24h: 42,
   riskScores26h: 40,
   riskBatchLastOkAt: new Date(NOW.getTime() - 8 * 60 * 60 * 1000).toISOString(), // 8h ago
   missingCriticalEnv: [],
   missingDegradedEnv: [],
   fraudChatIdConfigured: true,
   telegramTokenWorks: true,
   databaseTelegramKey: 'works',
   databaseAlertsWaiting: 0,
   openFindingsOver7d: 0,
   now: NOW
});

describe('buildHeartbeat — healthy', () => {
   it('reports all systems OK', () => {
      const { ok, message } = buildHeartbeat(healthy());
      expect(ok).toBe(true);
      expect(message).toContain('ℹ️ Security heartbeat — all systems OK.');
      expect(message).toContain('✅ Fraud scan:');
      expect(message).toContain('✅ IP logging:');
      expect(message).toContain('✅ Risk scoring:');
      expect(message).toContain('✅ Telegram delivery:');
      expect(message).not.toContain('🔴');
   });
});

describe("buildHeartbeat — the database's own bot key", () => {
   it('a refused key is a failure that says what to do, even while the app key works', () => {
      const { ok, detail } = buildHeartbeat({ ...healthy(), databaseTelegramKey: 'refused', databaseAlertsWaiting: 2 });
      expect(ok).toBe(false);
      expect(detail).toContain('🔴 Database alerts: Telegram refuses the bot key saved in the database');
      expect(detail).toContain('2 alert(s) are waiting');
      expect(detail).toContain('Vault → TELEGRAM_API_TOKEN');
      expect(detail).toContain('✅ Telegram delivery:');
   });

   it('no key saved is a failure', () => {
      const { ok, detail } = buildHeartbeat({ ...healthy(), databaseTelegramKey: 'missing' });
      expect(ok).toBe(false);
      expect(detail).toContain('the database has no bot key saved');
   });

   it('a working key with alerts stuck for over an hour is a failure', () => {
      const { ok, detail } = buildHeartbeat({ ...healthy(), databaseAlertsWaiting: 1 });
      expect(ok).toBe(false);
      expect(detail).toContain('private.telegram_outbox');
   });

   it('no clear answer is a note, not an alarm', () => {
      const { ok, detail } = buildHeartbeat({ ...healthy(), databaseTelegramKey: 'unknown' });
      expect(ok).toBe(true);
      expect(detail).toContain("🟡 Database alerts: could not check the database's bot key");
   });

   it('reads the check, and treats anything odd as unknown', () => {
      expect(readDatabaseTelegram({ key: 'refused', waiting: 3 })).toEqual({ key: 'refused', waiting: 3 });
      expect(readDatabaseTelegram({ key: 'works', waiting: 0 })).toEqual({ key: 'works', waiting: 0 });
      expect(readDatabaseTelegram(null)).toEqual({ key: 'unknown', waiting: 0 });
      expect(readDatabaseTelegram({ key: 'else', waiting: 'x' })).toEqual({ key: 'unknown', waiting: 0 });
   });
});

describe('buildHeartbeat — failures', () => {
   it('flags a stale fraud scan (the 11-day-outage scenario)', () => {
      const { ok, message } = buildHeartbeat({
         ...healthy(),
         scanLastOkAt: new Date(NOW.getTime() - 40 * 60 * 60 * 1000).toISOString() // 40h ago
      });
      expect(ok).toBe(false);
      expect(message).toContain('🔴 SECURITY HEARTBEAT FAILURE');
      expect(message).toContain('🔴 Fraud scan:');
      expect(message).toContain('security_job_runs');
   });

   it('flags a scan that never ran', () => {
      const { ok, message } = buildHeartbeat({ ...healthy(), scanLastOkAt: null });
      expect(ok).toBe(false);
      expect(message).toContain('no successful fraud-signal-scan run');
   });

   it('flags a dead IP pipeline and warns detection is blind', () => {
      const { ok, message } = buildHeartbeat({ ...healthy(), ipLogins24h: 0 });
      expect(ok).toBe(false);
      expect(message).toContain('🔴 IP logging:');
      expect(message).toContain('blind');
   });

   it('flags a stalled CRS engine', () => {
      const { ok, message } = buildHeartbeat({ ...healthy(), riskScores26h: 0, riskBatchLastOkAt: null });
      expect(ok).toBe(false);
      expect(message).toContain('🔴 Risk scoring:');
   });

   it('stays green when the batch ran OK but had no new active accounts to score', () => {
      const { ok, message } = buildHeartbeat({ ...healthy(), riskScores26h: 0 });
      expect(ok).toBe(true);
      expect(message).toContain('✅ Risk scoring:');
   });

   it('flags a stale risk batch when nothing was scored either', () => {
      const stale = new Date(NOW.getTime() - 30 * 60 * 60 * 1000).toISOString();
      const { ok, message } = buildHeartbeat({ ...healthy(), riskScores26h: 0, riskBatchLastOkAt: stale });
      expect(ok).toBe(false);
      expect(message).toContain('🔴 Risk scoring:');
   });

   it('flags missing critical secrets by name', () => {
      const { ok, message } = buildHeartbeat({ ...healthy(), missingCriticalEnv: ['IP_HASH_SALT'] });
      expect(ok).toBe(false);
      expect(message).toContain('🔴 Critical config:');
      expect(message).toContain('IP_HASH_SALT');
   });

   it('flags an unconfigured or broken Telegram channel', () => {
      const noChat = buildHeartbeat({ ...healthy(), fraudChatIdConfigured: false });
      expect(noChat.ok).toBe(false);
      expect(noChat.message).toContain('no fraud_alert_chat_id configured');

      const badToken = buildHeartbeat({ ...healthy(), telegramTokenWorks: false });
      expect(badToken.ok).toBe(false);
      expect(badToken.message).toContain('getMe failed');
   });

   it('lists still-OK checks alongside failures', () => {
      const { message } = buildHeartbeat({ ...healthy(), ipLogins24h: 0 });
      expect(message).toContain('Still OK:');
      expect(message).toContain('✅ Fraud scan:');
   });
});

describe('buildHeartbeat — non-fatal notes', () => {
   it('treats degraded geo config as a note, not a failure', () => {
      const { ok, message } = buildHeartbeat({ ...healthy(), missingDegradedEnv: ['MAXMIND_LICENSE_KEY'] });
      expect(ok).toBe(true);
      expect(message).toContain('Notes:');
      expect(message).toContain('🟡 Geo enrichment:');
   });

   it('treats a review backlog as a note, not a failure', () => {
      const { ok, message } = buildHeartbeat({ ...healthy(), openFindingsOver7d: 5 });
      expect(ok).toBe(true);
      expect(message).toContain('🟡 Review backlog:');
      expect(message).toContain('5 open fraud finding(s)');
   });
});

describe('buildHeartbeat — 26h boundary', () => {
   it('accepts a scan just under 26h old and rejects just over', () => {
      const under = buildHeartbeat({ ...healthy(), scanLastOkAt: new Date(NOW.getTime() - (26 * 3600 - 60) * 1000).toISOString() });
      expect(under.ok).toBe(true);
      const over = buildHeartbeat({ ...healthy(), scanLastOkAt: new Date(NOW.getTime() - (26 * 3600 + 60) * 1000).toISOString() });
      expect(over.ok).toBe(false);
   });
});

describe('buildHeartbeat — dispatcher split fields (Phase 3)', () => {
   it('exposes a headerless detail and an emoji-free title on a green beat', () => {
      const { title, detail, message } = buildHeartbeat(healthy());
      expect(title).toBe('all systems OK');
      // detail is the body only — no top-level header, no top-level emoji.
      expect(detail).not.toContain('Security heartbeat — all systems OK.');
      expect(detail).toContain('✅ Fraud scan:');
      // Invariant: the full message is exactly header + blank line + detail, so the
      // legacy/standalone message and the dispatcher-wrapped body never diverge.
      expect(message).toBe(`ℹ️ Security heartbeat — all systems OK.\n\n${detail}`);
   });

   it('titles a red beat with the failure count and keeps detail headerless', () => {
      const { title, detail, message } = buildHeartbeat({ ...healthy(), ipLogins24h: 0, riskScores26h: 0, riskBatchLastOkAt: null });
      expect(title).toBe('2 check(s) down');
      expect(detail).not.toContain('SECURITY HEARTBEAT FAILURE');
      expect(message).toBe(`🔴 SECURITY HEARTBEAT FAILURE — 2 check(s) down.\n\n${detail}`);
   });
});
