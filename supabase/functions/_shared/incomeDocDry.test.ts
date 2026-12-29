// deno test --no-check -A supabase/functions/_shared/incomeDocDry.test.ts
// The always-dry read (incomeDocDry.ts): a made-up paper, a fake database that refuses every write, a mocked reader.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { DRY_MAX_BYTES, dryAnswer, dryFiles, incomeDocReadDry } from './incomeDocDry.ts';
import { normalizeExtracted } from './incomeDocs.ts';
import { STATEMENT_NOTE } from './statementRead.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const ID = '00000000-0000-4000-8000-0000000000d1';
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 1]);
const b64 = btoa(String.fromCharCode(...JPG));
const svcOf = (settings: Record<string, string>, row: Any = { id: ID, user_id: 'u', files: [{ path: 'u/a.jpg', name: 'a.jpg', mime: 'image/jpeg' }] }) => {
   const seen: string[] = [];
   const table = (name: string) => {
      const data = name === 'telegram_bot_settings' ? Object.entries(settings).map(([key, value]) => ({ key, value })) : row;
      const b: Any = {
         select: () => b, eq: () => b, in: () => b,
         maybeSingle: () => Promise.resolve({ data, error: null }),
         then: (ok: Any, bad: Any) => Promise.resolve({ data, error: null }).then(ok, bad)
      };
      // update, insert, upsert, delete are not there: a write would throw.
      return (seen.push(name), b);
   };
   return { seen, svc: { from: table, rpc: () => Promise.resolve({ data: 'k', error: null }), storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob([JPG], { type: 'image/jpeg' }), error: null }) }) } } as Any };
};
const row = (day: number, amount: number | string | null) => ({ date: `2026-11-0${day}`, description: 'Received from Ana Sample', amount, balance: '1,234.50', source_text: 'Ref 123', reference: '123' });
const reader = (raws: Any[], text = false) => {
   const calls: Any[] = [];
   const read = ((_k: string, files: Any[], opts: Any) => {
      calls.push({ files, opts });
      for (const raw of raws) opts.onRaw(raw, text);
      const doc = { ...normalizeExtracted(raws[raws.length - 1], { refuseCutOff: opts.refuseCutOff, text }), read_by: 'gemini-3.8-flash' };
      return Promise.resolve({ read: { readable: doc.readable, problem: doc.unreadable_reason }, doc });
   }) as Any;
   return { calls, read };
};
const cut = { readable: true, doc_type: 'gcash_history', money_cut_off: true, transactions: [1, 2, 3, 4, 5, 6].map((d) => row(d, null)) };
const good = { readable: true, doc_type: 'gcash_history', money_cut_off: false, transactions: [row(1, 500), row(2, '1,000.00'), row(3, null)] };

Deno.test('a saved send, switch off: read as live reads it, and what the switch would do', async () => {
   const { svc, seen } = svcOf({ statement_photo_reader: 'gemini', document_scans: 'on', payslip_month: 'on', income_definitions: 'on' });
   const { calls, read } = reader([cut]);
   const out = await incomeDocReadDry(svc, ID, 'ds', read);
   assertEquals([out.status, out.readable, out.doc_type, out.read_by, out.money_cut_off, out.rows, out.rows_no_amount, out.would_refuse_cut_off, out.switch_on], [200, true, 'gcash_history', 'gemini-3.8-flash', true, 6, 6, true, false]);
   assertEquals((out.first_rows as Any[]).length, 5);
   assertEquals((out.first_rows as Any[])[0], { date: '2026-11-01', amount: null, balance: 1234.5 });
   assert(!/Ana|Ref|123"/.test(JSON.stringify(out)));
   const { opts, files } = calls[0];
   assertEquals([files.length, files[0].mime, opts.splitAccounts, opts.scan, opts.definitions, !!opts.photoReader, !!opts.note, 'refuseCutOff' in opts], [1, 'image/jpeg', true, true, true, true, true, false]);
   assertEquals(seen, ['income_documents', 'telegram_bot_settings']);
});

Deno.test('switch on, pictures in the body, a good paper, and one cut page among good ones', async () => {
   const { svc, seen } = svcOf({ paper_cut_off: 'on' });
   const files = { files: [{ mime: 'image/webp', base64: b64 }] };
   const bad = await incomeDocReadDry(svc, files, 'ds', reader([cut]).read);
   assertEquals([bad.switch_on, bad.readable, bad.would_refuse_cut_off, bad.rows], [true, false, true, 6]);
   const fine = await incomeDocReadDry(svc, files, 'ds', reader([good]).read);
   assertEquals([fine.readable, fine.money_cut_off, fine.would_refuse_cut_off, fine.rows, fine.rows_no_amount], [true, false, false, 3, 1]);
   assertEquals((await incomeDocReadDry(svc, files, 'ds', reader([good, cut, good]).read)).would_refuse_cut_off, true);
   assertEquals((await incomeDocReadDry(svc, files, 'ds', reader([cut], true).read)).would_refuse_cut_off, false);
   assert(!seen.includes('income_documents'));
});

Deno.test('bad input and a failed read say so', async () => {
   const { svc } = svcOf({});
   const none = reader([]).read;
   assertEquals((await incomeDocReadDry(svc, 'x', 'ds', none)).status, 400);
   assertEquals((await incomeDocReadDry(svc, ID, undefined, none)).status, 500);
   assertEquals((await incomeDocReadDry(svcOf({}, null).svc, ID, 'ds', none)).status, 404);
   const f = { mime: 'image/png', base64: b64 };
   for (const input of [null, {}, { files: [] }, { files: Array(7).fill(f) }, { files: [{ ...f, mime: 'application/pdf' }] }, { files: [{ ...f, base64: '%%' }] }, { files: [{ ...f, base64: '' }] }, { files: [{ ...f, base64: 'A'.repeat(DRY_MAX_BYTES * 1.4) }] }])
      assertEquals(typeof dryFiles(input), 'string');
   const failed = await incomeDocReadDry(svc, { files: [f] }, 'ds', (() => Promise.resolve({ read: { readable: false, problem: 'photo reader: gemini 503' }, doc: null, failed: true })) as Any);
   assertEquals([failed.status, failed.error], [502, 'read failed: photo reader: gemini 503']);
});

Deno.test('signup: the same send, read with the sign-up rules', async () => {
   const { svc } = svcOf({ statement_photo_reader: 'gemini', payslip_month: 'on' });
   const { calls, read } = reader([good]);
   assertEquals((await incomeDocReadDry(svc, { id: ID, signup: true }, 'ds', read)).status, 200);
   assertEquals([calls[0].opts.note, await calls[0].opts.photoReader.dates()], [STATEMENT_NOTE, true]);
   assertEquals((await incomeDocReadDry(svc, { id: 'x', signup: true }, 'ds', read)).status, 400);
});

Deno.test('the bank: said when its name shows, only a guess when it does not', () => {
   const page = (more: Any) => dryAnswer({ raw: { readable: true, doc_type: 'bank_statement', institution: 'Sample Bank', transactions: [row(1, 500)], ...more }, text: false });
   const said = (a: Any) => [a.bank, a.bank_guess];
   assertEquals(said(page({ institution_shown: 'yes' })), ['Sample Bank', null]);
   assertEquals(said(page({ institution_shown: 'no' })), [null, 'Sample Bank']);
   assertEquals(said(page({})), ['Sample Bank', null]);
   assertEquals(said(page({ doc_type: 'gcash_history', institution: 'GCash', institution_shown: 'no' })), ['GCash', null]);
});
