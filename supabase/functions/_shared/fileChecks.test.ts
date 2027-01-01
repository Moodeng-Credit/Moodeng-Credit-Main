import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { DRAWN_LOOKS, DRAWN_MS, fileResults, saveFileChecks, type SendFile, type SendRead, withDrawn } from './fileChecks.ts';
import type { Printed } from './paperFake.ts';
import type { PaperPrint, SampleFound } from './samplePaper.ts';

const bytes = (words = '') => new TextEncoder().encode(`\xff\xd8 ${words}`);
const photo = (path: string, words = '') => ({ path, mime: 'image/jpeg', bytes: bytes(words) });
const pdf = (path: string, words = '', locked = false) => ({ path, mime: 'application/pdf', bytes: bytes(words), locked });
const nothing: Printed = { addresses: [], company: null };
type Look = { printed?: Printed | null; sample?: SampleFound; read?: boolean };
/** What the shared reader gives: one entry a photo, in the order of the send. */
const print = (photos: Array<Look & { file: number }>, texts: PaperPrint['texts'] = []): PaperPrint => {
   const seen = photos.map((p) => ({ file: p.file, read: p.read ?? true, sample: p.sample ?? null, printed: p.printed === undefined ? nothing : p.printed }));
   return { sample: null, printed: [...texts.map((t) => t.printed), ...seen.flatMap((p) => p.printed ?? [])], photos: seen, texts };
};
const slip = { readable: true, doc_type: 'payslip', holder_name: 'Lina Villar', payslip: { employer: 'Tiny Shop' } };
const run = (over: Partial<SendRead>) => fileResults({ files: [photo('a.jpg')], docType: 'payslip', extracted: slip, print: print([{ file: 0 }]), sentDay: '2026-11-27', account: 'Lina Villar', ...over });
const states = (r: ReturnType<typeof fileResults>[number]) => [r.ai?.state, r.numbers?.state, r.dates?.state];

Deno.test('a good payslip: three times nothing found', () => {
   assertEquals(run({}), [{ path: 'a.jpg', ai: { state: 'ok' }, numbers: { state: 'ok' }, dates: { state: 'ok' } }]);
});

Deno.test('the file: a stamp alone is for a look, a maker’s name is bad, an editor is for a look, a locked PDF can’t be told', () => {
   const ai = (f: SendRead['files'][number]) => run({ files: [f] })[0].ai;
   const stamp = ai(photo('a.jpg', 'trainedAlgorithmicMedia'));
   assertEquals(stamp?.state, 'look');
   assertStringIncludes(stamp?.reason ?? '', 'Remini');
   assertEquals(ai(photo('a.jpg', 'trainedAlgorithmicMedia ChatGPT'))?.state, 'bad');
   assertEquals(ai(photo('a.jpg', 'Midjourney'))?.state, 'bad');
   assertEquals(ai(photo('a.jpg', 'Adobe Photoshop'))?.state, 'look');
   assertEquals(ai(pdf('a.pdf', '', true))?.state, 'cannot');
   assertEquals(ai(pdf('a.pdf', 'Midjourney', true))?.state, 'bad');
});

Deno.test('what only one photo shows is said on that photo', () => {
   const files = [photo('a.jpg'), photo('b.jpg', 'trainedAlgorithmicMedia'), photo('c.jpg')];
   const r = run({ files, print: print([{ file: 0 }, { file: 1 }, { file: 2, printed: { addresses: ['123 Business Avenue, New York'], company: 'Tiny Shop', name: 'TESTING 3' } }]) });
   assertEquals(r.map(states), [['ok', 'ok', 'ok'], ['look', 'ok', 'ok'], ['ok', 'bad', 'ok']]);
   assertStringIncludes(r[2].numbers?.reason ?? '', 'TESTING 3');
   assertStringIncludes(r[2].numbers?.reason ?? '', '123 Business Avenue');
});

Deno.test('a find of the whole send with no photo of its own: bad when it is one file, else a look at each of them', () => {
   const test = { ...slip, holder_name: 'Test Employee', fields: [{ key: 'date_issued', label: 'Issued', value: '2027-03-05', source_text: 'Issued March 5, 2027' }] };
   assertEquals(states(run({ extracted: test })[0]), ['ok', 'bad', 'bad']);
   const two = run({ extracted: test, files: [photo('a.jpg'), photo('b.jpg')], print: print([{ file: 0 }, { file: 1 }]) });
   assertEquals(two.map(states), [['ok', 'look', 'look'], ['ok', 'look', 'look']]);
   assertStringIncludes(two[0].dates?.reason ?? '', 'On one of the 2 files sent together');
});

Deno.test('no company on this photo, but on the next one: a normal address is nothing', () => {
   const plain = { ...slip, payslip: { employer: null } };
   const files = [photo('a.jpg'), photo('b.jpg')];
   const looks = (company: string | null) => print([{ file: 0, printed: { addresses: ['88 Corporate Drive'], company: null } }, { file: 1, printed: { addresses: [], company } }]);
   assertEquals(run({ extracted: plain, files, print: looks('Tiny Shop') }).map((r) => r.numbers?.state), ['ok', 'ok']);
   assertEquals(run({ extracted: plain, files, print: looks(null) }).map((r) => r.numbers?.state), ['bad', 'ok']);
});

Deno.test('nobody looked = no answer, never a tick', () => {
   assertEquals(run({ print: null })[0].numbers, undefined);
   assertEquals(run({ print: print([{ file: 0, read: false, printed: null }]) })[0].numbers, undefined);
   // The thirteenth photo of a send is not in the print.
   assertEquals(run({ files: [photo('a.jpg'), photo('b.jpg')], print: print([{ file: 0 }]) })[1].numbers, undefined);
   assertEquals(run({ extracted: null })[0].dates, undefined);
   assertEquals(run({ files: [pdf('a.pdf')], print: print([], [{ words: false, sample: null, printed: { addresses: [] } }]) })[0].numbers, undefined);
});

Deno.test('looked at and not readable: can’t tell. A printed name is enough to say something', () => {
   const unread = { readable: false, doc_type: 'other' };
   const r = run({ extracted: unread, docType: null })[0];
   assertEquals(states(r), ['ok', 'cannot', 'cannot']);
   assertEquals(run({ extracted: unread, docType: null, print: print([{ file: 0, printed: { addresses: [], company: 'Tiny Shop' } }]) })[0].numbers, { state: 'ok' });
});

Deno.test('one photo of three our reader could not use: no tick for its dates. With a PDF between them nobody knows which photo', () => {
   const files = [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')];
   const all = print(files.map((_f, file) => ({ file })));
   const x = { ...slip, left_out: [{ page: 2, what: 'too dark' }] };
   assertEquals(run({ files, extracted: x, print: all }).map(states), [['ok', 'ok', 'ok'], ['ok', 'cannot', 'cannot'], ['ok', 'ok', 'ok']]);
   const mixed = run({ files: [pdf('a.pdf'), photo('b.jpg')], extracted: x, print: print([{ file: 1 }], [{ words: true, sample: null, printed: { addresses: [] } }]) });
   assertEquals(mixed.map((r) => r.dates?.state), ['ok', undefined]);
});

Deno.test('“SAMPLE” on one page, an example address in a PDF’s own text', () => {
   const files = [photo('a.jpg'), pdf('b.pdf')];
   const r = run({
      files,
      print: print([{ file: 0, sample: { level: 'fake', words: ['SAMPLE PAYSLIP, NOT AN OFFICIAL DOCUMENT'] } }], [{ words: true, sample: null, printed: { addresses: ['123 Main Street, Anytown'] } }])
   });
   assertEquals(r.map((f) => f.numbers?.state), ['bad', 'bad']);
   assertStringIncludes(r[0].numbers?.reason ?? '', 'SAMPLE PAYSLIP');
   assertStringIncludes(r[1].numbers?.reason ?? '', 'Anytown');
   assertEquals(run({ print: print([{ file: 0, sample: { level: 'look', words: ['Sample payslip'] } }]) })[0].numbers?.state, 'look');
});

Deno.test('GCash: the same reference twice is bad, a wrong length is for a look', () => {
   const rows = (...refs: string[]) => ({ readable: true, doc_type: 'gcash_history', holder_name: 'Lina Villar', transactions: refs.map((n) => ({ date: '2026-11-20', amount: 5, source_text: `Transfer Ref No. ${n}` })) });
   const of = (...refs: string[]) => run({ docType: 'gcash_history', extracted: rows(...refs) })[0].numbers;
   assertEquals(of('1234567890123', '1234567890124'), { state: 'ok' });
   assertEquals(of('1234567890123', '1234567890123')?.state, 'bad');
   assertEquals(of('1234567890')?.state, 'look');
});

Deno.test('a due date still to come is normal, a day that does not exist is not', () => {
   const bill = (value: string, source_text: string) => ({ readable: true, doc_type: 'other', fields: [{ key: 'due_date', label: 'Due date', value, source_text }] });
   const of = (value: string, words: string) => run({ docType: 'other', extracted: bill(value, words) })[0].dates?.state;
   assertEquals(of('2027-01-15', 'Due January 15, 2027'), 'ok');
   assertEquals(of('2026-02-30', 'Due February 30, 2026'), 'bad');
});

Deno.test('saving: one call with every file, and a failure is only logged', async () => {
   const calls: unknown[] = [];
   const send = () => ({ files: [photo('a.jpg')], docType: 'payslip', extracted: slip, print: print([{ file: 0 }]), sentDay: '2026-11-27' });
   const svc = (error: { message: string } | null) => ({ rpc: (name: string, args: Record<string, unknown>) => (calls.push([name, args.p_by, args.p_version, (args.p_rows as unknown[]).length]), Promise.resolve({ error })) });
   await saveFileChecks(svc(null), send);
   await saveFileChecks(svc({ message: 'no such function' }), send);
   await saveFileChecks({}, send);
   await saveFileChecks(svc(null), () => {
      throw new Error('broken');
   });
   assertEquals(calls, [
      ['save_file_checks', 'code', 1, 1],
      ['save_file_checks', 'code', 1, 1]
   ]);
});

// ---- A drawn picture (pictureKind.ts). The pictures are made here, 320 × 320 pixels. ----

const DRAWN = 'No AI stamp, but no part of this picture is perfectly flat, as it is in a real screenshot: it looks drawn or redrawn by a tool. A photo enhancer does that too: ask for the original.';

const SIDE = 320;
/** A colour PNG from one value a byte, with `words` after its end. The checksums stay empty: we do not read them. */
const png = async (value: (i: number) => number, words = '') => {
   const row = SIDE * 3 + 1;
   const raw = Uint8Array.from({ length: SIDE * row }, (_, i) => (i % row ? value(i) : 0));
   const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
   const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
   const chunk = (type: string, data: Uint8Array | number[]) => [...u32(data.length), ...new TextEncoder().encode(type), ...data, 0, 0, 0, 0];
   const parts = [chunk('IHDR', [...u32(SIDE), ...u32(SIDE), 8, 2, 0, 0, 0]), chunk('IDAT', packed), chunk('IEND', [])];
   return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...parts.flat(), ...new TextEncoder().encode(words)]);
};
/** A tiny wobble everywhere, the same each time the test runs. */
const drawnPage = (words = '') => {
   let s = 7;
   return png(() => 244 + (((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 16) % 3), words);
};
const flatPage = () => png((i) => (Math.floor(i / 961) % 40 < 4 ? 30 : 255));
const shot = (path: string, b: Uint8Array): SendFile => ({ path, mime: 'image/png', bytes: b });
const sendOf = (files: SendFile[]): SendRead => ({ files, docType: 'payslip', extracted: slip, print: print(files.map((_f, file) => ({ file }))), sentDay: '2026-11-27' });
const drawnIn = async (files: SendFile[]) => (await withDrawn(sendOf(files))).files.map((f) => f.drawn);

Deno.test('a drawn picture is for a look, an editor is said too, a stamp or a maker’s name keeps its own answer', () => {
   const ai = (words: string, drawn?: boolean) => run({ files: [{ ...photo('a.jpg', words), drawn }] })[0].ai;
   assertEquals(ai('', true), { state: 'look', reason: DRAWN });
   assertEquals(ai('Adobe Photoshop', true), { state: 'look', reason: `${DRAWN} It was also saved by Photoshop, a photo editor.` });
   assertEquals(ai('trainedAlgorithmicMedia', true), { state: 'look', reason: 'The file has an AI stamp. A photo enhancer like Remini leaves the same stamp: ask for the original.' });
   assertEquals(ai('Midjourney', true), { state: 'bad', reason: 'The file itself says it was made with Midjourney.' });
   for (const words of ['trainedAlgorithmicMedia', 'Midjourney']) assertEquals(ai(words, true), ai(words));
});

Deno.test('looking at the pictures: a drawn page is marked, a flat screenshot, a PDF and broken bytes are left as they are', async () => {
   const drawn = await drawnPage();
   const files = [shot('a.png', drawn), shot('b.png', await flatPage()), { ...pdf('c.pdf'), bytes: drawn }, shot('d.png', drawn.subarray(0, 200)), shot('e.png', new Uint8Array(0)), photo('f.jpg')];
   const before = files.map((f) => ({ ...f }));
   const send = sendOf(files);
   const after = await withDrawn(send);
   assertEquals(after.files.map((f) => f.drawn), [true, undefined, undefined, undefined, undefined, undefined]);
   assertEquals(after.files.slice(1).every((f, i) => f === files[i + 1]), true);
   // What was handed in is not touched.
   assertEquals(send.files, files);
   assertEquals(files, before);
   // Not even bytes at all: no error.
   const none = shot('g.png', undefined as unknown as Uint8Array);
   assertEquals(await drawnIn([none, shot('a.png', drawn)]), [undefined, true]);
});

Deno.test('at most 3 pictures of a send are opened, and only the opened ones count', async () => {
   const drawn = await drawnPage();
   const flat = await flatPage();
   assertEquals(DRAWN_LOOKS, 3);
   assertEquals(await drawnIn(Array.from({ length: 5 }, (_, i) => shot(`${i}.png`, drawn))), [true, true, true, undefined, undefined]);
   const last = await drawnIn([...Array.from({ length: 6 }, (_, i) => shot(`${i}.png`, flat)), shot('last.png', drawn)]);
   assertEquals(last, [...Array(6).fill(undefined), true]);
   // A stamp or a maker's name: the answer is there, so it is not opened and does not count.
   const stamped = shot('s.png', await drawnPage('trainedAlgorithmicMedia'));
   const named = shot('n.png', await drawnPage('Midjourney'));
   const page = shot('p.png', drawn);
   assertEquals(await drawnIn([stamped, named, stamped, page, page, page]), [undefined, undefined, undefined, true, true, true]);
});

Deno.test('the looks stop when the time is used up: the pictures after that are left as they are', async () => {
   const drawn = await drawnPage();
   const flat = await flatPage();
   const files = [shot('a.png', flat), shot('b.png', drawn), shot('c.png', drawn)];
   // The clock jumps past the limit after it was read three times: at the start, before the first and before the second file.
   let reads = 0;
   const clock = () => (reads++ < 3 ? 0 : DRAWN_MS);
   assertEquals((await withDrawn(sendOf(files), clock)).files.map((f) => f.drawn), [undefined, true, undefined]);
   // With time left, both are found.
   assertEquals((await withDrawn(sendOf(files), () => 0)).files.map((f) => f.drawn), [undefined, true, true]);
});

Deno.test('saving a drawn picture: the row says look, with the words', async () => {
   const rows: unknown[] = [];
   const svc = { rpc: (_name: string, args: Record<string, unknown>) => (rows.push(...(args.p_rows as unknown[])), Promise.resolve({ error: null })) };
   const files = [shot('a.png', await drawnPage()), shot('b.png', await flatPage())];
   await saveFileChecks(svc, () => sendOf(files));
   const rest = { numbers: { state: 'ok' }, dates: { state: 'ok' } };
   assertEquals(rows, [
      { path: 'a.png', ai: { state: 'look', reason: DRAWN }, ...rest },
      { path: 'b.png', ai: { state: 'ok' }, ...rest }
   ]);
});
