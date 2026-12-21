import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { whosePaperAnswer, whosePaperQuestion, withWhosePaper } from './whosePaper.ts';

// Invented people only.
const Q = whosePaperQuestion('LORNA S CRUZ', 'Philippines');

Deno.test('the question names the name as printed, in their language, and takes words', () => {
   for (const text of [Q.en, Q.local, whosePaperQuestion('LORNA S CRUZ', 'Indonesia').local]) assert(text.includes('LORNA S CRUZ'), text);
   assertEquals([Q.id, Q.kind], ['n1', 'text']);
   assert(whosePaperQuestion('A'.repeat(200), 'Philippines').en.length < 200);
});

Deno.test('what came of it: not asked, asked, or their words', () => {
   assertEquals(whosePaperAnswer(null), { asked: false, said: null });
   assertEquals(whosePaperAnswer({ questions: [{ id: 'p1' }], answers: 'broken' }), { asked: false, said: null });
   assertEquals(whosePaperAnswer({ questions: [Q], answers: [{ id: 'p1', a: 'No' }] }), { asked: true, said: null });
   assertEquals(whosePaperAnswer({ questions: [Q], answers: [{ id: 'n1', a: ' My wife ' }] }), { asked: true, said: 'My wife' });
});

Deno.test('added to an older paper once, first, and the answers get one more read', () => {
   const old = [{ ...Q, id: 'p1' }];
   assertEquals(withWhosePaper({ questions: old, status: 'done', verdict: 'needs_review' }, Q), { questions: [Q, ...old], answers_reviewed_at: null });
   assertEquals(withWhosePaper({ questions: null }, Q)?.questions, [Q]);
   for (const closed of [{ questions: [Q] }, { decision: 'approved' }, { decision: 'declined' }, { verdict: 'resend' }, { status: 'pending' }]) assertEquals(withWhosePaper(closed, Q), null);
});
