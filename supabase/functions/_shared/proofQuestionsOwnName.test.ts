// deno test --no-check --node-modules-dir=none --no-lock -A supabase/functions/_shared/proofQuestionsOwnName.test.ts
// Nobody is asked who they are to themselves (2026-12-29): the name they use in the app can be a nickname, and a question
// about their relationship to the name on their own ID is never asked. The writer is told that name and says who each
// such question is about; only that name is held against the ID, never the words of the sentence: a question about a
// brother that also carried the borrower's name was dropped, and so was one that began with "May". Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { setMainAi } from './mainAi.ts';
import { asksWhoTheyAre, parseProofQuestions, questionRules, writeProofQuestions } from './proofQuestions.ts';

// In the app she is "Mayang"; on her ID:
const OWN = 'Maria Lourdes Santos Reyes';
const ITEMS = [{ id: 'payslips', kind: 'proof' as const, label: 'Payslips for a whole month' }];
const question = (en: string, about: unknown = null, more: Record<string, unknown> = {}) => ({
   en,
   local: null,
   kind: 'text',
   item: 'payslips',
   team: 'the read says the payslips are in another name',
   about,
   ...more
});
const kept = (raw: unknown, idName: string | null = OWN, ready: string[] = []) => parseProofQuestions(raw, ITEMS, ready, idName).map((q) => q.en);

Deno.test('the question about their relationship to the name on their own ID is dropped', () => {
   const raw = {
      questions: [
         question('Your payslips are under Maria Lourdes Reyes. What is your relationship to her?', 'Maria Lourdes Reyes'),
         question('Which bank does your salary go into?')
      ]
   };
   assertEquals(kept(raw), ['Which bank does your salary go into?']);
});

Deno.test('also in Taglish and Bahasa, in another word order, without the middle name and with "Ma."', () => {
   for (const [en, local, about] of [
      ['Who is the person on the payslip?', 'Sino po si REYES, MARIA LOURDES S. na nasa payslip?', 'REYES, MARIA LOURDES S.'],
      ['How are you related to Maria Reyes?', 'Kaano-ano po ninyo si Maria Reyes?', 'Maria Reyes'],
      ['Who is Ma. Lourdes Reyes?', 'Siapa Ma. Lourdes Reyes, dan apa hubungan Anda dengannya?', 'Ma. Lourdes Reyes'],
      ['Whose name is on the payslips?', null, 'MARIA LOURDES SANTOS REYES']
   ] as const) {
      assertEquals([about, asksWhoTheyAre({ en, local, about }, OWN)], [about, true]);
      assertEquals(kept({ questions: [question(en, about, { local })] }), []);
   }
});

Deno.test('papers that each carry a part of their own name: they are not asked for their full name, we have it', () => {
   const q = question('We noticed the name Maria Lourdes Santos on your transfers and Reyes on your medical paper. Could you clarify your full name?', 'Maria Lourdes Santos');
   assertEquals(asksWhoTheyAre(q, OWN), true);
   assertEquals(kept({ questions: [q, question('Pwede po bang malaman ang kaugnayan ninyo kay Maria Reyes?', 'Maria Reyes')] }), []);
   // A name that is not surely theirs is still asked about.
   assertEquals(kept({ questions: [{ ...q, about: 'Maria Lourdes Reyes Dela Cruz' }] }).length, 1);
});

Deno.test('a third person is still asked about, also when the sentence carries the borrower’s own name', () => {
   const asked = [
      question('The payslips are under Carlo Santos Reyes. Who is that to you?', 'Carlo Santos Reyes'),
      question('The payslips show Carlo Santos Reyes, but your ID says Maria Lourdes Santos Reyes. Who is Carlo Santos Reyes to you?', 'Carlo Santos Reyes')
   ];
   assertEquals(kept({ questions: asked }).length, 2);
   assertEquals(kept({ questions: [question('The bill has the name Jonah Velasco on it. Who is that, and do you live together?', 'Jonah Velasco')] }).length, 1);
});

Deno.test('a first name that is also an everyday word drops nothing', () => {
   const may = 'May Ann Cruz Santos';
   for (const [en, about] of [
      ['May pangalan po na Lorna Cruz sa bill. Sino po siya?', 'Lorna Cruz'],
      ['May I ask who Lorna Cruz Santos is, and do you live together?', 'Lorna Cruz Santos'],
      ['May pangalan po na Lorna Cruz sa bill. Sino po siya?', null]
   ] as const)
      assertEquals(kept({ questions: [question(en, about)] }, may).length, 1);
   // Her own name is still hers.
   assertEquals(kept({ questions: [question('Who is May Ann Santos on the payslip?', 'May Ann Santos')] }, may), []);
});

Deno.test('a name that is not theirs beyond doubt is asked about: a surname, an initial, their second name, a first name alone', () => {
   for (const about of ['Reyes', 'Mr. Reyes', 'C. Santos Reyes', 'M. Santos Reyes', 'Lourdes Reyes', 'Maria', 'MA*** RE***', 'Maria Reyes and Carlo Reyes'])
      assertEquals([about, kept({ questions: [question(`The paper has the name ${about} on it. Who is that?`, about)] }).length], [about, 1]);
});

Deno.test('the writer names nobody, or not as a name: the question is asked', () => {
   const en = 'Your payslips are under Maria Lourdes Reyes. What is your relationship to her?';
   for (const about of [null, undefined, '', '   ', 7, ['Maria Lourdes Reyes'], { name: 'Maria Lourdes Reyes' }])
      assertEquals(kept({ questions: [question(en, about)] }).length, 1);
   const { about: _none, ...bare } = question(en);
   assertEquals(kept({ questions: [bare] }).length, 1);
});

Deno.test('a question that is about them but asks something else stays', () => {
   const q = question('The payslip of Maria Lourdes Reyes shows less pay than you told us. What changed?', 'Maria Lourdes Reyes');
   assertEquals(asksWhoTheyAre(q, OWN), false);
   assertEquals(kept({ questions: [q] }).length, 1);
});

Deno.test('the questions our own checks wrote are never touched', () => {
   const ready = ['The bill has the name Maria Lourdes Reyes on it. Who is that, and do you live together?'];
   const raw = { questions: [question('The bill has the name Maria Lourdes Reyes on it. Who is that?', 'Maria Lourdes Reyes', { ready: 1 })] };
   assertEquals(kept(raw, OWN, ready).length, 1);
});

Deno.test('nobody’s ID on file: every question as before, and the writer gets the rules as they were', () => {
   const raw = { questions: [question('Your payslips are under Maria Lourdes Reyes. What is your relationship to her?', 'Maria Lourdes Reyes')] };
   for (const none of [null, undefined, '', '  ']) {
      assertEquals(parseProofQuestions(raw, ITEMS, [], none as never).length, 1);
      assertEquals(questionRules(none), questionRules(null));
   }
   assertEquals(parseProofQuestions(raw, ITEMS, []).length, 1);
   assertEquals(asksWhoTheyAre(raw.questions[0], null), false);
   const [plain, own] = [questionRules(null), questionRules(OWN)];
   assertEquals([plain.includes('name_on_their_id'), plain.includes('"about"')], [false, false]);
   // With an ID: the same rules, and two more lines at the end.
   assert(own.startsWith(plain) && own.length > plain.length);
   assert(own.includes('"name_on_their_id"') && own.includes('"about"'));
});

Deno.test({
   name: 'the writer is told the name on their ID only when there is one, and what it sends back is checked',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const real = globalThis.fetch;
      const sent: Array<{ system: string; user: Record<string, unknown> }> = [];
      const answer = {
         questions: [
            question('The payslips show the name Maria Lourdes Reyes. Could you clarify your relationship to her?', 'Maria Lourdes Reyes'),
            question('Why was your pay lower in the first half of November?', null)
         ]
      };
      // Whatever another test file left in the environment: the writer is asked the plain way.
      setMainAi({ gemini: false, key: null });
      globalThis.fetch = ((_u: string, init: RequestInit) => {
         const body = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
         sent.push({ system: body.messages[0].content, user: JSON.parse(body.messages[1].content) });
         return Promise.resolve(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] })));
      }) as typeof fetch;
      try {
         const read = { lines: ['Payslips are under the name Maria Lourdes Reyes, while the display name is Mayang.'], worry: 'serious', reasons: ['other_name'] } as never;
         const run = (idName?: string | null) => writeProofQuestions('k', { items: ITEMS, answers: {}, read, market: 'PH', ...(idName === undefined ? {} : { idName }) });
         // With the ID name: told, and the question about herself is not asked.
         assertEquals((await run(OWN)).map((q) => q.en), ['Why was your pay lower in the first half of November?']);
         assertEquals(sent[0].user.name_on_their_id, OWN);
         assert(sent[0].system.includes('"name_on_their_id" is the borrower\'s own name'));
         // Nobody's ID: the request and the answer are as they always were.
         for (const none of [undefined, null, '']) {
            const n = sent.length;
            assertEquals((await run(none)).length, 2);
            assertEquals(['name_on_their_id' in sent[n].user, sent[n].system.includes('name_on_their_id')], [false, false]);
            assertEquals(Object.keys(sent[n].user), ['country', 'asked_for', 'read', 'our_checks', 'ready_questions']);
         }
         // Only the two additions tell the requests apart.
         const { name_on_their_id: _name, ...rest } = sent[0].user;
         assertEquals(rest, sent[1].user);
         assert(sent[0].system.startsWith(sent[1].system.slice(0, 200)));
      } finally {
         globalThis.fetch = real;
         setMainAi(null);
      }
   }
});
