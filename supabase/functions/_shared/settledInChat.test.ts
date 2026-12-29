import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { askJson, ChatLine } from './chatAnswers.ts';
import { tellAboutQuestions } from './questionsNudge.ts';
import { keepSure, lookSettled, type OpenQuestion, saveSettled, type Settled, settledChatText, settledInLines } from './settledInChat.ts';

const SENT = '2026-12-28T02:30:00+00:00';

// Made-up people and shops only.
const line = (n: number, who: 'us' | 'them', text: string): ChatLine => ({ n, who, text, at: `2026-12-28T0${n}:00:00+0000`, mid: `m${n}`, fresh: false });
const LINES = [
   line(1, 'us', 'How is Demo Shop connected to Sample Digital?'),
   line(2, 'them', 'Demo Shop is the store and Sample Digital is the company that runs it'),
   line(3, 'us', 'Thank you! Your $100 payments are clear now.'),
   line(4, 'them', 'I already sent the files')
];
const OPEN: OpenQuestion[] = [
   { id: 'p6', q: 'Please send your other payments too.', kind: 'file' },
   { id: 'q1', q: 'How is Demo Shop connected to Sample Digital?', kind: 'text' }
];
const says = (...questions: unknown[]) => ({ questions });
const ANSWER = { id: 'q1', state: 'answered', line: 2, words: 'Demo Shop is the store and Sample Digital is the company that runs it' };
const CLEAR = { id: 'p6', state: 'cleared', line: 3, words: 'Your $100 payments are clear now.' };

Deno.test('settled: their own answer, and our own "it is clear"', () => {
   const got = settledInLines(says(ANSWER, CLEAR), OPEN, LINES, SENT);
   assertEquals(got.map((s) => [s.id, s.how, s.at]), [['p6', 'cleared', LINES[2].at], ['q1', 'answered', LINES[1].at]]);
});
Deno.test('still open: wrong side, words nobody wrote, a paper "answered" in words, two answers, a password', () => {
   const none = (x: unknown, open = OPEN, lines = LINES) => assertEquals(settledInLines(x, open, lines, SENT), []);
   none(says({ ...ANSWER, line: 1 }));
   none(says({ ...CLEAR, line: 4, words: 'I already sent the files' }));
   none(says({ ...CLEAR, state: 'answered', line: 4, words: 'I already sent the files' }));
   none(says({ ...ANSWER, words: 'They are the same company' }));
   none(says({ ...ANSWER, words: '' }));
   none(says(ANSWER, { id: 'q1', state: 'open' }));
   none(says({ id: 'other', state: 'cleared', line: 3, words: 'clear' }));
   none(says({ ...ANSWER, line: 5, words: 'my pin is 1234' }), OPEN, [...LINES, line(5, 'them', 'my pin is 1234')]);
   none(null);
   none({ questions: 'x' });
});
Deno.test('"nothing more to send": papers only, by a person, after the paper came', () => {
   const more = { id: 'p6', state: 'nothing_more', line: 3, words: 'Thank you!' };
   const got = (x: unknown, lines = LINES, sent = SENT) => settledInLines(says(x), OPEN, lines, sent).map((s) => s.how);
   assertEquals(got(more), ['nothing_more']);
   assertEquals(got(more, LINES, '2026-12-28T04:00:00+00:00'), []);
   assertEquals(got(more, LINES, ''), []);
   assertEquals(got({ ...more, id: 'q1' }), []);
   const bySystem = LINES.map((l) => (l.n === 3 ? { ...l, source: 'web' } : l));
   assertEquals([...got(more, bySystem), ...got(CLEAR, bySystem)], []);
   assert(settledChatText(bySystem).includes('[3] SYSTEM, 12-28 03:00: Thank you!') && settledChatText(LINES).includes('[3] TEAM, ') && settledChatText(LINES).includes('[4] THEM, '));
});
Deno.test('the second look: only a clear yes stays', () => {
   const two = settledInLines(says(ANSWER, CLEAR), OPEN, LINES, SENT);
   assertEquals(keepSure(two, { items: [{ i: 1, ok: false }, { i: 2, ok: true }] }).map((s) => s.id), ['q1']);
   assertEquals(keepSure(two, { items: [{ i: 1, ok: 'yes' }] }), []);
   assertEquals(keepSure(two, null), []);
});
Deno.test('lookSettled: two looks; no chat or nothing found = no second one; no answer from the AI = it throws', async () => {
   const asked: string[] = [];
   const ai = (first: unknown) => ((feature: string) => (asked.push(feature), Promise.resolve(feature === 'chat_settled' ? first : { items: [{ i: 1, ok: true }] }))) as typeof askJson;
   assertEquals((await lookSettled(LINES, OPEN, SENT, ai(says(ANSWER)))).sure.map((s) => s.id), ['q1']);
   assertEquals(asked, ['chat_settled', 'chat_settled_check']);
   assertEquals(await lookSettled(LINES, OPEN, SENT, ai(says({ id: 'q1', state: 'open' }))), { found: [], sure: [] });
   assertEquals(asked.length, 3);
   assertEquals(await lookSettled([], OPEN, SENT, ai(says(ANSWER))), { found: [], sure: [] });
   assertEquals(asked.length, 3);
   await assertRejects(() => lookSettled(LINES, OPEN, SENT, (() => Promise.reject(new Error('down'))) as typeof askJson));
});
Deno.test('saved: their words as their answer, ours apart from it; closed or failed = not saved', async () => {
   const calls: Array<[string, Record<string, unknown>]> = [];
   const svc = (data: unknown, error: unknown = null) => ({ rpc: (fn: string, a: Record<string, unknown>) => (calls.push([fn, a]), Promise.resolve({ data, error })) });
   const both = settledInLines(says(ANSWER, CLEAR), OPEN, LINES, SENT);
   assert(await saveSettled(svc(1), 'd', 'u', both));
   assertEquals(calls.map((c) => [c[0], c[1].p_qid, c[1].p_via]), [['paper_question_settled', 'p6', undefined], ['save_income_doc_answer', 'q1', 'messenger']]);
   assert(!(await saveSettled(svc(-1), 'd', 'u', both)) && !(await saveSettled(svc(false), 'd', 'u', both)) && !(await saveSettled(svc(null, { message: 'x' }), 'd', 'u', both)));
});

// ---- the message itself
const item = { doc: 'd1', user_id: 'u1', psid: '1', locale: 'en', market: 'PH', question: OPEN[0].q, count: 2, token: null, open: OPEN };
const run = async (settled: () => Promise<Settled[]>, team: boolean[] = [false, false]) => {
   const log: string[] = [];
   const svc = {
      rpc: (fn: string) => (fn === 'paper_questions_to_tell' ? Promise.resolve({ data: { on: true, items: [item] }, error: null }) : (log.push(fn), Promise.resolve({ data: 1, error: null }))),
      from: () => {
         const q = { update: (v: Record<string, unknown>) => (log.push(Object.entries(v).map(([k, x]) => `${k}:${x ? 'now' : x}`).join()), q), eq: () => q, or: () => q, select: () => q, maybeSingle: () => Promise.resolve({ data: { id: 'd1' } }) };
         return q;
      }
   };
   const out = { takes: () => Promise.resolve(true), teamStepIn: () => Promise.resolve(team.shift() ?? false), settled, send: () => (log.push('SENT'), Promise.resolve({ ok: true as const })) };
   const got = await tellAboutQuestions(svc, {}, out);
   return { log, got };
};
Deno.test('nothing settled: asked as before', async () => {
   const { log, got } = await run(() => Promise.resolve([]));
   assertEquals(log, ['questions_tried_at:now', 'SENT', 'questions_told_at:now']);
   assertEquals(got, { on: true, sent: 1, settled: 0 });
});
Deno.test('settled: written down, nothing sent, and the next run may ask what is left', async () => {
   const { log, got } = await run(() => Promise.resolve([{ id: 'q1', how: 'answered', words: 'x', at: LINES[1].at }]));
   assertEquals(log, ['questions_tried_at:now', 'save_income_doc_answer', 'questions_tried_at:null']);
   assertEquals(got, { on: true, sent: 0, settled: 1 });
});
Deno.test('the chat cannot be read, or the team starts to write meanwhile: nothing sent', async () => {
   assertEquals((await run(() => Promise.reject(new Error('chat not readable')))).log, ['questions_tried_at:now']);
   assertEquals((await run(() => Promise.resolve([]), [false, true])).log, ['questions_tried_at:now']);
});
