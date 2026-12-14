import { describe, expect, it } from 'vitest';

import { MUST_CONNECT_ROUTES, mustConnect, shouldSendToConnect } from '@/lib/mustConnectGate';

const base = {
   pathname: '/dashboard',
   borrower: true,
   ready: true,
   exempt: false,
   indonesia: false,
   restricted: false,
   missing: true
} as const;

describe('must add Messenger + WhatsApp before the home pages', () => {
   it('sends a borrower missing a line from each home page to /connect', () => {
      for (const pathname of ['/dashboard', '/request-board', '/history']) expect(shouldSendToConnect({ ...base, pathname })).toBe(true);
   });

   it('leaves someone with both lines alone', () => {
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

   it('waits for every check: overdue, Indonesia, the WhatsApp switch', () => {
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
