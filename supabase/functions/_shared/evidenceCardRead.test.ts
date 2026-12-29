// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/evidenceCardRead.test.ts
// EVIDENCE dashboard cards (check-loan-input evidence_card_read): the electric bill and GScore an approved borrower sends
// from the dashboard. Fake dependencies (no database, no DeepSeek). The gate decides first; a file it turns away is
// deleted unread; a read is written by the server only; the reply never carries the GScore number, amounts or flags.
// Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   billEvidenceValue,
   billFacts,
   billNameIs,
   billSaves,
   cardPathOk,
   evidenceCardDeps,
   type EvidenceCardDeps,
   isNoFile,
   MEDICAL_PAPER_NOTE,
   mimeOf,
   readEvidenceCard,
   RENT_PAPER_NOTE,
   rentAmount,
   rentPaperFacts,
   rentPaperKind
} from './evidenceCardRead.ts';
import { EVIDENCE_CARD_KINDS } from './evidenceCardRead.ts';
import type { Extracted, IncomeProofRead } from './incomeDocs.ts';
import { INTERVIEW_KINDS } from './intakeInterviewWire.ts';
import { STATEMENT_KINDS } from './statementRead.ts';

const USER = '00000000-0000-4000-8000-0000000000c3';
const OTHER = '00000000-0000-4000-8000-0000000000c4';
const BILL_PATH = `${USER}/evidence/bill-1b2c3d4e-0000-4000-8000-000000000001.jpg`;
const GS_PATH = `${USER}/evidence/gscore-1b2c3d4e-0000-4000-8000-000000000002.png`;

const proofRead = (over: Partial<IncomeProofRead> = {}): IncomeProofRead => ({
   readable: true,
   problem: null,
   doc_type: 'other',
   holder_name: 'Maria Test Santos',
   institution: 'Sample Electric Co',
   currency: 'PHP',
   period_start: null,
   period_end: null,
   months_covered: null,
   transactions: 0,
   monthly_in: null,
   monthly_income_usd: null,
   net_pay: null,
   warnings: [],
   ...over
});
const billDoc = (fields: Array<[string, string]>, institution: string | null = 'Sample Electric Co') =>
   ({ fields: fields.map(([key, value]) => ({ key, value, page: 1 })), institution }) as unknown as Extracted;

type Log = {
   calls: string[];
   saves: Array<{ key: string; claim: string; value: Record<string, unknown> }>;
   finished: Array<[number, boolean | 'failed']>;
   removed: string[];
   forgotten: number[];
};
const fakeDeps = (o: {
   gate?: { ok: boolean; id?: number; reason?: string };
   call?: { ok: boolean; reason?: string };
   file?: { mime: string } | 'missing' | null;
   bill?: { read: IncomeProofRead; doc: Extracted | null } | null;
   gscore?: unknown;
   saveOk?: boolean;
   onFile?: Record<string, unknown> | null | 'failed';
   names?: { id: string | null; profile: string | null };
}): { deps: EvidenceCardDeps; log: Log } => {
   const log: Log = { calls: [], saves: [], finished: [], removed: [], forgotten: [] };
   const deps: EvidenceCardDeps = {
      begin: (u, c, p) => {
         log.calls.push(`begin:${u}:${c}:${p}`);
         return Promise.resolve(o.gate ?? { ok: true, id: 7 });
      },
      call: (u) => {
         log.calls.push(`call:${u}`);
         return Promise.resolve(o.call ?? { ok: true });
      },
      download: (p) => {
         log.calls.push(`download:${p}`);
         const f = o.file === undefined ? { mime: 'image/jpeg' } : o.file;
         return Promise.resolve(f === 'missing' ? f : f ? { name: 'x', mime: f.mime, bytes: new Uint8Array([1, 2, 3]) } : null);
      },
      remove: (p) => {
         log.removed.push(p);
         return Promise.resolve();
      },
      forget: (id) => {
         log.forgotten.push(id);
         return Promise.resolve();
      },
      readBill: (_u, _p, _f, opts) => {
         log.calls.push(opts?.rent ? 'readBill:rent' : opts?.medical ? 'readBill:medical' : 'readBill');
         return Promise.resolve(o.bill === undefined ? null : o.bill);
      },
      readGscore: () => {
         log.calls.push('readGscore');
         return Promise.resolve(o.gscore === undefined ? null : o.gscore);
      },
      finish: (id, readable) => {
         log.finished.push([id, readable]);
         return Promise.resolve();
      },
      save: (_u, claim, key, value) => {
         log.saves.push({ key, claim, value });
         return Promise.resolve(o.saveOk ?? true);
      },
      billOnFile: () => Promise.resolve(o.onFile ?? null),
      ownNames: () => Promise.resolve(o.names ?? { id: 'Maria Test Santos', profile: null }),
      today: () => '2026-12-07'
   };
   return { deps, log };
};

Deno.test('the path must be the caller’s own folder, this card, a safe name', () => {
   assert(cardPathOk(USER, 'bill', BILL_PATH));
   assert(cardPathOk(USER, 'gscore', GS_PATH));
   // The loan form's prescription upload (src/lib/evidence/cardSend.ts uploadSendFile purpose 'medical').
   assert(cardPathOk(USER, 'bill', `${USER}/evidence/bill-med-0b6f2c1e-4a8d-4c55-9a8e-2f0d1c3b4a5e.jpg`));
   assert(!cardPathOk(OTHER, 'bill', BILL_PATH));
   assert(!cardPathOk(USER, 'gscore', BILL_PATH));
   assert(!cardPathOk(USER, 'bill', `${USER}/evidence/bill-../../x.jpg`));
   assert(!cardPathOk(USER, 'bill', `${USER}/evidence/bill-abc.exe`));
   assert(!cardPathOk(USER, 'bill', `${USER}/bill-abc.jpg`));
   assert(!cardPathOk(USER, 'bill', 42));
});

Deno.test('mime: storage first, else the name', () => {
   assertEquals(mimeOf('image/png', 'a.jpg'), 'image/png');
   assertEquals(mimeOf('application/octet-stream', 'a.pdf'), 'application/pdf');
   assertEquals(mimeOf(null, 'a.webp'), 'image/webp');
   assertEquals(mimeOf('', 'a.jpg'), 'image/jpeg');
});

Deno.test('bill facts: a bill needs an amount due or a due date; the name, biller and lateness as printed', () => {
   const f = billFacts(
      proofRead(),
      billDoc([
         ['amount_due', '1,845.50'],
         ['due_date', '2026-12-15'],
         ['months_late', '0'],
         ['account_name', 'Maria T. Santos']
      ])
   );
   assertEquals(f, {
      readable: true,
      name: 'Maria T. Santos',
      amount_due: 1845.5,
      due_date: '2026-12-15',
      biller: 'Sample Electric Co',
      months_late: 0,
      this_month: null,
      unpaid_before: null
   });
   // Older months in it: the two parts are kept as printed, next to the total
   const old = billFacts(
      proofRead(),
      billDoc([
         ['amount_due', '9,400.00'],
         ['months_late', '3'],
         ['this_month', '1,900.40'],
         ['unpaid_before', '7,499.60']
      ])
   );
   assertEquals([old.amount_due, old.this_month, old.unpaid_before], [9400, 1900.4, 7499.6]);
   const kept = billEvidenceValue(BILL_PATH, old, '2026-12-07');
   assertEquals([kept?.this_month, kept?.unpaid_before, kept?.months_late], [1900.4, 7499.6, 3]);
   // Readable but nothing a bill shows: not a bill
   assertEquals(billFacts(proofRead(), billDoc([])).readable, false);
   // Unreadable
   assertEquals(billFacts(proofRead({ readable: false }), billDoc([['amount_due', '900']])).readable, false);
   // No account name printed: the reader's holder name
   assertEquals(billFacts(proofRead(), billDoc([['due_date', '2026-12-20']])).name, 'Maria Test Santos');
   // A due date that is not a date is dropped
   assertEquals(
      billFacts(
         proofRead(),
         billDoc([
            ['amount_due', '500'],
            ['due_date', 'soon']
         ])
      ).due_date,
      null
   );
   assertEquals(billEvidenceValue(BILL_PATH, billFacts(proofRead(), billDoc([])), '2026-12-07'), null);
});

Deno.test('bill read: gate, download, the sign-up bill reader, the record written by the server; reply has no numbers', async () => {
   const { deps, log } = fakeDeps({
      bill: {
         read: proofRead(),
         doc: billDoc([
            ['amount_due', '1200'],
            ['due_date', '2026-12-18']
         ])
      }
   });
   const r = await readEvidenceCard(deps, USER, { kind: 'evidence_card_read', card: 'bill', path: BILL_PATH });
   assertEquals(r, { ok: true, readable: true, reason: 'read' });
   assertEquals(log.calls, [`begin:${USER}:bill:${BILL_PATH}`, `download:${BILL_PATH}`, 'readBill']);
   assertEquals(log.saves.length, 1);
   assertEquals(log.saves[0].key, 'bills:bill');
   assertEquals(log.saves[0].claim, 'bills');
   assertEquals(log.saves[0].value.status, 'read');
   assertEquals(log.saves[0].value.readable, true);
   assertEquals(log.saves[0].value.amount_due, 1200);
   assertEquals(log.saves[0].value.due_date, '2026-12-18');
   assertEquals(log.saves[0].value.biller, 'Sample Electric Co');
   assertEquals(log.saves[0].value.path, BILL_PATH);
   assertEquals(log.finished, [[7, true]]);
   assertEquals(Object.keys(r).sort(), ['ok', 'readable', 'reason']);
});

Deno.test('bill that is not a bill, or unreadable: no record, a try that counts', async () => {
   const notBill = fakeDeps({ bill: { read: proofRead(), doc: billDoc([]) } });
   assertEquals(await readEvidenceCard(notBill.deps, USER, { card: 'bill', path: BILL_PATH }), {
      ok: true,
      readable: false,
      reason: 'not_bill'
   });
   assertEquals(notBill.log.saves, []);
   assertEquals(notBill.log.finished, [[7, false]]);
   const blurry = fakeDeps({ bill: { read: proofRead({ readable: false }), doc: null } });
   assertEquals(await readEvidenceCard(blurry.deps, USER, { card: 'bill', path: BILL_PATH }), {
      ok: true,
      readable: false,
      reason: 'unreadable'
   });
   const noAi = fakeDeps({ bill: null });
   assertEquals(await readEvidenceCard(noAi.deps, USER, { card: 'bill', path: BILL_PATH }), {
      ok: true,
      readable: false,
      reason: 'failed'
   });
   assertEquals(blurry.log.finished, [[7, false]]);
   assertEquals(noAi.log.finished, [[7, 'failed']]);
});

Deno.test('GScore read: the same debts:gscore row sign-up writes; the number never comes back', async () => {
   const { deps, log } = fakeDeps({
      file: { mime: 'image/png' },
      gscore: { is_gscore_screen: true, score: 712, has_gcredit: true, gcredit_limit: 5000, gcredit_used: 1200, extra: 'x' }
   });
   const r = await readEvidenceCard(deps, USER, { card: 'gscore', path: GS_PATH });
   assertEquals(r, { ok: true, readable: true, reason: 'read' });
   assertEquals(log.saves, [
      {
         key: 'debts:gscore',
         claim: 'debts',
         value: { status: 'read', score: 712, has_gcredit: true, gcredit_limit: 5000, gcredit_used: 1200 }
      }
   ]);
   assert(!JSON.stringify(r).includes('712'));
   assertEquals(log.finished, [[7, true]]);
});

Deno.test('GScore: not the GScore screen, or not a picture = no record', async () => {
   const other = fakeDeps({ file: { mime: 'image/png' }, gscore: { is_gscore_screen: false, score: null } });
   assertEquals(await readEvidenceCard(other.deps, USER, { card: 'gscore', path: GS_PATH }), {
      ok: true,
      readable: false,
      reason: 'not_gscore'
   });
   assertEquals(other.log.saves, []);
   const pdf = fakeDeps({ file: { mime: 'application/pdf' } });
   assertEquals(await readEvidenceCard(pdf.deps, USER, { card: 'gscore', path: GS_PATH }), {
      ok: true,
      readable: false,
      reason: 'not_gscore'
   });
   assert(!pdf.log.calls.includes('readGscore'));
   assertEquals(pdf.log.finished, [[7, false]]);
});

Deno.test('the gate: off or over the limit = nothing read, the file deleted; a bad path is refused before the gate', async () => {
   for (const reason of ['off', 'limit']) {
      const { deps, log } = fakeDeps({ gate: { ok: false, reason } });
      const r = await readEvidenceCard(deps, USER, { card: 'bill', path: BILL_PATH });
      assertEquals(r, { ok: false, readable: false, reason: reason as 'off' | 'limit' });
      assertEquals(log.removed, [BILL_PATH]);
      assertEquals(log.calls, [`begin:${USER}:bill:${BILL_PATH}`]);
      assertEquals(log.saves, []);
   }
   const bad = fakeDeps({});
   assertEquals(await readEvidenceCard(bad.deps, USER, { card: 'bill', path: `${OTHER}/evidence/bill-abc.jpg` }), {
      ok: false,
      readable: false,
      reason: 'bad_path'
   });
   assertEquals(bad.log.calls, []);
   assertEquals(bad.log.removed, []);
   assertEquals((await readEvidenceCard(bad.deps, USER, { card: 'selfie', path: BILL_PATH })).reason, 'bad_request');
});

Deno.test('"Show it to us in your call": GScore only, written by the server (refused = not ok)', async () => {
   const ok = fakeDeps({});
   assertEquals(await readEvidenceCard(ok.deps, USER, { card: 'gscore', call: true }), { ok: true, readable: false, reason: 'call' });
   assertEquals(ok.log.calls, [`call:${USER}`]);
   const off = fakeDeps({ call: { ok: false, reason: 'off' } });
   assertEquals(await readEvidenceCard(off.deps, USER, { card: 'gscore', call: true }), {
      ok: false,
      readable: false,
      reason: 'off'
   });
   const bill = fakeDeps({});
   assertEquals((await readEvidenceCard(bill.deps, USER, { card: 'bill', call: true })).reason, 'bad_request');
   assertEquals(bill.log.calls, []);
});

Deno.test('never throws: a dependency that breaks = our failure, not a bad photo', async () => {
   const { deps, log } = fakeDeps({});
   deps.download = () => Promise.reject(new Error('boom'));
   assertEquals(await readEvidenceCard(deps, USER, { card: 'bill', path: BILL_PATH }), { ok: true, readable: false, reason: 'failed' });
   assertEquals(log.finished, [[7, 'failed']]);
   // Even marking it breaks: still an answer.
   deps.finish = () => Promise.reject(new Error('boom'));
   assertEquals((await readEvidenceCard(deps, USER, { card: 'bill', path: BILL_PATH })).reason, 'failed');
});

Deno.test('our failure on any card (no file, no AI, not saved): marked failed, the file kept, never a bad photo', async () => {
   const bill = billDoc([
      ['amount_due', '900'],
      ['paper_kind', 'receipt']
   ]);
   const good = { file: { mime: 'image/png' }, bill: { read: proofRead(), doc: bill }, gscore: { is_gscore_screen: true, score: 600 } };
   const ways = { 'no file': { ...good, file: null }, 'no AI': { file: { mime: 'image/png' } }, 'not saved': { ...good, saveOk: false } };
   for (const [card, path] of [
      ['bill', BILL_PATH],
      ['gscore', GS_PATH],
      ['rent', `${USER}/evidence/rent-1b2c3d4e-0000-4000-8000-000000000009.jpg`]
   ])
      for (const [way, o] of Object.entries(ways)) {
         const { deps, log } = fakeDeps(o);
         assertEquals(
            await readEvidenceCard(deps, USER, { card, path }),
            { ok: true, readable: false, reason: 'failed' },
            `${card}: ${way}`
         );
         assertEquals(log.finished, [[7, 'failed']], `${card}: ${way}`);
         assertEquals(log.removed, [], `${card}: ${way}`);
      }
});

Deno.test('a path nothing was uploaded to: no try used up, nobody waits for it, "it didn\'t send"', async () => {
   const { deps, log } = fakeDeps({ file: 'missing' });
   assertEquals(await readEvidenceCard(deps, USER, { card: 'bill', path: BILL_PATH }), { ok: false, readable: false, reason: 'failed' });
   assertEquals([log.finished, log.forgotten, log.removed], [[], [7], []]);
   assert(isNoFile({ message: 'Object not found' }));
   for (const message of ['Bucket not found', 'HTTP 500 error', 'fetch failed', '', undefined])
      assert(!isNoFile({ message }), String(message));
});

/** One card read with the REAL dependencies: a fake database, a fake storage and a fake network for the AI. */
const realRead = async (
   card: string,
   o: { ai: () => Response; file?: Uint8Array<ArrayBuffer>; mime?: string; storageError?: string; purpose?: string }
) => {
   const wrote: unknown[] = [];
   const chain = (table: string): unknown =>
      new Proxy(() => undefined, {
         get: (_t, k) => {
            if (k === 'then') return (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(r);
            return (v?: unknown) => {
               if (table === 'evidence_card_attempts' && (k === 'update' || k === 'delete')) wrote.push(k === 'delete' ? 'deleted' : v);
               return chain(table);
            };
         }
      });
   const ext = o.mime === 'application/pdf' ? 'pdf' : 'png';
   const svc = {
      rpc: () => Promise.resolve({ data: { ok: true, id: 7 }, error: null }),
      from: chain,
      storage: {
         from: () => ({
            download: () =>
               Promise.resolve(
                  o.storageError
                     ? { data: null, error: { message: o.storageError } }
                     : { data: new Blob([o.file ?? new Uint8Array([137, 80, 78, 71])], { type: o.mime ?? 'image/png' }), error: null }
               )
         })
      }
   };
   const real = globalThis.fetch;
   globalThis.fetch = (() => new Promise((ok) => ok(o.ai()))) as never;
   try {
      const path = `${USER}/evidence/${card}-1b2c3d4e-0000-4000-8000-000000000009.${ext}`;
      const reply = await readEvidenceCard(evidenceCardDeps(svc as never, 'k'), USER, {
         card,
         path,
         ...(o.purpose ? { purpose: o.purpose } : {})
      });
      return { reply, wrote };
   } finally {
      globalThis.fetch = real;
   }
};
const aiDown: Record<string, () => Response> = {
   overloaded: () => new Response('overloaded', { status: 503 }),
   'no credit': () => new Response('{"error":"Insufficient Balance"}', { status: 402 }),
   network: () => {
      throw new TypeError('network');
   },
   'no usable answer': () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'sorry' }, finish_reason: 'stop' }], usage: {} }))
};
Deno.test({
   name: 'the AI is down (the real reader, a fake network): our failure on every card, never "a bad photo"',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      for (const [how, ai] of Object.entries(aiDown))
         for (const [card, purpose] of [['bill'], ['bill', 'medical'], ['rent'], ['gscore']]) {
            const { reply, wrote } = await realRead(card, { ai, purpose });
            assertEquals(reply, { ok: true, readable: false, reason: 'failed' }, `${card} ${purpose ?? ''}: ${how}`);
            assertEquals(wrote, [{ failed: true }], `${card} ${purpose ?? ''}: ${how}`);
         }
   }
});
Deno.test({
   name: 'their side stays theirs with the real reader: a locked PDF, a photo the AI cannot read, no file at all',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const locked = new TextEncoder().encode('%PDF-1.7\ntrailer\n<< /Root 1 0 R /Encrypt 5 0 R >>\n%%EOF');
      const pdf = await realRead('bill', { ai: aiDown.overloaded, file: locked, mime: 'application/pdf' });
      assertEquals([pdf.reply.reason, pdf.wrote], ['unreadable', [{ readable: false }]]);
      const blurry = () =>
         new Response(
            JSON.stringify({
               choices: [
                  { message: { content: '{"readable":false,"unreadable_reason":"Too dark","doc_type":"other"}' }, finish_reason: 'stop' }
               ],
               usage: {}
            })
         );
      const photo = await realRead('bill', { ai: blurry });
      assertEquals([photo.reply.reason, photo.wrote], ['unreadable', [{ readable: false }]]);
      const broken = await realRead('bill', { ai: blurry, file: new TextEncoder().encode('not a pdf at all'), mime: 'application/pdf' });
      assertEquals([broken.reply.reason, broken.wrote], ['unreadable', [{ readable: false }]]);
      const none = await realRead('bill', { ai: blurry, storageError: 'Object not found' });
      assertEquals([none.reply, none.wrote], [{ ok: false, readable: false, reason: 'failed' }, ['deleted']]);
      const storageDown = await realRead('bill', { ai: blurry, storageError: 'HTTP 500 error' });
      assertEquals([storageDown.reply.ok, storageDown.wrote], [true, [{ failed: true }]]);
   }
});

Deno.test('what finish writes: failed leaves readable empty', async () => {
   const patches: unknown[] = [];
   const svc = {
      from: () => ({
         update: (patch: unknown) => {
            patches.push(patch);
            return { eq: () => Promise.resolve({ error: null }) };
         }
      })
   };
   const deps = evidenceCardDeps(svc as never, undefined);
   for (const how of [true, false, 'failed'] as const) await deps.finish(1, how);
   assertEquals(patches, [{ readable: true }, { readable: false }, { failed: true }]);
});

Deno.test('the new kind is its own: no existing kind is taken over (check-loan-input dispatch)', () => {
   assertEquals([...EVIDENCE_CARD_KINDS], ['evidence_card_read']);
   for (const k of EVIDENCE_CARD_KINDS) {
      assert(!INTERVIEW_KINDS.has(k));
      assert(!STATEMENT_KINDS.has(k));
      assert(!k.startsWith('prescreen_'));
      assert(!['reason', 'profession', 'situation'].includes(k));
   }
});

Deno.test(
   'medical paper (papers rule): a prescription with no amount is readable, kept as need:loan_paper, never as the bill',
   async () => {
      const prescription = {
         read: proofRead({ institution: 'Sample Clinic' }),
         doc: billDoc([['paper_kind', 'prescription']], 'Sample Clinic')
      };
      const med = fakeDeps({ bill: prescription });
      assertEquals(await readEvidenceCard(med.deps, USER, { card: 'bill', path: BILL_PATH, purpose: 'medical' }), {
         ok: true,
         readable: true,
         reason: 'read'
      });
      assertEquals(med.log.calls.at(-1), 'readBill:medical');
      assertEquals(med.log.saves.length, 1);
      assertEquals(med.log.saves[0].key, 'need:loan_paper');
      assertEquals(med.log.saves[0].claim, 'need');
      assertEquals(med.log.saves[0].value.kind, 'prescription');
      assertEquals(med.log.saves[0].value.amount_due, null);
      assertEquals(med.log.finished, [[7, true]]);
      // Hospital bill and pharmacy receipt: readable too (with or without an amount).
      for (const [kind, fields] of [
         [
            'hospital',
            [
               ['paper_kind', 'hospital'],
               ['amount_due', '18500']
            ]
         ],
         ['pharmacy', [['paper_kind', 'Pharmacy']]]
      ] as Array<[string, Array<[string, string]>]>) {
         const f = fakeDeps({ bill: { read: proofRead(), doc: billDoc(fields) } });
         assertEquals((await readEvidenceCard(f.deps, USER, { card: 'bill', path: BILL_PATH, purpose: 'medical' })).reason, 'read');
         assertEquals(f.log.saves[0].value.kind, kind);
      }
      // The same prescription without the medical purpose: the electricity-bill rule, not a bill (as before).
      const plain = fakeDeps({ bill: prescription });
      assertEquals((await readEvidenceCard(plain.deps, USER, { card: 'bill', path: BILL_PATH })).reason, 'not_bill');
      assertEquals(plain.log.calls.at(-1), 'readBill');
      assertEquals(plain.log.saves, []);
      // A random photo read as "other" with nothing on it: still not a bill.
      const other = fakeDeps({ bill: { read: proofRead(), doc: billDoc([['paper_kind', 'other']]) } });
      assertEquals((await readEvidenceCard(other.deps, USER, { card: 'bill', path: BILL_PATH, purpose: 'medical' })).reason, 'not_bill');
      assertEquals(other.log.saves, []);
      // A utility bill sent for a medical loan: readable, kept as the medical paper with kind utility.
      const util = fakeDeps({
         bill: {
            read: proofRead(),
            doc: billDoc([
               ['paper_kind', 'utility'],
               ['amount_due', '900']
            ])
         }
      });
      assertEquals((await readEvidenceCard(util.deps, USER, { card: 'bill', path: BILL_PATH, purpose: 'medical' })).reason, 'read');
      assertEquals([util.log.saves[0].key, util.log.saves[0].value.kind], ['need:loan_paper', 'other']);
      assertEquals(billFacts(proofRead(), billDoc([['paper_kind', 'prescription']])).readable, false);
      assertEquals(MEDICAL_PAPER_NOTE.includes('prescription') && MEDICAL_PAPER_NOTE.includes('never guess'), true);
   }
);

const RENT_PATH = `${USER}/evidence/rent-1b2c3d4e-0000-4000-8000-000000000009.jpg`;
Deno.test('a rent receipt: its own card and key, never the bill on file; the reply has no numbers or names', async () => {
   const { deps, log } = fakeDeps({
      bill: {
         read: proofRead({ holder_name: null }),
         doc: billDoc([
            ['paper_kind', 'Receipt'],
            ['rent_amount', '3,500'],
            ['paper_date', '2026-12-02'],
            ['account_name', 'Maria Test Santos']
         ])
      }
   });
   const r = await readEvidenceCard(deps, USER, { card: 'rent', path: RENT_PATH });
   assertEquals(r, { ok: true, readable: true, reason: 'read' });
   assertEquals(log.calls, [`begin:${USER}:rent:${RENT_PATH}`, `download:${RENT_PATH}`, 'readBill:rent']);
   assertEquals(log.saves, [
      {
         key: 'bills:rent_paper',
         claim: 'bills',
         value: {
            status: 'read',
            readable: true,
            kind: 'receipt',
            amount: 3500,
            dated_on: '2026-12-02',
            name: 'Maria Test Santos',
            path: RENT_PATH,
            read_on: '2026-12-07',
            model: log.saves[0].value.model
         }
      }
   ]);
   assertEquals(log.finished, [[7, true]]);
});

Deno.test('rent: a utility bill, an unreadable photo, no AI = nothing kept, a try that counts; a bill path is refused', async () => {
   const bill = fakeDeps({
      bill: {
         read: proofRead(),
         doc: billDoc([
            ['paper_kind', 'other'],
            ['amount_due', '900']
         ])
      }
   });
   assertEquals(await readEvidenceCard(bill.deps, USER, { card: 'rent', path: RENT_PATH }), {
      ok: true,
      readable: false,
      reason: 'not_rent'
   });
   assertEquals(bill.log.saves, []);
   assertEquals(bill.log.finished, [[7, false]]);
   const blurry = fakeDeps({ bill: { read: proofRead({ readable: false }), doc: null } });
   assertEquals((await readEvidenceCard(blurry.deps, USER, { card: 'rent', path: RENT_PATH })).reason, 'unreadable');
   const noAi = fakeDeps({ bill: null });
   assertEquals((await readEvidenceCard(noAi.deps, USER, { card: 'rent', path: RENT_PATH })).reason, 'failed');
   const wrong = fakeDeps({});
   assertEquals((await readEvidenceCard(wrong.deps, USER, { card: 'rent', path: BILL_PATH })).reason, 'bad_path');
   assertEquals((await readEvidenceCard(wrong.deps, USER, { card: 'rent', call: true })).reason, 'bad_request');
   const off = fakeDeps({ gate: { ok: false, reason: 'off' } });
   assertEquals((await readEvidenceCard(off.deps, USER, { card: 'rent', path: RENT_PATH })).reason, 'off');
   assertEquals(off.log.removed, [RENT_PATH]);
});

Deno.test('rent facts: odd values are dropped, never guessed; the note never asks for the landlord', () => {
   const f = rentPaperFacts(
      proofRead(),
      billDoc([
         ['paper_kind', 'agreement'],
         ['rent_amount', 'n/a'],
         ['paper_date', 'May 2026']
      ])
   );
   assertEquals(f, { readable: true, kind: 'agreement', amount: null, dated_on: null, name: 'Maria Test Santos' });
   assertEquals(rentPaperFacts(proofRead(), billDoc([])).readable, false);
   assertEquals(rentPaperFacts(proofRead({ readable: false }), billDoc([['paper_kind', 'receipt']])).readable, false);
   assertEquals(rentPaperFacts(null, null).readable, false);
   assert(RENT_PAPER_NOTE.includes("Never copy the landlord's name"));
});

Deno.test('rent: the kind and the amount as a reader really writes them; a shop receipt or a loan agreement is no rent paper', () => {
   for (const k of ['receipt', 'Receipt', 'rent receipt', 'Rental Receipt', 'acknowledgement receipt', 'resibo ng renta'])
      assertEquals(rentPaperKind(k), 'receipt', k);
   for (const k of ['agreement', 'lease', 'Lease Agreement', 'rental_agreement', 'contract of lease', 'kontrata'])
      assertEquals(rentPaperKind(k), 'agreement', k);
   for (const k of [
      null,
      '',
      'other',
      'rent',
      'shop receipt',
      'sales receipt',
      'loan agreement',
      'employment contract',
      'not a receipt',
      'receipt or agreement',
      'utility bill'
   ])
      assertEquals(rentPaperKind(k), null, String(k));
   for (const v of [
      '3500',
      '3,500',
      '₱3,500',
      '₱ 3500',
      'PHP 3,500.00',
      '3500.00 PHP',
      'P3,500',
      '3500 pesos',
      '3,500/month',
      '3,500 per month',
      '3,500 / mo.',
      '₱3,500.00/-'
   ])
      assertEquals(rentAmount(v), 3500, v);
   for (const v of [null, '', 'n/a', '0', '-3500', '3500 and 200', '2 months', '3500-4000', '12/02/2026'])
      assertEquals(rentAmount(v), null, String(v));
});

/** The real readBill with a fake AI answer and a fake client: what it keeps in document_scans. */
const keptScans = async (opts: { rent?: boolean; medical?: boolean } | undefined, doc: Record<string, unknown>) => {
   const scans: string[] = [];
   const chain = (data: unknown): unknown =>
      new Proxy(() => undefined, {
         get: (_t, k) =>
            k === 'then' ? (r: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(r) : () => chain(data),
         apply: () => chain(data)
      });
   const svc = {
      rpc: (fn: string, args: Record<string, unknown>) => {
         if (fn === 'document_scan_save') scans.push(String(args.p_slot));
         return Promise.resolve({ data: null, error: null });
      },
      from: (t: string) => chain(t === 'telegram_bot_settings' ? [{ key: 'document_scans', value: 'on' }] : null)
   };
   const real = globalThis.fetch;
   globalThis.fetch = (() =>
      Promise.resolve(
         new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(doc) }, finish_reason: 'stop' }], usage: {} }), {
            status: 200
         })
      )) as never;
   try {
      const file = { name: 'a.jpg', mime: 'image/jpeg', bytes: new Uint8Array([255, 216, 255]) };
      const out = await evidenceCardDeps(svc as never, 'k').readBill(USER, RENT_PATH, file, opts);
      assert(out?.doc);
      await new Promise((r) => setTimeout(r, 50));
   } finally {
      globalThis.fetch = real;
   }
   return scans;
};
Deno.test({
   name: 'rent: whatever is sent there leaves no document copy, so it is never read as their money history; a bill still does',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const page = {
         readable: true,
         doc_type: 'gcash_history',
         institution: 'GCash',
         currency: 'PHP',
         holder_name: 'Maria Test Santos',
         period_start: '2026-11-14',
         period_end: '2026-12-13',
         transactions: [{ date: '2026-11-20', amount: 200, direction: 'out', description: 'Load', category: 'other' }],
         fields: [{ key: 'paper_kind', value: 'other' }]
      };
      assertEquals(await keptScans({ rent: true }, page), []);
      assertEquals(
         await keptScans(
            { rent: true },
            { ...page, doc_type: 'other', transactions: [], fields: [{ key: 'paper_kind', value: 'receipt' }] }
         ),
         []
      );
      assertEquals(await keptScans(undefined, page), ['dashboard_bill']);
   }
});

// The electric bill row (20261217220000): bill-elec-<id>.
const ELEC_PATH = `${USER}/evidence/bill-elec-1b2c3d4e-0000-4000-8000-000000000009.jpg`;
const onFile = (path: string, over: Record<string, unknown> = {}) => ({
   readable: true,
   path,
   biller: 'Sample School',
   read_on: '2026-12-01',
   ...over
});
const readOf = { read: proofRead(), doc: billDoc([['amount_due', '1800']]) };

Deno.test('electric bill: sent from its own row it is the bill on file', async () => {
   const { deps, log } = fakeDeps({ bill: readOf });
   assertEquals(await readEvidenceCard(deps, USER, { card: 'bill', path: ELEC_PATH, purpose: 'electric' }), {
      ok: true,
      readable: true,
      reason: 'read'
   });
   assert(log.calls.includes('readBill'), 'read with the bill words, not the medical ones');
   assertEquals(
      log.saves.map((s) => [s.key, s.value.path]),
      [['bills:bill', ELEC_PATH]]
   );
});
Deno.test('electric bill after the school bill: both are kept', async () => {
   const school = onFile(BILL_PATH);
   const { deps, log } = fakeDeps({ bill: readOf, onFile: school });
   await readEvidenceCard(deps, USER, { card: 'bill', path: ELEC_PATH });
   assertEquals(
      log.saves.map((s) => [s.key, s.value.path]),
      [
         ['bills:loan_bill', BILL_PATH],
         ['bills:bill', ELEC_PATH]
      ]
   );
});
Deno.test('school bill after the electric bill: the electric one stays', async () => {
   const { deps, log } = fakeDeps({ bill: readOf, onFile: onFile(ELEC_PATH) });
   await readEvidenceCard(deps, USER, { card: 'bill', path: BILL_PATH });
   assertEquals(
      log.saves.map((s) => [s.key, s.value.path]),
      [['bills:loan_bill', BILL_PATH]]
   );
});
Deno.test('billSaves: old, unreadable or odd rows on file never keep the new bill out', () => {
   const v = { path: BILL_PATH };
   const e = { path: ELEC_PATH };
   const keys = (value: Record<string, unknown>, file: Record<string, unknown> | null) =>
      billSaves(value, file, '2026-12-07').map((s) => s.key);
   assertEquals(keys(v, null), ['bills:bill']);
   assertEquals(keys(v, onFile(ELEC_PATH, { read_on: '2026-08-01' })), ['bills:bill']);
   assertEquals(keys(v, onFile(ELEC_PATH, { readable: false })), ['bills:bill']);
   assertEquals(keys(v, onFile(ELEC_PATH, { read_on: 'x' })), ['bills:bill']);
   assertEquals(keys(e, onFile(ELEC_PATH)), ['bills:bill']);
   assertEquals(keys(e, onFile(BILL_PATH, { read_on: '2026-08-01' })), ['bills:bill']);
});
Deno.test('electric bill: we could not look at what is on file, or save it: the team looks, nothing is overwritten', async () => {
   const a = fakeDeps({ bill: readOf, onFile: 'failed' });
   assertEquals((await readEvidenceCard(a.deps, USER, { card: 'bill', path: ELEC_PATH })).reason, 'failed');
   assertEquals([a.log.saves, a.log.finished], [[], [[7, 'failed']]]);
   const b = fakeDeps({ bill: readOf, onFile: onFile(BILL_PATH), saveOk: false });
   assertEquals((await readEvidenceCard(b.deps, USER, { card: 'bill', path: ELEC_PATH })).reason, 'failed');
   assertEquals([b.log.saves.length, b.log.finished], [1, [[7, 'failed']]]);
});

// Whose name is on the bill (20261218020000).
Deno.test('billNameIs: theirs, somebody else, nobody to compare with, no name', () => {
   const id = (name: string | null, own: string | null = 'Maria Test Santos', profile: string | null = null) =>
      billNameIs(name, { id: own, profile });
   assertEquals([id('MARIA T. SANTOS'), id('SANTOS, MARIA TEST'), id('MA*** SAN****')], ['own', 'own', 'own']);
   assertEquals([id('Lorna Sample Cruz'), id('Rosa Santos')], ['other', 'other']);
   assertEquals([id(null), id('House'), id('Residential'), id('Customer Name')], ['none', 'none', 'none', 'none']);
   // no ID name: the full name on their profile, never a nickname
   assertEquals(id('Maria Santos', null, 'Maria Santos'), 'own');
   assertEquals(id('Lorna Cruz', null, 'Maria Santos'), 'other');
   assertEquals(
      [id('Lorna Cruz', null, 'maria123'), id('Maria Cruz', null, 'Maria'), id('Lorna Cruz', null)],
      ['unsure', 'unsure', 'unsure']
   );
   assertEquals(id('Customer Name', null), 'none');
   // the ID name wins over what they typed
   assertEquals(id('Lorna Cruz', 'Maria Test Santos', 'Lorna Cruz'), 'other');
});
Deno.test('a bill is kept with whose name it is in; another name is read and saved like any other', async () => {
   const { deps, log } = fakeDeps({
      bill: { read: proofRead({ holder_name: 'Lorna Sample Cruz' }), doc: billDoc([['amount_due', '1800']]) }
   });
   assertEquals(await readEvidenceCard(deps, USER, { card: 'bill', path: ELEC_PATH }), { ok: true, readable: true, reason: 'read' });
   assertEquals([log.saves[0].value.name, log.saves[0].value.name_is], ['Lorna Sample Cruz', 'other']);
   const med = fakeDeps({ bill: { read: proofRead(), doc: billDoc([['paper_kind', 'prescription']]) } });
   await readEvidenceCard(med.deps, USER, { card: 'bill', path: BILL_PATH, purpose: 'medical' });
   assertEquals([med.log.saves[0].key, med.log.saves[0].value.name_is], ['need:loan_paper', 'own']);
});
