// deno test --no-check -A supabase/functions/_shared/incomeDocScan.test.ts
// The Documents page / Messenger proof of income (analyseIncomeDocument) with document_scans on vs off, end to end
// on a fake database and a fake DeepSeek: the reader gets SCAN_NOTE only when on, and nothing else changes — the
// stored read, the numbers, the opinion's input, the score and the decision are identical; the copy (with the
// payslip's deduction lines, hire date and YTD) goes to document_scan_save only when on, and a failing save
// changes nothing. Made-up people and documents only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { DOCUMENT_SCANS_KEY } from './documentScans.ts';
import { INCOME_DEFINITIONS_KEY } from './incomeDefinitions.ts';
import {
   analyseIncomeDocument,
   type Extracted,
   LEAN_LEND_SWITCH,
   PAYSLIP_LIST_NOTE,
   PAYSLIP_MONTH_SWITCH,
   SCAN_NOTE,
   withoutScanExtras
} from './incomeDocs.ts';

type Call = { table: string; op: string; cols?: string; payload?: unknown; filters: unknown[][]; single?: boolean };

const ID = '00000000-0000-0000-0000-0000000000d1';
const USER = '00000000-0000-0000-0000-0000000000a1';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

/** A fake Supabase client: every query is recorded; `answer` gives its data. */
const fakeSvc = (
   answer: (c: Call) => unknown,
   rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
) => {
   const calls: Call[] = [];
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const from = (table: string) => {
      const c: Call = { table, op: 'select', filters: [] };
      calls.push(c);
      // deno-lint-ignore no-explicit-any
      const b: any = new Proxy(
         {},
         {
            get(_t, prop: string) {
               if (prop === 'then') {
                  const data = answer(c);
                  return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
                     Promise.resolve({ data, error: null, count: 0 }).then(ok, bad);
               }
               if (prop === 'select') return (cols?: string) => (c.op === 'select' ? (c.cols = cols) : null, b);
               if (['update', 'insert', 'upsert', 'delete'].includes(prop))
                  return (payload?: unknown) => ((c.op = prop), (c.payload = payload), b);
               if (prop === 'maybeSingle' || prop === 'single') return () => ((c.single = true), b);
               return (...args: unknown[]) => (c.filters.push([prop, ...args]), b);
            }
         }
      );
      return b;
   };
   const svc = {
      from,
      rpc: (fn: string, args: Record<string, unknown>) => {
         rpcs.push({ fn, args });
         return rpc(fn, args);
      },
      storage: {
         from: () => ({
            download: () => Promise.resolve({ data: new Blob([PNG]), error: null }),
            createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://example.test/x' }, error: null })
         })
      }
   };
   return { svc, calls, rpcs };
};

// A made-up payslip as the reader would give it; the three scan-only keys only when it was asked for them.
const readerReply = (scan: boolean) => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'payslip',
   holder_name: 'Rosa Villanueva',
   institution: 'Bright Bakery Inc',
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   opening_balance: null,
   closing_balance: null,
   payslip: {
      employer: 'Bright Bakery Inc',
      gross_pay: 20000,
      total_deductions: 2150,
      net_pay: 17850,
      deduction_sections: [
         { label: 'Government', amount: 950 },
         { label: 'Loans', amount: 1200 }
      ],
      ...(scan
         ? {
              deduction_lines: [
                 { label: 'SSS Contribution', amount: 450 },
                 { label: 'PhilHealth', amount: 300 },
                 { label: 'Pag-IBIG', amount: 200 },
                 { label: 'SSS Loan', amount: 1200 }
              ],
              hire_date: '2025-03-01',
              ytd_gross: 220000
           }
         : {})
   },
   slips: [{ period_start: '2026-11-01', period_end: '2026-11-30', pay_date: '2026-11-30', gross_pay: 20000, net_pay: 17850 }],
   fields: [{ key: 'position', label: 'Position', value: 'Baker', page: 1, source_text: 'Position: Baker' }],
   transactions: [],
   visual_anomalies: [],
   id_numbers: [{ type: 'sss', value: '34-1234567-8' }]
});
const OPINION = {
   verdict: 'lend',
   note: 'Steady monthly pay from one employer.',
   ask: [],
   repay_chance: 88,
   reasons: ['steady payslip'],
   mismatches: []
};

/** withToday's first line differs across midnight: compare what follows it. */
const afterToday = (system: string) => system.slice(system.indexOf('\n\n') + 2);

const run = async (
   scans: 'on' | 'off',
   rpc: (fn: string) => Promise<{ data: unknown; error: unknown }> = () => Promise.resolve({ data: null, error: null }),
   /** What the shared reader (samplePaper.ts) copies off the photo; the switches it needs are then on. */
   copied?: Record<string, unknown>,
   /** Changes to what the main reader gives. */
   read: Record<string, unknown> = {},
   /** What the second read of the name (secondName.ts) sees on the photo. */
   seenAgain?: string
) => {
   const reads: Array<{ system: string }> = [];
   const opinions: Array<{ system: string; input: string }> = [];
   const answer = (c: Call): unknown => {
      const eq = (col: string) => c.filters.find((f) => f[0] === 'eq' && f[1] === col)?.[2];
      if (c.table === 'income_documents' && c.op === 'select' && c.cols?.startsWith('id, user_id, files'))
         return {
            id: ID,
            user_id: USER,
            files: [{ path: `${USER}/payslip-nov.png`, name: 'payslip-nov.png', mime: 'image/png' }],
            note: null,
            status: 'pending',
            requested_amount: 40,
            requested_repay: 44
         };
      if (c.table === 'users')
         return c.single ? { username: 'rosa_bakes', display_name: 'Rosa V', monthly_income: '18000', market: 'PH' } : [];
      if (c.table === 'kyc_identities') return c.single ? { full_name: 'Rosa Villanueva' } : [];
      if (c.table === 'telegram_bot_settings') {
         if (c.filters.some((f) => f[0] === 'in'))
            return [
               { key: DOCUMENT_SCANS_KEY, value: scans },
               { key: INCOME_DEFINITIONS_KEY, value: 'off' },
               ...(copied ? [{ key: 'sample_papers', value: 'reject' }, { key: 'paper_checks', value: 'on' }] : [])
            ];
         if (eq('key') === LEAN_LEND_SWITCH) return { value: 'on' };
         if (eq('key') === PAYSLIP_MONTH_SWITCH) return { value: 'on' };
         return null;
      }
      return c.single ? null : [];
   };
   const { svc, calls, rpcs } = fakeSvc(answer, (fn) =>
      fn === 'document_scan_save' ? rpc(fn) : Promise.resolve({ data: copied && /gemini/i.test(fn) ? 'k' : null, error: null })
   );
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string, init: RequestInit) => {
      if (seenAgain && init?.body instanceof FormData) return Promise.resolve(Response.json({ page_count: 1, pages: [{ text: seenAgain, finish_reason: 'stop' }] }));
      if (String(url).includes('deepseek')) {
         const body = JSON.parse(String(init.body));
         const system = body.messages[0].content as string;
         let reply: unknown = { questions: [] };
         if (body.model === 'deepseek-flash' && system.includes('You read proof-of-income documents')) {
            reads.push({ system });
            reply = { ...readerReply(system.includes(SCAN_NOTE)), ...read };
         } else if (body.model !== 'deepseek-flash') {
            opinions.push({ system, input: body.messages[1].content });
            reply = OPINION;
         }
         return Promise.resolve(
            new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] }), {
               status: 200
            })
         );
      }
      if (copied && String(url).includes('generativelanguage')) return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(copied) }] } }] }));
      return Promise.resolve(new Response('{"ok":true,"result":{}}', { status: 200 }));
   }) as typeof fetch;
   try {
      const result = await analyseIncomeDocument(svc as never, ID, 'test-key');
      // The copy is saved in the background: let it finish before looking.
      await new Promise((r) => setTimeout(r, 50));
      return { result, reads, opinions, calls, rpcs };
   } finally {
      globalThis.fetch = real;
   }
};

/** The row updates, without the times they were made. */
const updates = (calls: Call[]) =>
   calls
      .filter((c) => c.table === 'income_documents' && c.op === 'update')
      .map((c) => {
         const { analyzed_at: _a, decided_at: _d, ...rest } = c.payload as Record<string, unknown>;
         return rest;
      });
/** The paper checks name each loan from the full read, and the loans block without it. The amounts are the same. */
const sameLoans = (rows: Array<Record<string, unknown>>) =>
   rows.map((u) => JSON.parse(JSON.stringify(u, (k, v) => (k === 'lines' && Array.isArray(v) ? v.map((l) => ({ ...l, label: 'loan' })) : v))) as Record<string, unknown>);
const noTimes = (r: Record<string, unknown>) => {
   const { analyzed_at: _a, decided_at: _d, ...rest } = r;
   return rest;
};
const saves = (rpcs: Array<{ fn: string; args: Record<string, unknown> }>) => rpcs.filter((r) => r.fn === 'document_scan_save');
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({
   name: 'Documents page, setting off: no SCAN_NOTE, no copy, no extra query',
   ...opts,
   fn: async () => {
      const off = await run('off');
      assertEquals(off.reads.length, 1);
      assert(!off.reads[0].system.includes(SCAN_NOTE));
      assert(off.reads[0].system.endsWith(PAYSLIP_LIST_NOTE), 'the payslip_month note, exactly as before');
      assertEquals(saves(off.rpcs), []);
      const stored = updates(off.calls).find((u) => u.extracted)?.extracted as Extracted;
      assertEquals(stored.payslip?.net_pay, 17850);
      assert(!('deduction_lines' in (stored.payslip ?? {})));
   }
});

Deno.test({
   name: 'Documents page, setting on vs off: same stored read, numbers, opinion input, score and decision; only the copy differs',
   ...opts,
   fn: async () => {
      const off = await run('off');
      const on = await run('on');
      // The reader's prompt differs by SCAN_NOTE only, at the end.
      assertEquals(on.reads.length, 1);
      assertEquals(afterToday(on.reads[0].system), afterToday(off.reads[0].system) + SCAN_NOTE);
      // The opinion gets the same input and prompt.
      assertEquals(on.opinions.length, off.opinions.length);
      assert(on.opinions.length > 0);
      assertEquals(
         on.opinions.map((o) => o.input),
         off.opinions.map((o) => o.input)
      );
      assertEquals(
         on.opinions.map((o) => afterToday(o.system)),
         off.opinions.map((o) => afterToday(o.system))
      );
      // Every row update (stored read, metrics, flags, score, verdict, decision) is identical.
      const onUpdates = sameLoans(updates(on.calls));
      assertEquals(onUpdates, sameLoans(updates(off.calls)));
      assertEquals(JSON.stringify(onUpdates), JSON.stringify(sameLoans(updates(off.calls))), 'byte for byte, key order too');
      const done = onUpdates.find((u) => u.status === 'done')!;
      assert(done, 'the check finished');
      assertEquals(typeof done.score, 'number');
      assertEquals(
         [done.verdict, done.decision, done.decided_by],
         ['looks_good', 'approved', 'auto (AI lend)'],
         'a real decision was taken (and is the same)'
      );
      assert(!('deduction_lines' in ((done.extracted as Extracted).payslip ?? {})), "the stored read keeps today's shape");
      assertEquals(sameLoans([noTimes(on.result as Record<string, unknown>)]), sameLoans([noTimes(off.result as Record<string, unknown>)]));
      // Same queries: the setting rides on the settings query that was already made.
      assertEquals(
         on.calls.map((c) => `${c.table}:${c.op}`),
         off.calls.map((c) => `${c.table}:${c.op}`)
      );
      assertEquals(
         on.calls.filter((c) => c.table === 'telegram_bot_settings').length,
         off.calls.filter((c) => c.table === 'telegram_bot_settings').length
      );
      // On: one copy, the whole read.
      const [save] = saves(on.rpcs);
      assertEquals(saves(on.rpcs).length, 1);
      assertEquals(save.args.p_origin, 'income_doc');
      assertEquals(save.args.p_user_id, USER);
      assertEquals(save.args.p_pre_screening_id, null);
      assertEquals(save.args.p_slot, ID);
      assertEquals(save.args.p_paths, [`${USER}/payslip-nov.png`]);
      assertEquals((save.args.p_file_hashes as string[]).length, 1);
      const copy = save.args.p_extracted as Extracted;
      assertEquals(copy.payslip?.deduction_lines?.length, 4);
      assertEquals(copy.payslip?.hire_date, '2025-03-01');
      assertEquals(copy.payslip?.ytd_gross, 220000);
      assertEquals(copy.id_numbers, [], 'ID numbers are never stored');
      assertEquals(withoutScanExtras({ ...copy, id_numbers: [] }), { ...(done.extracted as Extracted) });
   }
});

Deno.test({
   name: 'Documents page, setting on: a failing or throwing save changes nothing',
   ...opts,
   fn: async () => {
      const off = await run('off');
      const failing = await run('on', () => Promise.resolve({ data: null, error: { message: 'boom' } }));
      const throwing = await run('on', () => Promise.reject(new Error('network down')));
      for (const r of [failing, throwing]) {
         assertEquals(JSON.stringify(sameLoans(updates(r.calls))), JSON.stringify(sameLoans(updates(off.calls))));
         assertEquals(sameLoans([noTimes(r.result as Record<string, unknown>)]), sameLoans([noTimes(off.result as Record<string, unknown>)]));
         assertEquals(saves(r.rpcs).length, 1);
      }
   }
});

Deno.test('withoutScanExtras: drops only the three scan keys; a read without them is the same object', () => {
   const plain = {
      payslip: { employer: 'Bright Bakery Inc', gross_pay: 1, total_deductions: 0, net_pay: 1, deduction_sections: [] }
   } as unknown as Extracted;
   assert(withoutScanExtras(plain) === plain);
   const none = { payslip: null } as unknown as Extracted;
   assert(withoutScanExtras(none) === none);
   const full = {
      doc_type: 'payslip',
      payslip: { ...plain.payslip, deduction_lines: [], hire_date: null, ytd_gross: null, rechecked: true }
   } as unknown as Extracted;
   assertEquals(
      JSON.stringify(withoutScanExtras(full)),
      JSON.stringify({ doc_type: 'payslip', payslip: { ...plain.payslip, rechecked: true } })
   );
   assertEquals((full.payslip as Record<string, unknown>).hire_date, null, 'the input is not changed');
});

Deno.test({ name: 'an example address on a payslip: red and held for a person, never turned down, and the AI that asks them things is not told', sanitizeOps: false, sanitizeResources: false, fn: async () => {
   const saved = async (copied: Record<string, unknown>) => {
      const { calls, opinions, rpcs } = await run('off', undefined, { lines: [], company: 'Bright Bakery Inc', paid: null, ...copied });
      const row = calls.filter((c) => c.table === 'income_documents' && c.op === 'update').map((c) => c.payload as Record<string, unknown>).find((p) => Array.isArray(p.flags) && p.doc_checks) as Record<string, unknown>;
      return { row, codes: (row.flags as Array<{ code: string }>).map((f) => f.code), opinions, calls, files: rpcs.filter((r) => r.fn === 'save_file_checks') };
   };
   const bad = await saved({ addresses: ['123 Business Avenue, New York, NY'] });
   // The three lines on the photo itself (fileChecks.ts), saved once and also with document_scans off.
   const lines = (r: typeof bad) => (r.files[0].args.p_rows as Array<Record<string, { state?: string } | string>>).map((f) => [f.path, ...['ai', 'numbers', 'dates'].map((k) => (f[k] as { state?: string } | undefined)?.state)]);
   assertEquals([bad.files.length, lines(bad)[0].slice(1)], [1, ['ok', 'bad', 'ok']]);
   assert(String(lines(bad)[0][0]).includes('/'), 'by its path in storage');
   assert(bad.codes.includes('made_up_paper'));
   assertEquals([bad.row.risk, bad.row.verdict, bad.row.decision ?? null, (bad.row.doc_checks as { hold: string[] }).hold.includes('made_up')], ['red', 'needs_review', null, true]);
   assertEquals(/Business Avenue|template/.test(JSON.stringify([bad.row.questions, bad.opinions.map((o) => o.input)])), false);
   assertEquals(bad.calls.some((c) => c.table === 'users' && c.op === 'update'), false);
   // The same payslip with a real address: no new flag.
   const good = await saved({ addresses: ['12 Mabini St, Cebu'] });
   assertEquals([good.codes.includes('made_up_paper'), (good.row.doc_checks as { hold: string[] }).hold], [false, []]);
   assertEquals(lines(good)[0].slice(1), ['ok', 'ok', 'ok']);
} });

Deno.test({ name: 'an income paper our main reader calls unreadable, with an example address: it stays with the team, in red', sanitizeOps: false, sanitizeResources: false, fn: async () => {
   for (const doc_type of ['other', 'payslip']) {
      const { calls } = await run('off', undefined, { lines: [], addresses: ['123 Business Avenue, New York, NY'], company: null, paid: null }, { readable: false, doc_type, unreadable_reason: 'too small to read', payslip: null, slips: [], fields: [] });
      const rows = calls.filter((c) => c.table === 'income_documents');
      const saved = rows.filter((c) => c.op === 'update').map((c) => c.payload as { flags?: Array<{ code: string; detail: string }>; risk?: string }).find((x) => x.flags?.length);
      assertEquals([doc_type, saved?.risk, saved?.flags?.map((f) => f.code), rows.some((c) => c.op === 'delete')], [doc_type, 'red', ['made_up_paper'], false]);
      assert(saved?.flags?.[0].detail.includes('and no company name'));
   }
} });

Deno.test({ name: 'a payslip from a test page: red and held for a person, never turned down, and the AI that asks them things is not told', sanitizeOps: false, sanitizeResources: false, fn: async () => {
   // The switches are on, the shared reader saw nothing: what the main reader saved is enough.
   const { calls, opinions } = await run('off', undefined, { lines: [], addresses: [], company: 'Bright Bakery Inc', paid: null }, { holder_name: 'TESTING 3 TESTING 3 SAMPLE 3', fields: [{ key: 'employee_no', label: 'Employee No.', value: 'TEST-03', page: 1, source_text: 'Employee No.: TEST-03' }] }, 'Employee Name: TESTING TESTING SAMPLE');
   const row = calls.filter((c) => c.table === 'income_documents' && c.op === 'update').map((c) => c.payload as Record<string, unknown>).find((p) => Array.isArray(p.flags) && p.doc_checks) as Record<string, unknown>;
   assert((row.flags as Array<{ code: string }>).some((f) => f.code === 'made_up_paper'));
   assertEquals([row.risk, row.decision ?? null, (row.doc_checks as { hold: string[] }).hold.includes('made_up')], ['red', null, true]);
   assertEquals(/test name|test number/.test(JSON.stringify([row.questions, opinions.map((o) => o.input)])), false);
   // The ID says Rosa Villanueva: "whose name is TESTING 3?" would tell them what we saw.
   assertEquals((row.extracted as { name_read?: { says: string } }).name_read?.says, 'other');
   assertEquals(/TESTING/.test(JSON.stringify(row.questions ?? [])), false);
} });
