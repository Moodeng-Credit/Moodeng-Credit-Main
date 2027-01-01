import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { bucketOf, dailyText, type DailyRow } from './preScreenDaily.ts';
import {
   aiMadeEvidence,
   autoRejectMode,
   closeRound,
   daytimeBetween,
   loopNext,
   loopOf,
   readyToRead,
   rejectLine,
   roundExpired,
   type RoundRead,
   toRoundRead
} from './preScreenLoop.ts';
import { majority } from './geminiPreScreen.ts';
import { decidedByAi } from './preScreening.ts';

const HOUR = 3_600_000;
// 2026-11-29 10:00 Bangkok = 03:00 UTC
const T10 = Date.parse('2026-11-29T03:00:00Z');

const read = (o: Partial<RoundRead>): RoundRead => ({
   read: 'x',
   answered_all: false,
   quality: 'weak',
   missing: [],
   score: 60,
   desperate: 'none',
   desperate_why: null,
   ai_made: false,
   ai_made_why: null,
   ...o
});

Deno.test('toRoundRead cleans the model reply', () => {
   const r = toRoundRead({ read: ' ok ', answered_all: true, quality: 'good', missing: ['a', '', 3], score: 71.6, desperate: 'clear', ai_made: 'yes' });
   assertEquals(r?.score, 72);
   assertEquals(r?.missing, ['a']);
   assertEquals(r?.desperate, 'clear');
   assertEquals(r?.ai_made, false); // only literal true counts
   assertEquals(toRoundRead({ read: 'x', quality: 'weird' })?.quality, 'weak');
   assertEquals(toRoundRead({}), null);
});

Deno.test('failed rounds cost 10 and never go up; good rounds take the AI score', () => {
   const start = loopOf(null, 69);
   assertEquals(start, { score: 69, failed: 0, desperate: 'none', evaluated_through: null, stopped: null });
   const one = closeRound(start, read({ answered_all: false, score: 75 }));
   assertEquals([one.score, one.failed], [59, 1]);
   const none = closeRound(one, null);
   assertEquals([none.score, none.failed], [49, 2]);
   const good = closeRound(start, read({ answered_all: true, quality: 'good', score: 77 }));
   assertEquals([good.score, good.failed], [77, 0]);
   const bad = closeRound(start, read({ answered_all: true, quality: 'bad', score: 40 }));
   assertEquals([bad.score, bad.failed], [40, 1]);
});

Deno.test('loopNext: reject after 2 failed rounds when low or clearly desperate', () => {
   const at = { rejectAt: 50 };
   assertEquals(loopNext({ score: 49, failed: 2 }, 2, at).next, 'reject');
   assertEquals(loopNext({ score: 64, failed: 2, desperate: 'clear' }, 2, at).next, 'reject');
   assertEquals(loopNext({ score: 64, failed: 2, desperate: 'some' }, 2, at).next, 'ask');
   assertEquals(loopNext({ score: 45, failed: 1 }, 1, at).next, 'ask'); // one miss is never enough
   assertEquals(loopNext({ score: 60, failed: 1 }, 4, at).next, 'team');
   assertEquals(loopNext({ score: 50, failed: 1 }, 4, at).next, 'reject');
});

Deno.test('daytime clock: nights do not count', () => {
   // 10:00 → 12:30 Bangkok: all daytime
   assertEquals(daytimeBetween(T10, T10 + 2.5 * HOUR), 2.5 * HOUR);
   // asked 20:00 Bangkok, checked 03:00 next day: only 20:00–21:00 counts
   const t20 = T10 + 10 * HOUR;
   assertEquals(daytimeBetween(t20, t20 + 7 * HOUR), HOUR);
   assertEquals(roundExpired(new Date(t20).toISOString(), t20 + 7 * HOUR), false);
   // …and 08:30 the next day: 1h + 1.5h = 2.5h
   assertEquals(roundExpired(new Date(t20).toISOString(), t20 + 12.5 * HOUR), true);
});

Deno.test('readyToRead waits for a quiet minute and reads each reply once', () => {
   const a = [{ text: 'hi', at: new Date(T10).toISOString() }];
   assertEquals(readyToRead(a, null, T10 + 30_000), false);
   assertEquals(readyToRead(a, null, T10 + 61_000), true);
   assertEquals(readyToRead(a, new Date(T10).toISOString(), T10 + 61_000), false);
   assertEquals(readyToRead([], null, T10), false);
});

Deno.test('AI-made evidence: AI generator only, never stock or bad math', () => {
   assertEquals(aiMadeEvidence({ answers: [{ photo_check: { ai_made: true, note: 'flat-lay' } }] })?.startsWith('job photo made by an AI'), true);
   assertEquals(aiMadeEvidence({ answers: [{ photo_check: { ai_made: false, note: 'Stock image of a sorting facility' } }] }), null);
   assertEquals(aiMadeEvidence({ income: { read: { warnings: ['payslip math does not add up'] } } }), null);
   assertEquals(aiMadeEvidence({ income: { read: { ai_made: true } } }), 'proof of income made by an AI generator');
   assertEquals(aiMadeEvidence({ income: { read: { warnings: ['x.png carries a Gemini tag'] } } }), 'proof of income carries an AI-made tag');
   // The stamp alone may be a photo enhancer: a person looks, never an automatic ❌.
   assertEquals(aiMadeEvidence({ income: { read: { warnings: ['x.png is labelled as AI-made (Content Credentials)'] } } }), null);
   assertEquals(aiMadeEvidence(null), null);
});

Deno.test('majority needs more than half of all reads', () => {
   assertEquals(majority([true, true, false], 3), true);
   assertEquals(majority([true, false, false], 3), false);
   assertEquals(majority([true], 3), false); // two reads failed: one yes is not enough
});

Deno.test('settings and AI-decided', () => {
   assertEquals([autoRejectMode('on'), autoRejectMode('dry'), autoRejectMode(null), autoRejectMode('x')], ['on', 'dry', 'off', 'off']);
   assertEquals([rejectLine('45'), rejectLine(''), rejectLine('abc')], [45, 50, 50]);
   assertEquals(decidedByAi('AI (84/100, no red flags)'), true);
   assertEquals(decidedByAi('auto: same person'), true);
   assertEquals(decidedByAi('@teammate'), false);
   assertEquals(decidedByAi(null), false);
});

const row = (o: Partial<DailyRow>): DailyRow => ({
   id: '0f8fad5b-d9cb-469f-a165-70867728950e',
   name: 'Test Person',
   status: 'graded',
   score: 60,
   created_at: new Date(T10 - 5 * HOUR).toISOString(),
   sent_at: new Date(T10 - 5 * HOUR).toISOString(),
   team_decision: null,
   team_decided_by: null,
   followup_sent_at: null,
   asks: null,
   user_id: 'u1',
   booked: false,
   ...o
});

Deno.test('daily report buckets', () => {
   assertEquals(bucketOf(row({}), T10), 'missed');
   assertEquals(bucketOf(row({ status: 'open' }), T10), 'unfinished');
   assertEquals(bucketOf(row({ team_decision: 'good' }), T10), 'good_no_call');
   assertEquals(bucketOf(row({ team_decision: 'good', booked: true }), T10), 'good_booked');
   assertEquals(bucketOf(row({ followup_sent_at: new Date(T10 - HOUR).toISOString() }), T10), 'asking');
   assertEquals(bucketOf(row({ followup_sent_at: new Date(T10 - HOUR).toISOString(), asks: { _loop: { stopped: 'red flag' } } }), T10), 'missed');
   const text = dailyText([row({}), row({ status: 'open' })], T10);
   // Who waits is counted here and named in the queue post, nowhere twice.
   assertEquals(text?.split('\n')[1], "2 started · 0 good fit · 0 not a fit · 0 decided by the AI · 1 didn't finish · 1 waits for a yes or no (names in the queue)");
   assertEquals(text?.split('\n').length, 2);
   assertEquals(dailyText([], T10), null);
});
