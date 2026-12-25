// deno test --no-check -A supabase/functions/_shared/proofBets.test.ts
// Betting in the files of a proof link: found by code in a PDF, saved, told once, and the rule. Made-up people and files.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PDFDocument } from 'npm:@cantoo/pdf-lib@2.11.1';

import type { BetFind } from './betFind.ts';
import { betPost, checkProofBets, copyScans, isHistoryItem, looksLikeHistory, sameFind, saysBetting, toBetFind } from './proofBets.ts';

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
type Opts = { rows?: unknown; read?: { at: string; lines: string[] } | null; mime?: string; file: Uint8Array; item?: string; label?: string; before?: Partial<BetFind> | null; holder?: string | null; setting?: string };
const fake = (o: Opts) => {
   const saved: BetFind[] = [];
   const rpcs: string[] = [];
   const answer = (table: string, filters: unknown[][]): unknown => {
      if (table === 'proof_requests')
         return {
            id: REQ,
            user_id: 'u1',
            items: [{ id: o.item ?? 'wallet', label: o.label ?? 'GCash history' }],
            files: [{ item: o.item ?? 'wallet', path: 't/a.pdf', name: o.mime ? 'a.png' : 'a.pdf', mime: o.mime ?? 'application/pdf', size: 9 }],
            ai_read: o.read ?? null,
            submitted_at: '2026-12-10T00:00:00Z',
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
      if (table === 'document_scans') return [{ doc_type: 'gcash_history', paths: ['t/a.pdf'], holder_name: o.holder ?? null, rows: o.rows ?? null }];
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

// ── A screen the line read could not do (2026-12-25): the copy of the same file, then the AI's own words ───────────
const PNG = { file: new Uint8Array([1, 2, 3]), mime: 'image/png' };
const bet = (time: string, amount: number) => ({
   date: '2026-12-03',
   description: amount < 0 ? 'Payment to Lucky Test Bet' : 'Received GCash from Lucky Test Bet',
   amount,
   source_text: `2026-12-03 ${time} Lucky Test Bet 1000002 ${Math.abs(amount)}.00 10.00`
});

Deno.test('a photo nobody read line by line: the rows kept in its copy are checked, and count', async () => {
   // The first two are one row on two screenshots; money back is a line, not a bet.
   const rows = [bet('09:10 PM', -700), bet('09:10 PM', -700), bet('09:40 PM', -690), bet('10:00 PM', 900), { date: '2026-12-04', description: 'Payment to Sample Load Inc', amount: -30 }];
   const f = fake({ ...PNG, rows });
   const r = await checkProofBets(f.svc, REQ, { dry: true });
   assertEquals([r.find?.names, r.find?.php, r.find?.counts, r.find?.from], [[{ name: 'Lucky Test Bet', count: 4 }], 1390, true, '2026-12-03']);
   assert(r.post?.title.startsWith('🎰 GAMBLING FOUND'));
   assertEquals(f.saved, []);
   // Someone else's history: told, nothing automatic, as for a PDF.
   const other = await checkProofBets(fake({ ...PNG, rows, holder: 'Berto Example' }).svc, REQ, { dry: true });
   assertEquals([other.find?.counts, other.find?.other_name], [false, true]);
});

Deno.test('no copy either, but the AI that read the link said it: loud, and nothing automatic', async () => {
   const lines = ['Statement: Heavy gambling with dozens of cash-ins to Lucky Test Bet.', 'No payslip was sent.'];
   const r = await checkProofBets(fake({ ...PNG, read: { at: '2026-12-10T00:01:00Z', lines } }).svc, REQ, { dry: true });
   assertEquals([r.find?.names, r.find?.maybe, r.find?.counts, r.find?.php], [[], ['Lucky Test Bet'], false, 0]);
   assert(r.post?.title.startsWith('🎰 May be betting'));
   assert(r.post?.lines.some((l) => l.includes('Heavy gambling')));
   // Its read of an earlier send, or a read that says there is none: only "not checked".
   for (const read of [{ at: '2026-12-09T00:00:00Z', lines }, { at: '2026-12-10T00:01:00Z', lines: ['No gambling seen in the history.'] }]) {
      const quiet = await checkProofBets(fake({ ...PNG, read }).svc, REQ, { dry: true });
      assertEquals(quiet.find?.maybe, undefined);
      assert(quiet.post?.title.startsWith('⚪ Betting not checked'));
   }
});

Deno.test('rows of a copy: by the list only, signs say the way, no printed time = every row counts', () => {
   const day = (amount: number, description = 'Payment to Lucky Test Bet') => ({ date: '2026-12-03', description, amount, source_text: null });
   const scan = (rows: unknown) => copyScans([{ doc_type: 'bank_statement', paths: ['a'], rows }], ['Lucky Test Bet'], ['Ana Casino'], () => false);
   assertEquals(scan([day(-50), day(-50), day(80)])[0].g?.bet, { php: 100, open: 0, days: [{ d: '2026-12-03', php: 100 }] });
   assertEquals(scan([day(-50, 'Transfer to Ana Casino'), day(-20, 'Payment to Test Grocery')]), []);
   assertEquals([scan(null), scan('x'), scan([null, 3])], [[], [], []]);
   assertEquals(saysBetting({ lines: ['Bets on Test Bingo daily.', 'No gambling found.', 'Pay lands on the 15th.', 4] }), ['Bets on Test Bingo daily.']);
   assertEquals(saysBetting(null), []);
});
