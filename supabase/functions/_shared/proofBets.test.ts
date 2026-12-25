// deno test --no-check -A supabase/functions/_shared/proofBets.test.ts
// Betting in the files of a proof link: found by code in a PDF, saved, told once, and the rule. Made-up people and files.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PDFDocument } from 'npm:@cantoo/pdf-lib@2.11.1';

import type { BetFind } from './betFind.ts';
import { betPost, checkProofBets, isHistoryItem, looksLikeHistory, sameFind, toBetFind } from './proofBets.ts';

const pdf = async (lines: string[]) => {
   const doc = await PDFDocument.create();
   const page = doc.addPage([600, 800]);
   lines.forEach((l, i) => page.drawText(l, { x: 30, y: 760 - i * 20, size: 10 }));
   return new Uint8Array(await doc.save());
};
const HISTORY = [
   'GCash Transaction History',
   '2026-12-01 11:15 AM Payment to Sample Load Inc 1000001 30.00 1700.25',
   '2026-12-03 09:10 PM Payment to Lucky Test Bet 1000002 700.00 1000.25',
   '2026-12-05 08:10 PM Payment to Lucky Test Bet 1000003 690.00 310.25',
   '2026-12-06 08:10 PM Received GCash from Sample Bank 1000004 500.00 810.25'
];
const PAYSLIP = ['LUCKY TEST BET CORPORATION', 'Payslip for December 2026', 'Employee: Ana Sample', 'Basic pay 9,000.00', 'Net pay 8,500.00'];

const REQ = '00000000-0000-0000-0000-0000000000c1';
type Opts = { file: Uint8Array; item?: string; label?: string; before?: Partial<BetFind> | null; holder?: string | null; setting?: string };
const fake = (o: Opts) => {
   const saved: BetFind[] = [];
   const rpcs: string[] = [];
   const answer = (table: string, filters: unknown[][]): unknown => {
      if (table === 'proof_requests')
         return {
            id: REQ,
            user_id: 'u1',
            items: [{ id: o.item ?? 'wallet', label: o.label ?? 'GCash history' }],
            files: [{ item: o.item ?? 'wallet', path: 't/a.pdf', name: 'a.pdf', mime: 'application/pdf', size: 9 }],
            bet_find: o.before ?? null
         };
      if (table === 'telegram_bot_settings') {
         const all = [
            { key: 'gambling_merchants', value: '["Lucky Test Bet"]' },
            { key: 'document_scans', value: 'on' },
            { key: 'income_doc_gambling_reject', value: o.setting ?? 'observe' }
         ];
         return filters.some((f) => f[0] === 'maybeSingle') ? all[0] : all;
      }
      if (table === 'kyc_identities') return { full_name: 'Ana Sample' };
      if (table === 'document_scans') return [{ doc_type: 'gcash_history', paths: ['t/a.pdf'], holder_name: o.holder ?? null }];
      if (table === 'users') return { username: 'ana_sample', display_name: 'Ana', loan_access_status: 'approved' };
      if (table === 'loans') return { loan_amount: 29 };
      return null;
   };
   const from = (table: string) => {
      const filters: unknown[][] = [];
      let op = 'select';
      // deno-lint-ignore no-explicit-any
      const b: any = new Proxy({}, {
         get(_t, prop: string) {
            if (prop === 'then') {
               const data = op === 'select' ? answer(table, filters) : null;
               return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve({ data, error: null, count: 0 }).then(ok, bad);
            }
            return (...args: unknown[]) => {
               if (prop === 'update') {
                  op = 'update';
                  // deno-lint-ignore no-explicit-any
                  if (table === 'proof_requests') saved.push(structuredClone((args[0] as any).bet_find));
               }
               filters.push([prop, ...args]);
               return b;
            };
         }
      });
      return b;
   };
   const svc = {
      from,
      rpc: (fn: string) => (rpcs.push(fn), Promise.resolve({ data: null, error: null })),
      storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob([o.file as BlobPart]), error: null }) }) }
   };
   return { svc, saved, rpcs };
};

Deno.test('a GCash PDF with ₱1,390 of bets: found, and dry changes nothing', async () => {
   const { svc, saved, rpcs } = fake({ file: await pdf(HISTORY) });
   const r = await checkProofBets(svc, REQ, { dry: true });
   assertEquals(r.ok, true);
   assertEquals(r.find?.names, [{ name: 'Lucky Test Bet', count: 2 }]);
   assertEquals([r.find?.php, r.find?.open, r.find?.counts, r.find?.from, r.find?.to], [1390, 0, true, '2026-12-03', '2026-12-05']);
   assert(r.post?.title.startsWith('🎰 GAMBLING FOUND: Ana (@ana_sample)'));
   assert(r.post?.lines.join('\n').includes('$29 request open. Don’t fund it.'));
   assertEquals(saved, []);
   assert(!rpcs.includes('hold_request_for_bets'));
});

Deno.test('for real: saved before the rule, and what the rule did is on it', async () => {
   const { svc, saved } = fake({ file: await pdf(HISTORY) });
   const r = await checkProofBets(svc, REQ, { waitMs: 0 });
   assertEquals(r.find?.done, 'observed');
   assertEquals(saved[0].counts, false);
   assertEquals(saved[1].counts, true);
   assertEquals(saved.at(-1)?.php, 1390);
});

Deno.test('another person’s name on it: told, nothing automatic', async () => {
   const { svc } = fake({ file: await pdf(HISTORY), holder: 'Bruno Example' });
   const r = await checkProofBets(svc, REQ, { waitMs: 0 });
   assertEquals([r.find?.counts, r.find?.other_name, r.find?.done], [false, true, undefined]);
   assert(r.post?.title.includes('please look'));
});

Deno.test('a payslip from a company with that name is not a bet', async () => {
   const { svc } = fake({ file: await pdf(PAYSLIP), item: 'cf_payslips', label: 'Your last payslips' });
   const r = await checkProofBets(svc, REQ, { dry: true });
   assertEquals([r.find?.names, r.find?.counts, r.post], [[], false, null]);
});

Deno.test('told once for the same find', async () => {
   const before = { at: '2026-12-22T00:00:00Z', names: [{ name: 'Lucky Test Bet', count: 2 }], php: 1390, told_at: '2026-12-22T00:01:00Z', done: 'stopped' as const };
   const { svc } = fake({ file: await pdf(HISTORY), before });
   const r = await checkProofBets(svc, REQ, { waitMs: 0 });
   assertEquals([r.find?.done, r.find?.told_at, r.find?.at], ['stopped', '2026-12-22T00:01:00Z', '2026-12-22T00:00:00Z']);
});

Deno.test('when the files were read is saved on every check, never an earlier read’s', async () => {
   const file = await pdf(HISTORY);
   const start = new Date().toISOString();
   const old = '2026-01-09T00:00:30Z';
   const same = { at: '2026-01-09T00:00:00Z', read_at: old, names: [{ name: 'Lucky Test Bet', count: 2 }], php: 1390, told_at: '2026-01-09T00:01:00Z' };
   for (const o of [{ file }, { file, before: same }, { file: await pdf(HISTORY.filter((l) => !/Lucky/.test(l))) }]) {
      const { svc, saved } = fake(o);
      await checkProofBets(svc, REQ, { waitMs: 0 });
      assert(saved.length > 0);
      for (const f of saved) assert(f.read_at >= start, `${f.read_at}`);
   }
});

Deno.test('which items are money histories, and what reads as one', () => {
   assert(isHistoryItem({ id: 'wallet' }));
   assert(isHistoryItem({ id: 'x1', label: 'Maya transactions, 30 days' }));
   assert(!isHistoryItem({ id: 'cf_gscore', label: 'Your GScore in GCash' }));
   assert(!isHistoryItem({ id: 'cf_payslips', label: 'Payslips from your bank' }));
   assert(looksLikeHistory(HISTORY));
   assert(!looksLikeHistory(PAYSLIP));
   // A short one that says what it is.
   assert(looksLikeHistory(HISTORY.slice(0, 2)));
   assert(!looksLikeHistory(HISTORY.slice(1, 3)));
});

Deno.test('words: AI-only names, unread files, the biggest paper', () => {
   const g = (over: object) => ({ count: 1, names: [], lines: [], checked: {}, error: null, unread: null, ...over }) as never;
   const ai = toBetFind([{ paths: ['a'], history: true, g: g({ names: [{ name: 'Odd', count: 1 }], ai_names: ['Odd'] }) }], [], 'T');
   assertEquals([ai.names, ai.maybe, ai.counts], [[], ['Odd'], false]);
   const two = toBetFind(
      [
         { paths: ['a'], history: true, g: g({ names: [{ name: 'B', count: 2 }], bet: { php: 600, open: 0 } }) },
         { paths: ['b'], history: true, g: g({ names: [{ name: 'B', count: 3 }], bet: { php: 700, open: 0 } }) }
      ],
      [],
      'T'
   );
   assertEquals([two.php, two.names, two.paths], [700, [{ name: 'B', count: 3 }], ['b', 'a']]);
   assert(betPost(two, 'Ana', { asked: 'GCash history' })?.title.startsWith('🎰 Some betting found'));
   const blind = toBetFind([], ['a.jpg could not be opened'], 'T');
   assert(betPost(blind, 'Ana', { asked: 'GCash history' })?.title.startsWith('⚪ Betting not checked'));
   assertEquals(betPost(toBetFind([], [], 'T'), 'Ana', { asked: 'x' }), null);
   assertEquals([sameFind(two, two), sameFind(ai, two), sameFind(null, two)], [true, false, false]);
});
