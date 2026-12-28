import { assert, assertEquals, assertRejects, assertStringIncludes, assertThrows } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { gradeSystem } from './geminiPreScreen.ts';
import {
   agreedGoals,
   agreedRulings,
   bigMoneyFlag,
   checkFlags,
   evidenceFlags,
   clipWitnessPrompt,
   goalCardLines,
   type GoalCheck,
   goalCheckOnValue,
   goalFlags,
   goalResults,
   GOALS,
   HALF_MONTH,
   isCheckFlag,
   judgePrompt,
   paperAfterLook,
   paperDifferences,
   paperWitnessPrompt,
   provenProblems,
   quoteIn,
   ruleBetween,
   ruled
} from './goalCheck.ts';
import { askTwiceIfSlow, gradeByGoals, loadGoalCheck, slowAfter } from './goalCheckRun.ts';
import type { IncomeProofRead } from './incomeDocs.ts';
import { setMainAi } from './mainAi.ts';
import { preScreenCard } from './preScreenCard.ts';
import { gradePreScreening, type PreScreenGrade } from './preScreening.ts';
import { gradeWarnings, shouldAutoGood } from './preScreeningAsk.ts';

// Everyone and everything here is made up. No AI is called: every answer below is written by hand.
Deno.env.set('SUPABASE_URL', 'https://db.test');

// ── the rules ──────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('switch: only exactly "on" is on', async () => {
   assertEquals(['on', 'ON', 'true', true, null, undefined, 'off'].map(goalCheckOnValue), [true, false, false, false, false, false, false]);
   const broken = { from: () => { throw new Error('down'); } } as unknown as SupabaseClient;
   assertEquals(await loadGoalCheck(broken), false);
});

Deno.test('the witnesses follow the same reading rules as the usual grader, and no scoring rule', () => {
   for (const definitions of [false, true]) {
      const system = gradeSystem(definitions);
      const [clip, paper] = [clipWitnessPrompt(system), paperWitnessPrompt(system)];
      assertStringIncludes(clip, 'lying');
      assertStringIncludes(paper, 'ai_made');
      assertStringIncludes(paper, 'net_pay');
      for (const p of [clip, paper]) for (const no of ['Score each', 'repay_chance', 'team_examples', 'good_answer']) assert(!p.includes(no), no);
      assert(judgePrompt(system).startsWith(system));
   }
   assertThrows(() => ruleBetween('something else', 'For each', 'Score'), Error, 'rule not found');
});

Deno.test('a goal is a question, never an expected answer', () => {
   for (const g of GOALS) assert(g.question.endsWith('?') && !/\d/.test(g.question + g.proof), g.id);
});

Deno.test('quoteIn: the words must be there, whole; commas, accents and peso signs do not matter', () => {
   assert(quoteIn('I earn ₱15,000 a month po', '15000 a month'));
   assert(quoteIn('net pay: 7500', '₱7,500.00'));
   assert(quoteIn('Niño Cruz', 'nino cruz'));
   assert(!quoteIn('I earn 15,000', '5,000'));
   assert(!quoteIn('I earn 15,000', '1,500'));
   assert(!quoteIn('I sell shoes', 'I sold shoes'));
   assert(!quoteIn(undefined, 'x y') && !quoteIn('abc', '…'));
});

const S = { 'typed:pay': 'I earn 15,000 a month', 'video:job': 'I am a cook sa canteen', paper: 'net pay: 7500\nemployer: Test Shop' };
const claim = (goal: string, a: [string, string], b: [string, string], could_be = 'x') => ({ goal, one: { where: a[0], says: a[1] }, other: { where: b[0], says: b[1] }, could_be });

Deno.test('provenProblems: invented words, one side only, unknown goals and the same amount are thrown out', () => {
   const { kept, dropped } = provenProblems(
      [
         claim('work', ['video:job', 'I am a driver'], ['paper', 'Test Shop']),
         claim('work', ['video:job', 'I am a cook'], ['paper', '']),
         claim('trust', ['video:job', 'I am a cook'], ['paper', 'Test Shop']),
         claim('work', ['video:other', 'I am a cook'], ['paper', 'Test Shop']),
         claim('work', ['paper', 'Test Shop'], ['paper', 'test shop']),
         null,
         'text',
         claim('work', ['video:job', 'I am a cook'], ['paper', 'employer: Test Shop'])
      ],
      S
   );
   assertEquals(kept.map((k) => [k.id, k.goal]), [['c1', 'work']]);
   assertEquals(dropped.length, 7);
   const same = provenProblems([claim('income', ['typed:pay', '15,000 a month'], ['paper', 'net pay: 15000'])], { ...S, paper: 'net pay: 15000' });
   assertEquals([same.kept.length, same.dropped[0].startsWith('the same amount')], [0, true]);
   assertEquals(provenProblems([], S), { kept: [], dropped: [] });
   assertEquals(provenProblems('no', S).kept, []);
});

Deno.test('provenProblems: half a month is worked out here, not left to the AI; at most five; no twins', () => {
   const c = claim('income', ['typed:pay', '15,000 a month'], ['paper', 'net pay: 7500'], 'lying');
   const twin = { ...c, one: c.other, other: c.one };
   const { kept } = provenProblems([c, twin], S);
   assertEquals([kept.length, kept[0].could_be], [1, HALF_MONTH]);
   const many = 'a b c d e f g h'.split(' ').map((w) => claim('work', ['x', `word ${w}`], ['paper', 'Test Shop']));
   const out = provenProblems(many, { ...S, x: 'word a word b word c word d word e word f word g word h' });
   assertEquals([out.kept.length, out.dropped.length], [5, 3]);
});

const paperRead = (over: Partial<IncomeProofRead> = {}): IncomeProofRead =>
   ({ readable: true, problem: null, doc_type: 'bank_statement', holder_name: null, institution: null, currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30', months_covered: 1, transactions: 9, monthly_in: 46170, monthly_income_usd: null, net_pay: null, warnings: [], ...over }) as IncomeProofRead;

Deno.test('paperDifferences: two readings of one paper, only gaps that matter', () => {
   assertEquals(paperDifferences(paperRead(), paperRead({ monthly_in: 42000, period_start: '2026-11-03' })), []);
   const d = paperDifferences(paperRead(), paperRead({ monthly_in: 3770, period_end: '2025-11-30' }));
   assertEquals(d.map((p) => [p.id, p.one.says, p.other.says]), [
      ['p1', 'money in per month 46,170', 'money in per month 3,770'],
      ['p2', 'last day 2026-11-30', 'last day 2025-11-30']
   ]);
   assertEquals(paperDifferences(null, paperRead()), []);
   assertEquals(paperDifferences(paperRead(), paperRead({ readable: false, monthly_in: 1 })), []);
});

const [half] = provenProblems([claim('income', ['typed:pay', '15,000 a month'], ['paper', 'net pay: 7500'])], S).kept;

Deno.test('ruled + goalResults: no ruling is never against them, and "proven" cannot cover a problem', () => {
   const proven = GOALS.map((g) => ({ goal: g.id, result: 'proven', because: 'a payslip' }));
   const none = ruled([half], null);
   assertEquals([none[0].ruling, none[0].ask], ['cant_tell', null]);
   const result = (r: unknown, judged: unknown = proven) => goalResults(ruled([half], r), judged, [{ goal: 'repay', what: 'no payday known' }]).map((g) => g.result);
   assertEquals(result([{ id: 'c1', ruling: 'upheld' }]), ['proven', 'proven', 'contradicted', 'proven', 'proven']);
   assertEquals(result([{ id: 'c1', ruling: 'guilty' }])[2], 'unclear');
   assertEquals(result([{ id: 'c1', ruling: 'not_upheld' }])[2], 'proven');
   // Proven by nothing it can name = not proven.
   assertEquals(goalResults([], [{ goal: 'who', result: 'proven', because: '' }], [{ goal: 'repay', what: 'no payday known' }]).map((g) => [g.result, g.because]).at(-1), ['missing', 'no payday known']);
   assertEquals(goalResults([], 'x', 'y').every((g) => g.result === 'missing'), true);
});

Deno.test('checkFlags: an upheld problem is always on the card, one open question is asked, the rest is silent', () => {
   const up = ruled([half], [{ id: 'c1', ruling: 'upheld', why: 'x' }]);
   assertEquals(checkFlags([], up), ['does not fit: “15,000 a month” typed, “net pay: 7500” on the paper']);
   assertEquals(checkFlags(['says two amounts'], up), ['says two amounts']);
   const open = ruled([half, { ...half, id: 'c2' }], [{ id: 'c1', ruling: 'cant_tell', ask: 'How often are you paid?' }, { id: 'c2', ruling: 'cant_tell', ask: 'Second?' }]);
   const flags = checkFlags(null, open);
   assertEquals(flags, ['not clear yet, ask: How often are you paid?']);
   assert(flags.every(isCheckFlag));
   // It reaches the borrower as a question, the way every plain flag does.
   assertEquals(gradeWarnings({ flags, answers: [] } as unknown as PreScreenGrade), flags);
   assertEquals(checkFlags([], ruled([half], [{ id: 'c1', ruling: 'not_upheld' }])), []);
});

Deno.test('our own misread is for the team: checkFlags never flags or asks about it', () => {
   const [p] = paperDifferences(paperRead(), paperRead({ monthly_in: 3770 }));
   for (const ruling of ['upheld', 'cant_tell']) {
      const r = ruled([p], [{ id: 'p1', ruling, ask: 'Why are there two totals?' }]);
      assertEquals([r[0].ask, checkFlags([], r)], [null, []]);
      assertEquals(goalResults(r, [], []).find((g) => g.goal === 'income')?.result, 'unclear');
      const lines = goalCardLines({ goals: [], problems: r, dropped: [], challenger: 'deepseek', looked_again: [], ms: 1 }).checks;
      assertEquals(lines, ['Two readings of the paper differ: “money in per month 46,170” on the paper, “money in per month 3,770” on the paper, read a second time. Look yourself']);
   }
   const footer = (challenger: GoalCheck['challenger']) => goalCardLines({ goals: [], problems: [], dropped: [], challenger, looked_again: [], ms: 1 }).footer;
   assertEquals(footer('gemini'), 'goal check: Gemini only, no second AI');
   assertEquals(footer('deepseek'), 'goal check: Gemini, problems looked for by DeepSeek');
});

const results = (over: Partial<Record<string, GoalCheck['goals'][number]['result']>> = {}): GoalCheck['goals'] =>
   GOALS.map((g) => ({ goal: g.id, result: over[g.id] ?? 'proven', because: over[g.id] === 'missing' ? `no paper for ${g.id}` : 'a payslip' }));
const stops = (flags: string[]) => !shouldAutoGood({ read: 'x', answered_all: true, score: 85 }, 80, gradeWarnings({ flags }));

Deno.test('goalFlags: a goal that is not shown is a warning, so no automatic yes; all proven adds nothing', () => {
   const flags = goalFlags({ goals: results({ income: 'missing', spending: 'missing', repay: 'missing' }), problems: [] });
   assertEquals(flags, ['Not shown yet: their income, where the money goes, how they repay. no paper for income']);
   assertEquals([gradeWarnings({ flags }), stops(flags), flags.every(isCheckFlag)], [flags, true, true]);
   for (const g of GOALS) assert(stops(goalFlags({ goals: results({ [g.id]: 'missing' }), problems: [] })), g.id);
   assertEquals([goalFlags({ goals: results(), problems: [] }), stops([])], [[], false]);
});

Deno.test('goalFlags: does not fit and not clear are said once each, and not when a flag already says it', () => {
   const up = ruled([half], [{ id: 'c1', ruling: 'upheld' }]);
   const c = { goals: goalResults(up, results().map((g) => ({ ...g })), []), problems: up };
   assertEquals(goalFlags(c, ['looks tired']), ['Does not fit, their income: “15,000 a month” typed, “net pay: 7500” on the paper']);
   assertEquals(goalFlags(c, checkFlags([], up)), []);
   const open = ruled([half], [{ id: 'c1', ruling: 'cant_tell', ask: 'How often are you paid?' }]);
   const o = { goals: goalResults(open, results(), []), problems: open };
   assertEquals(goalFlags(o), ['Not clear yet, their income: “15,000 a month” typed, “net pay: 7500” on the paper']);
   assertEquals(goalFlags(o, checkFlags([], open)), []);
});

Deno.test('goalFlags: our own misread holds the automatic yes, but what we misread is not in the words', () => {
   const problems = ruled(paperDifferences(paperRead(), paperRead({ monthly_in: 3770 })), []);
   const flags = goalFlags({ goals: goalResults(problems, results(), []), problems });
   assertEquals(flags, ['Not shown yet: their income. We could not read it for sure.']);
});

Deno.test('evidenceFlags: what the usual grader warns about by itself is not lost', () => {
   const about = (read: Partial<IncomeProofRead>, score: number | null = 8, answer = 8) =>
      evidenceFlags({ names: ['Test Person'], questions: [{ id: 'job', text: 'Your work?' }], answers: [{ q: 'job', score: answer, note: 'No detail.' }], income: { score, note: 'Barely any income.', read: paperRead(read) } });
   assertEquals(about({ holder_name: 'Test M. Person' }), []);
   assertEquals(about({ readable: false, problem: 'blurry' }), ['The proof of income could not be read: blurry']);
   assertEquals(about({ holder_name: 'Another Human' }), ['The proof of income is in another name: Another Human']);
   assertEquals(about({ period_end: '2026-11-15' }), ['only part of the month shown (2026-11-01 to 2026-11-15), ask for the whole month']);
   assertEquals(about({ doc_type: 'business_permit', period_end: '2026-11-01' }), []);
   assertEquals(about({ period_start: null, period_end: null, months_covered: 0.5 }), ['only part of the month shown, ask for the whole month']);
   assertEquals(about({ warnings: ['fonts differ'] }), ['Something looks off on the proof of income: fonts differ']);
   assertEquals(about({}, 3, 2), ['The proof of income is weak: Barely any income.', 'Weak answer to “Your work?”: No detail.']);
   assertEquals(evidenceFlags({ names: ['Test Person'], questions: [], answers: [], income: null }), []);
});

Deno.test('agreed: more than half of the judges, else not settled and not proven', () => {
   const r = (ruling: string) => [{ id: 'c1', ruling, why: ruling }];
   assertEquals(agreedRulings([r('upheld'), r('not_upheld'), r('upheld')])[0].ruling, 'upheld');
   assertEquals(agreedRulings([r('upheld'), r('not_upheld'), r('cant_tell')])[0].ruling, 'cant_tell');
   assertEquals(agreedRulings([r('upheld'), r('not_upheld')])[0].ruling, 'cant_tell');
   // One of three saw it, two said nothing about it: not settled.
   assertEquals(agreedRulings([r('upheld'), [], null])[0].ruling, 'cant_tell');
   const g = (result: string, because = result) => [{ goal: 'income', result, because }];
   assertEquals(agreedGoals([g('proven', 'a'), g('not_proven'), g('proven', 'b')]), g('proven', 'a'));
   assertEquals(agreedGoals([g('proven'), g('not_proven', 'only 2 days')]), g('not_proven', 'only 2 days'));
   assertEquals(agreedGoals([undefined, 'x', [null]]), []);
});

Deno.test('bigMoneyFlag: a lot of money through an account is said whatever the AI says; a high salary is not', () => {
   const bank = (over: Partial<IncomeProofRead> = {}) => paperRead({ doc_type: 'bank_statement', monthly_in: 480_300, ...over });
   // Also when only one of our reads saw the whole statement.
   assertStringIncludes(bigMoneyFlag([bank({ monthly_in: 9_000 }), null, bank()]) ?? '', "money doesn't fit them: about ₱480,300 a month");
   for (const fine of [bank({ monthly_in: 99_999 }), bank({ monthly_in: null }), bank({ currency: 'IDR' }), bank({ readable: false }), bank({ doc_type: 'payslip' })]) assertEquals(bigMoneyFlag([fine]), null);
   assert(stops([bigMoneyFlag([bank()])!]));
});

Deno.test('paperAfterLook: a judge that read only one of the files does not replace the whole month', () => {
   const read = (from: string, to: string, over: Partial<IncomeProofRead> = {}) => paperRead({ doc_type: 'bank_statement', period_start: from, period_end: to, ...over });
   const month = read('2026-11-02', '2026-12-01', { monthly_in: 1 });
   const again = read('2026-11-02', '2026-12-01', { monthly_in: 2 });
   const days = read('2026-11-30', '2026-12-02', { monthly_in: 3 });
   assertEquals(paperAfterLook(month, [days, null, null]).monthly_in, 1);
   assertEquals(paperAfterLook(month, [days, again]).monthly_in, 2);
   // Two of them say it is short: then the first read was wrong.
   assertEquals(paperAfterLook(month, [days, null, days]).monthly_in, 3);
   assertEquals(paperAfterLook(paperRead({ readable: false }), [null, days]).monthly_in, 3);
   assertEquals(paperAfterLook(month, []).monthly_in, 1);
});

Deno.test('the judge follows the rules on money that does not fit and gambling whatever it ruled', () => {
   const p = judgePrompt(gradeSystem(false)).split('HOW IT IS DONE THIS TIME')[1];
   for (const x of ['whatever you ruled there', 'money that does not fit them', 'gambling', 'A lot of money passing through is not income']) assertStringIncludes(p, x);
});

// ── the calls ──────────────────────────────────────────────────────────────────────────────────────────────────
type Call = { step: 'clips' | 'papers' | 'second' | 'challenger' | 'judge' | 'usual'; via: 'gemini' | 'deepseek'; system: string; text: string; media: string[]; raw: string; url: string; key: string | null };
type Reply = unknown | ((c: Call) => unknown);
type Replies = Partial<Record<Call['step'], Reply>>;
const seenOk = { person_visible: true, one_person: true, live_person: true, reading: false, language: 'Taglish', light: 'good', place: 'indoors', moving: false, posture: 'sitting', sound: 'clear', serious: true, messy: false, note: 'At home' };
const slip = (over = {}) => ({ readable: true, problem: null, doc_type: 'payslip', holder_name: 'Test Person', currency: 'PHP', transactions: 1, monthly_in: null, net_pay: 7500, employer: 'Test Shop', ai_made: false, warnings: [], ...over });
const usual: Record<Call['step'], Reply> = {
   clips: { clips: [{ q: 'job', transcript: 'I am a cook sa canteen', seen: seenOk }, { q: 'intro', transcript: 'Hello po', seen: seenOk }] },
   papers: { read: slip(), lines: ['Net pay 7,500.00'], photos: [{ q: 'work_photo', shows: 'a kitchen', ai_made: false }] },
   second: { readable: true, unreadable_reason: null, doc_type: 'payslip', holder_name: 'Test Person', institution: null, currency: 'PHP', period_start: null, period_end: null, opening_balance: null, closing_balance: null, payslip: { employer: 'Test Shop', gross_pay: null, total_deductions: null, net_pay: 7500 }, fields: [], transactions: [], visual_anomalies: [] },
   challenger: { problems: [], missing: [], medical: { has_problem: false, severity: 'none', consistent: true } },
   judge: {
      answers: [{ q: 'intro', score: 8, note: 'clear' }, { q: 'job', score: 7, note: 'ok' }, { q: 'pay', score: 7, note: 'ok' }, { q: 'work_photo', score: 8, note: 'fits', seen: { fits_ask: true, live_scene: true, screen_or_print: false, ai_made: false, note: 'kitchen' } }],
      income: { score: 6, note: 'Half a month shown.', read: null },
      medical: { has_problem: false, severity: 'none', consistent: true },
      flags: [],
      summary: 'Cooks at a canteen.',
      repay_chance: 70,
      reasons: ['steady work'],
      rulings: [],
      goals: GOALS.map((g) => ({ goal: g.id, result: 'proven', because: 'the payslip' }))
   },
   usual: {
      answers: [{ q: 'intro', transcript: 'usual way', seen: seenOk, score: 5, note: '' }, { q: 'job', transcript: 'usual way', seen: seenOk, score: 5, note: '' }, { q: 'pay', score: 5, note: '' }],
      income: { score: 5, note: 'x', read: slip() },
      medical: { has_problem: false, severity: 'none', consistent: true },
      flags: [],
      summary: 'Usual.',
      repay_chance: 50,
      reasons: []
   }
};
const FAIL = (status: number) => () => ({ __status: status });
const world = async <T>(run: () => Promise<T>, replies: Replies = {}): Promise<{ out: T; calls: Call[]; elsewhere: string[]; of: (s: Call['step']) => Call[] }> => {
   const real = globalThis.fetch;
   const calls: Call[] = [];
   const elsewhere: string[] = [];
   globalThis.fetch = (async (url: unknown, init: RequestInit) => {
      const u = String(url);
      const via = u.includes('generativelanguage') || u.includes('aiplatform.googleapis.com') ? 'gemini' : u.includes('api.deepseek.com') ? 'deepseek' : null;
      if (!via) {
         elsewhere.push(u);
         return new Response('{}');
      }
      const raw = String(init.body);
      const body = JSON.parse(raw);
      const system: string = via === 'gemini' ? (body.systemInstruction?.parts[0].text ?? '') : body.messages[0].content;
      const parts: Array<{ text?: string; inlineData?: { data: string } }> = via === 'gemini' ? body.contents[0].parts : [{ text: body.messages[1].content }];
      const step = system.includes('witness in a check') && system.includes('each recorded clip') ? 'clips'
         : system.includes('witness in a check') ? 'papers'
         : system.includes('challenger in a check') ? 'challenger'
         : system.includes('HOW IT IS DONE THIS TIME') ? 'judge'
         : system.includes('Score each answer 0-10') ? 'usual'
         : system.includes('You read proof-of-income documents') || (via === 'deepseek' && parts.length === 1 && !system.includes('Score')) ? 'second' : null;
      if (!step) return new Response('{}', { status: 500 });
      const call: Call = { step, via, system, text: parts.map((p) => p.text ?? '').join('\n'), media: parts.flatMap((p) => (p.inlineData ? [atob(p.inlineData.data)] : [])), raw, url: u, key: new Headers(init.headers).get('x-goog-api-key') };
      calls.push(call);
      const r = replies[step] ?? usual[step];
      const v = (typeof r === 'function' ? await r(call) : r) as { __status?: number; __text?: string };
      if (v?.__status) return new Response('{"error":"no"}', { status: v.__status });
      const text = v?.__text ?? JSON.stringify(v);
      return new Response(JSON.stringify(via === 'gemini' ? { candidates: [{ content: { parts: [{ text }] } }] } : { choices: [{ message: { content: text } }] }));
   }) as typeof fetch;
   try {
      return { out: await run(), calls, elsewhere, of: (s) => calls.filter((c) => c.step === s) };
   } finally {
      globalThis.fetch = real;
   }
};
const bytes = (s: string) => new TextEncoder().encode(s);
const input = (over: Record<string, unknown> = {}) =>
   ({
      name: 'Secretname Person',
      otherNames: ['Nickname Person'],
      aboutYou: { job: 'secretabout' },
      questions: [
         { id: 'intro', text: 'Who are you?', kind: 'video', good: 'secretgood' },
         { id: 'job', text: 'What is your work?', kind: 'video', good: 'secretgood' },
         { id: 'pay', text: 'What do you earn?', kind: 'text', good: 'secretgood' },
         { id: 'work_photo', text: 'Your workplace', kind: 'photo', good: 'secretgood' },
         { id: 'health', text: 'Anyone sick?', kind: 'medical', good: '' }
      ],
      answers: [
         { q: 'intro', video: { mime: 'video/mp4', bytes: bytes('CLIP-INTRO') } },
         { q: 'job', video: { mime: 'video/mp4', bytes: bytes('CLIP-JOB') } },
         { q: 'pay', text: 'I earn 15,000 a month' },
         { q: 'work_photo', photo: { mime: 'image/jpeg', bytes: bytes('PHOTO') } },
         { q: 'health', text: 'none', extra: { choice: 'none' } }
      ],
      incomeFiles: [{ name: 'secretfile.jpg', mime: 'image/jpeg', bytes: bytes('PAPER') }],
      examples: ['secretexample'],
      paperAnswers: ['secretpaperanswer'],
      chatKey: 'd',
      ...over
   }) as unknown as Parameters<typeof gradeByGoals>[1];
const challenge = claim('income', ['typed:pay', '15,000 a month'], ['paper', 'net pay: 7500']);
const heard = claim('work', ['video:job', 'I am a cook'], ['paper', 'employer: Test Shop']);

Deno.test('evidence: the witnesses are blind to who it is and what they typed; the challenger is another AI and sees no media', async () => {
   const { out, calls, of } = await world(() => gradeByGoals('g', input()));
   assertEquals(calls.map((c) => c.step).sort(), ['challenger', 'clips', 'judge', 'judge', 'judge', 'papers']);
   for (const w of [of('clips')[0], of('papers')[0]])
      for (const secret of ['Secretname', 'Nickname', 'secretabout', 'secretgood', 'secretexample', 'secretpaperanswer', 'secretfile', '15,000', 'choice']) assert(!w.raw.includes(secret), `${w.step}: ${secret}`);
   assertEquals(of('clips')[0].media, ['CLIP-INTRO', 'CLIP-JOB']);
   assertEquals(of('papers')[0].media, ['PAPER', 'PHOTO']);
   assertEquals([of('challenger')[0].via, of('challenger')[0].media], ['deepseek', []]);
   // Nothing in doubt: the judge gets words, and only the photo to look at.
   assertEquals(of('judge')[0].media, ['PHOTO']);
   assertEquals([out.reads.length, out.check.judges, out.papersRead, out.check.looked_again, out.check.problems], [3, 3, 1, [], []]);
   assertEquals(out.transcripts, { intro: 'Hello po', job: 'I am a cook sa canteen', pay: 'I earn 15,000 a month', work_photo: null, health: 'none' });
   assertEquals([out.income?.net_pay, out.seen.job?.note, out.photoSeen.work_photo?.fits_ask, out.medical?.severity], [7500, 'At home', true, 'none']);
});

Deno.test('answer: only what is in doubt is opened again, and the judge is not told which AI said it', async () => {
   const judge = { ...(usual.judge as object), rulings: [{ id: 'c1', ruling: 'not_upheld', why: 'Paid twice a month.' }], income: { score: 9, note: 'ok', read: slip({ net_pay: 7600 }) } };
   const { out, of } = await world(() => gradeByGoals('g', input()), { challenger: { problems: [challenge, claim('work', ['video:job', 'I am a driver'], ['paper', 'Test Shop'])], missing: [] }, judge });
   const j = of('judge')[0];
   assertEquals(j.media, ['PHOTO', 'PAPER']);
   assertStringIncludes(j.text, HALF_MONTH);
   for (const no of ['deepseek', 'DeepSeek', 'Gemini', 'I am a driver']) assert(!j.text.includes(no), no);
   assertEquals(out.check.problems.map((p) => [p.id, p.ruling, p.why]), [['c1', 'not_upheld', 'Paid twice a month.']]);
   assertEquals([out.check.dropped.length, out.check.looked_again, out.income?.net_pay], [1, ['paper'], 7600]);
   assertEquals(out.reads[0].flags, []);
});

Deno.test('three judges: the score is their average, one that is far off does not decide, and one alone is not enough', async () => {
   const scored = (n: number, over = {}) => ({ ...(usual.judge as object), answers: ['intro', 'job', 'pay', 'work_photo'].map((q) => ({ q, score: n, note: '' })), ...over });
   const inTurn = (...r: unknown[]) => ((i) => () => r[i++ % r.length])(0);
   const a = await world(() => gradeByGoals('g', input()), { judge: inTurn(scored(10), scored(7), scored(7)) });
   assertEquals(a.out.reads.map((r) => (r.answers as Array<{ score: number }>)[0].score), [10, 7, 7]);
   const b = await world(() => gradeByGoals('g', input()), { judge: inTurn(scored(7), { __status: 503 }, scored(8)) });
   assertEquals([b.out.reads.length, b.out.check.judges], [2, 2]);
   await assertRejects(() => world(() => gradeByGoals('g', input()), { judge: inTurn(scored(7), { __status: 503 }, { __status: 503 }) }), Error, '503');
   // "Made by AI" can turn someone down: every judge must say it.
   const photo = (ai_made: boolean) => scored(7, { answers: [{ q: 'work_photo', score: 7, note: '', seen: { fits_ask: true, live_scene: true, screen_or_print: false, ai_made, note: '' } }] });
   const papers = { ...(usual.papers as object), photos: [{ q: 'work_photo', shows: 'a kitchen', ai_made: true }] };
   const c = await world(() => gradeByGoals('g', input()), { papers, judge: inTurn(photo(true), photo(false), photo(true)) });
   assertEquals(c.out.photoSeen.work_photo?.ai_made, false);
});

Deno.test('a clip in doubt is heard again: the second words are kept, and the first are not lost', async () => {
   const judge = structuredClone(usual.judge) as { answers: Array<Record<string, unknown>>; rulings: unknown[] };
   judge.answers[1].transcript = 'I am a look out';
   judge.answers[0].transcript = 'not asked again, must not count';
   const { out, of } = await world(() => gradeByGoals('g', input()), { challenger: { problems: [heard], missing: [] }, judge });
   assertEquals(of('judge')[0].media, ['CLIP-JOB', 'PHOTO', 'PAPER']);
   assertEquals([out.transcripts.job, out.transcripts.intro, out.check.heard_first], ['I am a look out', 'Hello po', { job: 'I am a cook sa canteen' }]);
});

Deno.test('the second read of the papers: a different total is looked at again, one that failed is left out', async () => {
   const other = paperRead({ doc_type: 'payslip', net_pay: 750, monthly_in: null });
   const a = await world(() => gradeByGoals('g', input({ secondPaperRead: Promise.resolve(other) })));
   assertEquals(a.out.check.problems.map((p) => [p.id, p.one.says, p.other.says, p.ruling]), [['p1', 'take-home pay 7,500', 'take-home pay 750', 'cant_tell']]);
   assertEquals(a.of('judge')[0].media, ['PHOTO', 'PAPER']);
   assertEquals([a.out.check.papers_read_twice, a.out.reads[0].flags], [true, []]);
   const b = await world(() => gradeByGoals('g', input({ secondPaperRead: Promise.reject(new Error('402')) })));
   assertEquals([b.out.check.problems, b.out.check.papers_read_twice], [[], false]);
});

Deno.test('"made by AI" needs both looks; the health answer is the worse of the two', async () => {
   const fake = (paper: boolean, judge: boolean) => ({
      papers: { read: slip({ ai_made: paper }), lines: [], photos: [{ q: 'work_photo', shows: 'x', ai_made: paper }] },
      judge: { ...(usual.judge as object), answers: [{ q: 'work_photo', score: 1, note: '', seen: { ai_made: judge } }], income: { score: 1, note: '', read: slip({ ai_made: judge }) } }
   });
   for (const [w, j, want] of [[true, true, true], [true, false, false], [false, true, false]] as const) {
      const { out } = await world(() => gradeByGoals('g', input()), fake(w, j));
      assertEquals([out.income?.ai_made, out.photoSeen.work_photo?.ai_made], [want, want], `${w} ${j}`);
   }
   const sick = await world(() => gradeByGoals('g', input()), { challenger: { problems: [], missing: [], medical: { has_problem: true, severity: 'medium', consistent: true } } });
   assertEquals(sick.out.medical?.severity, 'medium');
});

Deno.test('DeepSeek is the main AI and is down, refuses or talks nonsense: Gemini looks instead, and the grade says who it was', async () => {
   const viaGemini = (r: unknown) => (c: Call) => (c.via === 'deepseek' ? r : usual.challenger);
   for (const r of [{ __status: 402 }, { __text: 'sorry' }, { __text: '{}' }]) {
      const { out, of } = await world(() => gradeByGoals('g', input()), { challenger: viaGemini(r) });
      assertEquals([out.check.challenger, of('challenger').map((c) => c.via)], ['gemini', ['deepseek', 'gemini']]);
   }
   const { out } = await world(() => gradeByGoals('g', input({ chatKey: undefined })), { challenger: viaGemini({ __status: 401 }) });
   assertEquals(out.check.challenger, 'gemini');
});

const withGemini = async <T>(run: () => Promise<T>): Promise<T> => {
   setMainAi({ gemini: true, key: 'vertex vk sk' });
   try {
      return await run();
   } finally {
      setMainAi(null);
   }
};

Deno.test('Gemini is the main AI: every step goes to Vertex with its own key, DeepSeek is never asked, and the grade says so', () =>
   withGemini(async () => {
      const { out, calls, of } = await world(() => gradeByGoals('vertex vk sk', input()));
      assertEquals(calls.map((c) => c.step).sort(), ['challenger', 'clips', 'judge', 'judge', 'judge', 'papers']);
      for (const c of calls) {
         assert(c.url.startsWith('https://aiplatform.googleapis.com/'), c.url);
         assertEquals([c.key, JSON.parse(c.raw).generationConfig.thinkingConfig.thinkingLevel], ['vk', 'low']);
      }
      assertEquals([of('challenger')[0].media, out.check.challenger], [[], 'gemini']);
      // An invented quote is thrown out whoever says it.
      const lie = await world(() => gradeByGoals('vertex vk sk', input()), { challenger: { problems: [claim('work', ['video:job', 'I am a driver'], ['paper', 'Test Shop'])], missing: [] } });
      assertEquals([lie.out.check.problems.length, lie.out.check.dropped.length], [0, 1]);
   }));

Deno.test('Gemini is the main AI and gives no answer: asked once more at most, never after a refusal, never DeepSeek', () =>
   withGemini(async () => {
      const steps: Call[] = [];
      const say = (...replies: unknown[]) => (c: Call) => (steps.push(c), replies[Math.min(steps.length, replies.length) - 1]);
      const { out } = await world(() => gradeByGoals('vertex vk sk', input()), { challenger: say({ __status: 503 }, usual.challenger) });
      assertEquals([steps.length, out.check.challenger], [2, 'gemini']);
      for (const bad of [{ __status: 503 }, { __text: 'sorry' }, { __text: '{}' }]) {
         steps.length = 0;
         await assertRejects(() => world(() => gradeByGoals('vertex vk sk', input()), { challenger: say(bad) }), Error);
         assertEquals([steps.length, steps.every((c) => c.via === 'gemini')], [2, true]);
      }
      steps.length = 0;
      await assertRejects(() => world(() => gradeByGoals('vertex vk sk', input()), { challenger: say({ __status: 400 }) }), Error, '400');
      assertEquals(steps.length, 1);
   }));

Deno.test('any step that fails stops the check: never a grade from half the evidence', async () => {
   const empty = { __text: '{}' };
   for (const replies of [{ clips: FAIL(503) }, { papers: FAIL(503) }, { challenger: FAIL(402) }, { judge: FAIL(503) }, { judge: { answers: [] } }, { clips: { clips: [] } }, { papers: { read: null } }, { challenger: empty }] as Replies[])
      await assertRejects(() => world(() => gradeByGoals('g', input()), replies), Error);
   // One answer that is not JSON is asked for once more.
   let n = 0;
   const { out } = await world(() => gradeByGoals('g', input()), { judge: () => (n++ ? usual.judge : { __text: 'oops' }) });
   assertEquals([n, out.reads.length], [4, 3]);
});

// ── the whole grade ────────────────────────────────────────────────────────────────────────────────────────────
const ID = '00000000-0000-4000-8000-000000000001';
const person = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
   id: ID, token: 'tok', name: 'Test Person', user_id: null, status: 'sent', created_at: '2026-12-01T00:00:00Z', sent_at: '2026-12-01T00:10:00Z', graded_at: null, grade: null, score: null,
   questions: [{ id: 'intro', text: 'Who are you?', kind: 'video', good: '' }, { id: 'job', text: 'Your work?', kind: 'video', good: '' }, { id: 'pay', text: 'What do you earn?', kind: 'text', good: '' }],
   answers: [{ q: 'intro', video: 'tok/intro.mp4' }, { q: 'job', video: 'tok/job.mp4' }, { q: 'pay', text: 'I earn 15,000 a month' }],
   team_decision: null, intake_flow: false, intake_reads: null, income_files: [{ path: 'tok/slip.jpg', name: 'slip.jpg', mime: 'image/jpeg' }], ...over
});
const dbWith = (row: Record<string, unknown>, goalCheck: string | null, scans = false) => {
   const writes: Array<{ table: string; values: Record<string, unknown> }> = [];
   const from = (table: string) => {
      let values: Record<string, unknown> | null = null;
      let key: unknown = null;
      const rows = () => {
         if (values) {
            writes.push({ table, values });
            if (table === 'pre_screenings') Object.assign(row, structuredClone(values));
         }
         if (table === 'telegram_bot_settings') return key === 'goal_check' ? (goalCheck ? [{ key, value: goalCheck }] : []) : scans ? [{ key: 'document_scans', value: 'on' }] : [];
         return table === 'pre_screenings' ? [structuredClone(row)] : [];
      };
      const q: Record<string, unknown> = {};
      for (const f of ['select', 'neq', 'is', 'not', 'in', 'gte', 'lt', 'order', 'limit']) q[f] = () => q;
      q.eq = (c: string, v: unknown) => (c === 'key' && (key = v), q);
      for (const f of ['update', 'insert', 'upsert']) q[f] = (v: Record<string, unknown>) => ((values = v), q);
      q.maybeSingle = () => Promise.resolve({ data: rows()[0] ?? null, error: null });
      q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok, no);
      return q;
   };
   const svc = {
      from,
      rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'key' : null, error: null }),
      storage: { from: () => ({ list: () => Promise.resolve({ data: [], error: null }), remove: () => Promise.resolve({ error: null }), download: (p: string) => Promise.resolve({ data: new Blob([p], { type: p.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' }), error: null }) }) }
   } as unknown as SupabaseClient;
   return { svc, writes, row };
};
const gradeOf = (row: Record<string, unknown>) => row.grade as PreScreenGrade;
const ours = (w: Array<{ table: string }>) => w.filter((x) => x.table !== 'ai_usage');

Deno.test('switch off (or anything but "on"): the usual three reads, the same request, nothing new saved', async () => {
   const bodies: string[] = [];
   for (const value of [null, 'off', 'ON']) {
      const db = dbWith(person(), value);
      const { of, calls } = await world(() => gradePreScreening(db.svc, ID, undefined, { quiet: true }));
      assertEquals([calls.length, of('usual').length], [3, 3]);
      assertEquals([gradeOf(db.row).summary, 'goal_check' in gradeOf(db.row)], ['Usual.', false]);
      bodies.push(...calls.map((c) => c.raw));
   }
   assertEquals(new Set(bodies).size, 1);
});

Deno.test('lying down in the video: the same score as sitting, and one line for the team', async () => {
   const grade = async (posture: string) => {
      const db = dbWith(person(), 'off');
      const answers = (usual.usual as { answers: Array<Record<string, unknown>> }).answers.map((a) => ({ ...a, score: 9, ...(a.seen ? { seen: { ...seenOk, posture } } : {}) }));
      await world(() => gradePreScreening(db.svc, ID, undefined, { quiet: true }), { usual: { ...(usual.usual as object), answers, income: { score: 9, note: 'x', read: slip() } } });
      return gradeOf(db.row);
   };
   const [sitting, lying] = [await grade('sitting'), await grade('lying')];
   assert(sitting.overall != null && sitting.overall > 49, `${sitting.overall}`);
   assertEquals([lying.overall, lying.verdict, lying.lying_down], [sitting.overall, sitting.verdict, true]);
   assertEquals(lying.flags.filter((f) => !sitting.flags.includes(f)), ['🛌 Lying down in the video: can be a sign of how serious they are. Only a note, no points off']);
});

Deno.test('switch on: graded by goals, saved with what it found, and said on the team card', async () => {
   const db = dbWith(person(), 'on');
   const { of } = await world(() => gradePreScreening(db.svc, ID, 'd', { quiet: true }), {
      challenger: { problems: [challenge], missing: [] },
      judge: { ...(usual.judge as object), rulings: [{ id: 'c1', ruling: 'cant_tell', why: 'No date.', ask: 'How often are you paid?' }] }
   });
   const g = gradeOf(db.row);
   const check = g.goal_check as GoalCheck;
   assertEquals([of('usual').length, db.row.status, g.summary, g.income?.read?.net_pay], [0, 'graded', 'Cooks at a canteen.', 7500]);
   assertEquals(check.goals.find((x) => x.goal === 'income')?.result, 'unclear');
   assert((g.flags ?? []).includes('not clear yet, ask: How often are you paid?'));
   assert(!(g.flags ?? []).some((f) => f.includes('disagreed')));
   const card = preScreenCard({ row: { name: 'Test Person', grade: g }, url: 'https://x.test', account: null } as unknown as Parameters<typeof preScreenCard>[0]);
   assert(card.checks.includes('Not clear: “15,000 a month” typed, “net pay: 7500” on the paper'));
   assertEquals(card.facts.find((f) => f.label === 'Goals')?.value, 'Proven: who they are, their work, where the money goes, how they repay');
   assert(!(card.aiNotes ?? []).some((n) => n.includes('ask:')));
});

Deno.test('switch on, a high score but the income is not shown: the grade carries the warning, the card says it once', async () => {
   const db = dbWith(person(), 'on');
   const goals = GOALS.map((g) => (g.id === 'income' ? { goal: g.id, result: 'not_proven', because: 'The payslip is locked.' } : { goal: g.id, result: 'proven', because: 'the video' }));
   await world(() => gradePreScreening(db.svc, ID, 'd', { quiet: true }), { judge: { ...(usual.judge as object), goals } });
   const g = gradeOf(db.row);
   const line = 'Not shown yet: their income. The payslip is locked.';
   // The gambling check has no answer in this test world and says so: not what is tested here.
   const without = (x: PreScreenGrade) => (x.flags ?? []).filter((f) => !f.startsWith('🎰'));
   assertEquals([without(g), stops(without(g))], [[line], true]);
   const card = JSON.stringify(preScreenCard({ row: { name: 'Test Person', grade: g }, url: 'https://x.test', account: null } as unknown as Parameters<typeof preScreenCard>[0]));
   assertEquals(card.split('Not shown yet').length, 2);
   // Everything shown: nothing is added.
   const fine = dbWith(person(), 'on');
   await world(() => gradePreScreening(fine.svc, ID, 'd', { quiet: true }));
   assertEquals(without(gradeOf(fine.row)), []);
});

Deno.test('switch on: ₱490,000 a month for a small job is a warning even when the judges call everything proven', async () => {
   const papers = { ...(usual.papers as object), read: slip({ doc_type: 'bank_statement', net_pay: null, employer: null, monthly_in: 480_300, period_start: '2026-11-02', period_end: '2026-12-01', transactions: 109 }) };
   const db = dbWith(person(), 'on');
   await world(() => gradePreScreening(db.svc, ID, 'd', { quiet: true }), { papers });
   const flags = gradeOf(db.row).flags ?? [];
   assertEquals(flags.filter((f) => f.includes('fit them')).length, 1);
   assert(stops(flags.filter((f) => f.includes('fit them'))));
   // Money passing through is no proof of their pay or of repaying, also when all the judges say it is.
   // (Income is unclear here for another reason: the second read of the paper saw another amount.)
   const goals = (row: Record<string, unknown>) => Object.fromEntries((gradeOf(row).goal_check as GoalCheck).goals.map((g) => [g.goal, g.result]));
   assertEquals(goals(db.row), { who: 'proven', work: 'proven', income: 'unclear', spending: 'proven', repay: 'missing' });
   // A judge that says it in its own words: not said twice.
   const own = dbWith(person(), 'on');
   await world(() => gradePreScreening(own.svc, ID, 'd', { quiet: true }), { papers, judge: { ...(usual.judge as object), flags: ["money doesn't fit them: ₱490k for a bookkeeper"] } });
   assertEquals((gradeOf(own.row).flags ?? []).filter((f) => f.includes('fit them')), ["money doesn't fit them: ₱490k for a bookkeeper"]);
});

Deno.test('a PDF opened with their password counts as money passing through; a payslip next to it still shows their pay', async () => {
   const lockedPdfRead = { doc_type: 'bank_statement', currency: 'PHP', monthly_in: 480_300 };
   const about = async (over: object) => {
      const { out } = await world(() => gradeByGoals('g', input({ lockedPdfRead, ...over })));
      return [out.reads[0].flags as string[], out.check.goals.filter((g) => g.result === 'missing').map((g) => g.goal)];
   };
   const flag = bigMoneyFlag([lockedPdfRead as never])!;
   assertEquals(await about({ incomeFiles: [] }), [[flag], ['income', 'repay']]);
   assertEquals(await about({}), [[flag], []]);
});

Deno.test('odd money: the best guess is on the card, its question is asked once, and a small shop is not held for it', async () => {
   const money = { kind: 'load', why: ['bought load 25 times for 19 different numbers'], ask: 'Do you sell load?', or: null };
   const check = async (monthly_in: number) => (await world(() => gradeByGoals('g', input({ incomeFiles: [], lockedPdfRead: { doc_type: 'bank_statement', currency: 'PHP', monthly_in, money } })))).out;
   const big = await check(480_300);
   assertEquals([(big.reads[0].flags as string[])[1], (big.reads[1].flags as string[]).length], ['not clear yet, ask: Do you sell load?', 0]);
   assertEquals(goalCardLines(big.check).checks[0], 'Most likely selling load: bought load 25 times for 19 different numbers.');
   const small = await check(40_000);
   assertEquals([small.reads[0].flags, small.check.money?.kind], [[], 'load']);
});

Deno.test('₱1,000 or more of betting on our list keeps the score under 50 with the goal check on; less, a name not on the list, or the switch off, does not', async () => {
   const bets = (name: string, php = 4000) => ({ bet: { php, open: 0 }, count: 6, names: [{ name, count: 6 }], lines: [], checked: { pdfs: 1, images: 0, skipped: 0, unread_scans: 0 }, error: null });
   const judge = { ...(usual.judge as object), answers: ['intro', 'job', 'pay'].map((q) => ({ q, score: 9, note: '' })), income: { score: 9, note: '', read: null } };
   const past = (name: string, php?: number) => person({ status: 'graded', grade: { overall: 79, flags: [], answers: [], summary: 'Before.', gambling: bets(name, php) } });
   const score = async (name: string, php?: number) => ((await world(() => gradePreScreening(dbWith(past(name, php), 'on').svc, ID, 'd', { tryGoals: true }), { judge })).out as unknown as { by_goals: { score: number } }).by_goals.score;
   assertEquals([await score('BingoPlus'), await score('LuckyDuck88'), await score('BingoPlus', 999)], [49, 90, 90]);
   const repay = async (name: string) => {
      const { out } = await world(() => gradePreScreening(dbWith(past(name), 'on').svc, ID, 'd', { tryGoals: true }), { judge });
      return (out as unknown as { check: GoalCheck }).check.goals.find((g) => g.goal === 'repay')?.result;
   };
   assertEquals([await repay('BingoPlus'), await repay('LuckyDuck88')], ['missing', 'proven']);
   const off = dbWith(past('BingoPlus'), null);
   await world(() => gradePreScreening(off.svc, ID, 'd', { quiet: true }));
   assertEquals(gradeOf(off.row).overall, 50);
});

Deno.test('switch on, a step fails: graded the usual way, and the grade and the card say so', async () => {
   const db = dbWith(person(), 'on');
   const { of } = await world(() => gradePreScreening(db.svc, ID, 'd', { quiet: true }), { judge: FAIL(503) });
   const g = gradeOf(db.row);
   assertEquals([of('usual').length, g.summary, g.graded_by?.startsWith('gemini')], [3, 'Usual.', true]);
   assertStringIncludes((g.goal_check as { failed: string }).failed, '503');
   assertStringIncludes(goalCardLines(g.goal_check).footer ?? '', 'graded the usual way');
});

Deno.test('switch on with the usual copy: that same read is the second look at the papers, made once', async () => {
   const second = { ...(usual.second as object), payslip: { employer: 'Test Shop', gross_pay: null, total_deductions: null, net_pay: 750 } };
   const db = dbWith(person(), 'on', true);
   const { of } = await world(() => gradePreScreening(db.svc, ID, 'd', { quiet: true }), { second });
   const check = gradeOf(db.row).goal_check as GoalCheck;
   assertEquals([of('second').length, check.papers_read_twice, check.problems.map((p) => p.id)], [1, true, ['p1']]);
   // The reader is down: nobody waits for it, and the grade says the papers were read once.
   const down = dbWith(person(), 'on', true);
   const t = Date.now();
   await world(() => gradePreScreening(down.svc, ID, 'd', { quiet: true }), { second: FAIL(402) });
   assertEquals((gradeOf(down.row).goal_check as GoalCheck).papers_read_twice, false);
   assert(Date.now() - t < 4_000);
});

Deno.test('switch on, Gemini is the main AI: the papers still get two reads of their own, and a gap between them is seen', () =>
   withGemini(async () => {
      const second = { ...(usual.second as object), payslip: { employer: 'Test Shop', gross_pay: null, total_deductions: null, net_pay: 750 } };
      for (const scans of [true, false]) {
         const db = dbWith(person(), 'on', scans);
         const { of, calls } = await world(() => gradePreScreening(db.svc, ID, 'd', { quiet: true }), { second });
         const check = gradeOf(db.row).goal_check as GoalCheck;
         assertEquals([of('second').length, of('papers').length, check.papers_read_twice, check.problems.map((p) => p.id)], [1, 1, true, ['p1']], String(scans));
         // Two different questions about the same paper, both to Gemini.
         assert(of('second')[0].system !== of('papers')[0].system);
         assertEquals([of('second')[0].media, of('papers')[0].media[0]], [['tok/slip.jpg'], 'tok/slip.jpg']);
         assert(calls.every((c) => c.via === 'gemini'));
      }
      // The second read fails: nobody says the papers were read twice.
      const down = dbWith(person(), 'on', true);
      await world(() => gradePreScreening(down.svc, ID, 'd', { quiet: true }), { second: FAIL(503) });
      assertEquals([(gradeOf(down.row).goal_check as GoalCheck).papers_read_twice, (gradeOf(down.row).goal_check as GoalCheck).problems], [false, []]);
   }));

Deno.test('trying it on someone with an account and money questions: nothing written, nobody told, papers read twice', async () => {
   const db = dbWith(person({ status: 'graded', user_id: '00000000-0000-4000-8000-000000000002', intake_flow: true, intake: { band: 'b1' }, team_card: { chat: 1, msg: 2 }, grade: { overall: 61, flags: [], answers: [], summary: 'Before.' } }), 'on', true);
   const before = structuredClone(db.row);
   const { out, elsewhere, of } = await world(() => gradePreScreening(db.svc, ID, 'd', { tryGoals: true }));
   await new Promise((r) => setTimeout(r, 50));
   assertEquals([ours(db.writes), db.row, elsewhere, of('second').length], [[], before, [], 1]);
   assertEquals((out as unknown as { check: GoalCheck }).check.papers_read_twice, true);
});

Deno.test('trying it on a past person: both grades side by side, nothing written, switch not needed', async () => {
   const db = dbWith(person({ status: 'graded', team_decision: 'good', grade: { overall: 61, flags: ['x'], answers: [], summary: 'Before.', repay_chance: 55 } }), null);
   const before = structuredClone(db.row);
   const { out, of } = await world(() => gradePreScreening(db.svc, ID, 'd', { tryGoals: true }));
   const o = out as unknown as { dry: boolean; team_decision: string; now: { score: number }; by_goals: { score: number }; check: GoalCheck };
   assertEquals([o.dry, o.team_decision, o.now.score, o.by_goals.score > 0, o.check.goals.length], [true, 'good', 61, true, 5]);
   assertEquals([ours(db.writes), db.row, of('usual').length], [[], before, 0]);
   const failed = await world(() => gradePreScreening(db.svc, ID, 'd', { tryGoals: true }), { judge: FAIL(503) });
   assertEquals([(failed.out as { ok: boolean }).ok, ours(db.writes), failed.of('usual').length], [false, [], 0]);
});

Deno.test('papers sent later: the usual read, and what the goal check found before stays', async () => {
   const goal_check = { goals: [], problems: [], dropped: [], challenger: 'deepseek', looked_again: [], ms: 1 };
   const db = dbWith(person({ status: 'graded', graded_at: '2026-12-01T01:00:00Z', grade: { overall: 61, flags: [], answers: [], summary: 'Before.', goal_check } }), 'on');
   const { of, calls } = await world(() => gradePreScreening(db.svc, ID, 'd', { late: { marks: [] } }));
   assertEquals([of('usual').length, calls.length], [3, 3]);
   assertEquals(gradeOf(db.row).goal_check as unknown, goal_check);
});

// George 2026-12-22: "i am worried about this, check instructions and see if it clashes". One rule lost, or two that say the
// opposite, and the three judges score the same person differently.
Deno.test('no rule the judge is pointed to is missing, and no two rules fight', async () => {
   const { backupGradeSystem } = await import('./preScreening.ts');
   for (const definitions of [false, true]) {
      const usual = gradeSystem(definitions);
      const judge = judgePrompt(usual);
      const backup = backupGradeSystem(definitions);
      // The rules the judge's own part names are really there, and every grader has the same ones.
      for (const rule of [
         'self-issued payslip from their own business, not proof',
         "doesn't need a small loan",
         'money is only allowance / family support',
         'pays other lending apps now',
         'borrowing to repay another loan',
         "money doesn't fit them",
         'only part of the month shown — ask for the whole month',
         'different names:',
         'still wins over it'
      ])
         for (const [who, p] of [['usual', usual], ['judge', judge], ['backup', backup]] as const) assert(p.includes(rule), `${who}: ${rule}`);
      for (const p of [usual, judge, backup]) {
         // One wording for each flag: a card said the same thing twice.
         for (const old of ['only half-month pay shown', 'document shows about', 'covers only a few days', 'lean higher', 'from income_proof (']) assert(!p.includes(old), old);
         assert(p.includes('A shorter one is never a contradiction'));
         assert(p.includes('take the FIRST one that fits'));
         assert(p.includes('close to either one'));
      }
      assert(!usual.includes('blurry, cut off or not a document'));
      // The same line, ₱1,000 in all, in both places (George 2026-12-22): less is a warning.
      assert(judge.includes('₱1,000 or more put into gambling in all') && judge.includes('₱1,000 or more went into gambling in all') && !judge.includes('any gambling in their history') && !judge.includes('much of their money goes to gambling'));
   }
});

// George 2026-12-28: proven pay, but a much smaller last payday, a loan they had not named and unseen spending were never said.
Deno.test('the whole situation: every grader says it in the summary once, and it moves no score or flag', async () => {
   const { backupGradeSystem } = await import('./preScreening.ts');
   const { SITUATION_PROMPT } = await import('./prescreenV2.ts');
   for (const p of [gradeSystem(false), judgePrompt(gradeSystem(true)), backupGradeSystem(false)]) assert(p.split(SITUATION_PROMPT).length === 2);
   assert(SITUATION_PROMPT.includes('adds no flag and changes no score and no "repay_chance"'));
   // A payslip alone was called a gap in one of two runs, and a gap stops the automatic yes: here it is only said.
   assert(SITUATION_PROMPT.includes('deductions on a payslip still count as proof for the goal "spending"'));
   // Three sentences left no room for these points.
   for (const p of [gradeSystem(false), judgePrompt(gradeSystem(true)), backupGradeSystem(false)]) assert(p.includes('two to five short plain-English sentences'));
   // The witnesses only write down what they see.
   for (const w of [clipWitnessPrompt(gradeSystem(false)), paperWitnessPrompt(gradeSystem(false))]) assert(!w.includes(SITUATION_PROMPT));
});

Deno.test('a slow answer is asked for once more, a quick one or a refusal is not', async () => {
   const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
   let calls = 0;
   let stopped = 0;
   const run = (first: number, rest: number, fails = false) => async (stop: AbortSignal) => {
      const n = ++calls;
      stop.addEventListener('abort', () => (stopped += 1));
      await wait(n === 1 ? first : rest);
      if (fails) throw new Error(`no ${n}`);
      return n;
   };
   assertEquals([await askTwiceIfSlow(run(1, 1), 30), calls], [1, 1]);
   calls = stopped = 0;
   assertEquals([await askTwiceIfSlow(run(120, 5), 20), calls, stopped], [2, 2, 2]);
   await wait(130);
   calls = 0;
   await assertRejects(() => askTwiceIfSlow(run(1, 1, true), 30), Error, 'no 1');
   assertEquals(calls, 1);
   // The first gives up while the second still runs: the second one counts.
   calls = 0;
   assertEquals(await askTwiceIfSlow(async (_stop) => {
      const n = ++calls;
      await wait(n === 1 ? 40 : 60);
      if (n === 1) throw new Error('slow');
      return n;
   }, 20), 2);
});

Deno.test('three slow judges: the score still comes from judges', async () => {
   const was = slowAfter.judge;
   slowAfter.judge = 20;
   let n = 0;
   try {
      const { out, of } = await world(() => gradeByGoals('g', input()), { judge: async () => { if (++n <= 3) await new Promise((r) => setTimeout(r, 200)); return usual.judge; } });
      assertEquals([out.check.judges, of('judge').length], [3, 6]);
      await new Promise((r) => setTimeout(r, 200));
   } finally {
      slowAfter.judge = was;
   }
});
