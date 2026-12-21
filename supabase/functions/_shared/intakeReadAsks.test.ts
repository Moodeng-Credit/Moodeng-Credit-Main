// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/intakeReadAsks.test.ts
// EVIDENCE read-then-ask (switch evidence_signup) on the intake card read (check-loan-input prescreen_intake_read): a
// fake database client and a fake DeepSeek. Off = the same queries, the same prompt and the same saved read as today
// (no asks); on = the lines the read cannot explain kept on the saved read (worked out in code from this read), the
// reply equal to what was saved, and a printed start date written by the server. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { readIntakeUpload } from './intakeRead.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

const TOKEN = 'c'.repeat(32);
const USER = '00000000-0000-4000-8000-000000000002';
const PS_ID = '20000000-0000-4000-8000-000000000002';

const BASE = {
   readable: true,
   unreadable_reason: null,
   holder_name: 'Maria Santos',
   institution: null,
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   opening_balance: null,
   closing_balance: null,
   fields: [],
   visual_anomalies: [],
   id_numbers: []
};
const HISTORY = {
   ...BASE,
   doc_type: 'gcash_history',
   payslip: null,
   transactions: [
      { date: '2026-11-15', amount: 8400, description: 'Received GCash from JUAN DELA CRUZ', balance: null, page: 1, source_text: '' },
      { date: '2026-11-20', amount: 5000, description: 'Cash In via 7-Eleven', balance: null, page: 1, source_text: '' },
      { date: '2026-11-30', amount: 12000, description: 'Received GCash from ACME Trading', balance: null, page: 1, source_text: '' },
      { date: '2026-11-04', amount: 500, description: 'Received GCash from LIZA REYES', balance: null, page: 1, source_text: '' },
      { date: '2026-11-21', amount: -300, description: 'Payment to Meralco', balance: null, page: 1, source_text: '' }
   ]
};
const PAYSLIP = {
   ...BASE,
   doc_type: 'payslip',
   period_start: '2026-11-01',
   period_end: '2026-11-15',
   transactions: [],
   fields: [{ key: 'date_hired', label: 'Date Hired', value: '2025-02-01', page: 1, source_text: 'Date Hired: 02/01/2025' }],
   payslip: {
      employer: 'ACME Trading',
      gross_pay: 12000,
      total_deductions: 3250,
      net_pay: 8750,
      deduction_sections: [
         { label: 'Government Deductions', amount: 1050 },
         { label: 'Loan Deductions', amount: 2200 }
      ],
      deduction_lines: [
         { label: 'SSS Contribution', amount: 450 },
         { label: 'PhilHealth', amount: 600 },
         { label: 'SSS Loan', amount: 1200 },
         { label: 'Cash Advance', amount: 1000 }
      ],
      hire_date: '2025-02-01',
      ytd_gross: 252000
   }
};

const chain = (result: unknown) => {
   const c: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is', 'not']) c[m] = () => c;
   c.maybeSingle = () => Promise.resolve(result);
   c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
   return c;
};

type Opts = { questions?: string; evidence?: string | null; testIds?: string; scans?: string; market?: string | null; refuseAsks?: boolean; row?: Record<string, unknown> };
const fakeSvc = (o: Opts) => {
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const tables: string[] = [];
   const upserts: Array<{ table: string; row: Record<string, unknown>; opts: unknown }> = [];
   const settings = [
      ...(o.scans ? [{ key: 'document_scans', value: o.scans }] : []),
      ...(o.questions ? [{ key: 'signup_paper_questions', value: o.questions }] : []),
      ...(o.evidence != null ? [{ key: 'evidence_signup', value: o.evidence }] : []),
      ...(o.testIds != null ? [{ key: 'evidence_signup_test_user_ids', value: o.testIds }] : [])
   ];
   const svc = {
      from: (table: string) => {
         tables.push(table);
         if (table === 'pre_screenings') return chain({ data: { id: PS_ID, status: 'open', intake_flow: true, name: 'Maria Santos', ...o.row }, error: null });
         if (table === 'telegram_bot_settings') return chain({ data: settings, error: null });
         if (table === 'kyc_identities') return chain({ data: { full_name: 'Maria Santos' }, error: null });
         if (table === 'users') return chain({ data: { market: o.market ?? 'PH' }, error: null });
         if (table === 'borrower_evidence')
            return {
               upsert: (row: Record<string, unknown>, opts: unknown) => {
                  upserts.push({ table, row, opts });
                  return Promise.resolve({ data: null, error: null });
               }
            };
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
         rpcs.push({ fn, args });
         if (fn === 'intake_save_read' && o.refuseAsks && 'asks' in (args.p_read as Record<string, unknown>))
            return Promise.resolve({ data: null, error: { message: 'bad_read' } });
         return Promise.resolve({ data: fn === 'document_scan_save' ? 'scan-id' : true, error: null });
      }
   };
   return { svc, rpcs, tables, upserts };
};

const run = async (o: Opts, doc: unknown, card: 'proof' | 'gcash' = 'gcash') => {
   const f = fakeSvc(o);
   const systems: string[] = [];
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async (_url: string, init: RequestInit) => {
      systems.push(JSON.parse(String(init.body)).messages[0].content);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(doc) }, finish_reason: 'stop' }] }), {
         status: 200
      });
   }) as typeof fetch;
   try {
      const reply = await readIntakeUpload(f.svc as never, USER, TOKEN, card, [`${TOKEN}/intake-${card}-1.png`], 'test-key');
      await new Promise((r) => setTimeout(r, 20));
      const saves = f.rpcs.filter((r) => r.fn === 'intake_save_read');
      return {
         ...f,
         systems,
         reply,
         saved: saves[saves.length - 1]?.args.p_read as Record<string, unknown> & {
            asks?: { list: Array<Record<string, unknown>>; employer: string | null };
         }
      };
   } finally {
      globalThis.fetch = realFetch;
   }
};

Deno.test("switch off (off, missing, or test for someone else): today's queries, prompt and saved read, no asks", async () => {
   const missing = await run({ evidence: null }, HISTORY);
   for (const o of [{ evidence: 'off' }, { evidence: 'test', testIds: '00000000-0000-4000-8000-0000000000ff' }] as Opts[]) {
      const off = await run(o, HISTORY);
      assertEquals(off.tables, ['pre_screenings', 'telegram_bot_settings']);
      assertEquals(
         off.rpcs.map((r) => r.fn),
         ['intake_save_read']
      );
      assertEquals(off.systems, missing.systems);
      assertEquals(JSON.stringify(off.saved), JSON.stringify(missing.saved));
      assertEquals(JSON.stringify(off.reply), JSON.stringify(missing.reply));
      assertEquals(off.upserts, []);
   }
   assertEquals(missing.tables, ['pre_screenings', 'telegram_bot_settings']);
   assert(!('asks' in missing.saved));
   assert(!JSON.stringify(missing.saved).includes('asks'));
});

Deno.test("switch on: the history's unexplained lines kept on the saved read, biggest first; the reply is what was saved", async () => {
   const off = await run({ evidence: 'off' }, HISTORY);
   const on = await run({ evidence: 'test', testIds: ` x, ${USER.toUpperCase()} ` }, HISTORY);
   // The prompt is today's (no scan note, nothing added).
   assertEquals(on.systems, off.systems);
   assertEquals(on.saved.asks, {
      list: [
         { id: 'gcash:s0', kind: 'sender', php: 12000, date: '2026-11-30', text: 'ACME Trading' },
         { id: 'gcash:s1', kind: 'sender', php: 8400, date: '2026-11-15', text: 'JUAN DELA CRUZ' },
         { id: 'gcash:c0', kind: 'cash_in', php: 5000, date: '2026-11-20', text: null }
      ],
      employer: null
   });
   assertEquals(JSON.stringify(on.reply.read), JSON.stringify(on.saved));
   // Everything else on the read is as with the switch off.
   const { asks: _a, ...rest } = on.saved;
   assertEquals(JSON.stringify(rest), JSON.stringify(off.saved));
   // The switch, the market and the name (own money in) were asked; the settings in the one query as before.
   assertEquals(on.tables.slice(0, 2), ['pre_screenings', 'telegram_bot_settings']);
   assert(on.tables.includes('users'));
   assertEquals(
      on.rpcs.map((r) => r.fn),
      ['intake_save_read']
   );
   assertEquals(on.upserts, []);
});

Deno.test('signup_paper_questions alone: the same questions, and nothing else of evidence_signup (no start date kept)', async () => {
   const both = await run({ evidence: 'on' }, HISTORY);
   const alone = await run({ evidence: 'off', questions: 'on' }, HISTORY);
   assertEquals(alone.saved.asks, both.saved.asks);
   const slip = await run({ evidence: 'off', questions: 'on', scans: 'on' }, PAYSLIP, 'proof');
   assertEquals(slip.saved.asks?.list.length, 2);
   assertEquals(slip.upserts, []);
   const id = await run({ questions: 'on', market: 'ID' }, HISTORY);
   assert(!('asks' in id.saved));
   const off = await run({ questions: 'off' }, HISTORY);
   assert(!('asks' in off.saved));
});

Deno.test('switch on, Indonesia track: nothing new', async () => {
   const off = await run({ evidence: 'off' }, HISTORY);
   const id = await run({ evidence: 'on', market: 'ID' }, HISTORY);
   assertEquals(JSON.stringify(id.saved), JSON.stringify(off.saved));
   assertEquals(id.upserts, []);
});

Deno.test('switch on, a payslip read with its lines: each loan line, the employer, and the start date written by the server', async () => {
   const on = await run({ evidence: 'on', scans: 'on' }, PAYSLIP, 'proof');
   assertEquals(on.saved.asks, {
      list: [
         { id: 'proof:d0', kind: 'deduct', php: 1200, date: null, text: 'SSS Loan' },
         { id: 'proof:d1', kind: 'deduct', php: 1000, date: null, text: 'Cash Advance' }
      ],
      employer: 'ACME Trading'
   });
   assertEquals(on.upserts.length, 1);
   const up = on.upserts[0];
   assertEquals(up.opts, { onConflict: 'user_id,key' });
   assertEquals(
      [up.row.user_id, up.row.pre_screening_id, up.row.claim, up.row.key, up.row.source],
      [USER, PS_ID, 'job_start', 'job_start:paper', 'system']
   );
   const v = up.row.value as Record<string, unknown>;
   assertEquals([v.date, v.card, v.path, v.doc_type], ['2025-02-01', 'proof', `${TOKEN}/intake-proof-1.png`, 'payslip']);
   assert(typeof v.months === 'number' && (v.months as number) >= 21);
});

Deno.test('switch on, a payslip with only block subtotals (no lines read): one lump over 20% of gross, no loan line', async () => {
   const on = await run({ evidence: 'on' }, PAYSLIP, 'proof');
   assertEquals(on.saved.asks, { list: [{ id: 'proof:lump', kind: 'lump', php: 3250, date: null, text: null }], employer: 'ACME Trading' });
   // The start date from a field labelled "Date Hired" (the scan-only hire_date key is not read with scans off).
   assertEquals((on.upserts[0]?.row.value as Record<string, unknown>)?.date, '2025-02-01');
});

Deno.test('switch on: a save refused with asks is saved again without them; the reply has none', async () => {
   const off = await run({ evidence: 'off' }, HISTORY);
   const on = await run({ evidence: 'on', refuseAsks: true }, HISTORY);
   assertEquals(
      on.rpcs.map((r) => r.fn),
      ['intake_save_read', 'intake_save_read']
   );
   assert(!('asks' in on.saved));
   assertEquals(JSON.stringify(on.saved), JSON.stringify(off.saved));
   assertEquals(JSON.stringify(on.reply.read), JSON.stringify(off.reply.read));
});

Deno.test('after Send, until the team decides: the paper the interview asks for is read; nothing else is', async () => {
   for (const status of ['sent', 'graded']) {
      const late = await run({ row: { status, team_decision: null } }, HISTORY);
      assertEquals(late.reply.ok, true);
      assertEquals(late.saved.readable, true);
   }
   for (const row of [
      { status: 'graded', team_decision: 'good' },
      { status: 'sent', team_decision: 'not_fit' },
      { status: 'failed', team_decision: null },
      { status: 'sent', team_decision: null, intake_flow: false }
   ]) {
      const closed = await run({ row }, HISTORY);
      assertEquals(closed.reply, { ok: false, error: 'not_found' });
      assertEquals(closed.systems, []);
   }
   const f = fakeSvc({ row: { status: 'sent', team_decision: null } });
   for (const card of ['gscore', 'biz0', 'apps'])
      assertEquals(await readIntakeUpload(f.svc as never, USER, TOKEN, card, [`${TOKEN}/intake-${card}-1.png`], 'k'), {
         ok: false,
         error: 'not_found'
      });
   assertEquals(f.rpcs, []);
});
