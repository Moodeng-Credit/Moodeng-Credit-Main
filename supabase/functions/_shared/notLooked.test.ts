import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { findGarbled, lookForGarbled, wordsOf } from './garbledWords.ts';
import { flagsForOpinion } from './incomeDocPhotos.ts';
import { buildSections, type Flag, NO_ROWS_TEXT, pageWithoutList, RESEND_TEXT, resendText, scoreParts, verdictOf } from './incomeDocs.ts';
import { afterLateLook, lateLook, lateLookDue, startLateLooks } from './lateLooks.ts';
import { askAgain, GARBLED_UNCHECKED_FLAG, LOOK_SIDE_BY_SIDE, LOOK_TRIES, notLookedFlag, SAMPLE_UNCHECKED_FLAG } from './notLooked.ts';
import { copiedWords, readPrint, SAMPLE_LIST, sampleInCopy } from './samplePaper.ts';

// Everyone and every company here is made up.
// deno-lint-ignore no-explicit-any
type Any = any;
const SAYS = 'SAMPLE PAYSLIP - NOT AN OFFICIAL PAYROLL DOCUMENT';
const photo = { mime: 'image/jpeg', bytes: new Uint8Array([1]), file: 0 };
/** A clock that only moves when something waits or is read. */
const time = (until = 90_000, readMs = 1_000) => {
   let at = 0;
   return { until, now: () => at, sleep: (ms: number) => ((at += ms), Promise.resolve()), read: () => void (at += readMs) };
};
const print = (lines: string[]) => ({ lines, printed: { addresses: [], company: null } }) as Any;
const looked = async (answers: Any[], t = time()) => {
   let n = 0;
   const out = await readPrint([photo], [], () => (t.read(), n++, Promise.resolve(answers[n - 1] ?? null)), t);
   return [out.sample?.level ?? null, out.photos?.[0].read, n];
};

Deno.test('the look for "sample": no answer is asked again, and what stays open is never a clean photo', async () => {
   assertEquals(await looked([print([])]), [null, true, 1], 'nothing on it: one read, as before');
   assertEquals(await looked([null, print([])]), [null, true, 2], 'an answer at the second try');
   assertEquals(await looked([]), [null, false, LOOK_TRIES], 'never an answer');
   assertEquals(await looked([print([SAYS]), print([SAYS])]), ['fake', true, 2], 'both reads: the automatic no, as before');
   assertEquals(await looked([print([SAYS]), null, print([SAYS])]), ['fake', true, 3]);
   assertEquals(await looked([print([SAYS])]), [null, false, 1 + LOOK_TRIES], 'a find with no second answer: not known, and never the no');
   assertEquals(await looked([print([SAYS]), print([])]), [null, true, 2], 'the second read does not see it: as before');
   assertEquals(await looked([], time(12_000, 9_000)), [null, false, 1], 'no try is started without time for it');
   const thrown = await askAgain(() => Promise.reject(new Error('down')), 1_000, time());
   assertEquals(thrown, null);
   const many = await readPrint(
      Array.from({ length: 32 }, (_, file) => ({ ...photo, file })),
      [],
      () => Promise.resolve(print([])),
      time()
   );
   assertEquals(
      many.photos?.filter((p) => !p.read).map((p) => p.file),
      [30, 31],
      'more photos than are read: not looked at either'
   );
});

Deno.test('twenty photos: every one is looked at by both looks, never more than twelve at a time', async () => {
   const twenty = Array.from({ length: 20 }, (_, file) => ({ ...photo, file }));
   const crowd = () => {
      const c = { now: 0, most: 0, all: 0 };
      const slow = async <T>(v: T): Promise<T> => {
         c.most = Math.max(c.most, ++c.now);
         c.all++;
         await new Promise((r) => setTimeout(r, 30));
         c.now--;
         return v;
      };
      return { c, slow };
   };
   const a = crowd();
   const start = performance.now();
   const out = await readPrint(twenty, [], () => a.slow(print([])));
   const took = performance.now() - start;
   assertEquals(
      [out.photos?.map((p) => p.file), out.photos?.every((p) => p.read), a.c.all, a.c.most],
      [twenty.map((p) => p.file), true, 20, LOOK_SIDE_BY_SIDE]
   );
   // Two rounds: about twice the time of one photo, not twenty times.
   assert(took < 30 * 6, `${took} ms`);
   const b = crowd();
   assertEquals(
      [await lookForGarbled(twenty, () => b.slow(wordsOf({ wrong_words: [], names: [] }))), b.c.all, b.c.most],
      [{ found: [], open: [] }, 20, LOOK_SIDE_BY_SIDE]
   );
});

Deno.test('the look for garbled print: the same', async () => {
   const words = (...w: string[]) =>
      wordsOf({ wrong_words: w.map((x) => ({ printed: x.split('>')[0], should_be: x.split('>')[1] })), names: [] });
   const bad = words('Commision>Commission', 'Deducton>Deduction', 'Alowance>Allowance', 'Employe>Employee');
   const look = async (...a: Any[]) => {
      let n = 0;
      const out = await lookForGarbled([photo], () => Promise.resolve(a[n++] ?? null), time());
      return [out.found.map((g) => g.level), out.open, n];
   };
   assertEquals(await look(words()), [[], [], 1]);
   assertEquals(await look(bad, bad), [['fake'], [], 2]);
   assertEquals(await look(), [[], [0], LOOK_TRIES]);
   assertEquals(await look(bad), [[], [0], 1 + LOOK_TRIES]);
   assertEquals(await findGarbled([photo], () => Promise.resolve(null), time()), []);
});

const orange = notLookedFlag(SAMPLE_UNCHECKED_FLAG, ['payslip.jpg']) as Flag;
Deno.test('the orange flag: for a person, not a green tick, no points off, nothing for the borrower', () => {
   assertStringIncludes(orange.detail, 'payslip.jpg');
   assertStringIncludes(notLookedFlag(GARBLED_UNCHECKED_FLAG, ['a', 'b', 'a', 'c', 'd', 'e']).detail, 'a, b, c, d and 1 more');
   const notAi = (flags: Flag[]) => buildSections(flags, { ok: true }).find((c) => c.key === 'not_ai')?.status;
   assertEquals(
      [notAi([]), notAi([orange]), notAi([orange, { code: 'sample_paper_look', severity: 'orange', detail: 'x' }])],
      ['pass', 'skip', 'warn']
   );
   assertEquals(verdictOf([orange], 'payslip'), { verdict: 'needs_review', reason: null });
   // What they can fix is still told to them.
   assertEquals(verdictOf([orange, { code: 'no_income_rows', severity: 'orange', detail: 'x' }], 'bank_statement'), {
      verdict: 'resend',
      reason: 'no_income'
   });
   assertEquals(
      flagsForOpinion([
         orange,
         { code: 'sample_paper_look', severity: 'orange', detail: 'x' },
         { code: 'old_document', severity: 'orange', detail: 'y' }
      ] as Flag[]).map((f) => f.code),
      ['old_document']
   );
   const doc = { doc_type: 'payslip', payslip: null, transactions: [], fields: [] } as Any;
   const metrics = { months_covered: 1, regular_deposits: [] } as Any;
   assertEquals(scoreParts(doc, metrics, [orange]).score, scoreParts(doc, metrics, []).score);
});

const copy = (more: Any = {}) => ({
   fields: [{ key: 'document_note', value: SAYS, source_text: SAYS }],
   transactions: [],
   unreadable_reason: null,
   ...more
});
Deno.test('the words the main reader copied: the same list, for a person and never more', () => {
   assertEquals(sampleInCopy(copy(), null), { level: 'look', words: [SAYS] });
   assertEquals(sampleInCopy(copy(), { level: 'fake', words: [SAYS] }), null, 'the look has it: as before');
   assertEquals(sampleInCopy({ accounts: [copy()] }, null)?.level, 'look');
   // Its own words about a paper are no print.
   assertEquals(
      sampleInCopy(
         { fields: [{ label: 'Sample payslip', value: 'Juana Sample' }], unreadable_reason: SAYS, visual_anomalies: [SAYS] },
         null
      ),
      null
   );
   assertEquals(
      sampleInCopy(
         {
            fields: [{ value: 'This is not an official receipt' }, { source_text: 'System generated, no signature required' }],
            transactions: [{ description: 'Payment to Sample Store', source_text: 'Sample Store 100.00' }]
         },
         null
      ),
      null
   );
   assertEquals(copiedWords({ fields: 'x', transactions: [null, { description: ' ' }] }), []);
   assertEquals(copiedWords(null), []);
});
Deno.test('the query for live has the same list', async () => {
   const sql = await Deno.readTextFile(new URL('../../queries/sample_words_in_copies.sql', import.meta.url));
   for (const [level, list] of Object.entries(SAMPLE_LIST))
      for (const [name, r] of Object.entries(list))
         assertStringIncludes(sql, `('${level}', '${name}', '${r.source.replaceAll('\\b', '\\y')}')`);
});

Deno.test('a page with its days and no list: the message says so; the others stay', () => {
   const page = {
      doc_type: 'bank_statement',
      transactions: [],
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      opening_balance: 100,
      closing_balance: 250
   } as Any;
   assertEquals([resendText('no_income', page), resendText('no_income', { ...page, opening_balance: null })], [NO_ROWS_TEXT, NO_ROWS_TEXT]);
   for (const x of [
      null,
      { ...page, closing_balance: 100 },
      { ...page, period_start: null },
      { ...page, doc_type: 'payslip' },
      { ...page, transactions: [{}] },
      { ...page, accounts: [{}] }
   ])
      assertEquals([pageWithoutList(x), resendText('no_income', x)], [false, RESEND_TEXT.no_income]);
   assertEquals([resendText('unreadable', page), resendText(null, page)], [RESEND_TEXT.unreadable, null]);
});

// ── looked at later ──
const NOW = Date.parse('2026-12-31T08:00:00Z');
const row = (more: Any = {}) => ({
   id: 'd1',
   user_id: 'u1',
   status: 'done',
   decision: null,
   verdict: 'needs_review',
   doc_type: 'payslip',
   created_at: '2026-12-31T06:00:00Z',
   analyzed_at: '2026-12-31T06:01:00Z',
   files: [{ path: 'u1/a.jpg', name: 'payslip.jpg', mime: 'image/jpeg' }],
   flags: [orange],
   checks: [
      { key: 'not_ai', label: 'Not AI-made', status: 'skip', notes: [orange.detail] },
      { key: 'income', status: 'pass', notes: [] }
   ],
   memo: `payslip\n🟠 ${orange.detail}\nend`,
   score: 65,
   extracted: null,
   metrics: null,
   ...more
});
const store = (first: Any, o: { blob?: boolean } = {}) => {
   const rows = [first];
   const said: string[] = [];
   const from = (table: string) => {
      const where: Array<(r: Any) => boolean> = [];
      let patch: Any = null;
      const q: Any = new Proxy(
         {},
         {
            get: (_t, k: string) => {
               const hit = () => (table === 'income_documents' ? rows.filter((r) => where.every((w) => w(r))) : []);
               if (k === 'then')
                  return (ok: Any) => {
                     const got = hit();
                     if (patch) for (const r of got) Object.assign(r, structuredClone(patch));
                     return ok({ data: got.map((r) => ({ ...r })) });
                  };
               if (k === 'maybeSingle') return () => Promise.resolve({ data: hit()[0] ? structuredClone(hit()[0]) : null });
               return (a: Any, b: Any) => {
                  if (k === 'eq' || k === 'is') where.push((r) => r[a] === b);
                  if (k === 'contains')
                     where.push((r) => JSON.parse(b).every((x: Any) => (r[a] ?? []).some((y: Any) => y.code === x.code)));
                  if (k === 'update') patch = a;
                  return q;
               };
            }
         }
      );
      return q;
   };
   return {
      rows,
      said,
      svc: {
         from,
         storage: {
            from: () => ({
               download: () => Promise.resolve({ data: o.blob === false ? null : new Blob([new Uint8Array([1])], { type: 'image/jpeg' }) })
            })
         }
      } as Any
   };
};
const deps = (l: Any, now = NOW) => ({ now: () => now, aiUp: () => Promise.resolve(true), look: () => Promise.resolve(l) });
const clean = { found: [], settled: [SAMPLE_UNCHECKED_FLAG], looks: [{ look: 'sample', photos: 1, answered: 1 }] };

Deno.test('later: every photo answered and nothing found, so the flag goes; nothing is decided', async () => {
   const s = store(row());
   // Nothing was held for it (a paper from before that was kept): the mark goes, and a person decides.
   assertEquals(await lateLook(s.svc, 'd1', {}, deps(clean)), { ok: true, looks: clean.looks, found: [], left: [], yes: false, why: 'nothing was held' } as Any);
   const r = s.rows[0];
   assertEquals([r.flags, r.verdict, r.decision, r.risk, r.memo, r.score], [[], 'looks_good', null, 'green', 'payslip\nend', 65]);
   assertEquals([r.checks[0].status, r.checks[0].looks, r.checks[1].status], ['pass', clean.looks, 'pass']);
   // With a person for something else too: it stays there.
   const other = { code: 'name_unsure', severity: 'orange', detail: 'x' };
   assertEquals(afterLateLook(row({ flags: [orange, other] }) as Any, clean as Any).verdict, 'needs_review');
});
Deno.test('later: a find is for a person, never a no by itself; no answer leaves the flag and counts the try', async () => {
   const s = store(row());
   const found = { code: 'sample_paper', severity: 'red', detail: 'The paper itself says it is not real.' };
   assertEquals(((await lateLook(s.svc, 'd1', {}, deps({ ...clean, found: [found] }))) as Any).found, ['sample_paper']);
   assertEquals([s.rows[0].flags, s.rows[0].decision, s.rows[0].verdict, s.rows[0].risk], [[found], null, 'needs_review', 'red']);
   const again = store(row());
   assertEquals(((await lateLook(again.svc, 'd1', {}, deps({ found: [], settled: [], looks: [] }))) as Any).ok, false);
   assertEquals([again.rows[0].flags[0].tries, again.rows[0].verdict], [1, 'needs_review']);
   assertEquals(
      ((await lateLook(again.svc, 'd1', {}, deps(clean, NOW + 3_600_000))) as Any).error,
      'not due',
      'two hours before the next try'
   );
});
Deno.test('later: never a decided paper, an old one, or without end; "dry" changes nothing', async () => {
   const due = (more: Any, now = NOW) => lateLookDue(row(more) as Any, now);
   assertEquals(
      [
         due({}),
         due({ decision: 'approved' }),
         due({ status: 'failed' }),
         due({ flags: [] }),
         due({ created_at: '2026-12-20T00:00:00Z' }),
         due({ flags: [{ ...orange, tries: 4 }] }),
         due({}, Date.parse('2026-12-31T06:10:00Z'))
      ],
      [true, false, false, false, false, false, false]
   );
   const s = store(row());
   const before = structuredClone(s.rows);
   await lateLook(s.svc, 'd1', { dry: true }, deps(clean));
   assertEquals(s.rows, before);
   const started: string[] = [];
   assertEquals(
      await startLateLooks(
         s.svc,
         { now: NOW },
         (id) => void started.push(id),
         () => Promise.resolve(true)
      ),
      ['d1']
   );
   assertEquals(
      [
         started,
         await startLateLooks(
            s.svc,
            { now: NOW },
            (id) => void started.push(id),
            () => Promise.resolve(false)
         )
      ],
      [['d1'], ['waiting for our AI: 1']]
   );
   assert(started.length === 1);
});
