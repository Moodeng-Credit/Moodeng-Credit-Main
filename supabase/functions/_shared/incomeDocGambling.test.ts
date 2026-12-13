import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { REJECT_LABEL } from './callStrikes.ts';
import { unaskedAckSkipped } from './incomeDocs.ts';
import { GAMBLING_DECIDED_BY, gamblingRejectLine, gamblingRejectMode, gamblingRejectPlan, rejectForGambling } from './incomeDocGambling.ts';

Deno.test('setting: reject unless it says observe or off', () => {
   assertEquals(gamblingRejectMode(null), 'reject');
   assertEquals(gamblingRejectMode(''), 'reject');
   assertEquals(gamblingRejectMode('anything'), 'reject');
   assertEquals(gamblingRejectMode(' Observe '), 'observe');
   assertEquals(gamblingRejectMode('OFF'), 'off');
});

Deno.test('new borrower (not approved, no loan): rejected', () => {
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'none' }, 0), 'reject');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'pending' }, 0), 'reject');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: null }, 0), 'reject');
   assertEquals(gamblingRejectPlan('observe', { loan_access_status: 'pending' }, 0), 'observe');
});

Deno.test('approved, or has a funded loan: the team decides', () => {
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'approved' }, 0), 'keep');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'none' }, 2), 'keep');
   assertEquals(gamblingRejectPlan('observe', { loan_access_status: 'approved' }, 1), 'keep');
});

Deno.test('already rejected or blocked, unknown user, or switched off: nothing', () => {
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'rejected' }, 0), 'none');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'none', account_status: 'banned' }, 0), 'none');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'none', loan_requests_blocked: true }, 0), 'none');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'none', blocked_for_good_at: '2026-12-01T00:00:00Z' }, 0), 'none');
   assertEquals(gamblingRejectPlan('reject', null, 0), 'none');
   assertEquals(gamblingRejectPlan('off', { loan_access_status: 'none' }, 0), 'none');
});

Deno.test('team lines: what happened and how to undo it', () => {
   const rejected = gamblingRejectLine('rejected', { username: 'maria' }, 'u1');
   assert(rejected.includes('Rejected automatically'));
   assert(rejected.includes('/reopen @maria'));
   assert(gamblingRejectLine('kept', { username: 'maria' }, 'u1', 2).includes('have a funded loan'));
   assert(gamblingRejectLine('kept', { username: 'maria' }, 'u1', 0).includes('already approved'));
   assert(gamblingRejectLine('observed', null, 'u1').includes('observe only'));
});

Deno.test('reason label and decided-by are the automatic ones', () => {
   assertEquals(REJECT_LABEL.gambling, 'auto: gambling in their proof of income');
   assert(GAMBLING_DECIDED_BY.startsWith('auto'));
});

// A tiny stand-in for the two reads rejectForGambling makes before deciding.
const fakeSvc = (setting: string | null, funded: number, loansError: string | null = null, clearedAt: string | null = null) => {
   const calls: string[] = [];
   const svc = {
      calls,
      from(table: string) {
         calls.push(table);
         const q: Record<string, unknown> = {};
         const self = () => q;
         q.select = self;
         q.eq = self;
         q.not = self;
         q.maybeSingle = () =>
            Promise.resolve(
               table === 'linked_account_alerts'
                  ? { data: clearedAt ? { team_cleared_at: clearedAt } : null, error: null }
                  : { data: setting == null ? null : { value: setting }, error: null }
            );
         q.then = (resolve: (v: unknown) => unknown) => resolve({ count: funded, error: loansError ? { message: loansError } : null });
         return q;
      }
   };
   // deno-lint-ignore no-explicit-any
   return svc as any;
};

Deno.test('approved borrower: kept, and no reject is attempted', async () => {
   const svc = fakeSvc(null, 0);
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' });
   assertEquals(r?.done, 'kept');
   assert(!svc.calls.includes('loan_access_requests'));
});

Deno.test('funded loan: kept even when not marked approved', async () => {
   const r = await rejectForGambling(fakeSvc('reject', 1), 'u1', { username: 'maria', loan_access_status: 'none' });
   assertEquals(r?.done, 'kept');
});

Deno.test('observe: says so, no reject is attempted', async () => {
   const svc = fakeSvc('observe', 0);
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'pending' });
   assertEquals(r?.done, 'observed');
   assert(!svc.calls.includes('loan_access_requests'));
});

Deno.test('off, already rejected, or loans unread: nothing', async () => {
   assertEquals(await rejectForGambling(fakeSvc('off', 0), 'u1', { loan_access_status: 'pending' }), null);
   assertEquals(await rejectForGambling(fakeSvc(null, 0), 'u1', { loan_access_status: 'rejected' }), null);
   const svc = fakeSvc(null, 0, 'timeout');
   assertEquals(await rejectForGambling(svc, 'u1', { loan_access_status: 'pending' }), null);
   assert(!svc.calls.includes('loan_access_requests'));
});

Deno.test('let back in by the team (/reopen): never rejected automatically again', async () => {
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'none' }, 0, true), 'keep');
   const svc = fakeSvc(null, 0, null, '2026-12-13T12:00:00Z');
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'none' });
   assertEquals(r?.done, 'kept');
   assert(r?.line.includes('let back in by the team'));
   assert(!svc.calls.includes('loan_access_requests'));
});

Deno.test('unasked Messenger proof: no thank-you after the gambling reject', () => {
   assertEquals(unaskedAckSkipped(GAMBLING_DECIDED_BY), true);
   assertEquals(unaskedAckSkipped(null), false);
   assertEquals(unaskedAckSkipped('auto (AI lend)'), false);
   assertEquals(unaskedAckSkipped('@jimmy'), false);
});
