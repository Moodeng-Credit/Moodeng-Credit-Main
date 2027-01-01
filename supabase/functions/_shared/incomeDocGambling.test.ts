import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { REJECT_LABEL } from './callStrikes.ts';
import {
   closedForGambling,
   GAMBLING_DECIDED_BY,
   gamblingRejectLine,
   gamblingRejectMode,
   gamblingRejectPlan,
   rejectForGambling,
   smallBettingLine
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
const BIG = { php: 5000, open: 0 };
const fakeSvc = (setting: string | null, funded: number, loansError: string | null = null, clearedAt: string | null = null, saved: unknown = null, held: unknown = null, gate: unknown = null, ask: { first: boolean; started?: string | null } | null = null) => {
   const calls: string[] = [];
   const rpcs: Array<{ fn: string; args: unknown }> = [];
   const svc = {
      calls,
      rpcs,
      rpc(fn: string, args: unknown) {
         rpcs.push({ fn, args });
         return Promise.resolve({ data: fn === 'betting_size' ? saved : fn === 'betting_proof_ask' ? gate : fn === 'bet_ask_start' ? (ask?.started ?? null) : held, error: null });
      },
      from(table: string) {
         calls.push(table);
         const q: Record<string, unknown> = {};
         const self = () => q;
         q.select = self;
         q.eq = self;
         q.not = self;
         q.in = self;
         q.maybeSingle = () => Promise.resolve({ data: clearedAt ? { team_cleared_at: clearedAt } : null, error: null });
         q.then = (resolve: (v: unknown) => unknown) =>
            resolve(
               table === 'telegram_bot_settings'
                  ? {
                       data: [
                          ...(setting == null ? [] : [{ key: 'income_doc_gambling_reject', value: setting }]),
                          ...(ask ? [{ key: 'request_decline', value: JSON.stringify({ gambling_ask_first: ask.first }) }] : [])
                       ],
                       error: null
                    }
                  : { data: Array.from({ length: funded }, () => ({ repayment_status: 'Unpaid', refunded_at: null })), error: loansError ? { message: loansError } : null }
            );
         return q;
      }
   };
   // deno-lint-ignore no-explicit-any
   return svc as any;
};

Deno.test('observe + approved borrower: says so, nothing is changed', async () => {
   const svc = fakeSvc('observe', 1);
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' }, 'proof of income', BIG);
   assertEquals(r?.done, 'observed');
   assert(!svc.calls.includes('loan_access_requests'));
   assert(!svc.calls.includes('users'));
});

Deno.test('observe: says so, no reject is attempted', async () => {
   const svc = fakeSvc('observe', 0);
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'pending' }, 'proof of income', BIG);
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
type OldLoan = { owed: number; parts: Array<{ amount: number; loans: { repayment_status: string; refunded_at: null } }> };
const stopSvc = (funded: number, loans: LoanRow[] | null, borrower: Record<string, unknown> = {}, old: OldLoan | null | 'unread' = null) => {
   const writes: Array<{ table: string; patch: Record<string, unknown> }> = [];
   const svc = {
      writes,
      rpc: () => Promise.resolve({ data: null, error: null }),
      from(table: string) {
         const q: Record<string, unknown> = {};
         let updating = false;
         const self = () => q;
         for (const m of ['select', 'eq', 'neq', 'not', 'is', 'or', 'in']) q[m] = self;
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
         q.then = (resolve: (v: unknown) => unknown) => {
            if (table.startsWith('old_loan_plan')) {
               if (old === 'unread') return resolve({ data: null, error: { message: 'offline' } });
               return resolve({ data: !old ? [] : table === 'old_loan_plans' ? [{ id: 'plan1', owed: old.owed }] : old.parts, error: null });
            }
            return resolve(!writes.length ? { data: Array.from({ length: funded }, () => ({ repayment_status: 'Unpaid', refunded_at: null })), error: null } : loans ? { data: loans, error: null } : { data: null, error: { message: 'offline' } });
         };
         return q;
      }
   };
   // deno-lint-ignore no-explicit-any
   return svc as any;
};

Deno.test('approved borrower with a loan: no new loans, the loan itself is not written to', async () => {
   const svc = stopSvc(1, [OPEN]);
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' }, 'proof of income', BIG);
   assertEquals(r?.done, 'stopped');
   assert(r?.line.includes('No new loans'));
   assert(r?.line.includes('to repay the loan they have'));
   assertEquals(svc.writes.filter((w: { table: string }) => w.table === 'users').length, 1);
   assertEquals(svc.writes[0].patch, { loan_access_status: 'rejected', loan_access_reject_reason: 'gambling' });
   assert(!svc.writes.some((w: { table: string }) => w.table === 'loans'));
});

// What they are told follows their own loans (closedWords.ts): read off the Telegram copy of the message.
const toldAfterStop = async (funded: number, loans: LoanRow[] | null, old: OldLoan | null | 'unread' = null): Promise<string> => {
   const realFetch = globalThis.fetch;
   const bodies: string[] = [];
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'made-up');
   globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      return Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}', { status: 200 }));
   }) as typeof fetch;
   try {
      const svc = stopSvc(funded, loans, { chat_id: 555, notif_account_activity: true }, old);
      await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' }, 'proof of income', BIG);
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
   const extra = (repayment_status: string) => ({ amount: 1, loans: { repayment_status, refunded_at: null } });
   const oldLoan = await toldAfterStop(1, [PAID], { owed: 2, parts: [extra('Paid'), extra('Unpaid')] });
   assert(oldLoan.includes('Your old loan is still to be repaid'));
   assert(!/owe us|due date/.test(oldLoan));
   const oldLoanDone = await toldAfterStop(1, [PAID], { owed: 2, parts: [extra('Paid'), extra('Paid')] });
   assert(oldLoanDone.includes("You don't owe us anything"));
   const oldLoanUnread = await toldAfterStop(1, [PAID], 'unread');
   assert(oldLoanUnread.includes('If you have a loan with us'));
   for (const t of [repaid, owing, never, unread, oldLoan, oldLoanUnread]) assert(!/gambl|reject|declin/i.test(t));
});

Deno.test('a little betting (under ₱1,000 in all, or no amount read): nobody is turned down, a person decides (George 2026-12-22)', async () => {
   for (const status of ['none', 'pending', 'approved']) assertEquals(gamblingRejectPlan('reject', { loan_access_status: status }, 0, false, true), 'hold');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'approved' }, 3, false, true), 'hold');
   assertEquals(gamblingRejectPlan('off', { loan_access_status: 'none' }, 0, false, true), 'none');
   assertEquals(gamblingRejectPlan('reject', { loan_access_status: 'rejected' }, 0, false, true), 'none');
   assertEquals(closedForGambling({ done: 'held', line: '' }), false);

   for (const bet of [{ php: 10, open: 0 }, { php: 999.99, open: 0 }, { php: 0, open: 10 }, null]) {
      const svc = fakeSvc(null, 0);
      const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'none' }, 'proof of income', bet);
      assertEquals(r?.done, 'held', JSON.stringify(bet));
      assert(r?.line.includes('nobody is turned down'));
      assert(!svc.calls.includes('loan_access_requests') && !svc.calls.includes('users'));
   }
});

Deno.test('an open request goes off the board, and the team line says which one', async () => {
   const svc = fakeSvc(null, 1, null, null, null, { id: 'l1', amount: 35 });
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'approved' }, 'money history', { php: 100, open: 0 });
   assertEquals(svc.rpcs.at(-1), { fn: 'hold_request_for_bets', args: { p_user: 'u1', p_facts: { bet_php: 100, bet_open: 0 } } });
   assert(r?.line.includes('₱100') && r?.line.includes('Their $35 request waits off the board'));
   assert(smallBettingLine({ php: 100, open: 0 }, 'money history', 1000, { borrower: true }).includes('next loan request will wait'));
   assert(smallBettingLine(null, 'pre-screening history', 1000, { borrower: false }).includes('amount not read'));
});

Deno.test('a little on this paper but ₱3,000 on another one is not a little', async () => {
   const svc = fakeSvc('observe', 0, null, null, { php: 3000, open: 0 });
   // Not held as small: the rule for big betting runs (here on observe).
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'none' }, 'proof of income', { php: 80, open: 0 });
   assertEquals(r?.done, 'observed');
});

Deno.test('betting a person accepted before: over ₱500 of new bets is asked about, never turned down (George 2026-12-23)', async () => {
   const maria = { username: 'maria', loan_access_status: 'approved' };
   const run = async (gate: unknown, held: unknown = null) => {
      const svc = fakeSvc(null, 1, null, null, null, held, gate);
      return { svc, r: await rejectForGambling(svc, 'u1', maria, 'money history', BIG) };
   };
   const asked = await run({ stage: 'proof', php: 5000, over: 500, asked: true, request: { amount: 29 } });
   assertEquals(asked.r?.done, 'asked');
   assertEquals(closedForGambling(asked.r), false);
   assert(asked.r?.line.includes('₱5,000, over the ₱500 line') && asked.r?.line.includes('Their $29 request is off the board'));
   assert(!asked.svc.calls.includes('loan_access_requests') && !asked.svc.rpcs.some((x: { fn: string }) => x.fn === 'hold_request_for_bets'));
   const later = await run({ stage: 'proof', php: 800, over: 500, asked: false, request: null });
   assert(later.r?.line.includes('When they ask for a loan, the app first asks them'));

   const old = await run({ stage: 'none', php: 0, over: 500 });
   assertEquals(old.r?.done, 'kept');
   assert(old.r?.line.includes('nothing new'));

   // A little new: a person looks, and reads only what is new.
   const small = await run({ stage: 'small', php: 200, open: 0, over: 500 }, { amount: 29 });
   assertEquals(small.r?.done, 'held');
   assertEquals(small.svc.rpcs.at(-1), { fn: 'hold_request_for_bets', args: { p_user: 'u1', p_facts: { bet_php: 200, bet_open: 0 } } });
   assert(small.r?.line.includes('₱200') && !small.r?.line.includes('5,000'));

   // Observe only watches: nobody is asked.
   const observe = fakeSvc('observe', 1, null, null, null, null, { stage: 'proof', php: 5000, over: 500 });
   assertEquals((await rejectForGambling(observe, 'u1', maria, 'money history', BIG))?.done, 'observed');
   assert(!observe.rpcs.some((x: { fn: string }) => x.fn === 'betting_proof_ask'));
});

// ---- They told us at sign-up that they are an agent for a betting site (George 2026-12-26) -----------

const AGENT_ANSWER = [
   {
      q: 'gaming',
      text: 'I am an agent for a betting or casino site. What I do: I load accounts for players. Site: luckyhippo.example. I earn about ₱3,000 a month. Players’ money: through my GCash or bank. I bet there myself: never.'
   }
];
const history = (money_in: number, lines: number) => ({ gcash: { currency: 'PHP', history: { money_in, span_days: 30, lines }, pay_rows: [] } });
const agentSvc = (signup: { answers: unknown; intake_reads: unknown } | null, agents: string | null = 'on', mode = 'observe') => {
   const rpcs: string[] = [];
   const svc = {
      rpcs,
      rpc(fn: string) {
         rpcs.push(fn);
         return Promise.resolve({ data: fn === 'hold_request_for_bets' ? { amount: 15 } : null, error: null });
      },
      from(table: string) {
         const q: Record<string, unknown> = {};
         for (const m of ['select', 'eq', 'not', 'in', 'order', 'limit']) q[m] = () => q;
         q.maybeSingle = () => Promise.resolve({ data: table === 'pre_screenings' ? signup : null, error: null });
         q.then = (resolve: (v: unknown) => unknown) =>
            resolve(
               table === 'telegram_bot_settings'
                  ? { data: [{ key: 'income_doc_gambling_reject', value: mode }, ...(agents ? [{ key: 'betting_agents', value: agents }] : [])], error: null }
                  : { count: 0, error: null }
            );
         return q;
      }
   };
   // deno-lint-ignore no-explicit-any
   return svc as any;
};

Deno.test('a stated agent with other people’s money going through: held for a person, not turned down', async () => {
   const svc = agentSvc({ answers: AGENT_ANSWER, intake_reads: history(90_000, 140) }, 'on', 'reject');
   const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'pending' }, 'pre-screening history', BIG);
   assertEquals(r?.done, 'held');
   assert(r?.line.includes('nobody is turned down') && r.line.includes('$15 request waits') && r.line.includes('Keep the first loan to $15'), r?.line);
   assert(svc.rpcs.includes('hold_request_for_bets'));
   assertEquals(closedForGambling(r), false);
});

Deno.test('saying "agent" does not help when the history shows no players’ money, or nobody said it, or it is off', async () => {
   // "observe" stands for the automatic no here: the same plan, with nothing written.
   const plan = async (svc: unknown) => (await rejectForGambling(svc as never, 'u1', { loan_access_status: 'pending' }, 'pre-screening history', BIG))?.done;
   assertEquals(await plan(agentSvc({ answers: AGENT_ANSWER, intake_reads: history(24_000, 20) })), 'observed');
   assertEquals(await plan(agentSvc({ answers: AGENT_ANSWER, intake_reads: null })), 'observed');
   assertEquals(await plan(agentSvc({ answers: [{ q: 'gaming', text: 'No' }], intake_reads: history(90_000, 140) })), 'observed');
   assertEquals(await plan(agentSvc(null)), 'observed');
});

Deno.test('₱1,000 or more, asked first (George 2026-12-27): held for a person, new or approved, and asked on Messenger', async () => {
   for (const [status, funded] of [['none', 0], ['approved', 2]] as const) {
      const svc = fakeSvc(null, funded, null, null, null, { amount: 20 }, null, { first: true, started: 'asking' });
      const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: status }, 'proof of income', BIG);
      assertEquals(r?.done, 'held');
      assertEquals(closedForGambling(r), false);
      assert(r?.line.includes('₱5,000') && r.line.includes('$20 request waits off the board') && r.line.includes('We ask on Messenger'), r?.line);
      const fns = svc.rpcs.map((x: { fn: string }) => x.fn);
      assert(fns.includes('hold_request_for_bets') && fns.includes('bet_ask_start'));
      // Nothing of the reject ran: no table but the three it reads.
      assertEquals(new Set(svc.calls), new Set(['telegram_bot_settings', 'linked_account_alerts', 'loans']));
   }
});

Deno.test('asked first: when they can’t be asked it is still a hold, and the team is told to ask', async () => {
   for (const [started, words] of [['no', 'use “Ask them”'], [null, 'use “Ask them”'], ['closed', 'when they write again'], ['asked', 'asked about it before']] as const) {
      const svc = fakeSvc(null, 0, null, null, null, null, null, { first: true, started });
      const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'none' }, 'money history', BIG);
      assertEquals(r?.done, 'held');
      assert(r?.line.includes(words), r?.line);
   }
});

Deno.test('asked first changes nothing else: observe, let back in, a little betting, betting accepted before', async () => {
   const on = { first: true, started: 'asking' };
   const run = async (svc: ReturnType<typeof fakeSvc>, bet = BIG) => {
      const r = await rejectForGambling(svc, 'u1', { username: 'maria', loan_access_status: 'none' }, 'proof of income', bet);
      return [r?.done, svc.rpcs.some((x: { fn: string }) => x.fn === 'bet_ask_start')];
   };
   assertEquals(await run(fakeSvc('observe', 0, null, null, null, null, null, on)), ['observed', false]);
   assertEquals(await run(fakeSvc(null, 0, null, '2026-12-01T00:00:00Z', null, null, null, on)), ['kept', false]);
   assertEquals(await run(fakeSvc(null, 0, null, null, null, null, null, on), { php: 300, open: 0 }), ['held', false]);
   assertEquals(await run(fakeSvc(null, 0, null, null, null, null, { stage: 'proof', php: 900, over: 500 }, on)), ['asked', false]);
});

// ---- A no again, unless they look like an agent (George 2026-12-27, later that day) ------------------

const DAYS = Array.from({ length: 28 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const betRow = (date: string, time: string, description: string, amount: number) => ({ date, amount, balance: null, description, source_text: `${date} ${time} ${description}` });
const bets = (back: number) => ({
   merchants: ['Play Zone'],
   name: null,
   before: null,
   docs: [
      {
         id: 'd1',
         rows: DAYS.flatMap((d) => [
            betRow(d, '09:00 AM', 'Transfer from 09180000001 to 09170000001', 2000),
            betRow(d, '03:00 PM', 'Payment to Play Zone', -900),
            ...(back ? [betRow(d, '05:00 PM', 'Received from Play Zone', back)] : [])
         ])
      }
   ]
});
const lookSvc = (load: unknown, setting: Record<string, unknown>, loans: Array<{ repayment_status: string; refunded_at: string | null }> = [], held: unknown = { amount: 15 }) => {
   const rpcs: string[] = [];
   const wrote: string[] = [];
   const svc = {
      rpcs,
      wrote,
      rpc(fn: string) {
         rpcs.push(fn);
         return Promise.resolve({ data: fn === 'bet_whose_load' ? load : fn === 'bet_ask_start' ? 'asking' : fn === 'hold_request_for_bets' ? held : null, error: null });
      },
      from(table: string) {
         const q: Record<string, unknown> = {};
         for (const m of ['select', 'eq', 'not', 'in', 'is', 'order', 'limit']) q[m] = () => q;
         for (const m of ['update', 'insert', 'upsert']) q[m] = () => (wrote.push(table), q);
         q.maybeSingle = () => Promise.resolve({ data: null, error: null });
         q.then = (resolve: (v: unknown) => unknown) =>
            resolve(table === 'telegram_bot_settings' ? { data: [{ key: 'request_decline', value: JSON.stringify(setting) }], error: null } : { data: table === 'loans' ? loans : [], error: null });
         return q;
      }
   };
   // deno-lint-ignore no-explicit-any
   return svc as any;
};
const NEW_RULE = { gambling_ask_first: true, gambling_unless_agent: true };
const ana = { username: 'ana', loan_access_status: 'pending' };

Deno.test('₱1,000 or more: looks like an agent, or we can’t tell = held and asked, nobody turned down', async () => {
   const agent = lookSvc(bets(0), NEW_RULE);
   const a = await rejectForGambling(agent, 'u1', ana, 'proof of income', BIG);
   assertEquals(a?.done, 'held');
   assert(a?.line.includes('May be an agent of a betting site') && a?.line.includes('Their $15 request waits off the board') && a?.line.includes('We ask on Messenger'));
   assert(agent.rpcs.includes('bet_ask_start') && !agent.wrote.length);

   const dark = lookSvc({ merchants: ['Play Zone'], docs: [] }, NEW_RULE);
   const c = await rejectForGambling(dark, 'u1', ana, 'proof of income', BIG);
   assertEquals(c?.done, 'held');
   assert(c?.line.includes("We can't tell") && !dark.wrote.length);
});

Deno.test('₱1,000 or more and they play: no more questions first; with the new switch off they are asked as before', async () => {
   const plays = lookSvc(bets(800), NEW_RULE);
   const r = await rejectForGambling(plays, 'u1', ana, 'proof of income', BIG);
   // The made-up database has no such user, so the no itself does not go through here: what counts is that it went for it.
   assert(r?.done !== 'held');
   assert(!plays.rpcs.includes('bet_ask_start'));

   const before = lookSvc(bets(800), { gambling_ask_first: true });
   const b = await rejectForGambling(before, 'u1', ana, 'proof of income', BIG);
   assertEquals(b?.done, 'held');
   assert(b?.line.includes('Nobody is turned down before we asked') && !before.rpcs.includes('bet_whose_load'));
});

Deno.test('a little betting, somebody let back in, or a rejected person: the look is not even made', async () => {
   const small = lookSvc(bets(800), NEW_RULE);
   assertEquals((await rejectForGambling(small, 'u1', ana, 'proof of income', { php: 900, open: 0 }))?.done, 'held');
   assert(!small.rpcs.includes('bet_whose_load'));
   assertEquals(await rejectForGambling(lookSvc(bets(800), NEW_RULE), 'u1', { loan_access_status: 'rejected' }, 'proof of income', BIG), null);
});

// ---- Paid us back before: a person decides (George 2027-01-01) ------------------

const loan = (repayment_status: string, refunded_at: string | null = null) => ({ repayment_status, refunded_at });
const approved = { username: 'ana', loan_access_status: 'approved' };

Deno.test('paid us back before: ₱1,000 or more stops nothing, the request waits and a person decides', async () => {
   const svc = lookSvc(bets(800), NEW_RULE, [loan('Paid'), loan('Paid'), loan('Unpaid')]);
   const r = await rejectForGambling(svc, 'u1', approved, 'proof of income', BIG);
   assertEquals([r?.done, closedForGambling(r)], ['held', false]);
   assert(r?.line.includes('They paid us back 2 times before') && r.line.includes('Their $15 request waits off the board') && r.line.includes('You decide.'));
   assert(r?.line.includes('Not an agent, as far as we can see'), r?.line);
   assert(svc.rpcs.includes('hold_request_for_bets') && svc.rpcs.includes('bet_ask_start') && !svc.wrote.length);
   // The same with every newer switch off.
   const old = lookSvc(bets(800), {}, [loan('Paid')]);
   const o = await rejectForGambling(old, 'u1', approved, 'proof of income', BIG);
   assert(o?.done === 'held' && o.line.includes('They paid us back once before') && !old.wrote.length);
});

Deno.test('a loan still open, or one we refunded, is not paid back: the rule stops them as before', async () => {
   for (const loans of [[loan('Unpaid')], [loan('Paid', '2026-12-01T00:00:00Z')], []]) {
      const svc = lookSvc(bets(800), NEW_RULE, loans);
      const r = await rejectForGambling(svc, 'u1', approved, 'proof of income', BIG);
      assert(r?.done !== 'held', JSON.stringify(loans));
      assert(svc.wrote.includes('users'));
   }
});

Deno.test('the line links to their request on the dashboard, or to their page when no request waits', async () => {
   const r = await rejectForGambling(lookSvc(bets(800), NEW_RULE, [loan('Paid')]), 'u1', approved, 'proof of income', BIG);
   assert(r?.line.endsWith('https://moodeng.app/admin/requests?user=u1'));
   const none = await rejectForGambling(lookSvc(bets(800), NEW_RULE, [loan('Paid')], null), 'u1', approved, 'proof of income', BIG);
   assert(none?.line.includes('Their next request waits for you') && none.line.endsWith('https://moodeng.app/admin/user/u1#evidence-card'));
});
