// deno test --no-check --node-modules-dir=none supabase/functions/_shared/callBrief.test.ts
// The call brief for an almost empty account: written by code, so nothing can be invented. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { callBriefSystem, emptyProfileBrief, headlineWithFacts, missingProfileFacts } from './callBrief.ts';

const blank = {
   display_name: 'Ana Cruz Test',
   about_age: 32,
   about_kids: 0,
   profession: null,
   income_type: null,
   monthly_income: null,
   income_description: null,
   gap_reasons: [],
   payday_days: null,
   location: null
};

Deno.test('nothing told, no other source: a code-written brief with no job, pay or payday in it', () => {
   const b = emptyProfileBrief(blank, false);
   assert(b);
   assertEquals(b.say_back, ["You're Ana Cruz Test, 32 years old, no kids, is that right?"]);
   assert(b.ask.length >= 3);
   assert(!/peso|\d{4,}|agent/i.test(JSON.stringify(b.say_back)));
});

Deno.test('no name, age or kids: nothing to say back, still questions to ask', () => {
   const b = emptyProfileBrief({}, false);
   assert(b);
   assertEquals(b.say_back, []);
   assert(b.ask.length >= 3);
});

Deno.test('any real source sends it to the AI as before', () => {
   assertEquals(emptyProfileBrief(blank, true), null);
   assertEquals(emptyProfileBrief({ ...blank, profession: 'Cook' }, false), null);
   assertEquals(emptyProfileBrief({ ...blank, monthly_income: 'under_200' }, false), null);
});

Deno.test('missing facts are named, filled ones are not', () => {
   assertEquals(missingProfileFacts({ ...blank, profession: 'Cook', payday_days: [15, 30] }), [
      'pay (how much they earn)',
      'where they live',
      'what the loan is for'
   ]);
});

Deno.test('nobody real gets a sample person: the prompt has none, and age, kids and town come from the profile', () => {
   for (const definitions of [false, true]) assert(!/Binangonan|two kids|\b36\b/i.test(callBriefSystem(definitions)));
   const line = 'Teacher — wants help with bills';
   assertEquals(headlineWithFacts(line, {}), line);
   assertEquals(headlineWithFacts(line, { about_age: 29, about_kids: 1, location: 'Davao' }), 'Teacher, 29, 1 kid, Davao — wants help with bills');
   assertEquals(headlineWithFacts(line, { about_kids: 0 }), 'Teacher, no kids — wants help with bills');
   assertEquals(headlineWithFacts('Teacher', { about_age: 29 }), 'Teacher (29)');
   assertEquals(missingProfileFacts({}).slice(0, 2), ['age', 'kids or family']);
});
