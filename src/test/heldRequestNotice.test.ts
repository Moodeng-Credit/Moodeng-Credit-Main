import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { showsHoldNotice, SILENT_TEAM_HOLD } from '@/lib/borrowerCreditUsage';
import HeldRequestNotice from '@/views/dashboard/components/HeldRequestNotice';

const html = (reason: string | null | undefined) =>
   renderToStaticMarkup(createElement(HeldRequestNotice, { reason, onBookCall: () => undefined }));

describe('a borrower’s own request while moo-lenders can’t see it', () => {
   it('paid_scammer, an unknown reason and none saved: our team is checking it, no call, no button, no reason', () => {
      const plain = html('team_check');
      expect(plain).toContain('Our team is checking this request');
      expect(plain).toContain('Nothing to do now. We will message you.');
      for (const reason of ['paid_scammer', 'rebooked', 'something_new', null, undefined]) {
         expect(html(reason)).toBe(plain);
      }
      expect(plain).not.toMatch(/call|<button|risk|scam|bet|stop|why/i);
   });
   it('a hold the team keeps to itself is not said at all: their request looks like any other', () => {
      const held = (onHoldReason: string | null) => showsHoldNotice({ onHoldSince: '2026-12-20T03:00:00Z', onHoldReason });
      expect(held(SILENT_TEAM_HOLD)).toBe(false);
      expect(held('risk_stop')).toBe(false);
      for (const reason of ['team_check', 'paid_scammer', 'something_new', null]) expect(held(reason)).toBe(true);
      expect(showsHoldNotice({ onHoldSince: null, onHoldReason: null })).toBe(false);
   });
   it('only a missed call and a call still to come talk about a call', () => {
      expect(html('no_show')).toContain('We missed you on your video call');
      expect(html('no_show')).toContain('Book a new call</button>');
      expect(html('awaiting_call')).toContain('Waiting for your video call');
      expect(html('awaiting_call')).not.toContain('We missed you');
      for (const reason of ['over_cap', 'team_check', 'not_sent', 'awaiting_proof']) expect(html(reason)).not.toMatch(/video call|<button/);
   });
});
