// TELEGRAM_BOT_TOKEN=test-token deno test --no-check --no-lock --node-modules-dir=none -A ownNameOnLink.test.ts   (in supabase/functions/_shared)
// One proof link read from start to end with a made-up AI. A nickname in the app, payslips in the name on their ID
// (2026-12-29): the reader called them another person's, 🔴, and they were asked what they are to their own name.
// The reader is told the ID name now; what it still calls another name is held against that name by the name rules we
// have (nameLevel.ts), and against the names our own copy read on the papers. A third name is flagged as before, so is
// a name the rules cannot be sure of, and with no ID on file nothing at all changes. The pure cases are in
// src/test/ownNameOnLink.test.ts. All made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_BOT_TOKEN: 'made-up' })) Deno.env.set(k, v);
const { readCallFollowupAnswers } = await import('./callFollowups.ts');
const { papersSeen } = await import('./paperFindings.ts');

// deno-lint-ignore no-explicit-any
type Any = any;
const ID = 'Maria Lourdes Santos Reyes';
const ON_PAPER = 'MARIA LOURDES S. REYES';
const PLAIN = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** What the reader answers: the payslips are in another name, and which name it means. */
const says = (name: string) => ({
   lines: [`Payslips: two cut-offs of November, the same net pay on both, under ${name} instead of applicant Mayang`, 'Statement: salary lands twice a month, fits'],
   worry: 'serious',
   why: ['other_name'],
   other_names: [name],
   papers: [
      { n: 1, mark: 'problem', why: `The payslip is in the name ${name}, not the applicant Mayang.`, need: '' },
      { n: 2, mark: 'ok', why: '', need: '' }
   ]
});

/** The real case: the reason and the worry, and no paper marked. */
const calmly = (name: string) => ({ ...says(name), papers: [{ n: 1, mark: 'ok', why: '', need: '' }, { n: 2, mark: 'ok', why: '', need: '' }] });

const read = async (answer: Any, o: { idName?: string | null; copied?: Any } = {}) => {
   const asked: Array<{ system: string; told: string; body: string }> = [];
   const svc: Any = fakeSvc({ users: [{ id: 'u1', display_name: 'Mayang' }], pre_screenings: [] }, { gemini_api_key: 'g' });
   svc.storage = { from: () => ({ download: () => Promise.resolve({ data: new Blob([PLAIN as Any]) }) }) };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: Any, init: Any) => {
      const body = String(init?.body ?? '');
      if (!String(url).includes('generativelanguage')) return Promise.resolve(new Response('{}'));
      const copies = body.includes('You copy numbers from documents');
      if (!copies) {
         const sent = JSON.parse(body);
         asked.push({ system: sent.systemInstruction.parts[0].text, told: sent.contents[0].parts[0].text, body });
      }
      const out = copies ? { payslips: [], histories: [], transfers: [], bills: [], ...(o.copied ?? {}) } : answer;
      return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
   }) as typeof fetch;
   try {
      const r = await readCallFollowupAnswers(
         svc,
         {
            user_id: 'u1',
            items: [{ id: 'slip', kind: 'proof', label: 'Your payslips' }, { id: 'bank', kind: 'proof', label: 'Your bank history' }] as Any,
            answers: {},
            files: [{ item: 'slip', path: 'a', name: 'a.png', mime: 'image/png', size: 8 }, { item: 'bank', path: 'b', name: 'b.png', mime: 'image/png', size: 8 }]
         },
         { histories: () => Promise.resolve([]), onFile: () => Promise.resolve(papersSeen([])), sentAt: () => Promise.resolve('2026-11-27T04:00:00Z'), theirName: () => Promise.resolve(o.idName ?? null), idName: () => Promise.resolve(o.idName ?? null), ownName: () => Promise.resolve(o.idName ?? null), forMs: 60_000 }
      );
      assertEquals(asked.length, 1);
      return { r: r! as Any, ...asked[0] };
   } finally {
      globalThis.fetch = real;
   }
};
const T = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });
/** What our own copy of the papers read: her name on the payslip (file 1). */
const OWN_COPY = { names: [{ name: ON_PAPER, employee_no: null, file: 1 }] };
/** What makes the database call a link a problem (app_private.link_mark): 🔴, the reason "other_name", or a problem mark. */
const alarms = (r: Any) => [r.worry, (r.reasons ?? []).includes('other_name'), r.marks?.map((m: Any) => m.mark)];

T('a nickname in the app, payslips in the name on their ID: the reader is told the ID name, and the read is clean', async () => {
   const { r, told } = await read(calmly(ON_PAPER), { idName: ID, copied: OWN_COPY });
   const line = told.split('\n').find((l) => l.startsWith('NAME ON THEIR ID'));
   assert(line, 'the reader is not told the name on their ID');
   assertStringIncludes(line, ID);
   assertStringIncludes(told, '"display_name":"Mayang"');
   // Even when it calls it another name anyway: no 🔴 and no reason "other_name".
   assertEquals(alarms(r), ['none', false, ['ok', 'ok']]);
   assertEquals(r.marks, [{ item: 'slip', mark: 'ok' }, { item: 'bank', mark: 'ok' }]);
   // The team reads why, next to the reader's own line; the list of names is never saved.
   assertEquals(r.checks?.map((c: Any) => [c.tone, c.red ?? false, c.ask ?? null]), [['good', false, null]]);
   assertStringIncludes(r.checks[0].text, 'is the name on their ID');
   assertEquals(['named' in r, 'other_names' in r, 'why' in r], [false, false, false]);
   assertEquals(r.lines.length, 2);
});

T('the name as a payslip prints it, copied by our own check too: still their own', async () => {
   const { r } = await read(calmly('REYES, MARIA LOURDES SANTOS'), { idName: ID, copied: { names: [{ name: 'REYES, MARIA LOURDES SANTOS', employee_no: '20-0113', file: 1 }] } });
   assertEquals(alarms(r), ['none', false, ['ok', 'ok']]);
   assertEquals(r.checks?.some((c: Any) => c.red) ?? false, false);
});

T('the reader gives the reason and no "problem": taken back, also when our own copy read no name', async () => {
   const calm = { ...says(ON_PAPER), papers: [{ n: 1, mark: 'ok', why: '', need: '' }, { n: 2, mark: 'ok', why: '', need: '' }] };
   for (const copied of [OWN_COPY, undefined]) {
      const { r } = await read(calm, { idName: ID, copied });
      assertEquals(alarms(r), ['none', false, ['ok', 'ok']]);
   }
});

T('a third name on the payslips is flagged exactly as before', async () => {
   for (const other of ['Carlo Santos Reyes', 'Jonah Velasco']) {
      const { r } = await read(says(other), { idName: ID, copied: { names: [{ name: other, employee_no: null, file: 1 }] } });
      assertEquals(alarms(r), ['serious', true, ['problem', 'ok']]);
      assertEquals(r.marks[0], { item: 'slip', mark: 'problem', why: `The payslip is in the name ${other}, not the applicant Mayang.` });
      assertEquals([r.checks, 'named' in r], [undefined, false]);
   }
   // Two names, one of them not theirs.
   const mixed = await read({ ...says(ON_PAPER), other_names: [ON_PAPER, 'Carlo Santos Reyes'] }, { idName: ID, copied: OWN_COPY });
   assertEquals(alarms(mixed.r), ['serious', true, ['problem', 'ok']]);
});

T('the reader names no name: nothing is taken back', async () => {
   const { other_names: _none, ...silent } = says(ON_PAPER);
   const { r } = await read(silent, { idName: ID, copied: OWN_COPY });
   assertEquals(alarms(r), ['serious', true, ['problem', 'ok']]);
});

T('nobody’s ID on file: the reader is asked exactly as before, and its answer stands', async () => {
   const [none, own] = [await read(says(ON_PAPER), { copied: OWN_COPY }), await read(says(ON_PAPER), { idName: ID, copied: OWN_COPY })];
   assertEquals(alarms(none.r), ['serious', true, ['problem', 'ok']]);
   assertEquals([none.r.checks, 'named' in none.r], [undefined, false]);
   assertEquals([none.body.includes('NAME ON THEIR ID'), none.body.includes('other_names')], [false, false]);
   // One line more with an ID, nothing else: the rules the reader gets are the same.
   assertEquals(none.told, own.told.split('\n').filter((l: string) => !l.startsWith('NAME ON THEIR ID')).join('\n'));
   assertEquals(own.told.split('\n').length, none.told.split('\n').length + 1);
   assertEquals(none.system, own.system);
});

T('our own copy read another person’s name on a paper the reader did not name: nothing is taken back', async () => {
   // The reader lists only her own name, but the history (file 2) is a brother's.
   for (const copied of [
      { names: [{ name: ON_PAPER, employee_no: null, file: 1 }], histories: [{ institution: 'BPI', currency: 'PHP', account_name: 'CARLO SANTOS REYES', money_in: [] }] },
      { names: [{ name: ON_PAPER, employee_no: null, file: 1 }, { name: 'Carlo Santos Reyes', employee_no: null, file: 1 }] }
   ]) {
      const { r } = await read(says(ON_PAPER), { idName: ID, copied });
      assertEquals(alarms(r), ['serious', true, ['problem', 'ok']]);
      assertEquals((r.checks ?? []).some((c: Any) => String(c.text).includes('is the name on their ID')), false);
   }
});

T('a surname alone, or an initial with the surname, is a brother’s too: nothing is taken back', async () => {
   for (const name of ['Reyes', 'REYES, C.', 'C. SANTOS REYES']) {
      const { r } = await read(says(name), { idName: ID, copied: OWN_COPY });
      assertEquals([name, ...alarms(r)], [name, 'serious', true, ['problem', 'ok']]);
   }
});

T('a "problem" on a paper our own copy read no name on: nothing is taken back', async () => {
   // Not copied at all, or copied on the other paper only.
   for (const copied of [undefined, { names: [{ name: ON_PAPER, employee_no: null, file: 2 }] }, { histories: [{ institution: 'BPI', currency: 'PHP', account_name: ON_PAPER, money_in: [] }] }]) {
      const { r } = await read(says(ON_PAPER), { idName: ID, copied });
      assertEquals(alarms(r), ['serious', true, ['problem', 'ok']]);
      assertEquals((r.checks ?? []).some((c: Any) => String(c.text).includes('is the name on their ID')), false);
   }
});

T('the reader lists only her name, but its "problem" is about a third person on the other paper: nothing is taken back', async () => {
   const mixed = {
      ...says(ON_PAPER),
      papers: [
         { n: 1, mark: 'ok', why: '', need: '' },
         { n: 2, mark: 'problem', why: `The statement is in the name Carlo Santos Reyes, not ${ID}.`, need: '' }
      ]
   };
   const { r } = await read(mixed, { idName: ID, copied: OWN_COPY });
   assertEquals(alarms(r), ['serious', true, ['ok', 'problem']]);
});

T('a paper the reader marks "problem" stays one, also when our own copy read their name on that very paper: a person looks', async () => {
   const nameless = { ...says(ON_PAPER), papers: [{ n: 1, mark: 'problem', why: 'The payslips are in a different name than the applicant.', need: '' }, { n: 2, mark: 'ok', why: '', need: '' }] };
   const { r } = await read(nameless, { idName: ID, copied: { names: [{ name: 'REYES, MARIA LOURDES S.', employee_no: null, file: 1 }] } });
   assertEquals(alarms(r), ['serious', true, ['problem', 'ok']]);
   const named = await read(says(ON_PAPER), { idName: ID, copied: OWN_COPY });
   assertEquals(alarms(named.r), ['serious', true, ['problem', 'ok']]);
   assertEquals(named.r.checks, undefined);
});
