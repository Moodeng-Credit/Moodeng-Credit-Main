import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { REJECT_LABEL } from './callStrikes.ts';
import {
   closedForGambling,
   GAMBLING_DECIDED_BY,
   gamblingRejectLine,
   gamblingRejectMode,
   gamblingRejectPlan,
   rejectForGambling
} from './incomeDocGambling.ts';
import { unaskedAckSkipped } from './incomeDocs.ts';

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

Deno.test('approved, or has a funded loan: no new loans (George 2026-12-13)', () => {
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'approved' }, 0), 'stop');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'none' }, 2), 'stop');
   assertEquals(gamblingRejectPlan('observe', { loan_access_status: 'approved' }, 1), 'observe');
   // Let back in by the team: never automatic, approved or not.
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'approved' }, 1, true), 'keep');
   assertEquals(closedForGambling({ done: 'stopped', line: '' }), true);
   assertEquals(closedForGambling({ done: 'rejected', line: '' }), true);
   assertEquals(closedForGambling({ done: 'kept', line: '' }), false);
   assertEquals(closedForGambling({ done: 'observed', line: '' }), false);
   assertEquals(closedForGambling(null), false);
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
   assert(rejected.includes('proof of income'));
   assert(rejected.includes('/reopen @maria'));
   assert(gamblingRejectLine('rejected', { username: 'maria' }, 'u1', 0, 'pre-screening history').includes('pre-screening history'));
   const stopped = gamblingRejectLine('stopped', { username: 'maria' }, 'u1', 2, 'proof of income', true);
   assert(stopped.includes('No new loans'));
   assert(stopped.includes('already have a funded loan'));
   assert(stopped.includes('to repay the loan they have'));
   assert(stopped.includes('open loan is not touched'));
   assert(stopped.includes('/reopen @maria then /approve @maria'));
   assert(gamblingRejectLine('stopped', { username: 'maria' }, 'u1', 0).includes('were already approved'));
   assert(!gamblingRejectLine('stopped', { username: 'maria' }, 'u1', 0).includes('to repay the loan'));
   assert(gamblingRejectLine('kept', { username: 'maria' }, 'u1', 0).includes('let back in by the team'));
   assert(gamblingRejectLine('observed', null, 'u1').includes('observe only'));
});

Deno.test('reason label and decided-by are the automatic ones', () => {
   assertEquals(REJECT_LABEL.gambling, 'auto: gambling in their history');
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

Deno.test('observe + approved borrower: says so, nothing is changed', async () => {
   const svc = fakeSvc('observe', 1);
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' });
   assertEquals(r?.done, 'observed');
   assert(!svc.calls.includes('loan_access_requests'));
   assert(!svc.calls.includes('users'));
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

// A stand-in that also answers stopNewLoans (users update, their loans) and records what was written.
type LoanRow = { loan_status: string; repayment_status: string };
const PAID: LoanRow = { loan_status: 'Lent', repayment_status: 'Paid' };
const OPEN: LoanRow = { loan_status: 'Lent', repayment_status: 'Unpaid' };
const stopSvc = (funded: number, loans: LoanRow[] | null, borrower: Record<string, unknown> = {}) => {
   const writes: Array<{ table: string; patch: Record<string, unknown> }> = [];
   const svc = {
      writes,
      from(table: string) {
         const q: Record<string, unknown> = {};
         let updating = false;
         const self = () => q;
         for (const m of ['select', 'eq', 'neq', 'not', 'is', 'or']) q[m] = self;
         q.update = (patch: Record<string, unknown>) => {
            updating = true;
            writes.push({ table, patch });
            return q;
         };
         q.maybeSingle = () =>
            Promise.resolve(
               table === 'users' && updating
                  ? { data: { id: 'u1', username: 'maria', notif_account_activity: false, loan_access_status: 'rejected', ...borrower }, error: null }
                  : { data: null, error: null }
            );
         // loans: first the "funded ever" count (rejectForGambling), then their loans (stopNewLoans). null = unread.
         q.then = (resolve: (v: unknown) => unknown) =>
            resolve(!writes.length ? { count: funded, error: null } : loans ? { data: loans, error: null } : { data: null, error: { message: 'offline' } });
         return q;
      }
   };
   // deno-lint-ignore no-explicit-any
   return svc as any;
};

Deno.test('approved borrower with a loan: no new loans, the loan itself is not written to', async () => {
   const svc = stopSvc(1, [OPEN]);
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' });
   assertEquals(r?.done, 'stopped');
   assert(r?.line.includes('No new loans'));
   assert(r?.line.includes('to repay the loan they have'));
   assertEquals(svc.writes.filter((w: { table: string }) => w.table === 'users').length, 1);
   assertEquals(svc.writes[0].patch, { loan_access_status: 'rejected', loan_access_reject_reason: 'gambling' });
   assert(!svc.writes.some((w: { table: string }) => w.table === 'loans'));
});

// What they are told follows their own loans (closedWords.ts): read off the Telegram copy of the message.
const toldAfterStop = async (funded: number, loans: LoanRow[] | null): Promise<string> => {
   const realFetch = globalThis.fetch;
   const bodies: string[] = [];
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'made-up');
   globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      return Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}', { status: 200 }));
   }) as typeof fetch;
   try {
      const svc = stopSvc(funded, loans, { chat_id: 555, notif_account_activity: true });
      await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' });
   } finally {
      globalThis.fetch = realFetch;
   }
   const told = bodies.filter((b) => b.includes('555'));
   assertEquals(told.length, 1, bodies.join('\n'));
   return told[0];
};
Deno.test('gambling stop: the words follow their loans, and never say why', async () => {
   const repaid = await toldAfterStop(1, [PAID]);
   assert(repaid.includes('Thank you for repaying your loan'));
   assert(repaid.includes("You don't owe us anything"));
   assert(!repaid.includes('inline_keyboard'));
   const owing = await toldAfterStop(2, [PAID, OPEN]);
   assert(owing.includes('Please repay your current loan'));
   assert(!owing.includes("don't owe"));
   const never = await toldAfterStop(0, []);
   assert(never.includes('Thank you for applying'));
   assert(!never.includes('repaying'));
   assert(!never.includes('inline_keyboard'));
   const unread = await toldAfterStop(1, null);
   assert(unread.includes('Please repay your current loan'));
   assert(!unread.includes("don't owe"));
   for (const t of [repaid, owing, never, unread]) assert(!/gambl|reject|declin/i.test(t));
});
