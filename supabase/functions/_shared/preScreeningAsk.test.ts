import { LYING_NOTE } from './geminiPreScreen.ts';
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

// ---- The papers rule inside the auto ✅ (migration 20261215220000_papers_rule) --------------------------------------
import { fakeSvc } from './fakeSvc.test-helper.ts';
import { heldKind } from './heldAsk.ts';
import {
   autoAskThreshold,
   autoGoodBar,
   bangkokHour,
   borrowerDaytime,
   cleanQuestions,
   draftText,
   earlierRounds,
   gradeWarnings,
   isWaitingForReply,
   messengerText,
   needsNudge,
   parseAskCallback,
   parseAskPrompt,
   plainRedFlags,
   reminderState,
   shouldAskAgain,
   shouldAutoGood,
   splitTyped,
   teamDaytime,
   toAnswerRead,
   toRedFlags,
   unheardIntroFlag,
   waitingOnThem
} from './preScreeningAsk.ts';
import { autoGoodForTests, preScreeningSweep, redFlagsForTests, rowFieldsForTests } from './preScreeningAsk.ts';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

Deno.test('parseAskCallback reads pq taps only', () => {
   assertEquals(parseAskCallback(`pq:ask:${ID}`), { step: 'ask', id: ID });
   assertEquals(parseAskCallback(`pq:send:${ID}`), { step: 'send', id: ID });
   assertEquals(parseAskCallback(`ps:good:${ID}`), null);
   assertEquals(parseAskCallback('pq:ask:nope'), null);
});

Deno.test('parseAskPrompt finds the ref in the prompt', () => {
   assertEquals(parseAskPrompt(`✍️ type…\n(ref ${ID} · card 4512)`), { id: ID, cardMsg: 4512 });
   assertEquals(parseAskPrompt('✍️ Why reject?'), null);
});

Deno.test('splitTyped: one per line, numbering gone, max 3', () => {
   assertEquals(splitTyped('1. How much do you take home?\n2) Who are the loans with?\n\n- What is it for\n4. extra'), [
      'How much do you take home?',
      'Who are the loans with?',
      'What is it for'
   ]);
   assertEquals(splitTyped('   \n'), []);
});

Deno.test('cleanQuestions keeps good ones', () => {
   assertEquals(cleanQuestions({ questions: [{ en: ' Hi? ', local: 'Kumusta?', team: 'x' }, { local: 'no en' }, null] }), [
      { team: 'x', en: 'Hi?', local: 'Kumusta?' }
   ]);
   assertEquals(cleanQuestions('junk'), []);
});

Deno.test('texts', () => {
   const qs = [{ team: 't', en: 'How much is left after deductions?', local: 'Magkano ang natitira?' }];
   assertEquals(draftText('Leo Jay', qs, false).includes('   Magkano ang natitira?'), true);
   assertEquals(messengerText('Leo Jay Makisig', qs, 'fil').startsWith('Hi Leo!'), true);
   assertEquals(messengerText('Leo Jay', qs, 'fil').endsWith('1. Magkano ang natitira?'), true);
   assertEquals(messengerText('Leo Jay', qs, 'en').endsWith('1. How much is left after deductions?'), true);
});

Deno.test('isWaitingForReply: 24h, undecided, with a card', () => {
   const now = Date.parse('2026-11-19T12:00:00Z');
   const card = { chat: -1, msg: 2 };
   assertEquals(isWaitingForReply({ followup_sent_at: '2026-11-19T00:00:00Z', team_decision: null, followup_card: card }, now), true);
   assertEquals(isWaitingForReply({ followup_sent_at: '2026-11-18T11:00:00Z', team_decision: null, followup_card: card }, now), false);
   assertEquals(isWaitingForReply({ followup_sent_at: '2026-11-19T00:00:00Z', team_decision: 'good', followup_card: card }, now), false);
   assertEquals(isWaitingForReply(null, now), false);
});

Deno.test('autoAskThreshold: 50 by default, a number, or off', () => {
   assertEquals(autoAskThreshold(null), 50);
   assertEquals(autoAskThreshold(''), 50);
   assertEquals(autoAskThreshold('60'), 60);
   assertEquals(autoAskThreshold('off'), null);
   assertEquals(autoAskThreshold('0'), null);
});

Deno.test('auto good fit: all answered and at the bar', () => {
   assertEquals(toAnswerRead({ read: ' ok ', answered_all: true, score: 61.4 }), { read: 'ok', answered_all: true, score: 61 });
   assertEquals(toAnswerRead({ read: 'x', score: null }), { read: 'x', answered_all: false, score: null });
   assertEquals(toAnswerRead({}), null);
   assertEquals(shouldAutoGood({ read: 'x', answered_all: true, score: 50 }, 50), true);
   assertEquals(shouldAutoGood({ read: 'x', answered_all: true, score: 49 }, 50), false);
   assertEquals(shouldAutoGood({ read: 'x', answered_all: false, score: 90 }, 50), false);
   assertEquals(shouldAutoGood(null, 50), false);
});

Deno.test('sweep: nudge after 6h, before 20h, once, only with no reply', () => {
   const sent = Date.parse('2026-11-19T00:00:00Z');
   const base = {
      id: 'x',
      name: 'A',
      user_id: 'u',
      score: 40,
      status: 'graded',
      graded_at: null,
      team_card: null,
      followup_card: null,
      followup_sent_at: '2026-11-19T00:00:00Z',
      followup_answers: [],
      followup_nudged_at: null
   };
   assertEquals(needsNudge(base, sent + 5 * 3.6e6), false);
   assertEquals(needsNudge(base, sent + 7 * 3.6e6), true);
   assertEquals(needsNudge(base, sent + 21 * 3.6e6), false);
   assertEquals(needsNudge({ ...base, followup_nudged_at: 'y' }, sent + 7 * 3.6e6), false);
   assertEquals(needsNudge({ ...base, followup_answers: [{ text: 'hi', at: new Date(sent).toISOString() }] }, sent + 7 * 3.6e6), false);
   assertEquals(waitingOnThem(base, sent + 23 * 3.6e6), true);
   assertEquals(waitingOnThem(base, sent + 25 * 3.6e6), false);
   assertEquals(reminderState(base, sent), 'asked on Messenger, no reply in 24 hours');
   assertEquals(reminderState({ ...base, followup_sent_at: null }, sent), '40/100, nobody has decided');
});

Deno.test('sweep: daytime in Bangkok', () => {
   assertEquals(bangkokHour(Date.parse('2026-11-19T01:00:00Z')), 8);
   assertEquals(teamDaytime(Date.parse('2026-11-18T23:00:00Z')), false);
   assertEquals(teamDaytime(Date.parse('2026-11-19T01:00:00Z')), true);
   assertEquals(borrowerDaytime(Date.parse('2026-11-19T14:30:00Z')), false);
   assertEquals(borrowerDaytime(Date.parse('2026-11-19T05:00:00Z')), true);
});

Deno.test('red flags: plain ones and the AI list', () => {
   assertEquals(plainRedFlags(null), []);
   assertEquals(
      plainRedFlags({
         answers: [{ q: 'q1', transcript: null, note: '', seen: { person_visible: false } }],
         income: { read: { warnings: ['pay.png is labelled as AI-made (Content Credentials)'] } }
      }),
      ['nobody on camera in an answer', 'AI stamp on a paper, maybe a photo enhancer like Remini: ask for the original photo']
   );
   assertEquals(plainRedFlags({ income: { read: { warnings: ['pay.png is labelled as AI-made (Content Credentials)', 'pay.png carries a Midjourney tag'] } } }), ['document tagged as AI-made']);
   assertEquals(plainRedFlags({ income: { read: { warnings: ['blurry photo'] } } }), []);
   assertEquals(toRedFlags({ red_flags: [{ code: 'sick_family', why: 'mother in hospital' }, { code: 'vague' }] }), [
      'loan for a sick family member (mother in hospital)'
   ]);
   assertEquals(toRedFlags({ red_flags: [] }), []);
   assertEquals(toRedFlags('junk'), []);
   assertEquals(toRedFlags({ red_flags: [{ code: 'self_issued_proof', why: 'CEO of own company' }, { code: 'no_real_need' }] }), [
      'payslip from their own business (self-issued, not proof) (CEO of own company)',
      'doesn’t need a small loan (big income / just testing us)'
   ]);
});

// George, 2026-12-26: high medical costs are a warning. Nobody is turned down for them, and nobody gets an automatic yes.
Deno.test('high medical costs: the sweep turns nobody down, and a person decides', async () => {
   const medical = { has_problem: true, who: 'mother', condition: 'made-up', loan_for: 'ongoing', chronic: true, size: 'large', severity: 'high', consistent: true, note: '' };
   const flags = plainRedFlags({ medical } as never);
   assertEquals([flags.length, flags[0].startsWith('medical:'), heldKind(flags[0])], [1, true, 'person']);
   const source = await Deno.readTextFile(new URL('./preScreeningAsk.ts', import.meta.url));
   const decision = await Deno.readTextFile(new URL('./preScreeningDecision.ts', import.meta.url));
   assertEquals(/autoDecline|income_costs/.test(source + decision), false);
});

Deno.test('warnings: auto ✅ after replies only when they cleared every ⚠️', () => {
   const read = { read: 'ok', answered_all: true, score: 70, cleared: false };
   assertEquals(shouldAutoGood(read, 50), true);
   assertEquals(shouldAutoGood(read, 50, ['job photo is a selfie']), false);
   assertEquals(shouldAutoGood({ ...read, cleared: true }, 50, ['job photo is a selfie']), true);
   assertEquals(toAnswerRead({ read: 'x', answered_all: true, score: 60, cleared: true })?.cleared, true);
   assertEquals(toAnswerRead({ read: 'x', answered_all: true, score: 60 })?.cleared, undefined);
});

Deno.test('gradeWarnings: strings only, trimmed, deduped', () => {
   assertEquals(gradeWarnings({ flags: [' a ', 'a', '', 3, 'b'] }), ['a', 'b']);
   assertEquals(gradeWarnings(null), []);
   // 👪 sign-up card notes are team-only: never hold an auto ✅ or get asked about.
   assertEquals(gradeWarnings({ flags: ['👪 said 0 kids at sign-up, 3 kids later', 'b'] }), ['b']);
   // 🛌 lying down in the video is only a note (George 2026-12-27), also on a grade saved with the old words.
   const lying = [LYING_NOTE, '🛌 Lying down in the video — counts as a reject; your call (not auto-rejected)'];
   assertEquals(gradeWarnings({ flags: [...lying, 'b'] }), ['b']);
   assertEquals(shouldAutoGood({ read: 'x', answered_all: true, score: 80 }, 70, gradeWarnings({ flags: lying })), true);
});

Deno.test('70 bar + 2nd round', () => {
   assertEquals(autoGoodBar(null, 50), 70);
   assertEquals(autoGoodBar('80', 50), 80);
   assertEquals(autoGoodBar('40', 50), 50);
   const r = { read: 'x', answered_all: true, score: 62 };
   assertEquals(shouldAskAgain(r, 70, [], 0), true);
   assertEquals(shouldAskAgain(r, 70, [], 1), false);
   assertEquals(shouldAskAgain({ ...r, score: 75 }, 70, [], 0), false);
   assertEquals(shouldAskAgain({ ...r, score: 75 }, 70, ['selfie'], 0), true);
   assertEquals(shouldAskAgain({ ...r, answered_all: false }, 70, [], 0), false);
   assertEquals(earlierRounds({ _followups: [{ questions: [], answers: [], read: null, score: 1, at: '' }] }).length, 1);
   assertEquals(earlierRounds(null), []);
});

Deno.test('gambling auto turn-down: only names on the list count', async () => {
   const { listedGamblingNames } = await import('./preScreeningAsk.ts');
   const { GAMBLING_SEED } = await import('./intakeInterviewSignals.ts');
   const checked = { pdfs: 1, images: 0, lines: 40, skipped: 0 };
   // On the list (any spelling): counts.
   assertEquals(
      listedGamblingNames(
         {
            count: 3,
            names: [
               { name: 'BingoPlus', count: 2 },
               { name: 'OK Bet', count: 1 }
            ],
            lines: [],
            checked
         },
         GAMBLING_SEED
      ),
      ['BingoPlus', 'OK Bet']
   );
   // A site only the AI called betting (not on the list): the team decides, no automatic reject.
   assertEquals(listedGamblingNames({ count: 1, names: [{ name: 'LuckyDuck88', count: 1 }], lines: [], checked }, GAMBLING_SEED), []);
   // Pinduoduo is shopping.
   assertEquals(listedGamblingNames({ count: 1, names: [{ name: 'Pinduoduo', count: 1 }], lines: [], checked }, GAMBLING_SEED), []);
   // Nothing found, or the check couldn't run: nothing.
   assertEquals(listedGamblingNames({ count: 0, names: [], lines: [], checked, error: 'gemini 402' }, GAMBLING_SEED), []);
   assertEquals(listedGamblingNames(null, GAMBLING_SEED), []);
});

const PS = '6f1c2b0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const papersCase = (switchValue: string | null, decided: string | null, papers: unknown) => {
   const rpcs: string[] = [];
   const svc = fakeSvc({
      telegram_bot_settings: switchValue == null ? [] : [{ key: 'papers_rule', value: switchValue }],
      pre_screenings: [{ id: PS, intake_flow: false, intake_result: null, team_decision: decided }]
   });
   svc.rpc = (fn) => (rpcs.push(fn), Promise.resolve({ data: papers, error: null }));
   const sent: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((_u: string, init?: RequestInit) => (
      sent.push(String(init?.body ?? '')),
      Promise.reject(new Error('offline'))
   )) as typeof fetch;
   // A stand-in Telegram address, so a team line reaches fetch (and is counted) instead of being dropped unsent.
   const oldUrl = Deno.env.get('TELEGRAM_API_URL');
   Deno.env.set('TELEGRAM_API_URL', 'http://127.0.0.1:9/telegram');
   return {
      svc,
      rpcs,
      sent,
      restore: () => {
         globalThis.fetch = real;
         if (oldUrl == null) Deno.env.delete('TELEGRAM_API_URL');
         else Deno.env.set('TELEGRAM_API_URL', oldUrl);
      }
   };
};
const row = { id: PS, user_id: 'u1' } as never;
const card = { chat: -1, msg: 9 };

Deno.test('papers rule off (missing / off / odd): no papers call, only the look at "all clean", then the ✅ step as before', async () => {
   for (const value of [null, 'off', 'yes']) {
      // Someone already decided, so the ✅ step stops at its own "only if nobody decided first" write, as today.
      const c = papersCase(value, 'good', { on: true, missing: ['The bill'], asked: true });
      const r = await autoGoodForTests(c.svc as never, row, card, 'AI', 'line');
      c.restore();
      assertEquals([r, c.rpcs, c.sent.length], [false, ['clean_for_loan', 'spending_states'], 0]);
      assertEquals(
         c.svc.writes.map((w) => `${w.table}:${w.op}`),
         ['pre_screenings:update']
      );
   }
});

// 1 PM in Manila: at night the link waits (heldAsk.test.ts).
const DAY = Date.parse('2026-11-19T05:00:00Z');
Deno.test('papers rule on, papers missing: no ✅ written, nothing to the borrower from here, one team line', async () => {
   const c = papersCase('on', null, { on: true, missing: ['The bill'], asked: true, asked_before: false });
   const r = await autoGoodForTests(c.svc as never, row, card, 'AI', 'line', DAY);
   c.restore();
   assertEquals([r, c.rpcs, c.svc.writes.length], ['papers', ['papers_for_prescreen'], 0]);
   assertEquals(c.sent.length, 1);
   assertEquals(c.sent[0].includes('Papers missing: The bill') && c.sent[0].includes('"reply_to_message_id":9'), true);
   assertEquals((c.svc.rows.pre_screenings[0] as { team_decision: string | null }).team_decision, null);
});

Deno.test('papers rule on, nothing missing: the ✅ step goes on to its write', async () => {
   const c = papersCase('on', 'good', { on: true, missing: [] });
   const r = await autoGoodForTests(c.svc as never, row, card, 'AI', 'line', DAY);
   c.restore();
   assertEquals([r, c.rpcs, c.sent.length], [false, ['papers_for_prescreen', 'clean_for_loan', 'spending_states'], 0]);
   assertEquals(
      c.svc.writes.map((w) => `${w.table}:${w.op}`),
      ['pre_screenings:update']
   );
});

Deno.test('the account they spend from not seen: no ✅ by itself, one team line, nothing to the borrower', async () => {
   for (const state of ['missing', 'checking']) {
      const c = papersCase('on', null, { on: true, missing: [] });
      const papers = c.svc.rpc;
      c.svc.rpc = (fn: string) =>
         fn === 'spending_states' ? Promise.resolve({ data: [{ user_id: 'u1', state, words: 'only 9 days of GCash seen, not a whole month' }], error: null }) : papers(fn);
      const r = await autoGoodForTests(c.svc as never, row, card, 'AI', 'line', DAY);
      c.restore();
      assertEquals([r, c.svc.writes.length, c.sent.length], ['papers', 0, 1]);
      assertEquals(c.sent[0].includes('No call yet') && c.sent[0].includes('"reply_to_message_id":9'), true);
   }
});

// ---- The follow-up nudge skips anyone who got a "no papers" message today (signupNoPapers.ts, noPapersToday.ts) -------
Deno.test('sweep: the 6-hour follow-up nudge skips someone who got a "no papers" message today', async () => {
   const now = Date.parse('2026-11-19T05:00:00Z'); // 13:00 Manila, daytime
   const ps = (id: string, userId: string) => ({
      id,
      name: `Person ${id}`,
      user_id: userId,
      score: 40,
      status: 'graded',
      graded_at: new Date(now - 8 * 3.6e6).toISOString(),
      team_decision: null,
      team_card: null,
      followup_card: null,
      followup_sent_at: new Date(now - 7 * 3.6e6).toISOString(),
      followup_answers: [],
      followup_nudged_at: null,
      team_reminded_at: null,
      asks: null,
      medical: null
   });
   const base = fakeSvc({
      telegram_bot_settings: [],
      users: [],
      pre_screenings: [ps('p1', 'u1'), ps('p2', 'u2')],
      signup_no_papers_steps: [
         { user_id: 'u1', step: 'day5', claimed_at: new Date(now - 3600_000).toISOString() },
         // Listed for the team only (no message to them): does not count.
         { user_id: 'u2', step: 'team', claimed_at: new Date(now - 3600_000).toISOString() }
      ]
   });
   // The real queries also use lt / or; the stand-in lets them through.
   const svc = {
      ...base,
      from: (t: string) => {
         const b = base.from(t) as Record<string, unknown>;
         b.lt = () => b;
         b.or = () => b;
         return b;
      }
   };
   const res = await preScreeningSweep(svc as never, { dry: true, now });
   assertEquals(res.nudged, ['Person p2']);
});

Deno.test('intro typed after "I couldn\'t hear you": a person watches the video before any ✅', () => {
   const typed = { q: 'intro', text: 'I am a cashier, 30 years old.', video: 'tok/intro-1.mp4' };
   assertEquals(unheardIntroFlag([{ q: 'purpose', text: 'bills' }, typed]), 'we could not hear their intro video, so they typed it: watch it first');
   // A recorded intro, a typed one (camera blocked: the selfie covers it), another question, nothing: no flag.
   assertEquals(unheardIntroFlag([{ ...typed, text: null }]), null);
   assertEquals(unheardIntroFlag([{ ...typed, video: null }]), null);
   assertEquals(unheardIntroFlag([{ ...typed, q: 'job_video' }]), null);
   assertEquals(unheardIntroFlag(null), null);
});

Deno.test('that flag is really in the red flags the auto ✅ reads (and the row it reads has the answers)', async () => {
   assertEquals(rowFieldsForTests.split(', ').includes('answers'), true);
   const base = { id: PS, name: 'Test Person', user_id: null, questions: [], asks: null, grade: { score: 90, flags: [] }, score: 90 };
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
   try {
      const flagsFor = async (answers: unknown) =>
         (await redFlagsForTests(fakeSvc({}) as never, { ...base, answers } as never)).filter((f) => f.includes('intro video'));
      assertEquals((await flagsFor([{ q: 'intro', text: 'I am a cashier.', video: 'tok/intro-1.mp4' }])).length, 1);
      assertEquals((await flagsFor([{ q: 'intro', text: null, video: 'tok/intro-1.mp4' }])).length, 0);
   } finally {
      globalThis.fetch = real;
   }
});
