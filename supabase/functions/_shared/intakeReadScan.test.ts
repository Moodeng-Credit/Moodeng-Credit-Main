// deno test --no-lock supabase/functions/_shared/intakeReadScan.test.ts
// The intake card read (check-loan-input prescreen_intake_read) with the document_scans setting off and on: a fake
// database client and a fake DeepSeek (fetch stub) that records the prompt it was sent. Off = the same prompt, the
// same saved read, and no copy kept; on = SCAN_NOTE added, the same saved read, and one full copy kept per read.
// Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { PAYSLIP_LIST_NOTE, SCAN_NOTE } from './incomeDocs.ts';
import { loadIntakeSettings, readIntakeUpload } from './intakeRead.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

const TOKEN = 'b'.repeat(32);
const USER = '00000000-0000-4000-8000-000000000001';
const PS_ID = '20000000-0000-4000-8000-000000000001';

const READ = {
   readable: true,
   unreadable_reason: null,
   doc_type: 'payslip',
   holder_name: 'Maria Santos',
   institution: null,
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-15',
   opening_balance: null,
   closing_balance: null,
   payslip: {
      employer: 'ACME Trading',
      gross_pay: 12000,
      total_deductions: 2250,
      net_pay: 9750,
      deduction_sections: [{ label: 'Government Deductions', amount: 1050 }, { label: 'Loan Deductions', amount: 1200 }],
      deduction_lines: [{ label: 'SSS Contribution', amount: 450 }, { label: 'PhilHealth', amount: 300 }, { label: 'Pag-IBIG', amount: 300 }, { label: 'SSS Loan', amount: 1200 }],
      hire_date: '2025-02-01',
      ytd_gross: 252000
   },
   fields: [],
   transactions: [],
   visual_anomalies: [],
   id_numbers: [{ type: 'sss', value: '05-1234567-8' }]
};

/** A chain that answers whatever is asked of it; awaiting it (or maybeSingle) gives `result`. */
const chain = (result: unknown) => {
   const c: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is', 'not']) c[m] = () => c;
   c.maybeSingle = () => Promise.resolve(result);
   c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
   return c;
};

/** names: the ID check's name and the name typed on the pre-screening (made up). tables = every table queried, in order. */
const fakeSvc = (setting: string | null, names: { kyc?: string | null; typed?: string | null } = {}) => {
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const tables: string[] = [];
   const svc = {
      from: (table: string) => {
         tables.push(table);
         if (table === 'pre_screenings') return chain({ data: { id: PS_ID, status: 'open', intake_flow: true, name: names.typed ?? null }, error: null });
         if (table === 'telegram_bot_settings') return chain({ data: setting === null ? [] : [{ key: 'document_scans', value: setting }], error: null });
         if (table === 'kyc_identities') return chain({ data: names.kyc ? { full_name: names.kyc } : null, error: null });
         if (table === 'document_scans' || table === 'income_documents') return chain({ data: [], error: null });
         throw new Error(`unexpected table ${table}`);
      },
      storage: { from: () => ({ download: async () => ({ data: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' }), error: null }) }) },
      rpc: (fn: string, args: Record<string, unknown>) => {
         rpcs.push({ fn, args });
         return Promise.resolve({ data: fn === 'document_scan_save' ? 'scan-id' : { ok: true }, error: null });
      }
   };
   return { svc, rpcs, tables };
};

/** Run one proof-card read with DeepSeek faked; returns the system prompts sent, the RPCs and the reply. */
const run = async (setting: string | null, names: { kyc?: string | null; typed?: string | null } = {}, read: unknown = READ) => {
   const { svc, rpcs, tables } = fakeSvc(setting, names);
   const systems: string[] = [];
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      systems.push(body.messages[0].content);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(read) }, finish_reason: 'stop' }] }), { status: 200 });
   }) as typeof fetch;
   try {
      const reply = await readIntakeUpload(svc as never, USER, TOKEN, 'proof', [`${TOKEN}/intake-proof-1.png`], 'test-key');
      // Let the background save finish.
      await new Promise((r) => setTimeout(r, 20));
      return { systems, rpcs, reply, tables };
   } finally {
      globalThis.fetch = realFetch;
   }
};

Deno.test('intake read, setting off (or missing): the prompt and the saved read are exactly as before, nothing kept', async () => {
   const off = await run('off');
   const missing = await run(null);
   assertEquals(off.systems.length, 1);
   assert(off.systems[0].includes(PAYSLIP_LIST_NOTE));
   assert(!off.systems[0].includes(SCAN_NOTE));
   assertEquals(off.systems, missing.systems);
   assertEquals(off.rpcs.map((r) => r.fn), ['intake_save_read']);
   // Exactly today's queries: no name lookup with the setting off.
   assertEquals(off.tables, ['pre_screenings', 'telegram_bot_settings']);
   assertEquals(missing.tables, ['pre_screenings', 'telegram_bot_settings']);
   assertEquals(JSON.stringify(off.reply), JSON.stringify(missing.reply));
});

Deno.test('intake read, setting on: SCAN_NOTE appended last, same saved read, the full copy kept once', async () => {
   const off = await run('off');
   const on = await run('on');
   assertEquals(on.systems.length, 1);
   // The prompt is exactly today's plus SCAN_NOTE (the date wrapper is the same on both runs on the same day).
   assertEquals(on.systems[0].replace(SCAN_NOTE, ''), off.systems[0]);
   assertEquals(on.systems[0].split(SCAN_NOTE).length, 2);
   // What the card and the borrower get is unchanged.
   assertEquals(JSON.stringify(on.reply), JSON.stringify(off.reply));
   assertEquals(JSON.stringify(on.rpcs.find((r) => r.fn === 'intake_save_read')), JSON.stringify(off.rpcs.find((r) => r.fn === 'intake_save_read')));
   const saves = on.rpcs.filter((r) => r.fn === 'document_scan_save');
   assertEquals(saves.length, 1);
   const a = saves[0].args as Record<string, unknown> & { p_extracted: Record<string, unknown> & { payslip: Record<string, unknown> }; p_facts: { payslip: { deductions: Array<{ kind: string }>; hire_date: string } } };
   assertEquals([a.p_origin, a.p_slot, a.p_user_id, a.p_pre_screening_id, a.p_paths], ['intake_card', 'proof', USER, PS_ID, [`${TOKEN}/intake-proof-1.png`]]);
   assertEquals(a.p_extracted.id_numbers, []);
   assertEquals((a.p_extracted.payslip.deduction_lines as unknown[]).length, 4);
   assertEquals(a.p_facts.payslip.deductions.map((d) => d.kind), ['tax_contribution', 'tax_contribution', 'tax_contribution', 'loan_advance']);
   assertEquals(a.p_facts.payslip.hire_date, '2025-02-01');
   assertEquals((a.p_file_hashes as string[]).length, 1);
});

Deno.test('intake read, our reader down (no AI credit): saved as failed, never as a file we could not read', async () => {
   const { svc, rpcs } = fakeSvc('off');
   const realFetch = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(new Response('Insufficient Balance', { status: 402 }))) as typeof fetch;
   try {
      const reply = (await readIntakeUpload(svc as never, USER, TOKEN, 'proof', [`${TOKEN}/intake-proof-1.png`], 'test-key')) as { read: { status: string } };
      assertEquals(reply.read.status, 'failed');
      assertEquals((rpcs[0].args.p_read as { status: string }).status, 'failed');
   } finally {
      globalThis.fetch = realFetch;
   }
});

Deno.test('loadIntakeSettings: one query; unreadable = seeds and off', async () => {
   assertEquals((await loadIntakeSettings(fakeSvc('on').svc as never)).scans, true);
   assertEquals((await loadIntakeSettings(fakeSvc('off').svc as never)).scans, false);
   const broken = { from: () => ({ select: () => ({ in: () => Promise.reject(new Error('down')) }) }) };
   const s = await loadIntakeSettings(broken as never);
   assertEquals(s.scans, false);
   assert(s.lists.merchants.length > 0);
});

// A GCash history with the borrower's own top-up sent under their name (made-up people), and no name printed on it:
// only the account's real name can tell that row is their own money.
const HISTORY = {
   ...READ,
   doc_type: 'gcash_history',
   holder_name: null,
   payslip: null,
   id_numbers: [],
   transactions: [
      { date: '2026-11-05', amount: 4000, description: 'Received GCash from LIZA MARQUEZ', balance: null, page: 1, source_text: '' },
      { date: '2026-11-15', amount: 9000, description: 'Received GCash from ACME Trading', balance: null, page: 1, source_text: '' }
   ]
};

Deno.test('intake read, setting on: the copy gets the real name (ID check first, else a 2-word typed name)', async () => {
   const kyc = await run('on', { kyc: 'Liza Marquez', typed: 'liza' }, HISTORY);
   assertEquals(kyc.tables.slice(0, 2), ['pre_screenings', 'telegram_bot_settings']);
   // After those, the paper checks look at the ID name too, and for the same file from another account.
   assertEquals([...kyc.tables.slice(2, 4)].sort(), ['kyc_identities', 'pre_screenings']);
   const facts = (r: Awaited<ReturnType<typeof run>>) =>
      (r.rpcs.find((x) => x.fn === 'document_scan_save')!.args as { p_facts: { cash_in: Array<{ php: number }>; top_in: Array<{ php: number }> } }).p_facts;
   // Her own 4,000 is a cash-in, not money from someone else.
   assertEquals(facts(kyc).cash_in.map((c) => c.php), [4000]);
   assertEquals(facts(kyc).top_in.map((c) => c.php), [9000]);
   // No ID check yet: the typed name counts when it has 2+ words.
   const typed = await run('on', { kyc: null, typed: 'Liza Marquez' }, HISTORY);
   assertEquals(facts(typed).cash_in.map((c) => c.php), [4000]);
   // A one-word typed name is not a real name: wording only, so the 4,000 stays someone else's money.
   const oneWord = await run('on', { kyc: null, typed: 'Liza' }, HISTORY);
   assertEquals(facts(oneWord).cash_in, []);
   assertEquals(facts(oneWord).top_in.map((c) => c.php), [9000, 4000]);
   // The card the borrower sees is the same whatever the name.
   assertEquals(JSON.stringify(kyc.reply), JSON.stringify(oneWord.reply));
});

Deno.test('intake read, setting on: a name lookup that fails still keeps the copy (no name) and the read', async () => {
   const { svc, rpcs } = fakeSvc('on');
   const broken = { ...svc, from: (t: string) => (t === 'kyc_identities' ? (() => { throw new Error('down'); })() : svc.from(t)) };
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(HISTORY) }, finish_reason: 'stop' }] }), { status: 200 })) as typeof fetch;
   try {
      const reply = await readIntakeUpload(broken as never, USER, TOKEN, 'gcash', [`${TOKEN}/intake-gcash-1.png`], 'test-key');
      await new Promise((r) => setTimeout(r, 20));
      assertEquals(reply.ok, true);
      assertEquals(rpcs.filter((r) => r.fn === 'document_scan_save').length, 1);
   } finally {
      globalThis.fetch = realFetch;
   }
});
