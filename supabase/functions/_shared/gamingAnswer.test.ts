import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { agentSaidIn, freetimeGamblingFlag } from './freetimeGambling.ts';
import {
   agentAnswered,
   agentAsks,
   agentFlag,
   agentMissing,
   agentMoneyShows,
   busyAsk,
   busyMoney,
   isAgentOpen,
   moneySeen,
   tappedGaming
} from './gamingAnswer.ts';
import { flagsOf, heldKind, heldPlan, heldWorries, oddMoneyHeld, saysBetting } from './heldAsk.ts';
import { gamingQuestions, plainRedFlags, rowRedFlags } from './preScreeningAsk.ts';

const AGENT =
   'I am an agent for a betting or casino site. What I do: friends sign up with my link, I load accounts for players. Site: luckyhippo.example. I earn about ₱3,000 a month. Players’ money: through my GCash or bank. I bet there myself: never.';
const said = (text: string, free = 'Basketball') => [
   { q: 'freetime', transcript: free },
   { q: 'gaming', transcript: text }
];
const reads = (money_in: number, span_days: number, lines: number, pay = 0) => ({
   gcash: {
      currency: 'PHP',
      history: { money_in, span_days, lines },
      pay_rows: [{ d: '2026-12-01', php: 500 }, ...(pay ? [{ d: '2026-12-15', php: pay, n: 1 }] : [])]
   }
});

Deno.test('tapped answers: gaming alone is nothing, betting and agents are the team line', () => {
   for (const ok of ['No', 'I play games for fun.', 'I play games for fun. I earn extra from something else: selling clothes, ₱2,000'])
      assertEquals(freetimeGamblingFlag(said(ok)), null, ok);
   const bets = freetimeGamblingFlag(said('I play games for fun. I bet or play casino games, ₱500–1,000 a month.'));
   assert(bets?.startsWith('🎰 Betting / game money in their answers: '), String(bets));
   assert(bets?.includes('bets ₱500–1,000 a month'));
   assertEquals(tappedGaming('I bet sometimes'), null);
   assertEquals(tappedGaming(AGENT)?.agent, {
      jobs: ['friends sign up with my link', 'I load accounts for players'],
      site: 'luckyhippo.example',
      earnsPhp: 3000,
      money: 'through my GCash or bank',
      ownBets: 'never'
   });
   // What else they earn from is read like the old answer.
   assert(freetimeGamblingFlag(said('I earn extra from something else: online casino')));
});

Deno.test('typed on an older page: a game is a game, until money comes with it', () => {
   for (const ok of ['No', 'Wala po', 'Yes, Mobile Legends and other games', 'I play games only', 'No, I work as a call center agent'])
      assertEquals(freetimeGamblingFlag(said(ok)), null, ok);
   assert(freetimeGamblingFlag(said('Yes, online games, 2000 a month')));
   assert(freetimeGamblingFlag(said('Sometimes I bet on sabong')));
   assertEquals(agentSaidIn(said('Yes I am an agent of an online casino'))?.jobs, []);
});

Deno.test('an agent in their own words, also on the old question', () => {
   const old = (m: string) =>
      agentSaidIn([
         { q: 'freetime', transcript: 'I watch movies' },
         { q: 'freetime_money', transcript: m }
      ]);
   assertEquals(old('I get money from online games when people register with my link')?.jobs, ['friends sign up with their link']);
   assert(old('I load accounts for players in online casino'));
   assert(old('agent po ako ng online sabong'));
   for (const no of [
      'No',
      'I earn from product videos as an affiliate on Tiktok',
      'I am an insurance agent, I earn 5k a month',
      'I am a customer service agent and I play online games, no money from it',
      'No, I am not an agent and I never bet',
      'Yes, from online games around 2k'
   ])
      assertEquals(old(no), null, no);
});

Deno.test('held against the money: an agent account looks like one or not', () => {
   const busy = moneySeen(reads(95_000, 30, 150, 20_000))!;
   const quiet = moneySeen(reads(22_500, 28, 30, 21_000))!;
   assertEquals(busy.payPhp, 20_000);
   assertEquals([agentMoneyShows(busy), agentMoneyShows(quiet), agentMoneyShows(null)], [true, false, false]);
   // Two busy days are never blown up to a month, and pay is never more than what came in.
   assertEquals(agentMoneyShows(moneySeen(reads(15_000, 2, 34))), false);
   assertEquals(moneySeen(reads(10_000, 20, 12, 50_000))!.payPhp, 10_000);
   assertEquals(moneySeen({ gcash: { currency: 'IDR', history: { money_in: 5, span_days: 1, lines: 1 } } }), null);
   assertEquals(moneySeen(null), null);
   assertEquals(
      [busyMoney(moneySeen(reads(207_000, 18, 81))), busyMoney(busy), busyMoney(moneySeen(reads(120_000, 24, 35)))],
      [true, false, false]
   );
   const a = tappedGaming(AGENT)!.agent!;
   assert(agentFlag(a, busy).includes('looks like an agent’s account'));
   assert(agentFlag(a, quiet).includes('No players’ money to see there'));
   assert(agentFlag(a, busy).includes('Keep the first loan to $15'));
   assert(agentFlag({ ...a, ownBets: 'often' }, busy).includes('look at it as betting'));
});

Deno.test('what they did not say is asked, once, and then a person decides', () => {
   const typed = agentSaidIn([{ q: 'freetime_money', transcript: 'money from online games, people register with my link' }])!;
   const flag = agentFlag(typed, null);
   assert(isAgentOpen(flag));
   assertEquals(heldKind(flag), 'ask_person');
   assertEquals(heldPlan([flag]), 'ask');
   // Betting sites in the history of an agent do not stop the questions; without one they do.
   const inHistory = '🎰 Gambling in their statement: BingoPlus ×9 (9 lines, ₱4,000)';
   assertEquals(heldPlan([inHistory, flag]), 'ask');
   assertEquals(heldPlan([inHistory]), 'person');
   assertEquals(heldPlan([flag, 'name on the document doesn’t match']), 'person');
   assertEquals(agentAsks(typed).length, 3);
   assert(agentAsks(typed, 'ID')[0].local.startsWith('Kamu'));
   assertEquals(agentAsks({ ...typed, site: 'x', earnsPhp: 1, money: 'x' }).length, 1);
   const done = agentAnswered(flag);
   assert(!isAgentOpen(done) && done.includes('read them'));
   assertEquals(heldKind(done), 'person');
   const all = tappedGaming(AGENT)!.agent!;
   assertEquals([agentMissing(all), agentAsks(all), heldKind(agentFlag(all, null))], [[], [], 'person']);
});

Deno.test('the questions on a sign-up: never the same one twice, and "no" with a busy account', () => {
   const grade = { answers: [{ q: 'freetime_money', transcript: 'people register with my link in online games', note: '' }] };
   const row = { grade, answers: null, asks: null, followup_questions: null, intake_reads: reads(22_500, 28, 30, 21_000) } as never;
   const qs = gamingQuestions(row, [], 'PH');
   assertEquals(qs.length, 3);
   assertEquals(gamingQuestions({ ...(row as object), followup_questions: qs.slice(0, 2) } as never, [], 'PH').length, 1);
   const flags = rowRedFlags(row);
   assertEquals(flags.length, 1);
   assert(flags[0].includes('₱21,000 of it marked as pay'), flags[0]);
   assertEquals(heldWorries({ stage: 'grade', result: 'held', flags }), flagsOf({ flags }));

   const odd = 'possible mule / gambling account (money doesn’t fit them) (₱207k in and out in 18 days)';
   const no = {
      ...(row as object),
      grade: { answers: [{ q: 'gaming', transcript: 'No', note: '' }] },
      intake_reads: reads(207_300, 18, 81)
   } as never;
   assertEquals([oddMoneyHeld([odd]), saysBetting(odd), saysBetting(`${odd.slice(0, 63)} (casino payments)`)], [true, false, true]);
   assert(gamingQuestions(no, [odd], 'PH')[0].en.startsWith('About ₱207,000 came into your account in 18 days'));
   assertEquals(gamingQuestions(no, [], 'PH'), []);
   assertEquals(gamingQuestions({ ...(no as object), intake_reads: reads(30_000, 30, 40) } as never, [odd], 'PH'), []);
});

Deno.test('no long dash in a question, and none says what a good answer is', () => {
   const a = { jobs: [], site: null, earnsPhp: null, money: null, ownBets: null };
   for (const q of [
      ...agentAsks(a),
      ...agentAsks(a, 'ID'),
      busyAsk(moneySeen(reads(207_300, 18, 81))!),
      busyAsk(moneySeen(reads(207_300, 18, 81))!, 'ID')
   ])
      for (const t of [q.en, q.local]) assert(!/—|approve|reject|allowed|problem|flag/i.test(t), t);
});

Deno.test('an agent never gets an automatic yes', () => {
   assert(plainRedFlags({ answers: said(AGENT) } as never).some((f) => f.includes('agent for a betting site')));
});

// ---- "Does money for other people pass through your GCash or bank?" (2026-12-27) ------------------------
const PASS = (kinds: string, name: string, jobs = '') =>
   `Yes, money for other people passes through: ${kinds}.${jobs ? ` What I do there: ${jobs}.` : ''} App, site or business: ${name}. I earn about ₱3,000 a month. Whose account: my own.`;
const APP = 'I work with an app or site';
const LOAD = 'I sell load or pay bills for people';

Deno.test('the new question: "only my own money" and honest work are nothing for the team', () => {
   for (const ok of ['No, only my own money.', 'No', PASS(LOAD, 'my sari-sari store'), PASS(APP, 'Grab'), PASS(`${LOAD}, something else`, 'Ana’s Bakery')])
      assertEquals([freetimeGamblingFlag(said(ok)), agentSaidIn(said(ok))], [null, null], ok);
});

Deno.test('the new question: a site on the betting list, or betting we found, makes it work for one', () => {
   const site = said(PASS(APP, 'BingoPlus', 'people sign up with my link'));
   assertEquals(agentSaidIn(site)?.jobs, ['I work with an app or site', 'people sign up with my link']);
   const flag = freetimeGamblingFlag(site);
   assert(flag?.startsWith('🎰 Betting / game money in their answers:'), String(flag));
   assert(heldKind(flag!) !== null);
   // The name says nothing to us, until betting shows in their history.
   const unknown = said(PASS(APP, 'Lucky Hippo'));
   assertEquals(agentSaidIn(unknown), null);
   assert(agentSaidIn(unknown, true));
   // Load for the neighbours never makes anybody an agent by itself.
   assertEquals(agentSaidIn(said(PASS(LOAD, 'my store')), true), null);
});
