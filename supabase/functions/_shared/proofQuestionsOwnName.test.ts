// deno test --no-check --node-modules-dir=none --no-lock -A supabase/functions/_shared/proofQuestionsOwnName.test.ts
// Nobody is asked who they are to themselves (2026-12-29): the name they use in the app can be a nickname, and a question
// about their relationship to the name on their own ID is never asked. Made-up people only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { asksWhoTheyAre, parseProofQuestions } from './proofQuestions.ts';

// In the app she is "Mayang"; on her ID:
const OWN = 'Maria Lourdes Santos Reyes';
const ITEMS = [{ id: 'payslips', kind: 'proof' as const, label: 'Payslips for a whole month' }];
const question = (en: string, local: string | null = null, more: Record<string, unknown> = {}) => ({
   en,
   local,
   kind: 'text',
   item: 'payslips',
   team: 'the read says the payslips are in another name',
   ...more
});

Deno.test('the question about their relationship to the name on their own ID is dropped', () => {
   const raw = {
      questions: [
         question('Your payslips are under Maria Lourdes Reyes. What is your relationship to her?'),
         question('Which bank does your salary go into?')
      ]
   };
   assertEquals(parseProofQuestions(raw, ITEMS, [], OWN).map((q) => q.en), ['Which bank does your salary go into?']);
});

Deno.test('also in Taglish, in another word order and with initials', () => {
   assertEquals(asksWhoTheyAre('Sino po si REYES, MARIA LOURDES S. sa inyo?', OWN), true);
   assertEquals(asksWhoTheyAre('Kaano-ano po ninyo si Maria Reyes?', OWN), true);
   const raw = { questions: [question('Who is the person on the payslip?', 'Sino po si Maria Lourdes Reyes na nasa payslip?')] };
   assertEquals(parseProofQuestions(raw, ITEMS, [], OWN), []);
});

Deno.test('a third person is still asked about', () => {
   const raw = {
      questions: [
         question('The payslips are under Carlo Santos Reyes. Who is that to you?'),
         question('The bill has the name Jonah Velasco on it. Who is that, and do you live together?')
      ]
   };
   assertEquals(parseProofQuestions(raw, ITEMS, [], OWN).length, 2);
   // A brother shares both surnames: without their first name it is not them.
   assertEquals(asksWhoTheyAre('Who is Carlo Santos Reyes to you?', OWN), false);
});

Deno.test('a question that names them but asks something else stays', () => {
   assertEquals(asksWhoTheyAre('The payslip of Maria Lourdes Reyes shows less pay than you told us. What changed?', OWN), false);
});

Deno.test('the questions our own checks wrote are never touched', () => {
   const ready = ['The bill has the name Maria Lourdes Reyes on it. Who is that, and do you live together?'];
   const raw = { questions: [question('The bill has the name Maria Lourdes Reyes on it. Who is that?', null, { ready: 1 })] };
   assertEquals(parseProofQuestions(raw, ITEMS, ready, OWN).length, 1);
});

Deno.test('nobody’s ID on file: every question as before', () => {
   const raw = { questions: [question('Your payslips are under Maria Lourdes Reyes. What is your relationship to her?')] };
   assertEquals(parseProofQuestions(raw, ITEMS, []).length, 1);
   assertEquals(parseProofQuestions(raw, ITEMS, [], null).length, 1);
   assertEquals(asksWhoTheyAre('Who is Maria Lourdes Reyes to you?', null), false);
});
