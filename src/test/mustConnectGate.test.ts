import { describe, expect, it } from 'vitest';

import { MUST_CONNECT_ROUTES, connectAsksWhatsApp, gateLineMissing, mustConnect, shouldSendToConnect } from '@/lib/mustConnectGate';

const base = {
   pathname: '/dashboard',
   borrower: true,
   ready: true,
   exempt: false,
   indonesia: false,
   restricted: false,
   missing: true
} as const;

describe('must add Messenger before the home pages', () => {
   it('only Messenger counts: a missing WhatsApp alone sends nobody to /connect', () => {
      expect(gateLineMissing({ messenger: false, whatsapp: true })).toBe(false);
      expect(gateLineMissing({ messenger: true, whatsapp: false })).toBe(true);
      expect(gateLineMissing({ messenger: true, whatsapp: true })).toBe(true);
      expect(gateLineMissing({ messenger: false, whatsapp: false })).toBe(false);
   });

   it('/connect asks for WhatsApp only when applying, or when Messenger was already connected', () => {
      expect(connectAsksWhatsApp({ applying: false, messengerMissing: true })).toBe(false);
      expect(connectAsksWhatsApp({ applying: true, messengerMissing: true })).toBe(true);
      expect(connectAsksWhatsApp({ applying: false, messengerMissing: false })).toBe(true);
   });

   it('sends a borrower missing Messenger from each home page to /connect', () => {
      for (const pathname of ['/dashboard', '/request-board', '/history']) expect(shouldSendToConnect({ ...base, pathname })).toBe(true);
   });

   it('leaves someone with Messenger alone', () => {
      expect(shouldSendToConnect({ ...base, missing: false })).toBe(false);
   });

   it('never stands in front of paying, cash-out, help, the account page or the linking pages', () => {
      for (const pathname of [
         '/repay',
         '/onboarding/wallet',
         '/verify-world-id',
         '/account-restricted',
         '/withdraw',
         '/support',
         '/help',
         '/account',
         '/account/settings',
         '/connect',
         '/fb/MDNG-ABC123'
      ]) {
         expect(MUST_CONNECT_ROUTES).not.toContain(pathname);
         expect(shouldSendToConnect({ ...base, pathname })).toBe(false);
      }
   });

   it('does not gate overdue, blocked or banned borrowers (they are locked to paying)', () => {
      expect(shouldSendToConnect({ ...base, restricted: true })).toBe(false);
   });

   it('waits for every check: overdue, Indonesia, the account', () => {
      expect(shouldSendToConnect({ ...base, restricted: null })).toBe(false);
      expect(shouldSendToConnect({ ...base, indonesia: null })).toBe(false);
      expect(shouldSendToConnect({ ...base, missing: null })).toBe(false);
   });

   it('skips the team skip list, Indonesia, lenders / affiliates and people not approved yet', () => {
      expect(shouldSendToConnect({ ...base, exempt: true })).toBe(false);
      expect(shouldSendToConnect({ ...base, indonesia: true })).toBe(false);
      expect(shouldSendToConnect({ ...base, borrower: false })).toBe(false);
      expect(shouldSendToConnect({ ...base, ready: false })).toBe(false);
   });

   it('mustConnect is the same answer without the page', () => {
      expect(mustConnect(base)).toBe(true);
      expect(mustConnect({ ...base, restricted: null })).toBe(false);
   });
});
