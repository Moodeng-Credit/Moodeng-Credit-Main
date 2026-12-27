import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { requestAlreadyIn } from '@/lib/requestAlreadyIn';
import type { RequestCard } from '@/lib/requestStatus';
import { LoanStatus, RepaymentStatus } from '@/types/loanTypes';
import RequestAlreadyInCard from '@/views/dashboard/components/RequestAlreadyInCard';

const NOW = new Date('2027-03-10T04:00:00Z');
const waiting = {
   id: 'a',
   createdAt: '2027-03-10T03:00:00Z',
   dueDate: '2027-04-20T00:00:00+00:00',
   dueTimezone: 'Asia/Manila',
   loanAmount: 15,
   loanStatus: LoanStatus.REQUESTED,
   repaymentStatus: RepaymentStatus.UNPAID
};
const older = { ...waiting, id: 'b', createdAt: '2027-03-08T03:00:00Z', loanAmount: 10 };

describe('requestAlreadyIn', () => {
   it('a request that waits', () => {
      expect(requestAlreadyIn([waiting], NOW)).toEqual({ loanId: 'a', count: 1, amount: 15, isDayOver: false });
   });

   it('says it for a held one too, also a hold we keep to ourselves: it never says which', () => {
      for (const onHoldReason of ['awaiting_proof', 'awaiting_call', 'over_cap', 'team_check', 'team_hidden', 'risk_stop'])
         expect(requestAlreadyIn([{ ...waiting, onHoldReason }], NOW)).toEqual(requestAlreadyIn([waiting], NOW));
   });

   it('two of them: the newest to go to, both amounts, each counted once', () => {
      expect(requestAlreadyIn([older, waiting, older], NOW)).toEqual({ loanId: 'a', count: 2, amount: 25, isDayOver: false });
   });

   it('nothing waits: none, funded, older than 7 days, or stopped by the request check', () => {
      expect(requestAlreadyIn([], NOW)).toBeNull();
      expect(requestAlreadyIn([{ ...waiting, loanStatus: LoanStatus.LENT }], NOW)).toBeNull();
      expect(requestAlreadyIn([{ ...waiting, createdAt: '2027-03-02T03:00:00Z' }], NOW)).toBeNull();
      expect(requestAlreadyIn([{ ...waiting, onHoldReason: 'not_sent' }], NOW)).toBeNull();
   });

   it('its pay-back day is over', () => {
      expect(requestAlreadyIn([{ ...waiting, dueDate: '2027-03-08T00:00:00+00:00' }], NOW)?.isDayOver).toBe(true);
   });
});

describe('RequestAlreadyInCard', () => {
   const request = { loanId: 'a', count: 1, amount: 15, isDayOver: false };
   const html = (status: RequestCard | null, over: Partial<typeof request> = {}) =>
      renderToStaticMarkup(createElement(RequestAlreadyInCard, { request: { ...request, ...over }, status, onSee: () => undefined }));

   it('says it is in, how much, and one way on; never the limit or $0', () => {
      const card = html({ key: 'team', now: 1, items: [] });
      expect(card).toContain('Your request is already in');
      expect(card).toContain('$15');
      expect(card).toContain('No need to send it again.');
      expect(card.match(/<button/g)).toHaveLength(1);
      expect(card).toContain('See my request');
      expect(card).not.toMatch(/limit|\$0|left to borrow/i);
   });

   it('something is missing: says so, not "no need to send"', () => {
      for (const key of ['needs_you', 'call', 'missed_call'] as const) {
         const card = html({ key, now: 1, items: [] });
         expect(card).toContain('We still need something from you.');
         expect(card).not.toContain('No need to send');
      }
   });

   it('its place is not known: no steps, and nothing about whose turn it is', () => {
      const card = html(null);
      expect(card).not.toContain('rs-steps');
      expect(card).toContain('No need to send it again.');
   });

   it('the pay-back day is over: pick a new one', () => {
      const card = html({ key: 'on_board', now: 3, items: [] }, { isDayOver: true });
      expect(card).toContain('Pick a new one.');
      expect(card).not.toContain('No need to send');
   });
});
