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
const fakeSvc = (row0: Record<string, unknown>) => {
   // The row as the narrow functions leave it (intake_save_read, intake_pay_put), so later reads see the saves.
   const row: Record<string, unknown> = { ...row0, intake_reads: { ...((row0.intake_reads as object) ?? {}) }, intake_pay: row0.intake_pay ?? null };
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
         if (fn === 'intake_save_read') row.intake_reads = { ...(row.intake_reads as object), [String(args.p_card)]: args.p_read };
         if (fn === 'intake_pay_put')
            row.intake_pay = { ...((row.intake_pay as object) ?? {}), [String(args.p_card)]: args.p_value, ...(args.p_asked ? { asked: true } : {}) };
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
         // Review R5: the saved read and the reply carry no pay check: only which files it is and the phone's view.
         const saved = f.rpcs.find((r) => r.fn === 'intake_save_read')?.args.p_read as Record<string, unknown>;
         assertEquals([saved.payroll_check, saved.pay_key], [undefined, filesKey([`${TOKEN}/intake-gcash-1.png`])]);
         // Still waiting for the AI: "got it" (neutral), never "found" before it answers.
         assertEquals((saved.pay_view as { view: string }).view, 'neutral');
         const back = (reply as { read?: Record<string, unknown> }).read ?? {};
         assertEquals([back.payroll_check, back.slip_check], [undefined, undefined]);
         assert(!JSON.stringify(reply).includes('ctx') && !JSON.stringify(reply).includes('[no sender printed]'), JSON.stringify(reply));
         // The check itself goes to intake_pay, for that read, after the read's own save.
         const put = f.rpcs.find((r) => r.fn === 'intake_pay_put')?.args as { p_card: string; p_path: string; p_value: { check: { ctx?: unknown; unnamed?: { ai?: { verdict: string; key: string } } } } };
         assertEquals([put.p_card, put.p_path], ['gcash', `${TOKEN}/intake-gcash-1.png`]);
         assertEquals(put.p_value.check.unnamed?.ai?.verdict, 'wait');
         assert(put.p_value.check.ctx, 'ctx kept for the team');
         // The late answer arrives after the save, through the narrow function, on its key.
         await new Promise((r) => setTimeout(r, 700));
         assertEquals(f.log, ['intake_save_read', 'intake_pay_put', 'intake_pay_ai_save']);
         const late = f.rpcs[2].args as { p_key: string; p_ai: { verdict: string; key: string }; p_view: { view: string } };
         assertEquals([late.p_ai.verdict, late.p_key, late.p_view.view], ['salary', put.p_value.check.unnamed?.ai?.key, 'found']);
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
         // Review R5: the paper check is kept apart (intake_pay), never on the saved read or the reply.
         const saved = f.rpcs.find((r) => r.fn === 'intake_save_read')?.args.p_read as { slip_check?: unknown };
         assertEquals(saved.slip_check, undefined);
         assertEquals(f.log, ['intake_save_read', 'intake_pay_put', 'intake_pay_unnamed_save']);
         assertEquals(f.rpcs[1].args.p_value, { path: `${TOKEN}/intake-proof-1.png`, slip_check: { ok: true, why: [] } });
         const u = f.rpcs[2].args as { p_files_key: string; p_was: { state: string }; p_unnamed: { state: string; ai: { verdict: string } } };
         assertEquals([u.p_files_key, u.p_was.state, u.p_unnamed.state, u.p_unnamed.ai.verdict], [filesKey([`${TOKEN}/intake-gcash-1.png`]), 'no_payslip', 'payslip_ok', 'salary']);
         assertEquals(ai.length, 1);
         // The reply carries the history card's new view with it, and nothing else of the check.
         const back = (reply as { read?: Record<string, unknown> }).read ?? {};
         assertEquals((back.gcash_view as { view: string }).view, 'found');
         assertEquals([back.slip_check, back.payroll_check], [undefined, undefined]);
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

Deno.test('review P6: a client abroad on the GCash card: the lines go to intake_pay for that read, never on the saved read or the reply', async () => {
   const abroad = { via: 'wise', client: 'Brightline Studio LLC', where: 'bank', account: 'BPI', when: 'once', days: [15], amount: 9000 };
   const answers = { work: 'job', jobkind: { v: 'va', company: 'Brightline Studio LLC' }, payer: 'abroad', abroad, gcash: ANSWERS.gcash };
   const f = fakeSvc({ draft_intake: answers, intake_reads: { rules: { payroll: true } } });
   await withFetch(HISTORY, 0, async () => {
      const reply = await readIntakeUpload(f.svc as never, USER, TOKEN, 'gcash', [`${TOKEN}/intake-gcash-1.png`], 'test-key');
      assert(reply.ok);
      const key = filesKey([`${TOKEN}/intake-gcash-1.png`]);
      const saved = f.rpcs.find((r) => r.fn === 'intake_save_read')?.args.p_read as Record<string, unknown>;
      assertEquals([saved.abroad_check, saved.abroad_key, saved.payroll_check, saved.pay_key], [undefined, key, undefined, undefined]);
      assert(!JSON.stringify(reply).includes('abroad_check') && !JSON.stringify(reply).includes('"marks"'), JSON.stringify(reply).slice(0, 300));
      const put = f.rpcs.find((r) => r.fn === 'intake_pay_put')?.args as { p_card: string; p_path: string; p_value: { files_key: string; check?: unknown; abroad?: { rows: Array<{ marks: string[] }> } } };
      assertEquals([put.p_card, put.p_path, put.p_value.files_key, 'check' in put.p_value], ['gcash', `${TOKEN}/intake-gcash-1.png`, key, false]);
      // The money in near the 15th they said (the 9,000 on Dec 15), kept apart.
      assert(put.p_value.abroad?.rows.some((r) => (r as { date?: string }).date === '2026-12-15'), JSON.stringify(put.p_value.abroad));
      assertEquals(f.log.slice(0, 2), ['intake_save_read', 'intake_pay_put']);
   });
});
