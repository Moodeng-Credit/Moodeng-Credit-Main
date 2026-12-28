import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { checkBetAnswer, contractNext, parseBetAnswer } from './betExplain.ts';
import { hiddenWords } from './betSize.ts';
import { betGateLine } from './incomeDocGambling.ts';
import { BETTING_RULE, sendMessage } from './proofRequests.ts';
import { reasonLines, teamCheckNote } from './requestDecline.ts';

const row = (text: string) => ({ id: 'p1', items: [{ id: 'bet_explain', bet: { php: 300, open: 0, names: ['Play Zone'] } }], answers: { bet_explain: { text } } });
const fake = (saved = true) => {
   const calls: Array<Record<string, unknown>> = [];
   // deno-lint-ignore no-explicit-any
   return { calls, svc: { rpc: (_n: string, a: Record<string, unknown>) => (calls.push(a), Promise.resolve({ data: saved, error: null })) } as any };
};
// deno-lint-ignore no-explicit-any
const says = (v: unknown) => (() => Promise.resolve(v)) as any;

Deno.test('telling the truth goes on to the agreement; a business or no answer waits for a person', () => {
   assert(contractNext({ who: 'me', answers: true, why: '' }));
   assert(contractNext({ who: 'family', answers: true, why: '' }));
   assert(!contractNext({ who: 'customers', answers: true, why: '' }));
   assert(!contractNext({ who: 'unknown', answers: true, why: '' }));
   assert(!contractNext({ who: 'family', answers: false, why: '' }));
   assert(!contractNext(null));
   assertEquals(parseBetAnswer({ who: 'husband', answers: true }), null);
   assertEquals(parseBetAnswer({ who: 'me', answers: 'yes' }), null);
});

Deno.test('an accepted answer is saved and the team is told', async () => {
   const f = fake();
   const out = await checkBetAnswer(f.svc, row('My husband uses it'), 'Ana', { ask: says({ who: 'family', answers: true, why: 'Her husband.' }) });
   assert(out.sent);
   assertEquals(f.calls[0].p_ok, true);
   assertStringIncludes(out.text, '₱300, Play Zone');
   assertStringIncludes(out.text, '5% of their take-home pay');
});

Deno.test('the AI is down, or the save did not take: a person reads it', async () => {
   const down = fake();
   // deno-lint-ignore no-explicit-any
   const out = await checkBetAnswer(down.svc, row('Me'), 'Ana', { ask: (() => Promise.reject(new Error('down'))) as any });
   assert(!out.sent);
   assertEquals(down.calls[0].p_ok, false);
   assertStringIncludes(out.text, 'Please read it yourself');
   const closed = await checkBetAnswer(fake(false).svc, row('Me'), 'Ana', { ask: says({ who: 'me', answers: true, why: 'x' }) });
   assert(!closed.sent);
});

Deno.test('messages: the question, the agreement', () => {
   const q = sendMessage([{ id: 'bet_explain', kind: 'question', label: 'About some payments in your history', hint: 'We saw payments to Play Zone in your history.' }], null, BETTING_RULE);
   assertStringIncludes(q.body, 'waiting, not rejected. We have one question about your money history');
   assert(!q.body.includes('Play Zone'));
   const c = sendMessage([{ id: 'bet_promise', kind: 'promise', label: 'x', terms: 'limit' }], null, BETTING_RULE);
   assert(!c.title.includes('proof') && c.body.includes('read our agreement') && !/bet/i.test(c.body));
});

Deno.test('the team lines say what happened', () => {
   assertStringIncludes(betGateLine({ stage: 'explain', php: 977, open: 0, over: 1000, asked: true, request: { amount: 18 } }, 'proof of income'), 'Their $18 request is off the board: the app asks who');
   assertStringIncludes(betGateLine({ stage: 'over', php: 800, over: 496, limit: 496, asked: true, request: { amount: 18 } }, 'proof of income'), 'no more than ₱496. Their $18 request was turned down');
   assertStringIncludes(betGateLine({ stage: 'within', php: 100, over: 496, limit: 496 }, 'proof of income'), 'inside the ₱496');
   const hidden = [{ d: '2026-12-05', php: 100 }];
   assertEquals(hiddenWords(hidden), '₱100 on 2026-12-05');
   const facts = { bet_php: 100, bet_hidden: hidden };
   assertStringIncludes(reasonLines({ reasons: ['small_betting'], facts })[0], 'May be hiding betting: ₱100 on 2026-12-05');
   assertStringIncludes(teamCheckNote({ reasons: ['small_betting'], facts }), 'Compare the two histories');
});
