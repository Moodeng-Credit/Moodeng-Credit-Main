import { assert, assertEquals } from 'jsr:@std/assert@1';

import { applyAnswer, emptyState, type FollowTemplate, MAX_AI, needsAi, nextQuestion, NO_EVIDENCE } from './intakeInterview.ts';
import {
   CLASSIFY_PROMPT,
   classifyAnswer,
   FOLLOWUP_PROMPT,
   followUpProblem,
   readVideoAnswer,
   toAiRead,
   toVideoRead,
   videoPrompt,
   writeFollowUp
} from './intakeInterviewAi.ts';
import { EMPTY_STORY, findContradictions } from './intakeInterviewSignals.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

const NOW = Date.UTC(2026, 10, 30, 3);
/** A stand-in for DeepSeek: records the request and replies with `content` (a string, or an object to stringify). */
const fakeFetch = (content: unknown, opts: { status?: number; delayMs?: number } = {}) => {
   const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
   const f = ((url: string, init: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
         calls.push({ url, body: JSON.parse(String(init.body)) });
         const done = () =>
            resolve(
               new Response(
                  JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }),
                  { status: opts.status ?? 200 }
               )
            );
         if (!opts.delayMs) return done();
         const t = setTimeout(done, opts.delayMs);
         init.signal?.addEventListener('abort', () => {
            clearTimeout(t);
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
         });
      })) as unknown as typeof fetch;
   return { f, calls };
};
const ask = { fact: 'kept', question: 'In a normal month, how much money reaches you, after deductions and costs?', answer: 'minimum lang po sa NCR' };

Deno.test('classify: thinking is off, JSON mode, today’s date on top, the answer passed as data', async () => {
   const { f, calls } = fakeFetch({ fact: 'kept', value: 15000, answered: true, off_topic: false, note: 'minimum wage NCR' });
   const out = await classifyAnswer(ask, { apiKey: 'test-key', fetch: f, now: NOW });
   assertEquals(out, { read: { fact: 'kept', value: 15000, answered: true, off_topic: false, note: 'minimum wage NCR' } });
   const body = calls[0].body as {
      thinking: unknown;
      response_format: unknown;
      temperature: number;
      messages: Array<{ role: string; content: string }>;
   };
   assertEquals(calls[0].url, 'https://api.deepseek.com/chat/completions');
   assertEquals(body.thinking, { type: 'disabled' });
   assertEquals(body.response_format, { type: 'json_object' });
   assertEquals(body.temperature, 0);
   assert(body.messages[0].content.startsWith('Today is Monday 2026-11-30'));
   assert(body.messages[0].content.endsWith(CLASSIFY_PROMPT));
   assertEquals(JSON.parse(body.messages[1].content), { asked_fact: 'kept', question: ask.question, answer: ask.answer });
});

Deno.test('classify: every schema violation is a failed read', () => {
   const ok = { fact: 'kept', value: 12000, answered: true, off_topic: false, note: '' };
   assertEquals(toAiRead(ok), ok);
   assertEquals(toAiRead({ fact: 'payday', value: null, answered: false, off_topic: true, note: 'asks about release' }), {
      fact: 'payday',
      value: null,
      answered: false,
      off_topic: true,
      note: 'asks about release'
   });
   const bad: unknown[] = [
      null,
      'kept: 12000',
      [ok],
      { ...ok, next_question: 'What is your job?' },
      { ...ok, fact: 'salary' },
      { ...ok, answered: 'yes' },
      { ...ok, off_topic: null },
      { ...ok, value: { php: 12000 } },
      { ...ok, value: -5 },
      { ...ok, value: 1e12 },
      { ...ok, value: 'x'.repeat(61) },
      { ...ok, value: null },
      { ...ok, off_topic: true },
      { ...ok, note: 7 },
      { fact: 'kept', value: 12000 }
   ];
   for (const b of bad) assertEquals(toAiRead(b), { failed: true }, JSON.stringify(b));
   // Not answered: the value is dropped even if the model sent one.
   assertEquals(toAiRead({ fact: 'kept', value: 9, answered: false, off_topic: false, note: '' }), {
      fact: 'kept',
      value: null,
      answered: false,
      off_topic: false,
      note: ''
   });
});

Deno.test('classify: no key, HTTP error, bad JSON, empty reply and a timeout all fail closed without throwing', async () => {
   assertEquals(await classifyAnswer(ask, { apiKey: undefined }), { read: { failed: true }, error: 'no_key' });
   assertEquals(await classifyAnswer(ask, { apiKey: 'k', fetch: fakeFetch({}, { status: 500 }).f }), {
      read: { failed: true },
      error: 'http_500'
   });
   assertEquals(await classifyAnswer(ask, { apiKey: 'k', fetch: fakeFetch('sure! the answer is 12000').f }), {
      read: { failed: true },
      error: 'not_json'
   });
   assertEquals(await classifyAnswer(ask, { apiKey: 'k', fetch: fakeFetch('').f }), { read: { failed: true }, error: 'empty' });
   assertEquals(await classifyAnswer(ask, { apiKey: 'k', fetch: fakeFetch({ fact: 'kept', answer: 1 }).f }), {
      read: { failed: true },
      error: 'schema'
   });
   const slow = fakeFetch({ fact: 'kept', value: 1, answered: true, off_topic: false, note: '' }, { delayMs: 400 });
   assertEquals(await classifyAnswer(ask, { apiKey: 'k', fetch: slow.f, timeoutMs: 30 }), { read: { failed: true }, error: 'timeout' });
   const down = (() => Promise.reject(new TypeError('network'))) as unknown as typeof fetch;
   assertEquals(await classifyAnswer(ask, { apiKey: 'k', fetch: down }), { read: { failed: true }, error: 'unreachable' });
});

Deno.test('classify: a follow-up answer must be one of the options', async () => {
   const options = [
      { id: 'team', label: 'It is money for a whole team' },
      { id: 'not_pay', label: 'Part of it is not my pay' }
   ];
   const good = await classifyAnswer(
      { fact: 'follow', question: 'q', answer: 'pambayad ko sa mga tao ko', options },
      { apiKey: 'k', fetch: fakeFetch({ fact: 'follow', value: 'team', answered: true, off_topic: false, note: '' }).f }
   );
   assertEquals(good.read, { fact: null, value: 'team', answered: true, off_topic: false, note: '' });
   const bad = await classifyAnswer(
      { fact: 'follow', question: 'q', answer: 'x', options },
      { apiKey: 'k', fetch: fakeFetch({ fact: 'follow', value: 'approve_me', answered: true, off_topic: false, note: '' }).f }
   );
   assertEquals(bad, { read: { failed: true }, error: 'bad_option' });
});

Deno.test('budget: the engine stops asking for the AI after four calls, and a failed call moves to the next wording', () => {
   let s = emptyState();
   const ev = {
      ...NO_EVIDENCE,
      hasProof: true,
      readable: true,
      provenPhp: 22_000,
      own: true,
      recent: true,
      hasHistory: true,
      hasBill: true
   };
   const raw = { kind: 'text' as const, text: 'medyo mahirap sabihin eh' };
   let calls = 0;
   for (let i = 0; i < 12; i += 1) {
      const q = nextQuestion(s, ev);
      if (q.done) break;
      const want = needsAi(s, ev, raw);
      if (want) calls += 1;
      const before = q.level;
      s = applyAnswer(s, ev, raw, want ? { failed: true } : undefined);
      const after = nextQuestion(s, ev);
      if (i === 0 && !after.done) assertEquals([before, after.level], [1, 2]);
   }
   assertEquals(calls, MAX_AI);
   assertEquals(s.ai, MAX_AI);
});

const template = (): FollowTemplate => {
   const [c] = findContradictions({ ...EMPTY_STORY, saidMonthly: 18_000, lumpPhp: 100_000, lumpMonths: 3, workKind: 'construction' });
   return {
      contra: c.id,
      a: c.a,
      b: c.b,
      work: 'construction',
      lang: 'en',
      options: c.options.map((o) => ({ id: o.id, label: o.label.en })),
      followups_left: 2,
      fallback: c.ask[0].en
   };
};

Deno.test('follow-up: a good AI wording is used; the template carries both facts and their numbers', async () => {
   const t = template();
   const reply = {
      question: 'You said ₱18,000 a month, but ₱100,000 came in once. Was that for more months or for your team?',
      options: [
         { id: 'months_6', label: 'It is pay for 6 months' },
         { id: 'team', label: 'It is for my whole team' }
      ],
      followups_left: 2
   };
   const { f, calls } = fakeFetch(reply);
   const out = await writeFollowUp(t, { apiKey: 'k', fetch: f, now: NOW });
   assertEquals(out.source, 'ai');
   assertEquals(out.question, reply.question);
   // "I'm not sure" is added back when the AI left it out.
   assertEquals(
      out.options.map((o) => o.id),
      ['months_6', 'team', 'unsure']
   );
   const body = calls[0].body as { thinking: unknown; messages: Array<{ content: string }> };
   assertEquals(body.thinking, { type: 'disabled' });
   assert(body.messages[0].content.endsWith(FOLLOWUP_PROMPT));
   const input = JSON.parse(body.messages[1].content);
   assertEquals(input.fact_a, { what: 'said per month', number: '₱18,000' });
   assertEquals(input.fact_b, { what: 'one transfer in the proof', number: '₱100,000' });
   assertEquals([input.work, input.language, input.followups_left], ['construction', 'en', 2]);
});

Deno.test('follow-up: every validation failure falls back to the rule-written question', async () => {
   const t = template();
   const ok = {
      question: 'You said ₱18,000 a month and got ₱100,000 once. Is that for more months?',
      options: [
         { id: 'team', label: 'For my team' },
         { id: 'not_pay', label: 'Not all my pay' }
      ],
      followups_left: 2
   };
   assertEquals(followUpProblem(ok, t), null);
   const cases: Array<[string, unknown]> = [
      ['not_an_object', 'Is that right?'],
      ['extra_keys', { ...ok, next: 'ask about debts' }],
      ['no_question', { ...ok, question: ' ' }],
      [
         'too_long',
         {
            ...ok,
            question:
               'You said ₱18,000 a month and then we saw that ₱100,000 came in one time to your account so can you please tell us what that is for?'
         }
      ],
      ['not_one_question', { ...ok, question: 'You said ₱18,000. Why is there ₱100,000? Are you sure?' }],
      ['not_one_question', { ...ok, question: 'You said ₱18,000 and the transfer was ₱100,000.' }],
      ['banned_word:lying', { ...ok, question: 'You said ₱18,000 but got ₱100,000. Are you lying?' }],
      ['banned_word:fake', { ...ok, question: 'Is the ₱100,000 transfer fake, given ₱18,000 a month?' }],
      ['banned_word:fraud', { ...ok, question: 'Is ₱100,000 against ₱18,000 a fraud?' }],
      ['missing_number:₱100,000', { ...ok, question: 'You said ₱18,000 a month. Is the big transfer for more months?' }],
      ['missing_number:₱18,000', { ...ok, question: 'The transfer was ₱100,000. Is that for more months?' }],
      ['followups_left_changed', { ...ok, followups_left: 5 }],
      ['options_count', { ...ok, options: [{ id: 'team', label: 'For my team' }] }],
      ['options_count', { ...ok, options: [1, 2, 3, 4, 5].map(() => ({ id: 'team', label: 'x' })) }],
      [
         'option_id',
         {
            ...ok,
            options: [
               { id: 'approve', label: 'Approve me' },
               { id: 'team', label: 'For my team' }
            ]
         }
      ],
      [
         'option_id',
         {
            ...ok,
            options: [
               { id: 'team', label: 'a' },
               { id: 'team', label: 'b' }
            ]
         }
      ],
      [
         'option_label',
         {
            ...ok,
            options: [
               { id: 'team', label: '' },
               { id: 'not_pay', label: 'x' }
            ]
         }
      ],
      [
         'banned_word:fake',
         {
            ...ok,
            options: [
               { id: 'team', label: 'It is fake' },
               { id: 'not_pay', label: 'x' }
            ]
         }
      ]
   ];
   for (const [why, raw] of cases) {
      assertEquals(followUpProblem(raw, t), why, JSON.stringify(raw));
      const out = await writeFollowUp(t, { apiKey: 'k', fetch: fakeFetch(raw).f });
      // A bare sentence is not JSON at all: it never reaches the field checks.
      assertEquals([out.source, out.question, out.why], ['fallback', t.fallback, typeof raw === 'string' ? 'not_json' : why]);
      assertEquals(out.options, t.options);
   }
   // "18000" without the comma still counts as quoting the number.
   assertEquals(followUpProblem({ ...ok, question: 'You said 18000 a month and got 100000 once. Is that for more months?' }, t), null);
   // The AI being down is a fallback too.
   assertEquals((await writeFollowUp(t, { apiKey: undefined })).why, 'no_key');
   assertEquals((await writeFollowUp(t, { apiKey: 'k', fetch: fakeFetch({}, { status: 503 }).f })).why, 'http_503');
});

const geminiReply = {
   answers: true,
   lang: 'tl',
   seconds: 27.4,
   transcript: 'Mason po ako sa construction, binabayaran kami kada linggo ng foreman, mga 3,500.',
   english:
      'Mason on a construction site, paid weekly by the foreman, about ₱3,500.\nSpeaks freely, looks at the camera.\nthird line dropped',
   amounts: [
      { php: 3500, per: 'week', what: 'pay' },
      { php: -1, per: 'day', what: 'pay' },
      { php: 200, per: 'fortnight', what: 'bonus' }
   ],
   months: 3,
   work: 'mason, construction',
   role: 'worker',
   pattern: 'week',
   people: 3,
   tenure_months: 14,
   pick: 'team',
   auth: { reading: false, prompted: true, lying_down: false, person_visible: true },
   show: null
};

Deno.test('video read: Gemini’s reply is checked field by field', () => {
   const r = toVideoRead(geminiReply, ['team', 'not_pay'])!;
   assertEquals(r.seconds, 27);
   assertEquals(r.english.split('\n').length, 2);
   assertEquals(r.amounts, [
      { php: 3500, per: 'week', what: 'pay' },
      { php: 200, per: null, what: null }
   ]);
   assertEquals([r.months, r.role, r.pattern, r.people, r.tenure_months, r.pick], [3, 'worker', 'week', 3, 14, 'team']);
   assertEquals(r.auth, { reading: false, prompted: true, lying_down: false, person_visible: true });
   // A pick that is not one of the options is dropped.
   assertEquals(toVideoRead(geminiReply, ['months_6'])!.pick, null);
   assertEquals(
      toVideoRead({ ...geminiReply, role: 'boss', pattern: 'hourly', months: 'three', show: { visible: 'moon', matches: true } })!.role,
      null
   );
   assertEquals(toVideoRead({ ...geminiReply, show: { visible: 'office', matches: false } })!.show, { visible: 'office', matches: false });
   for (const bad of [null, 'ok', [], { transcript: 'x' }, { answers: 'yes', transcript: 'x' }, { answers: true }])
      assertEquals(toVideoRead(bad), null);
});

Deno.test('video read: goes through the injected Gemini call; any failure is "not processed"', async () => {
   const seen: unknown[] = [];
   const call = (
      key: string,
      system: string,
      input: unknown,
      timeoutMs: number,
      file?: { mime: string; data: string },
      opts?: { lowMedia?: boolean; feature?: string }
   ) => {
      seen.push({ key, system, input, timeoutMs, file, opts });
      return Promise.resolve({ ...geminiReply, show: { visible: 'office', matches: false } });
   };
   const input = {
      kind: 'show' as const,
      question: 'Show us where you earn',
      work: 'construction',
      options: [],
      file: { mime: 'video/mp4', data: 'AAAA' }
   };
   const r = await readVideoAnswer('vault-key', input, call, NOW);
   assertEquals(r?.show, { visible: 'office', matches: false });
   const s = seen[0] as { key: string; system: string; input: unknown; file: unknown; opts: { lowMedia: boolean; feature: string } };
   assert(s.system.startsWith('Today is Monday 2026-11-30'));
   assert(s.system.includes(videoPrompt('show').slice(0, 80)));
   assert(s.system.includes("Other people's faces are not needed"));
   assertEquals(s.input, { question: 'Show us where you earn', stated_work: 'construction' });
   assertEquals(s.opts, { lowMedia: false, feature: 'interview_video' });
   assertEquals(await readVideoAnswer(null, input, call), null);
   assertEquals(await readVideoAnswer('k', input, () => Promise.reject(new Error('gemini 503'))), null);
   assertEquals(await readVideoAnswer('k', input, () => Promise.resolve({ nonsense: true })), null);
   // The answer prompt lists the existing authenticity checks.
   for (const w of ['reading from a screen', 'telling them what to say', 'lying down']) assert(videoPrompt('answer').includes(w), w);
});
