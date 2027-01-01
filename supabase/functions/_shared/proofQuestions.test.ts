// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/proofQuestions.test.ts
// The AI's questions about what came in on a proof link: asked once per send, never over a decision, the answers read
// again with the papers and posted to the team. Fake database, fake AIs. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { loadPaperAnswers, paperAnswerLine, paperAnswersForAi } from './paperAnswers.ts';
import { nextRound, parseProofQuestions, plainReadyAsks, type ProofAsk, withQuestionAnswers, writeProofQuestions } from './proofQuestions.ts';
import { pingProofRequest, answersNote, readProofAnswers, recheckProof, rereadProof } from './proofRequests.ts';

const ID = '00000000-0000-0000-0000-0000000000b1';
const ITEMS = [
   { id: 'papers_bill', kind: 'proof' as const, label: 'The bill' },
   { id: 'q_job', kind: 'question' as const, label: 'What is your job?' }
];
const BILL_ASK = 'Your electric bill has the name Maria Cruz on it. Who is that, and how are you related?';

Deno.test('what the model sends is cleaned: two at most, no forbidden words, files only where there is a paper', () => {
   const got = parseProofQuestions(
      {
         questions: [
            { en: 'What is your password?', kind: 'text' },
            { en: 'Was this photo edited?', kind: 'text' },
            { ready: 1, en: 'Who is Maria Cruz?', local: 'Sino si Maria Cruz?', kind: 'text', item: 'papers_bill' },
            { en: 'Can you send the first half of November?', kind: 'file', item: 'nope' },
            { en: 'A third one?', kind: 'text' }
         ]
      },
      ITEMS,
      [BILL_ASK]
   );
   assertEquals(got, [
      { id: 'q1', team: BILL_ASK, en: 'Who is Maria Cruz?', local: 'Sino si Maria Cruz?', kind: 'text', item: 'papers_bill', ready: true },
      { id: 'q2', team: 'Can you send the first half of November?', en: 'Can you send the first half of November?', local: null, kind: 'file', item: null }
   ]);
   assertEquals(parseProofQuestions({ questions: [{ en: 'Can you send it?', kind: 'file' }] }, [ITEMS[1]], [])[0].kind, 'text');
   for (const junk of [null, {}, { questions: 'x' }, { questions: [null, 3, {}] }]) assertEquals(parseProofQuestions(junk, ITEMS, []), []);
   assertEquals(plainReadyAsks(ITEMS, ['Please send your history for Nov.', BILL_ASK, 'A third?']).map((q) => q.kind), ['file', 'text']);
});

Deno.test('answers go into every later read; whose bill it is goes where the name check looks; asked files come first', () => {
   const ask: ProofAsk = {
      for: 1,
      at: 'x',
      list: [
         { id: 'q1', team: BILL_ASK, en: 'Who is Maria Cruz?', local: null, kind: 'text', ready: true },
         { id: 'q2', team: 't', en: 'Can you add the first page?', local: null, kind: 'file' },
         { id: 'q3', team: 't', en: 'Not answered', local: null, kind: 'text' }
      ],
      answers: [
         { id: 'q1', a: 'my mother', at: 'x' },
         { id: 'q2', files: 1, at: 'x' }
      ]
   };
   const row = { items: ITEMS, answers: { q_job: { text: 'Cook' } }, files: [{ path: 'a' }, { path: 'b', ask: 'q2' }], ai_ask: ask };
   const out = withQuestionAnswers(row);
   assertEquals(out.answers as unknown, {
      q_job: { text: 'Cook' },
      ai_1_q1: { text: 'my mother' },
      papers_bill: { text: 'Name on it: my mother' },
      ai_1_q2: { text: 'sent 1 more file' }
   });
   assertEquals((out.items as Array<{ id: string }>).map((i) => i.id), ['papers_bill', 'q_job', 'ai_1_q1', 'ai_1_q2']);
   assertEquals((out.files as Array<{ path: string }>).map((f) => f.path), ['b', 'a']);
   assertEquals(row.answers, { q_job: { text: 'Cook' } });
   const untouched = { ...row, ai_ask: null };
   assert(withQuestionAnswers(untouched) === untouched);
   // The next send keeps this round for the team.
   const next = nextRound(ask, 2, [], 'y');
   assertEquals([next.for, next.past?.length, next.past?.[0].answers?.length], [2, 1, 2]);
   assertEquals(nextRound(null, 1, [], 'y'), { for: 1, at: 'y', list: [], answers: [] });
});

Deno.test('our own check found something open and the model asked nothing: our words go, unless they explained something', async () => {
   const real = globalThis.fetch;
   let sent = '';
   globalThis.fetch = ((_u: string, init: RequestInit) => {
      sent = String(init.body);
      return Promise.resolve(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"questions": []}' } }] })));
   }) as typeof fetch;
   try {
      const read = { lines: ['x'], worry: 'serious', why: [], checks: [{ tone: 'warn', text: 'The bill is not in their name', ask: BILL_ASK }] } as never;
      const run = (answers: Record<string, { text?: string }>) => writeProofQuestions('k', { items: ITEMS, answers, read, market: null });
      assertEquals((await run({})).map((q) => [q.id, q.en, q.kind]), [['q1', BILL_ASK, 'text']]);
      assert(sent.includes('\\"open\\":true'));
      assertEquals(await run({ papers_bill: { text: 'That is my mother' } }), []);
   } finally {
      globalThis.fetch = real;
   }
});

type Row = Record<string, unknown> & { status: string; submit_count: number; ai_ask: ProofAsk | null };
const PAPER_WISH = { ready: null, team: 'half a month', en: 'Can you send the Nov 1-15 payslip?', local: null, kind: 'file', item: 'papers_bill' };
const world = async (over: Partial<Row>, go: (svc: never) => Promise<unknown>, o: { asks?: unknown[]; rejected?: boolean; geminiDown?: boolean; deepseekDown?: boolean; worry?: string; decidedMeanwhile?: boolean; refs?: Array<Record<string, unknown>> } = {}) => {
   const row: Row = { id: ID, user_id: 'u1', token: 't', items: ITEMS, answers: { q_job: { text: 'Cook' } }, files: [], status: 'submitted', submit_count: 1, created_by: 'Emma', ai_ask: null, ...over };
   const updates: Array<Record<string, unknown>> = [];
   const posts: string[] = [];
   const gemini: string[] = [];
   const deepseek: string[] = [];
   const from = (table: string) => {
      let op = 'select';
      let payload: Record<string, unknown> = {};
      const eqs: Array<[string, unknown]> = [];
      let single = false;
      const done = () => {
         if (table === 'proof_requests') {
            if (op === 'update') {
               if (eqs.every(([k, v]) => (k.includes('->>') ? (row[k.split('->>')[0]] as Record<string, unknown> | null)?.[k.split('->>')[1]] : row[k]) === v)) (updates.push(payload), Object.assign(row, payload));
               return null;
            }
            return { ...row, user: { market: null, loan_access_status: o.rejected ? 'rejected' : 'approved' } };
         }
         if (table === 'admin_message_refs') {
            const refs = o.refs ?? [];
            const hit = refs.filter((r) => eqs.every(([k, v]) => r[k] === v));
            if (op === 'insert') refs.push(payload);
            else if (op === 'update') for (const r of hit) Object.assign(r, payload);
            return single ? (hit.at(-1) ?? null) : [...hit].reverse();
         }
         if (table === 'users') return { username: 'ana', display_name: 'Ana R' };
         if (table === 'telegram_bot_settings') return single ? { value: '-100' } : [{ key: 'kyc_alert_chat_id', value: '-100' }];
         return single ? null : [];
      };
      const b: unknown = new Proxy({}, {
         get(_t, p: string) {
            if (p === 'then') return (ok: (v: unknown) => unknown) => Promise.resolve({ data: done(), error: null }).then(ok);
            if (p === 'update' || p === 'insert') return (x: Record<string, unknown>) => ((op = p), (payload = x), b);
            if (p === 'maybeSingle') return () => ((single = true), b);
            if (p === 'eq') return (k: string, v: unknown) => (eqs.push([k, v]), b);
            return () => b;
         }
      });
      return b;
   };
   const svc = { from, rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'gk' : null, error: null }), storage: { from: () => ({ download: () => Promise.resolve({ data: null }) }) } };
   const real = globalThis.fetch;
   const env = { DEEPSEEK_API_KEY: 'ds', TELEGRAM_API_TOKEN: 'tg' };
   const before = Object.keys(env).map((k) => [k, Deno.env.get(k)] as const);
   for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
   globalThis.fetch = ((url: string, init: RequestInit) => {
      const u = String(url);
      const reply = (x: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status }));
      if (u.includes('generativelanguage')) {
         gemini.push(String(init.body));
         if (o.geminiDown) return reply({}, 429);
         return reply({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: ['Payslip: only Nov 16-30, half a month'], worry: o.worry ?? 'some', why: ['missing'] }) }] } }] });
      }
      if (u.includes('deepseek')) {
         deepseek.push(String(init.body));
         if (o.decidedMeanwhile) row.status = 'reviewed';
         if (o.deepseekDown) return reply({}, 500);
         return reply({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ questions: o.asks ?? [PAPER_WISH, { ready: null, team: 'why', en: 'Why was your pay lower in November?', local: null, kind: 'text', item: 'papers_bill' }] }) } }] });
      }
      posts.push(String(init?.body ?? ''));
      return reply({ ok: true, result: { message_id: 1 } });
   }) as typeof fetch;
   try {
      const result = await go(svc as never);
      await new Promise((r) => setTimeout(r, 60));
      return { result, row, updates, posts, gemini, deepseek };
   } finally {
      globalThis.fetch = real;
      for (const [k, v] of before) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
   }
};
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

t('a send: the read is saved first, then one question, once', async () => {
   const w = await world({}, (svc) => pingProofRequest(svc, ID));
   // The read, the question, and what the AI would like them to send: a note on the read, for the team.
   assertEquals(w.updates.map((u) => Object.keys(u)[0]), ['ai_read', 'ai_ask', 'ai_read']);
   assertEquals(w.row.ai_ask?.for, 1);
   assertEquals(w.row.ai_ask?.list.map((q) => [q.id, q.kind, q.item]), [['q1', 'text', 'papers_bill']]);
   assert(JSON.stringify(w.row.ai_read).includes(PAPER_WISH.en));
   // The same send pinged again (more screenshots of a locked PDF): no new round.
   const again = await world({ ai_ask: w.row.ai_ask }, (svc) => pingProofRequest(svc, ID));
   assertEquals(again.updates.map((u) => Object.keys(u)[0]), ['ai_read']);
   assertEquals(again.deepseek.length, 0);
   // Sent again after "Ask again": a new round, the old one kept.
   const second = await world({ ai_ask: w.row.ai_ask, submit_count: 2 }, (svc) => pingProofRequest(svc, ID));
   assertEquals([second.row.ai_ask?.for, second.row.ai_ask?.past?.length], [2, 1]);
});
t('nothing is asked: turned down, a clean read, decided meanwhile, or a read that failed', async () => {
   assertEquals((await world({}, (s) => pingProofRequest(s, ID), { rejected: true })).row.ai_ask, null);
   const clean = await world({}, (s) => pingProofRequest(s, ID), { worry: 'none' });
   assertEquals([clean.row.ai_ask?.list, clean.deepseek.length], [[], 0]);
   assertEquals((await world({}, (s) => pingProofRequest(s, ID), { decidedMeanwhile: true })).row.ai_ask, null);
   const failed = await world({}, (s) => pingProofRequest(s, ID), { geminiDown: true });
   // Only a wish for a paper: nothing to ask, so nothing holds the link up.
   assertEquals((await world({}, (s) => pingProofRequest(s, ID), { asks: [PAPER_WISH] })).row.ai_ask?.list, []);
   // The page stops waiting.
   assertEquals([failed.row.ai_ask?.list, failed.row.ai_ask?.failed], [[], true]);
   const noWriter = await world({}, (s) => pingProofRequest(s, ID), { deepseekDown: true });
   assertEquals(noWriter.row.ai_ask?.list, []);
});
const ANSWERED: ProofAsk = {
   for: 1,
   at: 'x',
   list: [{ id: 'q1', team: 't', en: 'Who sent you the ₱5,000 on Nov 14?', local: null, kind: 'text' }],
   answers: [{ id: 'q1', a: 'My sister Liza', at: 'x' }],
   done_at: 'x'
};
t('the answers: one fresh read that knows them, posted to the team with them, and no new questions', async () => {
   const w = await world({ ai_ask: ANSWERED }, (s) => readProofAnswers(s, ID));
   assertEquals(w.result, { ok: true });
   assert(w.gemini.every((g) => g.includes('My sister Liza')));
   assertEquals(w.updates.map((u) => Object.keys(u)[0]), ['ai_read']);
   assertEquals(w.deepseek.length, 0);
   const post = w.posts.find((p) => p.includes('-100')) ?? '';
   assert(post.includes('My sister Liza') && post.includes('only Nov 16-30'));
   // The AI is down: the team still gets the answers.
   const down = await world({ ai_ask: ANSWERED }, (s) => readProofAnswers(s, ID), { geminiDown: true });
   assert(down.posts.some((p) => p.includes('My sister Liza') && p.includes('by hand')));
   assertEquals(down.updates, []);
   assertEquals(await (await world({}, (s) => readProofAnswers(s, ID))).result, { ok: false, error: 'no answers' });
});
t('a send the AI could not read: the daily re-read asks then, once', async () => {
   const failed: ProofAsk = { for: 1, at: 'x', list: [], answers: [], failed: true };
   const w = await world({ ai_ask: failed, ai_read: null, submitted_at: '2026-12-17T01:00:00Z' }, (s) => recheckProof(s, ID, { dry: false }));
   assertEquals([w.row.ai_ask?.list.length, w.row.ai_ask?.failed, w.posts.length], [1, undefined, 0]);
   const again = await world({ ai_ask: w.row.ai_ask, ai_read: null, submitted_at: '2026-12-17T01:00:00Z' }, (s) => recheckProof(s, ID, { dry: false }));
   assertEquals(again.updates.map((u) => Object.keys(u)[0]), ['ai_read']);
   const dry = await world({ ai_ask: failed, ai_read: null }, (s) => recheckProof(s, ID, { dry: true }));
   assertEquals(dry.updates, []);
   const decided = await world({ ai_ask: failed, ai_read: null, status: 'reviewed' }, (s) => recheckProof(s, ID, { dry: false }));
   assertEquals(decided.row.ai_ask, failed);
});
t('a quiet re-read knows the answers too, asks nothing and tells nobody', async () => {
   const w = await world({ ai_ask: ANSWERED, ai_read: null, submitted_at: '2026-12-17T01:00:00Z' }, (s) => recheckProof(s, ID, { dry: false }));
   assert(w.gemini.every((g) => g.includes('My sister Liza')));
   assertEquals([w.updates.map((u) => Object.keys(u)[0]), w.posts.length, w.deepseek.length], [['ai_read'], 0, 0]);
});

Deno.test('sign-up answers in plain words, and nothing at all when there are none', async () => {
   const say = (v: Record<string, unknown>) => paperAnswerLine(v);
   assertEquals(say({ kind: 'sender', option: 'family', php: 8400, date: '2026-11-15', label: 'Juan Dela Cruz' }), '₱8,400 from Juan Dela Cruz on Nov 15: family');
   assertEquals(say({ kind: 'cash_in', option: 'lent', php: 5000, date: '2026-11-20', label: null }), '₱5,000 cash put in on Nov 20: borrowed money');
   assertEquals(say({ kind: 'deduct', option: 'unsure', php: 1200, date: null, label: 'SSS Loan' }), '₱1,200 taken off each payday (SSS Loan): not sure');
   assertEquals(say({ kind: 'lump', option: 'loan', php: 4000, each_payday: 1500 }), '₱4,000 of deductions: a loan, ₱1,500 each payday');
   assertEquals(say({ kind: 'sender', option: 'other', php: 3000, text: 'my cousin' }), '₱3,000: “my cousin”');
   for (const bad of [null, {}, { kind: 'x', option: 'y', php: 1 }, { kind: 'sender', option: 'nope', php: 1 }]) assertEquals(paperAnswerLine(bad as never), null);
   assertEquals(paperAnswersForAi([]), {});
   assertEquals(await loadPaperAnswers({ from: () => { throw new Error('no table'); } }, 'x'), []);
});

t('the same send read twice: one post. Nothing new = silence, a new colour = that post is edited, their answers = a short reply, a new send = a new post', async () => {
   const refs: Array<Record<string, unknown>> = [];
   const told = (w: { posts: string[] }) => w.posts.filter((p) => p.includes('"chat_id":"-100"')).map((p) => JSON.parse(p) as { message_id?: number; text: string });
   const first = told(await world({}, (s) => pingProofRequest(s, ID), { refs }));
   assertEquals([first.length, first[1].text.split('\n')[0], refs.length], [2, "🟡 AI read of Ana R's proof (not a decision)", 1]);
   // Read again, the same outcome: the AI's own words are no news.
   const same = told(await world({}, (s) => rereadProof(s as never, ID), { refs }));
   assertEquals([same.length, refs.length], [0, 1]);
   // Another colour: the post itself changes.
   const other = told(await world({}, (s) => rereadProof(s as never, ID), { refs, worry: 'serious' }));
   assertEquals([other.length, other[0].message_id, other[0].text.split('\n')[0]], [1, 1, "🔴 AI read of Ana R's proof (not a decision)"]);
   assertEquals([refs.length, String(refs[0].original_text).startsWith('🔴')], [1, true]);
   // A read that fails afterwards does not take the good one back.
   assertEquals(told(await world({}, (s) => rereadProof(s as never, ID), { refs, geminiDown: true })).length, 0);
   // They answered, the read is the same: one short reply under the first read, nothing else.
   const answers = told(await world({ ai_ask: ANSWERED }, (s) => readProofAnswers(s, ID), { refs, worry: 'serious' })) as Array<{ message_id?: number; text: string; reply_to_message_id?: number }>;
   assertEquals([answers.length, answers[0].message_id, answers[0].reply_to_message_id, refs.length], [1, undefined, 1, 1]);
   assert(answers[0].text.startsWith('💬 They answered: Ana R\n') && answers[0].text.includes('My sister Liza'), answers[0].text);
   // They answered and the read changed: the reply, and the first read itself is edited. Never a second read.
   const after = told(await world({ ai_ask: ANSWERED }, (s) => readProofAnswers(s, ID), { refs, worry: 'none' }));
   assertEquals([after.length, after[0].message_id, after[1].message_id, after[1].text.split('\n')[0]], [2, undefined, 1, "🟢 AI read of Ana R's proof (not a decision)"]);
   assertEquals([refs.length, after[1].text.includes('My sister Liza')], [1, false]);
   // A new send: its own post.
   const second = told(await world({ submit_count: 2 }, (s) => pingProofRequest(s, ID), { refs }));
   assertEquals([second.length, second[1].message_id, refs.at(-1)?.ref_id], [2, undefined, `${ID}:2`]);
});

Deno.test('their answers under the read: at most 6 lines', () => {
   assertEquals(answersNote(['Who is it?\nMy sister'], 'Ana'), '💬 They answered: Ana\nWho is it?\nMy sister');
   const long = answersNote(Array.from({ length: 9 }, (_, i) => `line ${i} ${'x'.repeat(300)}`), 'Ana').split('\n');
   assertEquals([long.length, long.at(-1)], [6, '… and 5 more lines, see 👀 Review']);
   assert(long.every((l) => l.length <= 221));
});
