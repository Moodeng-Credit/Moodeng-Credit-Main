// deno test --no-check -A supabase/functions/_shared/proofBets.test.ts
// Betting in the files of a proof link: found by code in a PDF, saved, told once, and the rule. Made-up people and files.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PDFDocument } from 'npm:@cantoo/pdf-lib@2.11.1';

import type { BetFind } from './betFind.ts';
import { oncePerRow } from './statementGambling.ts';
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
type Opts = { rows?: unknown; read?: { at: string; lines: string[] } | null; mime?: string; file: Uint8Array; item?: string; label?: string; before?: Partial<BetFind> | null; holder?: string | null; setting?: string; copy?: Record<string, unknown>; review?: Record<string, unknown>; now?: Partial<BetFind> };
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
            bet_find: (filters.some((f) => String(f[1]).startsWith('bet_find,')) && o.now) || (o.before ?? null),
            ...o.review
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
      if (table === 'document_scans') return [{ id: 's1', doc_type: 'gcash_history', paths: ['t/a.pdf'], holder_name: o.holder ?? null, rows: o.rows ?? null, ...o.copy }];
      if (table === 'users') return { username: 'ana_sample', display_name: 'Ana', loan_access_status: 'approved' };
      // The rule asks for every loan of theirs, the post for the one that waits.
      if (table === 'loans') return filters.some((f) => String(f[1]).includes('repayment_status')) ? [] : { loan_amount: 29 };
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
   page: 1,
   source_text: `2026-12-03 ${time} Lucky Test Bet 1000002 ${Math.abs(amount)}.00 10.00`
});

Deno.test('a photo nobody read line by line: the rows kept in its copy are checked, and count', async () => {
   // The first two are one row on two screenshots; money back is a line, not a bet.
   const rows = [bet('09:10 PM', -700), { ...bet('9:10 PM', -700), description: 'Lucky Test Bet', page: 2 }, bet('09:40 PM', -690), bet('10:00 PM', 900), { date: '2026-12-04', description: 'Payment to Sample Load Inc', amount: -30 }];
   const f = fake({ ...PNG, rows });
   const r = await checkProofBets(f.svc, REQ, { dry: true });
   assertEquals([r.find?.names, r.find?.php, r.find?.counts, r.find?.from], [[{ name: 'Lucky Test Bet', count: 3 }], 1390, true, '2026-12-03']);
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

const row = (amount: number, over: Record<string, unknown> = {}) => ({ date: '2026-12-03', description: 'Payment to Lucky Test Bet', amount, page: 1, source_text: null, ...over });
const scan = (rows: unknown, over: Record<string, unknown> = {}) =>
   copyScans([{ type: 'bank_statement', currency: 'PHP', holder: null, paths: ['a'], rows, ...over }], ['Lucky Test Bet'], ['Ana Casino']);

Deno.test('rows of a copy: by the list only, and each row once', () => {
   assertEquals(scan([row(-50), row(-50), row(80, { description: 'Received from Lucky Test Bet' })])[0].g?.bet, { php: 100, open: 0, days: [{ d: '2026-12-03', php: 100 }] });
   assertEquals(scan([row(-50, { description: 'Transfer to Ana Casino' }), row(-20, { description: 'Payment to Test Grocery' })]), []);
   assertEquals([scan(null), scan('x'), scan([null, 3])], [[], [], []]);
   // Two screenshots that overlap, no time printed: as many as the fullest one shows.
   assertEquals(scan([row(-600), row(-600), row(-600, { page: 2, description: 'Lucky Test Bet' })])[0].g?.bet?.php, 1200);
   // With a time: the same time is one row on two screenshots, another time is another bet.
   const at = (t: string, page: number) => row(-600, { page, source_text: `${t} Lucky Test Bet` });
   assertEquals(scan([at('9:10 PM', 1), at('21:10', 2)])[0].g?.bet?.php, 600);
   assertEquals(scan([at('9:10 PM', 1), at('9:12 PM', 2)])[0].g?.bet?.php, 1200);
});

Deno.test('rows of a copy that must not count as money bet', () => {
   const size = (rows: unknown, over = {}) => scan(rows, over)[0].g?.bet;
   // The words say it came in, or the printed balance does: never a bet, whatever sign the reader gave.
   assertEquals(size([row(-1200, { description: 'Received GCash from Lucky Test Bet' })])?.php ?? 0, 0);
   assertEquals(size([row(-10, { description: 'Payment to Test Grocery', balance: 100 }), row(-1200, { description: 'Lucky Test Bet', balance: 1300 })])?.php ?? 0, 0);
   // A plus sign on "Payment to": nobody knows, so an amount not read. Another currency the same.
   assertEquals(size([row(1200)]), { php: 0, open: 1 });
   assertEquals(size([row(-1500)], { currency: 'JPY' }), { php: 0, open: 1 });
   // A payslip in the history slot: the team looks, nothing counts.
   const slip = toBetFind(scan([row(-1500, { description: 'Lucky Test Bet Employees Coop' })], { type: 'payslip' }), [], 'T');
   assertEquals([slip.names, slip.maybe, slip.counts, slip.php], [[], ['Lucky Test Bet'], false, 0]);
});

Deno.test('what the AI’s words say about betting', () => {
   const names = ['Lucky Test Bet', 'OddPlay', 'casino'];
   const own = ['Ana Casino'];
   const yes: Array<[string, string]> = [
      ['Bets on Test Bingo daily.', 'betting'],
      ['GCash history: 31 OddPlay payments in Nov, 8,400 total; no salary seen.', 'OddPlay'],
      ['Heavy gambling, not only small bets', 'betting'],
      ['No salary, heavy gambling', 'betting'],
      ['No payroll credits visible, cash-ins go straight to OddPlay.', 'OddPlay'],
      ['Salary not visible, gambling payments on most days.', 'betting'],
      ['No salary seen and heavy gambling on OddPlay.', 'OddPlay'],
      ['Contradicts their claim of not gambling: 14 OddPlay payments.', 'OddPlay'],
      ['No Lucky Test Bet, but 9 OddPlay cash-ins in Dec.', 'OddPlay'],
      ['No payslip but gambling every week', 'betting']
   ];
   for (const [l, name] of yes) {
      const got = saysBetting({ lines: ['Pay lands on the 15th.', l] }, names, own);
      assertEquals(got, { line: l, names: [name] }, l);
   }
   const no = [
      'No gambling found.',
      'Gambling: none',
      'Gambling - none seen',
      'Zero gambling transactions.',
      'Gambling was not seen',
      'Never any OddPlay here',
      'No loans, late fees, or gambling payments visible in Dec 2026.',
      'No GLoan, OddPlay or other betting sites in the 26 Nov to 17 Dec history.'
   ];
   // Said to be none: no name, and the team still sees the words.
   for (const l of no) assertEquals(saysBetting({ lines: [l] }, names, own), { line: l, names: [] }, l);
   assertEquals(saysBetting({ lines: ['Pay lands on the 15th.', 'GCash of Ana Casino shows salary on 15 Dec.', 4] }, names, own), { line: null, names: [] });
   assertEquals(saysBetting(null), { line: null, names: [] });
});

Deno.test('one row on two screenshots is one row, also when a date or a time is missing on one', () => {
   const h = (page: number, day: string | null, clock: string | null, balance: number | null = null, ref: string | null = null) =>
      ({ name: 'B', line: 'Payment to B', from: 'ai_read' as const, amount: 600, page, day, clock, balance, ref });
   const n = (...hits: ReturnType<typeof h>[]) => oncePerRow(hits, (x) => x).length;
   const d = '2026-12-03';
   assertEquals(n(h(1, d, '9:10'), h(2, null, '9:10')), 1);
   assertEquals(n(h(1, d, null), h(2, d, '9:10')), 1);
   assertEquals(n(h(1, d, '9:10'), h(2, '2026-12-04', '9:10')), 2);
   assertEquals(n(h(1, d, '9:10'), h(2, d, '9:12')), 2);
   // One screenshot never shows a row twice; the next one may show the last two again and one more.
   assertEquals(n(h(1, d, '9:10'), h(1, d, '9:10')), 2);
   assertEquals(n(h(1, d, '9:10'), h(1, d, '9:10'), h(2, d, '9:10'), h(2, d, '9:10'), h(2, d, '9:10')), 3);
   // The same minute, but another balance and another reference number: another bet. One of the two may be a misread.
   assertEquals(n(h(1, d, '9:10', 900, '10000001'), h(2, d, '9:10', 300, '10000002')), 2);
   assertEquals(n(h(1, d, '9:10', 900, '10000001'), h(2, d, '9:10', 800, '10000001')), 1);
});

Deno.test('while we wait nothing says it counts, and a newer look is never written over', async () => {
   const rows = [bet('09:10 PM', -700), bet('09:40 PM', -690)];
   const f = fake({ ...PNG, rows, holder: 'Berto Example' });
   await checkProofBets(f.svc, REQ, { waitMs: 0 });
   assert(f.saved.length > 0);
   assertEquals(f.saved.filter((s) => s.counts), []);
   const late = fake({ ...PNG, rows, before: { at: '2026-12-10T00:00:30Z', read_at: '2026-12-10T00:00:30Z', names: [], php: 0 }, now: { read_at: '2999-01-01T00:00:00Z' } });
   const r = await checkProofBets(late.svc, REQ, { waitMs: 0 });
   assertEquals([r.post, late.saved], [null, []]);
});

Deno.test('a person passed these files: told what is new, and the rule leaves them alone', async () => {
   const before = { at: '2026-12-10T00:00:30Z', read_at: '2026-12-10T00:00:30Z', names: [], php: 0, unread: 'x', told_at: '2026-12-10T00:01:00Z' };
   const review = { review: 'ok', reviewed_by: 'Sample Teammate', reviewed_at: '2026-12-10T05:00:00Z' };
   const f = fake({ ...PNG, rows: [bet('09:10 PM', -700), bet('09:40 PM', -690)], before, review });
   const r = await checkProofBets(f.svc, REQ, { waitMs: 0 });
   // It counts for nothing, here or in the database: their yes was to files with no betting seen.
   assertEquals([r.find?.counts, r.find?.done, r.find?.php], [false, undefined, 1390]);
   assert(r.post?.lines.some((l) => l.includes('Looks good')));
   // Still nothing to say: quiet.
   const quiet = fake({ ...PNG, before, review });
   assertEquals((await checkProofBets(quiet.svc, REQ, { waitMs: 0 })).find?.told_at, before.told_at);
});

Deno.test('the same files sent on an earlier link: their copy is found by the file itself', async () => {
   const print = [...new Uint8Array(await crypto.subtle.digest('SHA-256', PNG.file))].map((b) => b.toString(16).padStart(2, '0')).join('');
   const rows = [bet('09:10 PM', -700), bet('09:40 PM', -690)];
   const found = async (copy: Record<string, unknown>) => (await checkProofBets(fake({ ...PNG, rows, copy }).svc, REQ, { dry: true })).find?.php;
   assertEquals([await found({ paths: ['old/z.png'], file_hashes: [print] }), await found({ paths: ['old/z.png'], file_hashes: ['f'.repeat(64)] })], [1390, 0]);
});

Deno.test('the AI’s words again on a new send are news; on the same files they are not', async () => {
   const read = { at: '2026-12-10T00:01:00Z', lines: ['Heavy gambling seen.'] };
   const before = { at: '2026-12-01T00:00:00Z', names: [], maybe: ['betting'], php: 0, told_at: '2026-12-01T00:01:00Z' };
   const told = async (read_at: string) => (await checkProofBets(fake({ ...PNG, read, before: { ...before, read_at } }).svc, REQ, { dry: true })).find?.told_at;
   assertEquals([await told('2026-12-01T00:00:00Z'), await told('2026-12-10T00:02:00Z')], [undefined, before.told_at]);
});

Deno.test('“Looks good” pressed while the first check still runs: nothing automatic, the team is told', async () => {
   const review = { review: 'ok', reviewed_by: 'Sample Teammate', reviewed_at: '2026-12-10T00:03:00Z' };
   const f = fake({ file: await pdf(HISTORY), review });
   const r = await checkProofBets(f.svc, REQ, { waitMs: 0 });
   // Not counted for the database either: it was no yes to betting nobody had seen.
   assertEquals([r.find?.php, r.find?.done, r.find?.counts], [1390, undefined, false]);
   assert(r.post?.lines.some((l) => l.includes('Looks good')));
   // The rule that passes papers by itself is no person.
   const auto = fake({ file: await pdf(HISTORY), review: { ...review, reviewed_by: 'Papers pass' } });
   assertEquals((await checkProofBets(auto.svc, REQ, { waitMs: 0 })).find?.done, 'observed');
});

Deno.test('another check of the link ended while this one ran: not told twice, not acted on twice', async () => {
   const now = { at: '2026-12-10T00:02:00Z', read_at: '2026-12-10T00:01:00Z', names: [{ name: 'Lucky Test Bet', count: 2 }], php: 1390, counts: true, told_at: '2026-12-10T00:02:30Z', done: 'stopped' };
   const r = await checkProofBets(fake({ file: await pdf(HISTORY), now }).svc, REQ, { waitMs: 0 });
   assertEquals([r.find?.done, r.find?.told_at, r.find?.at], ['stopped', now.told_at, now.at]);
});

Deno.test('a copy that also holds a file this link does not have is not used', async () => {
   const rows = [bet('09:10 PM', -700), bet('09:40 PM', -690)];
   const r = await checkProofBets(fake({ ...PNG, rows, copy: { paths: ['t/a.pdf', 'old/z.png'] } }).svc, REQ, { dry: true });
   assertEquals([r.find?.names, r.find?.php], [[], 0]);
});

Deno.test('a general word next to a listed name does not add to the money', () => {
   const [s] = copyScans(
      [{ type: 'gcash_history', currency: 'PHP', holder: null, paths: ['a'], rows: [row(-50), row(-1200, { description: 'Payment to Sample Casino Grocery' })] }],
      ['Lucky Test Bet', 'casino'],
      []
   );
   const f = toBetFind([s], [], 'T');
   assertEquals([f.php, f.names.map((n) => n.name), f.maybe], [50, ['Lucky Test Bet'], ['casino']]);
});

// Two histories on one link, and what the line read says of each photo (a stand-in for Gemini).
const two = async (o: { copies: Record<string, unknown>[]; lines: (n: number) => unknown[] | null }) => {
   const real = globalThis.fetch;
   globalThis.fetch = ((u: string, i: RequestInit) => {
      if (!String(u).includes('generativelanguage')) return Promise.resolve(new Response('{}'));
      const lines = o.lines(String(i.body).includes(btoa('\x01')) ? 1 : 2);
      if (!lines) return Promise.resolve(new Response('busy', { status: 500 }));
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines }) }] } }] })));
   }) as typeof fetch;
   try {
      const base = fake({ ...PNG });
      // deno-lint-ignore no-explicit-any
      const only = (data: any) => new Proxy({}, { get: (_t, p) => (p === 'then' ? (ok: any, bad: any) => Promise.resolve({ data, error: null }).then(ok, bad) : () => only(data)) });
      const svc = {
         ...base.svc,
         from: (t: string) =>
            t === 'proof_requests'
               ? only({
                    id: REQ,
                    user_id: 'u1',
                    items: [{ id: 'wallet', label: 'GCash history' }, { id: 'bank', label: 'Bank history' }],
                    files: [1, 2].map((n) => ({ item: n === 1 || !o.copies.length ? 'wallet' : 'bank', path: `t/${n}.png`, name: `${n}.png`, mime: 'image/png', size: 1 })),
                    submitted_at: '2026-12-10T00:00:00Z',
                    bet_find: null
                 })
               : t === 'document_scans'
                 ? only(o.copies)
                 : base.svc.from(t),
         rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'k' : null, error: null }),
         storage: { from: () => ({ download: (p: string) => Promise.resolve({ data: new Blob([new Uint8Array([Number(p[2])])]), error: null }) }) }
      };
      return await checkProofBets(svc, REQ, { dry: true });
   } finally {
      globalThis.fetch = real;
   }
};
const line = (amount: number, when: string) => ({ text: 'Payment to Lucky Test Bet', amount, dir: 'out', betting: true, name: null, when });

Deno.test({
   name: 'their own small bets never carry the big ones of somebody else’s history',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const copy = (n: number, holder_name: string) => ({ id: `s${n}`, doc_type: 'gcash_history', paths: [`t/${n}.png`], holder_name, rows: [] });
      const lines = (n: number) => [line(n === 1 ? 50 : 5000, '2026-12-03 9:10 PM')];
      for (const copies of [[copy(1, 'Ana Sample'), copy(2, 'Bruno Example')], [copy(2, 'Bruno Example'), copy(1, 'Ana Sample')]]) {
         const r = await two({ copies, lines });
         assertEquals([r.find?.php, r.find?.counts, r.find?.other_name], [50, true, undefined]);
      }
   }
});

Deno.test({
   name: 'line by line: one bet on two screenshots counts once, and a photo without one line is not a check',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const once = await two({ copies: [], lines: (n) => [line(700, n === 1 ? 'Dec 3, 2026 9:10 PM' : '9:10 PM')] });
      assertEquals([once.find?.php, once.find?.names[0]?.count], [700, 1]);
      const blank = await two({ copies: [], lines: (n) => (n === 1 ? [{ text: 'Payment to Test Grocery', amount: 30 }] : []) });
      assert(blank.find?.unread?.includes('no line could be read'));
      assert(blank.post?.title.startsWith('⚪ Betting not checked'));
   }
});
