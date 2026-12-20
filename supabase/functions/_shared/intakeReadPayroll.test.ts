// deno test --no-check -A supabase/functions/_shared/intakeReadPayroll.test.ts
// SIGN-UP PAYROLL PATH on the card read itself (readIntakeUpload), with a fake database client and a fake DeepSeek:
// review P2 (their name is loaded and never reaches the pay AI), P3 (the payslip's paper checks are kept on its read),
// P4 (a payslip after the history re-runs the unnamed step, saved narrowly), P6 (the late AI answer is saved only after
// the read's own save, by the narrow function). Made-up people, companies and numbers only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { filesKey } from './intakeCards.ts';
import { intakePayrollCheck } from './intakePayrollCheck.ts';
import { readIntakeUpload } from './intakeRead.ts';

const TOKEN = 'd'.repeat(32);
const USER = '00000000-0000-4000-8000-000000000031';
const PS_ID = '20000000-0000-4000-8000-000000000031';
const ROUTE = {
   where: 'bank',
   account: 'BPI',
   when: 'twice',
   days: [15, 31],
   amount: 9000,
   who: 'employer',
   from: 'Northwind Contact Co.'
};
const ANSWERS = {
   work: 'job',
   jobkind: { v: 'bpo', company: 'Northwind Contact Co.' },
   payroute: ROUTE,
   proof: { files: [{ path: `${TOKEN}/intake-proof-1.png`, name: 'p.png', mime: 'image/png', size: 1 }] },
   gcash: { files: [{ path: `${TOKEN}/intake-gcash-1.png`, name: 'h.png', mime: 'image/png', size: 1 }] }
};
const BASE = {
   readable: true,
   unreadable_reason: null,
   institution: 'BPI',
   currency: 'PHP',
   opening_balance: null,
   closing_balance: null,
   fields: [],
   visual_anomalies: [],
   id_numbers: []
};
const HISTORY = {
   ...BASE,
   doc_type: 'bank_statement',
   holder_name: 'RIZA MAKABAYAN',
   period_start: '2026-11-28',
   period_end: '2026-12-19',
   payslip: null,
   transactions: [
      { date: '2026-11-28', amount: 100, description: 'Cash in', balance: null, page: 1, source_text: '' },
      {
         date: '2026-12-14',
         amount: 500,
         description: 'Cash in from RIZA MAKABAYAN riza.m@example.com',
         balance: null,
         page: 1,
         source_text: ''
      },
      { date: '2026-12-15', amount: 9000, description: 'INSTAPAY TRANSFER REF 1234567890', balance: null, page: 1, source_text: '' },
      { date: '2026-12-16', amount: 700, description: 'Received from JO*** RA*** 0917***4567', balance: null, page: 1, source_text: '' }
   ]
};
const PAYSLIP = {
   ...BASE,
   doc_type: 'payslip',
   institution: null,
   holder_name: 'RIZA MAKABAYAN',
   period_start: '2026-12-01',
   period_end: '2026-12-15',
   transactions: [],
   payslip: {
      employer: 'NORTHWIND CONTACT CO INC',
      gross_pay: 11000,
      total_deductions: 2000,
      net_pay: 9000,
      pay_date: '2026-12-15',
      paid_to: 'BPI',
      deduction_sections: []
   }
};

const chain = (result: unknown) => {
   const c: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is', 'not']) c[m] = () => c;
   c.maybeSingle = () => Promise.resolve(result);
   c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
   return c;
};
const fakeSvc = (row: Record<string, unknown>) => {
   const log: string[] = [];
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const tables: string[] = [];
   const svc = {
      from: (table: string) => {
         tables.push(table);
         if (table === 'pre_screenings')
            return chain({ data: { id: PS_ID, status: 'open', intake_flow: true, name: 'Riza Makabayan', ...row }, error: null });
         if (table === 'telegram_bot_settings') return chain({ data: [], error: null });
         if (table === 'kyc_identities') return chain({ data: { full_name: 'Riza Makabayan' }, error: null });
         if (table === 'users') return chain({ data: { market: 'PH' }, error: null });
         throw new Error(`unexpected table ${table}`);
      },
      storage: {
         from: () => ({
            download: async () => ({
               data: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' }),
               error: null
            })
         })
      },
      rpc: (fn: string, args: Record<string, unknown>) => {
         log.push(fn);
         rpcs.push({ fn, args });
         return Promise.resolve({ data: true, error: null });
      }
   };
   return { svc, rpcs, tables, log };
};
/** The reader returns doc; the pay AI answers "salary" after delayMs. Every pay-AI request body is kept. */
const withFetch = async <T>(doc: unknown, delayMs: number, f: (ai: string[]) => Promise<T>): Promise<T> => {
   const real = globalThis.fetch;
   const ai: string[] = [];
   globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (String(body.messages[0].content).includes('You check one line of money')) {
         ai.push(String(body.messages[1].content));
         await new Promise((r) => setTimeout(r, delayMs));
         return new Response(
            JSON.stringify({
               choices: [{ message: { content: '{"verdict":"salary","why":"Payroll transfer on payday."}' }, finish_reason: 'stop' }]
            }),
            { status: 200 }
         );
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(doc) }, finish_reason: 'stop' }] }), {
         status: 200
      });
   }) as typeof fetch;
   try {
      return await f(ai);
   } finally {
      globalThis.fetch = real;
   }
};
const PROOF_READ = {
   path: `${TOKEN}/intake-proof-1.png`,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: 22000,
   period_days: 15,
   currency: 'PHP',
   warnings: [],
   employer: 'NORTHWIND CONTACT CO INC',
   slip: { net: 9000, gross: 11000, deductions: 2000, start: '2026-12-01', end: '2026-12-15', pay_date: '2026-12-15' },
   slip_check: { ok: true, why: [] }
};

Deno.test(
   'P2 + P6: the history read: their name loaded, the AI gets tokens only; a late answer is saved narrowly AFTER the read',
   async () => {
      const f = fakeSvc({ draft_intake: ANSWERS, intake_reads: { rules: { payroll: true }, proof: PROOF_READ } });
      await withFetch(HISTORY, 6300, async (ai) => {
         const t0 = Date.now();
         const reply = await readIntakeUpload(f.svc as never, USER, TOKEN, 'gcash', [`${TOKEN}/intake-gcash-1.png`], 'test-key');
         assert(Date.now() - t0 < 6300 + 2000, 'the read did not wait for the late answer');
         assert(reply.ok);
         assert(f.tables.includes('kyc_identities'), 'their name was loaded with document_scans and evidence off');
         const saved = f.rpcs.find((r) => r.fn === 'intake_save_read')?.args.p_read as {
            payroll_check?: { unnamed?: { ai?: { verdict: string; key: string } } };
         };
         assertEquals(saved.payroll_check?.unnamed?.ai?.verdict, 'wait');
      // What the phone gets back: no money lines around the pay, no AI words (the saved read keeps them for the team).
      const back = (reply as { read?: { payroll_check?: Record<string, unknown> } }).read?.payroll_check;
      assert(back && !('ctx' in back), 'no ctx in the reply');
      assert('ctx' in (saved.payroll_check as Record<string, unknown>), 'ctx saved');
         // The late answer arrives after the save, through the narrow function, on its key.
         await new Promise((r) => setTimeout(r, 700));
         assertEquals(f.log, ['intake_save_read', 'intake_pay_ai_save']);
         const late = f.rpcs[1].args as { p_key: string; p_ai: { verdict: string; key: string } };
         assertEquals([late.p_ai.verdict, late.p_key], ['salary', saved.payroll_check?.unnamed?.ai?.key]);
         // The reviewer's probe: holder known or not, the prompt never carries the name, the email or the digits.
         assertEquals(ai.length, 1);
         for (const bad of ['RIZA', 'MAKABAYAN', 'riza', '@', '1234567890', '0917', 'JO***', 'Northwind', 'BPI'])
            assert(!ai[0].includes(bad), `${bad} in ${ai[0]}`);
         assert(ai[0].includes('[their own account]') && ai[0].includes('[a masked name]'), ai[0]);
      });
   }
);

Deno.test(
   "P4: a payslip read AFTER the history: the unnamed step runs again, saved narrowly after the payslip's own save; paper checks kept",
   async () => {
      const check = {
         ...intakePayrollCheck(ROUTE as never, HISTORY as never, {
            today: '2026-12-20',
            sentAt: '2026-12-20T03:00:00Z',
            idName: 'Riza Makabayan'
         }),
         files_key: filesKey([`${TOKEN}/intake-gcash-1.png`])
      };
      const gcash = {
         path: `${TOKEN}/intake-gcash-1.png`,
         status: 'read',
         readable: true,
         doc_type: 'bank_statement',
         monthly_php: 9000,
         period_days: 22,
         currency: 'PHP',
         warnings: [],
         payroll_check: {
            ...check,
            unnamed: { date: '2026-12-15', amount: 9000, state: 'no_payslip', net: null, pay_date: null, period: null, cover: null }
         }
      };
      const f = fakeSvc({ draft_intake: ANSWERS, intake_reads: { rules: { payroll: true }, gcash } });
      await withFetch(PAYSLIP, 5, async (ai) => {
         const reply = await readIntakeUpload(f.svc as never, USER, TOKEN, 'proof', [`${TOKEN}/intake-proof-1.png`], 'test-key');
         assert(reply.ok);
         const saved = f.rpcs.find((r) => r.fn === 'intake_save_read')?.args.p_read as { slip_check?: { ok: boolean; why: string[] } };
         assertEquals(saved.slip_check, { ok: true, why: [] });
         assertEquals(f.log, ['intake_save_read', 'intake_pay_unnamed_save']);
         const u = f.rpcs[1].args as { p_path: string; p_unnamed: { state: string; ai: { verdict: string } } };
         assertEquals([u.p_path, u.p_unnamed.state, u.p_unnamed.ai.verdict], [`${TOKEN}/intake-gcash-1.png`, 'payslip_ok', 'salary']);
         assertEquals(ai.length, 1);
      });
   }
);

Deno.test('off the path (no stamp): the history read makes no pay check, loads no name and calls no narrow save', async () => {
   const f = fakeSvc({ draft_intake: ANSWERS, intake_reads: {} });
   await withFetch(HISTORY, 5, async (ai) => {
      await readIntakeUpload(f.svc as never, USER, TOKEN, 'gcash', [`${TOKEN}/intake-gcash-1.png`], 'test-key');
      assertEquals(f.log, ['intake_save_read']);
      assertEquals(f.tables, ['pre_screenings', 'telegram_bot_settings']);
      assertEquals(ai.length, 0);
   });
});
