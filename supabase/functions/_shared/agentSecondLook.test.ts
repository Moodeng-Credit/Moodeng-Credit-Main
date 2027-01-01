import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { cleanLook, type Look, lookPrompt, secondLook } from './agentSecondLook.ts';

// Made-up histories only.
const SITES = ['Play Zone', 'ArionPlay', 'Casino Plus', 'Casino'];
const saved = (date: string, time: string, words: string, amount: number, balance: number) => ({
   date,
   amount,
   balance,
   description: words,
   source_text: `${date} ${time} ${words} ${Math.abs(amount).toFixed(2)} ${balance.toFixed(2)}`
});
const line = (date: string, time: string | null, words: string, amount: number, sure = true) => ({
   date,
   time,
   words,
   out: amount < 0 ? -amount : null,
   in: amount > 0 ? amount : null,
   sure
});

Deno.test('what counts of an answer: sure, on our list, one direction, a real day', () => {
   const rows = [
      line('2026-11-22', '03:10 PM', 'Payment to Play Zone', -520),
      line('2026-11-21', '07:54 PM', 'Received GCash from ARIONPLAY Withdraw', 2600),
      line('2026-11-23', '01:55 PM', 'Payment to Casino Plus', -120, false),
      line('2026-11-23', '01:55 PM', 'Payment to Sari Store', -90),
      line('2026-11-23', '01:55 PM', 'Payment to Casino Store', -90),
      line('2027-11-23', '01:55 PM', 'Payment to Play Zone', -90),
      line('2026-11-31', '01:55 PM', 'Payment to Play Zone', -90),
      { ...line('2026-11-23', '01:55 PM', 'Payment to Play Zone', -90), in: 90 },
      { ...line('2026-11-23', '01:55 PM', 'Payment to Play Zone', -90), out: null },
      { ...line('2026-11-24', '14:05', 'Payment to Play Zone', -1), out: '1,250.00' },
      null
   ];
   assertEquals(
      cleanLook({ rows }, SITES, '2026-12-26')!.map((r) => [r.way, r.php, r.who, r.day, r.at]),
      [
         ['out', 520, 'Play Zone', '2026-11-22', '15:10'],
         ['in', 2600, 'ArionPlay', '2026-11-21', '19:54'],
         ['out', 1250, 'Play Zone', '2026-11-24', '14:05']
      ]
   );
   assertEquals(cleanLook({ rows: [] }, SITES), []);
   assertEquals(cleanLook({ rows: 'no' }, SITES), null);
   assertEquals(cleanLook(null, SITES), null);
});

/** A database with one history saved twice (two tables), on two pages. */
const world = (o: { rows?: unknown[]; ask?: boolean; gone?: boolean; model?: string; pdf?: boolean } = {}) => {
   const rows = o.rows ?? [
      saved('2026-11-23', '01:55 PM', 'Payment to Casino Plus', -120, 880),
      saved('2026-11-24', '03:59 PM', 'Payment to Casino Plus', -120, 760)
   ];
   const model = o.model ?? 'deepseek-flash';
   const paths = o.pdf ? ['u1/a.pdf'] : ['u1/a.jpg', 'u1/b.jpg'];
   const file_hashes = o.pdf ? ['h1'] : ['h1', 'h2'];
   const tables: Record<string, unknown[]> = {
      document_scans: [{ id: 's1', origin: 'income_doc', paths, file_hashes, model }],
      income_documents: [{ id: 'i1', files: paths.map((path) => ({ path })), file_hashes, model }]
   };
   const downloads: string[] = [];
   const svc = {
      rpc: () =>
         Promise.resolve({
            data: {
               docs: [
                  { id: 's1', rows },
                  { id: 'i1', rows }
               ],
               merchants: SITES,
               ask: o.ask ?? true
            },
            error: null
         }),
      from: (t: string) => ({
         select: () => ({
            eq: () => ({
               // The copy of a PDF without its password: none here.
               eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }),
               in: (_c: string, ids: string[]) =>
                  Promise.resolve({ data: tables[t].filter((r) => ids.includes((r as { id: string }).id)), error: null })
            })
         })
      }),
      storage: {
         from: (bucket: string) => ({
            download: (path: string) => {
               downloads.push(`${bucket}/${path}`);
               return Promise.resolve({ data: o.gone ? null : new Blob([path], { type: o.pdf ? 'application/pdf' : 'image/jpeg' }) });
            }
         })
      }
   };
   return { svc, downloads };
};
/** A look that answers with these rows for the page with this name. */
const reader =
   (pages: Record<string, unknown[]>): Look =>
   (_s, page) =>
      Promise.resolve({ rows: pages[atob(page.data)] ?? [] });
const down: Look = () => Promise.reject(new Error('down'));
const REAL = line('2026-11-23', '01:55 PM', 'Payment to Casino Plus', -120);
const MISSED = line('2026-11-22', '03:10 PM', 'Payment to Play Zone', -520);

Deno.test('a payment that is only in the saved history is not asked about; one that it missed is', async () => {
   const w = world();
   const both = reader({ 'u1/a.jpg': [MISSED, REAL] });
   const r = await secondLook(w.svc, 'u1', { looks: { whole: both, big: both } });
   assertEquals(r.picked, {
      paid: [
         { php: 520, who: 'Play Zone', day: '2026-11-22', at: '15:10' },
         { php: 120, who: 'Casino Plus', day: '2026-11-23', at: '13:55' }
      ],
      back: []
   });
   assertEquals([r.unsure, r.pages], [false, 2]);
   // Saved in two tables, looked at once.
   assertEquals(w.downloads, ['income-docs/u1/a.jpg', 'income-docs/u1/b.jpg']);
   assertEquals(r.read, { whole: 2, big: 2 });
});

Deno.test('one look fails: the other must agree with the saved read, and that must not be the same kind of look', async () => {
   const one = { whole: reader({ 'u1/a.jpg': [REAL, MISSED] }), big: down };
   const r = await secondLook(world().svc, 'u1', { looks: one });
   assertEquals(
      r.picked?.paid.map((p) => p.day),
      ['2026-11-23']
   );
   const own = await secondLook(world({ model: 'gemini-3.8-flash' }).svc, 'u1', { looks: one });
   assertEquals([own.picked, own.unsure], [null, true]);
});

Deno.test('nothing sure = unsure, never a guess', async () => {
   for (const [w, looks] of [
      [world(), { whole: down, big: down }],
      [world(), { whole: null, big: null }],
      [world(), { whole: reader({}), big: reader({}) }],
      [world({ gone: true }), { whole: reader({}), big: reader({}) }]
   ] as const) {
      const r = await secondLook(w.svc, 'u1', { looks });
      assertEquals([r.picked, r.unsure], [null, true]);
   }
});

Deno.test('no casino money, or not to be asked by itself: no picture is opened', async () => {
   const never: Look = () => Promise.reject(new Error('must not be asked'));
   const looks = { whole: never, big: never };
   const none = world({ rows: [saved('2026-11-23', '01:55 PM', 'Payment to Sari Store', -120, 880)] });
   const off = world({ ask: false });
   for (const [w, o] of [
      [none, {}],
      [off, { onlyIfAsked: true }]
   ] as const) {
      const r = await secondLook(w.svc, 'u1', { looks, ...o });
      assertEquals([r.picked, r.unsure, w.downloads.length], [null, false, 0]);
   }
   // By hand it always works.
   assert((await secondLook(off.svc, 'u1', { looks: { whole: reader({ 'u1/a.jpg': [REAL] }), big: null } })).picked);
});

Deno.test('the question does not tell what the saved history says', () => {
   const p = lookPrompt(SITES);
   assertStringIncludes(p, 'Play Zone, ArionPlay');
   assert(!/2026-11|15:59|120/.test(p));
});

// A PDF history that Gemini read before: `whole` and the saved read are the same AI, and there are no strips.
const PDF_ROW = '2026-11-23 01:55 PM   Payment to Casino Plus   0000123456789   120.00      880.00';
const lookAtPdf = (o: { lines: string[] | null; row?: unknown; saved?: number; model?: string }) =>
   secondLook(
      world({
         pdf: true,
         model: o.model ?? 'gemini-3.8-flash',
         rows: [saved('2026-11-23', '01:55 PM', 'Payment to Casino Plus', o.saved ?? -120, 880)]
      }).svc,
      'u1',
      {
         looks: { whole: reader({ 'u1/a.pdf': [o.row ?? REAL] }), big: () => Promise.resolve(null) },
         pdfLines: () => Promise.resolve(o.lines)
      }
   );

Deno.test('a PDF: what its own text prints makes a payment sure', async () => {
   const r = await lookAtPdf({ lines: ['GCash Transaction History', PDF_ROW] });
   assertEquals(r.picked, { paid: [{ php: 120, who: 'Casino Plus', day: '2026-11-23', at: '13:55' }], back: [] });
   assertEquals([r.unsure, r.read], [false, { whole: 1, text: 1 }]);
});

Deno.test('a PDF: another amount in its text, or no text at all (a scan), and nothing is sure', async () => {
   const other = await lookAtPdf({ lines: [PDF_ROW.replace('120.00', '125.00')] });
   assertEquals([other.picked, other.unsure, other.read.text], [null, true, 1]);
   for (const lines of [null, []]) {
      const scan = await lookAtPdf({ lines });
      assertEquals([scan.picked, scan.unsure, scan.read], [null, true, { whole: 1 }]);
   }
});

Deno.test('a PDF: the AI copied the running balance as the amount, and the text does not say yes to it', async () => {
   const r = await lookAtPdf({ lines: [PDF_ROW], row: line('2026-11-23', '01:55 PM', 'Payment to Casino Plus', -880), saved: -880 });
   assertEquals([r.picked, r.unsure, r.read.text], [null, true, 1]);
});

Deno.test('a PDF: one look saw the money go out and the other saw it come in, and the text can not settle that', async () => {
   const r = await lookAtPdf({ lines: [PDF_ROW], saved: 120, model: 'deepseek-flash' });
   assertEquals([r.picked, r.unsure], [null, true]);
});

Deno.test('a picture has no text of its own: the text reader is not asked', async () => {
   let asked = 0;
   const both = reader({ 'u1/a.jpg': [REAL] });
   const pdfLines = () => {
      asked++;
      return Promise.resolve([PDF_ROW]);
   };
   const r = await secondLook(world().svc, 'u1', { looks: { whole: both, big: both }, pdfLines });
   assertEquals([asked, r.unsure, r.read], [0, false, { whole: 2, big: 2 }]);
});
