// deno test --no-check --node-modules-dir=none supabase/functions/_shared/incomeDefinitions.test.ts
// The income_definitions setting: the helper, and every wired prompt with the setting off (exactly the text sent
// before) and on (the same text, then two newlines and INCOME_DEFINITIONS; the team-facing writers also get
// TEAM_PROOF_LINE). Where a call can be faked (fetch stub / injected call), the system text actually sent is checked.
// No AI, no database. Made-up people only.
import { assert, assertEquals, assertStrictEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { REVIEW_SYSTEM, reviewSystem } from './borrowerAiReview.ts';
import { callBriefSystem } from './callBrief.ts';
import { followupReadSystem, pickSystem } from './callFollowups.ts';
import { callSummarySystem } from './callRiskSummary.ts';
import { coeSystem, readCoeSalary } from './coeSalary.ts';
import { INCOME_DEFINITIONS as DOC_MEANING_DEFINITIONS } from './docMeaning.ts';
import { gradeSystem, gradeWithGemini } from './geminiPreScreen.ts';
import {
   INCOME_DEFINITIONS,
   INCOME_DEFINITIONS_KEY,
   INCOME_DEFINITIONS_TTL_MS,
   incomeDefinitionsFromRows,
   incomeDefinitionsOnValue,
   loadIncomeDefinitions,
   resetIncomeDefinitionsCache,
   SCORE_GUARD_LINE,
   TEAM_PROOF_LINE,
   withIncomeDefinitions,
   withTeamIncomeDefinitions
} from './incomeDefinitions.ts';
import { chatAndDefinitions, opinionSystem, PAYSLIP_LIST_NOTE, readerSystem, readIncomeDoc } from './incomeDocs.ts';
import {
   CLASSIFY_PROMPT,
   classifyAnswer,
   FOLLOWUP_PROMPT,
   readVideoAnswer,
   videoPrompt,
   videoSystem,
   writeFollowUp
} from './intakeInterviewAi.ts';
import { loadIntakeSettings, readIntakeUpload } from './intakeRead.ts';
import { backupGradeSystem } from './preScreening.ts';
import { draftSystem, redFlagSystem, roundSystem } from './preScreeningAsk.ts';
import { nextLoanSystem } from './repayNextLoanRead.ts';
import { RISK_SYSTEM, riskSettings, riskSystem } from './riskVerdict.ts';
import { STATEMENT_NOTE, statementDeps } from './statementRead.ts';

const HEAD = 'DEFINITIONS (use these words the same way every time)';
const on = (s: string) => `${s}\n\n${INCOME_DEFINITIONS}`;
const teamOn = (s: string) => `${on(s)}\n${TEAM_PROOF_LINE}`;
const scoreOn = (s: string) => `${on(s)}\n${SCORE_GUARD_LINE}`;
const teamScoreOn = (s: string) => `${teamOn(s)}\n${SCORE_GUARD_LINE}`;

// ── the helper ─────────────────────────────────────────────────────────────────────────────────────────────

Deno.test('the definitions are docMeaning.ts INCOME_DEFINITIONS, unchanged', () => {
   assertStrictEquals(INCOME_DEFINITIONS, DOC_MEANING_DEFINITIONS);
   assert(INCOME_DEFINITIONS.startsWith(HEAD));
   assertEquals(INCOME_DEFINITIONS_KEY, 'income_definitions');
});

Deno.test('withIncomeDefinitions: off returns the very same string; on appends two newlines and the definitions', () => {
   const s = 'You read payslips.';
   assertStrictEquals(withIncomeDefinitions(s, false), s);
   assertStrictEquals(withIncomeDefinitions(s, undefined as unknown as boolean), s);
   assertStrictEquals(withIncomeDefinitions(s, 'on' as unknown as boolean), s);
   assertEquals(withIncomeDefinitions(s, true), `You read payslips.\n\n${INCOME_DEFINITIONS}`);
   assertStrictEquals(withTeamIncomeDefinitions(s, false), s);
   assertEquals(withTeamIncomeDefinitions(s, true), `You read payslips.\n\n${INCOME_DEFINITIONS}\n${TEAM_PROOF_LINE}`);
   assertEquals(
      TEAM_PROOF_LINE,
      "When you mention income proof, say which parts are present and which are missing, using the definitions' words."
   );
});

Deno.test('the setting: only exactly "on" is on', () => {
   assertEquals(incomeDefinitionsOnValue('on'), true);
   for (const v of ['ON', ' on', 'on ', 'true', '1', 'off', '', null, undefined, true, 1])
      assertEquals(incomeDefinitionsOnValue(v), false, String(v));
   assertEquals(
      incomeDefinitionsFromRows([
         { key: 'gambling_merchants', value: '[]' },
         { key: INCOME_DEFINITIONS_KEY, value: 'on' }
      ]),
      true
   );
   assertEquals(incomeDefinitionsFromRows([{ key: INCOME_DEFINITIONS_KEY, value: 'off' }]), false);
   assertEquals(incomeDefinitionsFromRows([]), false);
   assertEquals(incomeDefinitionsFromRows(null), false);
});

/** A settings client: maybeSingle answers `value` (or throws / errors). Counts the queries. */
const settingsSvc = (value: string | null, how: 'ok' | 'error' | 'throw' = 'ok') => {
   let queries = 0;
   const svc = {
      from: (table: string) => {
         assertEquals(table, 'telegram_bot_settings');
         queries += 1;
         const c = {
            select: () => c,
            eq: (k: string, v: string) => {
               assertEquals([k, v], ['key', INCOME_DEFINITIONS_KEY]);
               return c;
            },
            maybeSingle: () =>
               how === 'throw'
                  ? Promise.reject(new Error('down'))
                  : Promise.resolve(
                       how === 'error' ? { data: null, error: { message: 'x' } } : { data: value === null ? null : { value }, error: null }
                    )
         };
         return c;
      }
   };
   return { svc, count: () => queries };
};

Deno.test('loadIncomeDefinitions: read once a minute, never throws, unreadable = off', async () => {
   const t0 = 1_800_000_000_000;
   resetIncomeDefinitionsCache();
   const a = settingsSvc('on');
   assertEquals(await loadIncomeDefinitions(a.svc as never, t0), true);
   assertEquals(await loadIncomeDefinitions(a.svc as never, t0 + INCOME_DEFINITIONS_TTL_MS - 1), true);
   assertEquals(a.count(), 1);
   const b = settingsSvc('off');
   assertEquals(await loadIncomeDefinitions(b.svc as never, t0 + INCOME_DEFINITIONS_TTL_MS), false);
   assertEquals(b.count(), 1);
   for (const [value, how] of [
      [null, 'ok'],
      ['ON', 'ok'],
      ['on', 'error'],
      ['on', 'throw']
   ] as const) {
      resetIncomeDefinitionsCache();
      assertEquals(await loadIncomeDefinitions(settingsSvc(value, how).svc as never, t0), false, `${value} ${how}`);
   }
   resetIncomeDefinitionsCache();
});

// ── every wired prompt: off = the prompt as it was, on = + the definitions ───────────────────────────────────

const BUILT: Array<[string, (on: boolean) => string, 'plain' | 'team' | 'none' | 'score' | 'teamscore']> = [
   ['pre-screening grade (Gemini)', gradeSystem, 'score'],
   ['pre-screening backup grade (DeepSeek)', backupGradeSystem, 'score'],
   ['document reader', (d) => readerSystem('', d), 'none'],
   ['document reader + payslip list note', (d) => readerSystem(PAYSLIP_LIST_NOTE, d), 'none'],
   ['lending opinion', opinionSystem, 'teamscore'],
   ['COE reader', coeSystem, 'none'],
   ['interview: video answer', (d) => videoSystem('answer', d), 'none'],
   ['interview: video show', (d) => videoSystem('show', d), 'none'],
   ['call brief', callBriefSystem, 'team'],
   ['call summary', callSummarySystem, 'plain'],
   ['after-call document picker', pickSystem, 'plain'],
   ['after-call document read', followupReadSystem, 'score'],
   ['risk verdict', riskSystem, 'teamscore'],
   ['AI brain borrower read', (d) => reviewSystem([], null, d), 'team'],
   ['AI brain borrower read (lessons, record)', (d) => reviewSystem(['Lesson one.'], { finished: 40, onTimePct: 82 }, d), 'team'],
   ['Messenger follow-up questions', draftSystem, 'plain'],
   ['Messenger reply round read', roundSystem, 'score'],
   ['auto-approve red flags', redFlagSystem, 'score'],
   ['ready for a bigger loan', nextLoanSystem, 'score']
];

Deno.test('every wired prompt: off has no definitions, on is exactly off + the definitions (team writers + one line)', () => {
   for (const [name, build, kind] of BUILT) {
      const off = build(false);
      assert(off.length > 200, name);
      assert(!off.includes(HEAD), `${name}: off must not carry the definitions`);
      assertStrictEquals(build(undefined as unknown as boolean), off, name);
      const want = { plain: on(off), team: teamOn(off), none: off, score: scoreOn(off), teamscore: teamScoreOn(off) }[kind];
      assertEquals(build(true), want, name);
      assertEquals(build(true).split(HEAD).length, kind === 'none' ? 1 : 2, `${name}: the definitions once (readers: never)`);
   }
});

Deno.test('off returns the prompt constant itself where it is exported (risk verdict, AI brain, interview video)', () => {
   assertStrictEquals(riskSystem(false), RISK_SYSTEM);
   assertStrictEquals(reviewSystem([], null, false), REVIEW_SYSTEM);
   assertStrictEquals(videoSystem('answer', false), videoPrompt('answer'));
   assertStrictEquals(videoSystem('show', false), videoPrompt('show'));
   assertStrictEquals(readerSystem(PAYSLIP_LIST_NOTE, false), readerSystem(PAYSLIP_LIST_NOTE));
});

Deno.test('JSON prompts keep their reply shape: the definitions add no field and no "Reply" line', () => {
   assert(!/reply|json|\{"/i.test(INCOME_DEFINITIONS));
   assert(!/reply|json|\{"/i.test(TEAM_PROOF_LINE));
});

// ── the system text actually sent ──────────────────────────────────────────────────────────────────────────

/** Strip withToday's first line, so two calls on either side of midnight still compare. */
const body = (system: string) => system.slice(system.indexOf('\n\n') + 2);

/** Fake DeepSeek: records each system prompt, answers `reply`. */
const fakeDeepSeek = async <T>(reply: unknown, run: () => Promise<T>) => {
   const systems: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((_url: string, init: RequestInit) => {
      systems.push(JSON.parse(String(init.body)).messages[0].content);
      return Promise.resolve(
         new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] }), {
            status: 200
         })
      );
   }) as typeof fetch;
   try {
      return { out: await run(), systems };
   } finally {
      globalThis.fetch = real;
   }
};

/** Fake Gemini: records each systemInstruction text, answers `reply`. */
const fakeGemini = async <T>(reply: unknown, run: () => Promise<T>) => {
   const systems: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((_url: string, init: RequestInit) => {
      systems.push(JSON.parse(String(init.body)).systemInstruction.parts[0].text);
      return Promise.resolve(
         new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 })
      );
   }) as typeof fetch;
   try {
      return { out: await run(), systems };
   } finally {
      globalThis.fetch = real;
   }
};

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) as Uint8Array<ArrayBuffer>;
const GCASH = {
   readable: true,
   doc_type: 'gcash_history',
   holder_name: 'Liza Reyes',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   payslip: null,
   fields: [],
   transactions: [{ date: '2026-11-15', description: 'Received from ACME', amount: 9000, direction: 'in', page: 1 }],
   visual_anomalies: [],
   id_numbers: []
};

Deno.test("document reader sends today's prompt whether the setting is off or on; the read is the same", async () => {
   const file = { name: 'gcash.png', mime: 'image/png', bytes: PNG };
   const none = await fakeDeepSeek(GCASH, () => readIncomeDoc('k', [file]));
   const off = await fakeDeepSeek(GCASH, () => readIncomeDoc('k', [file], { definitions: false }));
   const yes = await fakeDeepSeek(GCASH, () => readIncomeDoc('k', [file], { definitions: true }));
   assertEquals(none.systems.length, 1);
   assertEquals(body(none.systems[0]), readerSystem(''));
   assertEquals(off.systems.map(body), none.systems.map(body));
   assertEquals(body(yes.systems[0]), readerSystem('')); // readers never get the definitions
   assertEquals(JSON.stringify(yes.out), JSON.stringify(none.out));
});

/** A chain that answers whatever is asked of it; awaiting it (or maybeSingle) gives `result`. */
const chain = (result: unknown) => {
   const c: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is', 'not', 'ilike']) c[m] = () => c;
   c.maybeSingle = () => Promise.resolve(result);
   c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
   return c;
};

Deno.test('statement reader: the setting comes from the statement settings query (no extra query)', async () => {
   const run = async (rows: Array<{ key: string; value: string }>) => {
      const tables: string[] = [];
      const svc = {
         from: (t: string) => {
            tables.push(t);
            return chain({ data: rows, error: null });
         }
      };
      const deps = statementDeps(svc as never, 'k');
      const got = await fakeDeepSeek(GCASH, async () => {
         await deps.minDays();
         return await deps.read({ name: 'file-1', mime: 'image/png', bytes: PNG }, null);
      });
      return { ...got, tables };
   };
   const off = await run([{ key: 'statement_min_days_covered', value: '20' }]);
   const offExplicit = await run([{ key: INCOME_DEFINITIONS_KEY, value: 'off' }]);
   const yes = await run([{ key: INCOME_DEFINITIONS_KEY, value: 'on' }]);
   assertEquals(off.tables, ['telegram_bot_settings']);
   assertEquals(yes.tables, ['telegram_bot_settings']);
   assertEquals(body(off.systems[0]), readerSystem(STATEMENT_NOTE));
   assertEquals(offExplicit.systems.map(body), off.systems.map(body));
   assertEquals(body(yes.systems[0]), body(off.systems[0])); // readers never get the definitions
});

Deno.test("intake card read: the setting rides the existing settings query; off = today's prompt and queries", async () => {
   const TOKEN = 'c'.repeat(32);
   const run = async (rows: Array<{ key: string; value: string }>) => {
      const tables: string[] = [];
      const svc = {
         from: (t: string) => {
            tables.push(t);
            if (t === 'pre_screenings')
               return chain({ data: { id: '20000000-0000-4000-8000-000000000009', intake_flow: true, name: null }, error: null });
            if (t === 'telegram_bot_settings') return chain({ data: rows, error: null });
            throw new Error(`unexpected table ${t}`);
         },
         storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob([PNG], { type: 'image/png' }), error: null }) }) },
         rpc: () => Promise.resolve({ data: { ok: true }, error: null })
      };
      const got = await fakeDeepSeek(GCASH, () =>
         readIntakeUpload(svc as never, '00000000-0000-4000-8000-000000000009', TOKEN, 'gcash', [`${TOKEN}/intake-gcash-1.png`], 'k')
      );
      return { ...got, tables };
   };
   const off = await run([]);
   const offExplicit = await run([{ key: INCOME_DEFINITIONS_KEY, value: 'off' }]);
   const yes = await run([{ key: INCOME_DEFINITIONS_KEY, value: 'on' }]);
   assertEquals(off.tables, ['pre_screenings', 'telegram_bot_settings']);
   assertEquals(yes.tables, ['pre_screenings', 'telegram_bot_settings']);
   assertEquals(off.systems.length, 1);
   assertEquals(body(off.systems[0]), readerSystem(''));
   assertEquals(offExplicit.systems.map(body), off.systems.map(body));
   assertEquals(body(yes.systems[0]), readerSystem('')); // readers never get the definitions
   assertEquals(JSON.stringify(yes.out), JSON.stringify(off.out));
   assertEquals(
      (await loadIntakeSettings({ from: () => chain({ data: [{ key: INCOME_DEFINITIONS_KEY, value: 'on' }] }) } as never)).definitions,
      true
   );
   assertEquals((await loadIntakeSettings({ from: () => chain({ data: null }) } as never)).definitions, false);
});

Deno.test('income interview: answer reading and follow-up writing get the definitions only when on', async () => {
   const sent: string[] = [];
   const f = ((_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).messages[0].content);
      return Promise.resolve(
         new Response(
            JSON.stringify({
               choices: [
                  { message: { content: JSON.stringify({ fact: 'kept', value: 15000, answered: true, off_topic: false, note: 'ok' }) } }
               ]
            }),
            { status: 200 }
         )
      );
   }) as typeof fetch;
   const ask = { fact: 'kept', question: 'How much do you keep a month?', answer: '15k a month' };
   await classifyAnswer(ask, { apiKey: 'k', fetch: f });
   await classifyAnswer(ask, { apiKey: 'k', fetch: f, incomeDefinitions: false });
   await classifyAnswer(ask, { apiKey: 'k', fetch: f, incomeDefinitions: true });
   assertEquals(body(sent[0]), CLASSIFY_PROMPT);
   assertEquals(body(sent[1]), CLASSIFY_PROMPT);
   assertEquals(body(sent[2]), on(CLASSIFY_PROMPT));
   const t = {
      contra: 'kept_vs_proof',
      a: { what: 'what you said you keep', php: 18000 },
      b: { what: 'what your GCash shows', php: 9000 },
      work: 'cashier',
      lang: 'en',
      options: [
         { id: 'cash', label: 'The rest is cash' },
         { id: 'unsure', label: "I'm not sure" }
      ],
      followups_left: 1,
      fallback: 'You said ₱18,000 but GCash shows ₱9,000. Where does the rest come in?'
   } as never;
   sent.length = 0;
   await writeFollowUp(t, { apiKey: 'k', fetch: f });
   await writeFollowUp(t, { apiKey: 'k', fetch: f, incomeDefinitions: true });
   assertEquals(body(sent[0]), FOLLOWUP_PROMPT);
   assertEquals(body(sent[1]), on(FOLLOWUP_PROMPT));
});

Deno.test('income interview: the video read keeps its prompt, on or off', async () => {
   const systems: string[] = [];
   const call = (_key: string, system: string) => {
      systems.push(system);
      return Promise.resolve({ answers: true, transcript: 'Sa GCash pumapasok', lang: 'tl' });
   };
   const input = {
      kind: 'show' as const,
      question: 'Show where your pay lands',
      work: 'cashier',
      options: [],
      file: { mime: 'video/mp4', data: 'AA==' }
   };
   await readVideoAnswer('k', input, call);
   await readVideoAnswer('k', input, call, undefined, false);
   await readVideoAnswer('k', input, call, undefined, true);
   assertEquals(body(systems[0]), videoPrompt('show'));
   assertEquals(body(systems[1]), videoPrompt('show'));
   assertEquals(body(systems[2]), videoPrompt('show')); // readers never get the definitions
});

Deno.test("pre-screening grade (Gemini): today's prompt when off; on adds the definitions and the words-only guard", async () => {
   const reply = { answers: [{ q: 'intro', transcript: 'Hi, I am Ana.', seen: null, score: 7, note: 'ok' }], flags: [], summary: 's' };
   const input = {
      name: 'Ana Cruz',
      questions: [{ id: 'intro', text: 'Introduce yourself.' }],
      answers: [{ q: 'intro', text: 'Hi, I am Ana.', video: null }],
      incomeFiles: [],
      examples: []
   };
   const off = await fakeGemini(reply, () => gradeWithGemini('k', input));
   const yes = await fakeGemini(reply, () => gradeWithGemini('k', { ...input, incomeDefinitions: true }));
   assert(off.systems.length >= 1);
   for (const s of off.systems) assertEquals(body(s), gradeSystem(false));
   for (const s of yes.systems) assertEquals(body(s), scoreOn(gradeSystem(false)));
});

Deno.test("COE reader: today's prompt, on or off", async () => {
   const reply = {
      kind: 'coe',
      readable: true,
      name_matches: true,
      employer: 'ACME',
      salary: { amount: 18000, currency: 'PHP', per: 'month', basis: 'basic' },
      warnings: []
   };
   const file = { mime: 'image/png', bytes: PNG };
   const off = await fakeGemini(reply, () => readCoeSalary('k', 'Ana Cruz', file));
   const yes = await fakeGemini(reply, () => readCoeSalary('k', 'Ana Cruz', file, true));
   for (const s of off.systems) assertEquals(body(s), coeSystem(false));
   for (const s of yes.systems) assertEquals(body(s), coeSystem(false)); // readers never get the definitions
   assertEquals(JSON.stringify(yes.out), JSON.stringify(off.out));
});

Deno.test('folded queries: chat row + setting, and the risk switch + setting', async () => {
   assertEquals(chatAndDefinitions([{ key: 'kyc_alert_chat_id', value: '-100' }]), { chat: { value: '-100' }, definitions: false });
   assertEquals(
      chatAndDefinitions([
         { key: 'kyc_alert_chat_id', value: '-100' },
         { key: INCOME_DEFINITIONS_KEY, value: 'on' }
      ]),
      { chat: { value: '-100' }, definitions: true }
   );
   assertEquals(chatAndDefinitions(null), { chat: null, definitions: false });
   const risk = (rows: unknown) => riskSettings({ from: () => chain({ data: rows }) });
   assertEquals(await risk([]), { mode: 'on', definitions: false });
   assertEquals(await risk(null), { mode: 'on', definitions: false });
   assertEquals(
      await risk([
         { key: 'risk_verdict', value: '"rules_only"' },
         { key: INCOME_DEFINITIONS_KEY, value: 'on' }
      ]),
      { mode: 'rules_only', definitions: true }
   );
   assertEquals(await risk([{ key: 'risk_verdict', value: 'off' }]), { mode: 'off', definitions: false });
});
