import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { rejectedMessageFor } from './loanAccess.ts';
import { holdWords, withSample } from './paperChecks.ts';
import { gradeWarnings, plainRedFlags } from './preScreeningAsk.ts';
import { inBoth, madeWithChatGpt, readPrint, sampleFlag, sampleIn, sampleMode, sampleOf, sampleWords, signsIn } from './samplePaper.ts';
import { rejectForSample } from './samplePaperReject.ts';

// Everyone and every company here is made up.
// deno-lint-ignore no-explicit-any
type Any = any;
const level = (...lines: string[]) => sampleOf(signsIn(lines))?.level ?? null;
const photo = { mime: 'image/jpeg', bytes: new Uint8Array([1]) };
const FAKE = ['SAMPLE PAYSLIP • NOT AN OFFICIAL PAYROLL DOCUMENT', 'Do not use as proof of income or employment.'];

Deno.test('off unless the setting says reject or observe', () => {
   assertEquals(['reject', ' Observe ', 'on', '', null].map(sampleMode), ['reject', 'observe', 'off', 'off', 'off']);
});

Deno.test('a paper that says it is not real', () => {
   assertEquals(level('SAMPLE PAYSLIP • NOT AN OFFICIAL PAYROLL DOCUMENT'), 'fake');
   assertEquals(level('This is an unofficial mockup created for layout/reference purposes only.'), 'fake');
   assertEquals(level('SAMPLE PAYSLIP', 'Do not use as proof of income or employment.'), 'fake');
   assertEquals(level('AI-generated payslip'), 'fake');
   assertEquals(level('For demo purposes only'), 'fake');
});

Deno.test('one soft sign alone is for a person', () => {
   for (const l of ['Sample Payslip', 'CONTOH SLIP GAJI', 'This is not an official payslip', 'Do not use as proof of income', 'Company name and pay date changed as requested']) assertEquals(level(l), 'look', l);
   // A payroll app's own screen: still a person, never by itself.
   assertEquals(level('This is not an official payslip.', 'Not to be used as proof of employment.'), 'look');
});

Deno.test('what honest papers print is nothing', () => {
   for (const l of [
      'This is not an official receipt',
      'THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX',
      'This is a system generated payslip. No signature required.',
      'This is a computer-generated document',
      'For reference purposes only',
      'Not valid without company seal',
      'This is not an official payslip without signature',
      'Unofficial receipt',
      'AI-generated image',
      'Mockup Design Studio Inc.',
      'Sample Street, Quezon City',
      'Free sample received',
      'This is not an official bank statement',
      'Certificate of Employment',
      'Payroll Document No. 12',
      'For whatever legal purpose it may serve'
   ]) assertEquals(level(l), null, l);
});

const findSample = async (...a: Parameters<typeof readPrint>) => (await readPrint(...a)).sample;

Deno.test('a photo is read twice, and both reads must see it', async () => {
   let n = 0;
   const reads = (...a: Any[]) => ((n = 0), () => { const lines = a[n++]; return Promise.resolve(lines ? { lines, printed: { addresses: [] } } : null); });
   assertEquals((await findSample([photo], [], reads(FAKE, FAKE)))?.level, 'fake');
   assertEquals(await findSample([photo], [], reads(FAKE, [])), null);
   assertEquals(await findSample([photo], [], reads(FAKE, null)), null);
   assertEquals(await findSample([photo], [], reads([], FAKE)), null);
   assertEquals(n, 1); // nothing on it: not read again
   // The second read saw the title only.
   assertEquals((await findSample([photo], [], reads(FAKE, ['Sample payslip'])))?.level, 'look');
   assertEquals(inBoth(signsIn(FAKE), signsIn(['nothing'])).lines, []);
});

Deno.test('an example address is read a second time and never counts as "sample": only a person is asked to look', async () => {
   const at = (addresses: string[], company: string | null = null, lines: string[] = []) => ({ lines, printed: { addresses, company } });
   const read = async (...a: Any[]) => {
      let n = 0;
      const r = await readPrint([photo], [], () => Promise.resolve(a[n++] ?? null));
      return [r.sample?.level ?? null, r.printed[0]?.addresses ?? null, n];
   };
   const example = '123 Business Avenue, New York, NY';
   assertEquals(await read(at([example]), at([example])), [null, [example], 2]);
   assertEquals(await read(at([example]), at(['128 Business Avenue, New York, NY'])), [null, [], 2]); // the second read saw another number
   assertEquals(await read(at([example]), null), [null, [example], 2]);
   assertEquals(await read(at(['12 Mabini St, Cebu'], 'Tiny Shop')), [null, ['12 Mabini St, Cebu'], 1]); // a normal paper costs one read, as before
   // One soft sign and an example address are not two signs of a sample: nobody is turned down by it.
   assertEquals(await read(at([example], null, ['Sample payslip']), at([example], null, ['Sample payslip'])), ['look', [example], 2]);
   assertEquals(level('Sample payslip', '123 Main Street, Anytown', 'Company Name'), 'look');
});

Deno.test('the one reader gives the lines and what is printed, and a broken answer is not "nothing on it"', async () => {
   const real = globalThis.fetch;
   let asked = '';
   const answer = async (text: string) => {
      globalThis.fetch = ((_u: Any, init: Any) => ((asked += String(init?.body ?? '')), Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text }] } }] })))) as Any;
      return (await sampleIn([photo], [], () => Promise.resolve('k')))?.printed;
   };
   try {
      assertEquals(await answer('{"lines":[],"addresses":["12 Mabini St"],"company":"Tiny Shop","paid":{"words":"PAID","date":"2026-11-30","printed":"Nov 30, 2026"}}'), [{ addresses: ['12 Mabini St'], company: 'Tiny Shop', paid: { words: 'PAID', date: '2026-11-30', printed: 'Nov 30, 2026' } }]);
      assertEquals(await answer('not json'), []);
      assert(asked.includes('addresses') && asked.includes('Copy the lines this paper prints about itself'));
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('a PDF is read by its own text', async () => {
   const none = () => Promise.resolve(null);
   assertEquals((await findSample([], [`Payslip\n${FAKE[0]}\nNet pay 9,000.00`], none))?.words, [FAKE[0]]);
   assertEquals(await findSample([], ['Payslip\nNet pay 9,000.00'], none), null);
});

Deno.test('the team sees the printed words, the borrower never does', () => {
   const found = { level: 'fake' as const, words: FAKE };
   assert(sampleWords(found).includes(FAKE[0]));
   assertEquals([sampleFlag(found).code, sampleFlag(found).severity], ['sample_paper', 'red']);
   const { message, kind } = rejectedMessageFor(true, 'sample_paper');
   assertEquals(kind, 'rejected_linked');
   assert(!/sample|official|fake|mock/i.test(`${message.title} ${message.body}`));
   const line = `🧾 ${sampleWords(found)}`;
   const grade = { flags: [line, 'other'], sample_paper: { fake: true, line, words: FAKE } } as Any;
   assertEquals(gradeWarnings(grade), ['other']); // these become questions to them
   assert(plainRedFlags(grade).includes(line)); // never an automatic yes
});

Deno.test('a date or address that can not be real, at sign-up: stops the automatic yes, and no question to them is made from it', () => {
   const line = '🔴 On a paper: The address on it is an example, like in a template: “123 Main Street”. Check that the company on it is real.';
   const grade = { flags: [line, 'other'], made_up_paper: line } as Any;
   assertEquals(gradeWarnings(grade), ['other']);
   assertEquals(plainRedFlags(grade), [line]);
});

Deno.test('the label on the paper, also when nothing else on it was read', () => {
   const c = withSample(null, FAKE);
   assertEquals(c.hold, ['sample']);
   assert(holdWords(c)[0].includes('SAMPLE PAYSLIP'));
});

const inFile = (s: string) => ({ mime: 'image/png', bytes: Uint8Array.from(s, (c) => c.charCodeAt(0)) });
const GPT = inFile('c2pa trainedAlgorithmicMedia softwareAgent ChatGPT');

Deno.test('a photo file that names ChatGPT next to the AI stamp counts as fake; one of the two alone does not', async () => {
   assertEquals(madeWithChatGpt([inFile('plain'), GPT]), { level: 'fake', words: ['Made with ChatGPT'] });
   assertEquals(madeWithChatGpt([inFile('trainedAlgorithmicMedia Google Generative AI SynthId')]), null); // Remini and other enhancers
   assertEquals(madeWithChatGpt([inFile('a screenshot, ChatGPT')]), null);
   assertEquals(madeWithChatGpt([inFile('trainedAlgorithmicMedia Midjourney')]), null); // the team looks
   assertEquals(madeWithChatGpt([]), null);
   // It stands in the file: no reader is asked, and none is needed.
   const noKey = () => Promise.reject(new Error('not asked'));
   assertEquals((await sampleIn([GPT], [], noKey))?.sample?.words, ['Made with ChatGPT']);
   // No key = nobody looked at it: said, never taken for clean.
   assertEquals(await sampleIn([inFile('plain')], [], noKey), { sample: null, printed: [], photos: [{ read: false, sample: null, printed: null }], texts: [] });
});

Deno.test('ChatGPT: the team reads it in plain words, not as printed on the paper', () => {
   const found = { level: 'fake' as const, words: ['Made with ChatGPT'] };
   assertEquals(sampleWords(found), 'The photo file itself says it was made with ChatGPT.');
   assertEquals([sampleFlag(found).code, sampleFlag(found).severity], ['sample_paper', 'red']);
   assertEquals(holdWords(withSample(null, found.words)), ['the photo file itself says it was made with ChatGPT']);
});

/** A small database: what is written is kept. */
const world = (over: Any = {}) => {
   const writes: Any[] = [];
   const user = { id: 'u', username: 'made_up', display_name: 'Made Up', loan_access_status: null, account_status: 'active', ...over.user };
   const svc = {
      from: (table: string) => {
         let op = 'select';
         let head = false;
         let badJson = false;
         const one = () => {
            if (table === 'users') return op === 'update' ? { ...user, loan_access_status: 'rejected' } : user;
            if (table === 'telegram_bot_settings') return { value: over.mode ?? 'reject' };
            if (table === 'linked_account_alerts') return over.back ? { team_cleared_at: '2026-01-01T00:00:00Z' } : null;
            return null;
         };
         const list = () => (table === 'team_notes' && over.noted ? [{ id: 'n' }] : []);
         const c: Any = {
            select: (_: Any, o: Any) => ((head = o?.head === true), c),
            update: (v: Any) => ((op = 'update'), writes.push([table, v]), c),
            insert: (v: Any) => ((op = 'insert'), writes.push([table, v]), c),
            upsert: (v: Any) => ((op = 'upsert'), writes.push([table, v]), c),
            maybeSingle: () => Promise.resolve({ data: one(), error: over.broken === table ? { message: 'down' } : null }),
            single: () => Promise.resolve({ data: one(), error: null }),
            then: (ok: Any, no: Any) => Promise.resolve(head ? { count: over.loans ?? 0, error: null } : { data: badJson ? null : list(), error: badJson ? { message: 'invalid input syntax for type json' } : null }).then(ok, no)
         };
         for (const m of ['eq', 'neq', 'is', 'in', 'not', 'or', 'gt', 'gte', 'lt', 'lte', 'order', 'limit', 'overlaps', 'ilike', 'filter']) c[m] = () => c;
         // As the real one: an array goes out as {…}, which a jsonb column refuses. Only text (or an object) works.
         c.contains = (_: Any, v: Any) => ((badJson = Array.isArray(v)), c);
         return c;
      },
      rpc: () => Promise.resolve({ data: null, error: null })
   };
   return { svc: svc as Any, writes, status: () => writes.filter(([t, v]) => t === 'users' && v.loan_access_status).map(([, v]) => v.loan_access_reject_reason), notes: () => writes.filter(([t]) => t === 'team_notes').map(([, v]) => v) };
};
const act = async (w: Any, found = { level: 'fake' as 'fake' | 'look', words: FAKE }) => {
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}'))) as Any;
   try {
      return await rejectForSample(w.svc, 'u', found, 'proof link');
   } finally {
      globalThis.fetch = real;
   }
};
const e2e = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

e2e('a new person is rejected, with the story on their file', async () => {
   const w = world();
   assertEquals((await act(w))?.done, 'rejected');
   assertEquals(w.status(), ['sample_paper']);
   assertEquals([w.notes().length, w.notes()[0].source], [1, 'person']);
   assert(w.notes()[0].lines[0].text.includes(FAKE[0]));
});

e2e('made with ChatGPT: the same steps, and the team note says so', async () => {
   const found = { level: 'fake' as const, words: ['Made with ChatGPT'] };
   const w = world();
   assertEquals((await act(w, found))?.done, 'rejected');
   assert(w.notes()[0].lines[0].text.startsWith('The photo file itself says it was made with ChatGPT.'));
   assertEquals((await act(world({ loans: 1 }), found))?.done, 'stopped');
   assertEquals((await act(world({ back: true }), found))?.done, 'kept');
});

e2e('approved, or with a funded loan: no new loans, and their request comes off the board', async () => {
   for (const over of [{ user: { loan_access_status: 'approved' } }, { loans: 1 }]) {
      const w = world(over);
      assertEquals((await act(w))?.done, 'stopped');
      assertEquals(w.writes.filter(([t]: Any) => t === 'loans').map(([, v]: Any) => v.on_hold_reason), ['team_check']);
   }
});

e2e('nothing by itself: one soft sign, let back in, test mode, off, already closed, or the database down', async () => {
   const cases: Array<[Any, string | null, 'fake' | 'look']> = [
      [{}, 'look', 'look'],
      [{ back: true }, 'kept', 'fake'],
      [{ mode: 'observe' }, 'observed', 'fake'],
      [{ mode: 'off' }, null, 'fake'],
      [{ user: { loan_access_status: 'rejected' } }, null, 'fake'],
      [{ broken: 'users' }, null, 'fake'],
      [{ broken: 'linked_account_alerts' }, null, 'fake']
   ];
   for (const [over, done, level] of cases) {
      const w = world(over);
      assertEquals((await act(w, { level, words: FAKE }))?.done ?? null, done, JSON.stringify(over));
      assertEquals(w.status(), []);
   }
});

e2e('one note, not one for every file', async () => {
   const w = world({ noted: true });
   await act(w);
   assertEquals(w.notes(), []);
});
