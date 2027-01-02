import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { answerSigninAsk, namedWays, SIGNIN_ASKS, signinAskAnswer, signinAskLanguage } from './messengerSigninAsk.ts';
import { SIGN_IN_HINT } from './stillInterested.ts';

const world = (o: { link?: boolean; ways?: string[]; said?: boolean; sent?: boolean; fails?: boolean } = {}) => {
   const out: string[] = [];
   let undone = 0;
   return {
      out,
      undone: () => undone,
      deps: {
         look: () => (o.fails ? Promise.reject(new Error('db')) : Promise.resolve({ link: o.link ?? false, ways: o.ways ?? [] })),
         once: () => Promise.resolve(!o.said),
         undo: () => Promise.resolve(void undone++),
         send: (text: string) => Promise.resolve(void out.push(text)).then(() => o.sent ?? true)
      }
   };
};

Deno.test("the words are the page's own", async () => {
   const page = await Deno.readTextFile(new URL('../../../src/lib/messengerSignin.ts', import.meta.url));
   for (const words of Object.values(SIGNIN_ASKS)) assertStringIncludes(page, `firstMessage: '${words}'`);
});

Deno.test('only our prepared message counts, whatever the capitals and the full stop', () => {
   assertEquals(signinAskLanguage('Hi, please send my sign-in link'), 'en');
   assertEquals(signinAskLanguage(' hi please send my sign-in link. '), 'en');
   assertEquals(signinAskLanguage('Hi, paki-send po ang sign-in link ko'), 'fil');
   for (const other of [null, undefined, '', 'hi', 'I can not sign in', 'Hi, please send my sign-in link, it does not work']) assertEquals(signinAskLanguage(other), null);
});

Deno.test('an account with Facebook or email is told that way, by name', () => {
   const text = signinAskAnswer('en', ['email', 'facebook', 'phone']);
   assertStringIncludes(text, 'Sign in with Facebook or email:\nhttps://moodeng.app/continue');
   assertStringIncludes(signinAskAnswer('fil', ['google']), 'gamit ang Google:');
   assertEquals(namedWays(['phone']), []);
});

Deno.test('only a number: the page that sends the link; no account here: Facebook or email', () => {
   assertStringIncludes(signinAskAnswer('en', ['phone']), 'https://moodeng.app/auth/messenger');
   assertStringIncludes(signinAskAnswer('en', []), 'Facebook or email, the one you used');
});

Deno.test('a link on its way is the answer: nothing more is sent', async () => {
   const w = world({ link: true });
   assert(await answerSigninAsk(SIGNIN_ASKS.en, w.deps));
   assertEquals(w.out, []);
});

Deno.test('no link: one answer, and the team needs no ticket', async () => {
   const w = world({ ways: ['facebook'] });
   assert(await answerSigninAsk(SIGNIN_ASKS.en, w.deps));
   assertEquals(w.out.length, 1);
});

Deno.test('asked again within the hour, a failed send, a failed look, other words: a person answers', async () => {
   const again = world({ said: true });
   assertEquals(await answerSigninAsk(SIGNIN_ASKS.en, again.deps), false);
   assertEquals(again.out, []);
   const failed = world({ sent: false });
   assertEquals(await answerSigninAsk(SIGNIN_ASKS.en, failed.deps), false);
   assertEquals(failed.undone(), 1);
   assertEquals(await answerSigninAsk(SIGNIN_ASKS.en, world({ fails: true }).deps), false);
   const other = world();
   assertEquals(await answerSigninAsk('I need help', other.deps), false);
   assertEquals(other.out, []);
});

Deno.test('no message promises a text code any more', () => {
   const all = Object.values(SIGN_IN_HINT);
   for (const language of ['en', 'fil'] as const) for (const ways of [[], ['phone'], ['email']]) all.push(signinAskAnswer(language, ways));
   for (const words of all) assertEquals(/text you|ite-text|\bcode\b/i.test(words), false, words);
});
