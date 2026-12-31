// The look for changed numbers before an automatic yes. Every paper and number here is made up; the AI is faked.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { changedFlag, changedNumbersOn, inBothReads, lookForChanged, type NumberSign, numbersLookDry, numbersTry, signsOf, tryNumbers } from './changedNumbers.ts';
import { flagsForOpinion } from './incomeDocPhotos.ts';
import { buildSections, type Flag, picturesOf, verdictOf, withFlag } from './incomeDocs.ts';
import { afterLateLook } from './lateLooks.ts';
import { NUMBERS_UNCHECKED_FLAG, notLookedFlag } from './notLooked.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const sign = (number: string, more: Partial<NumberSign> = {}): NumberSign => ({ where: 'Net pay', number, what: 'lower', how: 'The first digits sit lower than the rest.', sure: true, ...more });
const photo = { mime: 'image/png', bytes: new Uint8Array([1]) };
const time = () => {
   let at = 0;
   return { until: 90_000, now: () => at, sleep: (ms: number) => ((at += ms), Promise.resolve()) };
};
const look = async (answers: Array<NumberSign[] | null>) => {
   let n = 0;
   const out = await lookForChanged([photo], () => Promise.resolve(answers[n++] ?? null), time());
   return [out.signs.map((s) => s.number), out.open, n];
};

Deno.test('two reads must see it; an unsure sign is none; no answer is open, never clean', async () => {
   assertEquals(await look([[]]), [[], [], 1], 'nothing: one read');
   assertEquals(await look([[sign('5,158.25')], [sign('5158.25')]]), [['5,158.25'], [], 2]);
   assertEquals(await look([[sign('5,158.25')], []]), [[], [], 2], 'one of two');
   assertEquals(await look([[sign('5,158.25', { sure: false })]]), [[], [], 1]);
   assertEquals(await look([]), [[], [0], 3]);
   assertEquals(await look([[sign('5,158.25')], null, null, null]), [[], [0], 4], 'a find with no second answer is not known');
   // Many changed numbers: each read may name other ones.
   assertEquals(inBothReads([sign('1'), sign('2'), sign('3')], [sign('4'), sign('5'), sign('6')]).length, 3);
   assertEquals(inBothReads([sign('1'), sign('2')], [sign('4'), sign('5'), sign('6')]).length, 0);
});

Deno.test('two numbers of one row are one find, by its day and time; a covered number is none', () => {
   const at = (where: string, number: string, more: Partial<NumberSign> = {}) => sign(number, { where, ...more });
   const both = (a: NumberSign, b: NumberSign) => inBothReads([a], [b]).length;
   assertEquals(both(at('Nov 30, 2026 2:31 PM', '9,300.00'), at('Nov 30, 2026 2:31 PM, Credit', '12 ,198.25')), 1);
   assertEquals(both(at('Nov 30 2:31 PM', '9,300.00'), at('Nov 30 02:31 PM', '12,198.25')), 1);
   assertEquals(both(at('Nov 30, 2026 2:31 PM', '9,300.00'), at('Nov 30, 2026 2:31 AM', '12,198.25')), 0);
   assertEquals(both(at('Nov 30, 2026', '9,300.00'), at('Nov 30, 2026', '12,198.25')), 0, 'a day has many rows');
   assertEquals(both(at('Net pay', '9,300.00'), at('Net pay', '12,198.25')), 0);
   for (const s of [{ what: 'patch', how: 'A dark patch.' }, { what: 'touches', how: 'A dark rectangular box sits over the number.' }, { what: 'font', how: 'Something covers the balance.' }]) assertEquals(both(at('Balance', '1.00', s), at('Balance', '1.00', s)), 0, s.how);
   assertEquals(both(at('Net pay', '1.00', { how: 'It covers a line of the table.' }), at('Net pay', '1.00')), 1);
});

Deno.test('the answer, the switch, the settings of a try', () => {
   assertEquals([signsOf({}), signsOf(null), signsOf({ signs: [] }), signsOf({ signs: [{ number: 12, how: 'x', sure: 'yes' }, { where: 'a' }] })], [null, null, [], [{ where: '', number: '12', what: '', how: 'x', sure: false }]]);
   assertEquals([changedNumbersOn([]), changedNumbersOn(null), changedNumbersOn([{ key: 'changed_numbers', value: ' ON ' }]), changedNumbersOn([{ key: 'changed_numbers', value: 'off' }])], [false, false, true, false]);
   assertEquals(numbersTry({}), { reads: 2, system: undefined, level: undefined, sharp: undefined });
   for (const bad of [{ reads: 1 }, { reads: 6 }, { level: 'max' }, { sharp: 'low' }, { system: ' ' }, { sytem: 'x' }, 'x']) assertEquals(typeof numbersTry(bad), 'string', JSON.stringify(bad));
});

Deno.test('a find: orange, the number and the sign named, on "Not edited", for a person; the borrower’s questions never hear of it', () => {
   const flag = changedFlag([sign('12,198.25', { where: 'Nov 30 balance' })]) as Flag;
   for (const w of ['12,198.25', 'Nov 30 balance', 'sit lower']) assertStringIncludes(flag.detail, w);
   assertEquals([flag.code, flag.severity, changedFlag([])], ['visual_anomaly', 'orange', null]);
   assertEquals(verdictOf([flag], 'payslip').verdict, 'needs_review');
   assertEquals(flagsForOpinion([flag, { code: 'visual_anomaly', severity: 'orange', detail: 'The reader saw another font' }])?.length, 1);
   const checks = buildSections([], { ok: true });
   const of = (f: Flag) => withFlag(checks, f).find((c) => c.key === 'authentic')!;
   assertEquals([of(flag).status, of(notLookedFlag(NUMBERS_UNCHECKED_FLAG, ['a.png'])).status, withFlag(checks, flag).filter((c) => c.status === 'warn').length], ['warn', 'skip', 1]);
   assertEquals(verdictOf([notLookedFlag(NUMBERS_UNCHECKED_FLAG, ['a.png'])], 'payslip').verdict, 'needs_review');
});

Deno.test('later: answered and clean, the mark goes and the other looks stay on the paper', () => {
   const open = notLookedFlag(NUMBERS_UNCHECKED_FLAG, ['a.png']);
   const checks = withFlag(buildSections([], { ok: true }), open).map((c) => (c.key === 'not_ai' ? { ...c, looks: [{ look: 'sample' as const, photos: 1, answered: 1 }, { look: 'numbers' as const, photos: 1, answered: 0 }] } : c));
   const row: Any = { flags: [open], checks, memo: `x\n🟠 ${open.detail}`, verdict: 'needs_review', doc_type: 'payslip', score: null, extracted: null, metrics: null };
   const after = afterLateLook(row, { found: [], settled: [NUMBERS_UNCHECKED_FLAG], looks: [{ look: 'numbers', photos: 1, answered: 1 }] });
   assertEquals([after.flags, after.verdict, after.memo, after.checks.find((c) => c.key === 'authentic')?.status], [[], 'looks_good', 'x', 'pass']);
   assertEquals(after.checks.find((c) => c.key === 'not_ai')?.looks, [{ look: 'sample', photos: 1, answered: 1 }, { look: 'numbers', photos: 1, answered: 1 }]);
});

Deno.test('only pictures: a PDF read by its text has none', () => {
   const files = [{ name: 'a.pdf', mime: 'application/pdf' }, { name: 'b.png', mime: 'image/png' }];
   assertEquals([picturesOf(files, false), picturesOf(files, true), picturesOf(files, undefined), picturesOf(null, true)], [['b.png'], ['a.pdf', 'b.png'], ['a.pdf', 'b.png'], []]);
});

Deno.test('a try: every read apart, each two of them together, with other words and settings; nothing to look at is said', async () => {
   const asked: Any[] = [];
   const real = globalThis.fetch;
   let n = 0;
   globalThis.fetch = ((u: Any, init: Any) => {
      if (!String(u).includes('generativelanguage')) return Promise.resolve(Response.json({}));
      asked.push(JSON.parse(String(init.body)));
      const signs = n++ === 1 ? [] : [sign('5,158.25')];
      return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ signs }) }] } }] }));
   }) as typeof fetch;
   try {
      const out: Any = await tryNumbers([photo], { reads: 3, system: 'Look hard.', level: 'high', sharp: 'high' }, () => Promise.resolve('k'));
      assertEquals([out.ok, out.find, out.pairs, out.no_answer, out.each[0].sure], [true, false, [false, true, false], 0, [1, 0, 1]]);
      assertEquals([asked[0].systemInstruction.parts[0].text, asked[0].generationConfig.thinkingConfig.thinkingLevel, asked[0].generationConfig.mediaResolution], ['Look hard.', 'high', 'MEDIA_RESOLUTION_HIGH']);
      await tryNumbers([photo], { reads: 2 }, () => Promise.resolve('k'));
      assertEquals(asked[3].contents[0].parts[0].mediaResolution, { level: 'MEDIA_RESOLUTION_ULTRA_HIGH' });
      assertEquals([((await tryNumbers([], { reads: 2 }, () => Promise.resolve('k'))) as Any).pictures, (await tryNumbers([photo], { reads: 2 }, () => Promise.resolve(null))).ok], [0, false]);
      const real40 = (_s: Any, id: string) => Promise.resolve(id === 'good' ? { photos: [photo], of: { doc_type: 'payslip' } } : { status: 400, ok: false, error: 'bad id' });
      const dry = await numbersLookDry({} as Any, { id: 'good', reads: 2 }, real40, () => Promise.resolve('k'));
      assertEquals([dry.status, dry.doc_type, dry.pictures], [200, 'payslip', 1]);
      assertEquals([(await numbersLookDry({} as Any, { id: 'x' }, real40, () => Promise.resolve('k'))).status, (await numbersLookDry({} as Any, { id: 'good', files: [] }, real40, () => Promise.resolve('k'))).status], [400, 400]);
   } finally {
      globalThis.fetch = real;
   }
   assert(asked.length > 0);
});
