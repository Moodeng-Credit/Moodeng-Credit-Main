import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type BotStage, type BotUserRow, borrowReply, borrowStep, botStage, loadBorrowSteps, loadNextStep, loadPerson, type LoanState, NO_LOANS, nextStepReply, withBookHere } from './botNextStep.ts';
import { fakeBotDb } from './testBotDb.ts';

const borrower = (over: Partial<BotUserRow> = {}): BotUserRow => ({
   user_role: 'borrower',
   wallet_address: '0x0000000000000000000000000000000000000001',
   messenger_verified_at: '2026-10-01T00:00:00Z',
   income_type: 'employed',
   ...over
});

Deno.test('stage follows the app journey', () => {
   assertEquals(botStage(null, false, 3), 'unlinked');
   assertEquals(botStage(borrower({ is_didit: 'ACTIVE' }), true, 3), 'verified');
   assertEquals(botStage(borrower({ user_role: 'lender' }), false, 3), 'lender');
   assertEquals(botStage(borrower({ wallet_address: null }), true, 3), 'wallet');
   assertEquals(botStage(borrower({ messenger_verified_at: null }), true, 3), 'messenger');
   assertEquals(botStage(borrower({ income_type: null }), true, 3), 'about');
   assertEquals(botStage(borrower(), true, 3), 'book_call');
   assertEquals(botStage(borrower({ loan_access_status: 'pending' }), true, 3), 'call_booked');
   assertEquals(botStage(borrower(), false, 3), 'apply');
   assertEquals(botStage(borrower({ didit_submitted_at: '2026-10-20T00:00:00Z' }), false, 3), 'id_processing');
   assertEquals(botStage(borrower({ didit_id_status: 'In Review' }), false, 3), 'id_review');
   assertEquals(botStage(borrower({ didit_id_status: 'Abandoned' }), false, 3), 'id_unfinished');
   assertEquals(botStage(borrower({ didit_id_status: 'Declined' }), false, 2), 'id_declined');
   assertEquals(botStage(borrower({ didit_id_status: 'Declined' }), false, 0), 'id_no_tries');
   assertEquals(botStage(borrower({ didit_id_status: 'Duplicate' }), false, 3), 'id_duplicate');
});

const STAGES: BotStage[] = [
   'unlinked', 'lender', 'wallet', 'messenger', 'about', 'answers_wait', 'book_call', 'call_booked', 'apply',
   'id_processing', 'id_review', 'id_unfinished', 'id_declined', 'id_no_tries', 'id_duplicate', 'verified'
];

Deno.test('every reply fits Messenger limits, in both languages, with language links', () => {
   for (const stage of STAGES) {
      for (const locale of ['en', 'fil'] as const) {
         const r = nextStepReply(stage, locale, 'Maria', 2);
         assert(r.text.length <= 640, `${stage}/${locale} text is ${r.text.length} chars`);
         assert(r.text.startsWith('Hi Maria!'), `${stage}/${locale} greets by name`);
         assert(r.buttons.length <= 3);
         for (const b of r.buttons) {
            assert(b.title.length <= 20, `${stage}/${locale} button "${b.title}" is too long`);
            assert(b.url.includes(`lang=${locale}`), `${stage}/${locale} ${b.url} lacks lang`);
         }
      }
   }
});

Deno.test('no greeting without a name', () => {
   assert(nextStepReply('apply', 'en').text.startsWith('🎉'));
});

const active: LoanState = { requested: false, active: { owed: 16.5, due: '2026-10-30T00:00:00Z', timeZone: 'Asia/Manila' }, repaidCount: 1 };

Deno.test('borrow step skips what they have done', () => {
   assertEquals(borrowStep('about', NO_LOANS), 2);
   assertEquals(borrowStep('call_booked', NO_LOANS), 3);
   assertEquals(borrowStep('id_review', NO_LOANS), 4);
   assertEquals(borrowStep('verified', NO_LOANS), 4);
   assertEquals(borrowStep('verified', { ...NO_LOANS, requested: true }), 5);
   assertEquals(borrowStep('verified', active), 6);
   assertEquals(borrowStep('verified', { ...NO_LOANS, repaidCount: 2 }), 7);
});

Deno.test('borrow checklist ticks done steps and points at the current one', () => {
   const r = borrowReply('book_call', NO_LOANS, 'en', 'Maria');
   assert(r.text.startsWith('Hi Maria! '));
   assert(r.text.includes('✅ Sign up') && r.text.includes('👉 3. 15-min video call') && r.text.includes('▫️ 4.'));
   assertEquals(r.buttons[0].title, 'Book your call');
   const repay = borrowReply('verified', active, 'en', 'Maria');
   assert(repay.text.includes('pay back $16.50 by Oct 30'), repay.text);
   assert(repay.buttons[0].url.includes('/repay?lang=en'));
   const fresh = borrowReply('unlinked', NO_LOANS, 'fil', 'Juan');
   assert(fresh.imageUrl?.endsWith('how-to-borrow-fil.png'));
});

Deno.test('every borrow reply fits Messenger limits', () => {
   const states: LoanState[] = [NO_LOANS, { ...NO_LOANS, requested: true }, active, { ...NO_LOANS, repaidCount: 3 }];
   for (const stage of STAGES) {
      for (const loans of states) {
         for (const locale of ['en', 'fil'] as const) {
            const r = borrowReply(stage, loans, locale, 'Maria', 2);
            assert(r.text.length <= 640, `${stage}/${locale} borrow text is ${r.text.length} chars`);
            assert(r.cardTitle.length <= 80);
            for (const b of r.buttons) assert(b.title.length <= 20 && b.url.includes(`lang=${locale}`), `${stage}/${locale} ${b.title} ${b.url}`);
         }
      }
   }
});

Deno.test('withBookHere: the BOOK line goes just above "Type menu to go back"', () => {
   const r = withBookHere(nextStepReply('book_call', 'en'), 'en');
   const i = r.text.indexOf('type BOOK'), j = r.text.indexOf('Type "menu"');
   assertEquals(i > 0 && j > i, true);
   assertEquals(withBookHere(nextStepReply('book_call', 'fil'), 'fil').text.includes('i-type lang ang BOOK'), true);
});

Deno.test('botStage: a rejected borrower gets no borrower steps', () => {
   const user = { wallet_address: '0xabc', loan_access_status: 'rejected', income_type: 'salaried', messenger_verified_at: 'x' };
   assertEquals(botStage(user, true, 0), 'rejected');
   assertEquals(botStage({ ...user, user_role: 'lender' }, true, 0), 'lender');
   const reply = nextStepReply('rejected', 'en');
   assertEquals(reply.buttons.length, 0);
   assertEquals(borrowReply('rejected', NO_LOANS, 'en').buttons.length, 0);
});

// ── wallet last (walletLast.ts) ─────────────────────────────────────────────────────────────────────────────────────

const noWallet = (over: Partial<BotUserRow> = {}) => borrower({ wallet_address: null, ...over });
const WALLET = /wallet/i;

Deno.test('wallet last: no wallet is no step, she is where she would be with one', () => {
   const people: [Partial<BotUserRow>, boolean][] = [
      [{}, true],
      [{ messenger_verified_at: null }, true],
      [{ messenger_verified_at: null, whatsapp_verified_at: '2026-10-01T00:00:00Z' }, true],
      [{ income_type: null }, true],
      [{ loan_access_status: 'pending' }, true],
      [{ loan_access_status: 'approved' }, false],
      [{ didit_id_status: 'In Review' }, false],
      [{ didit_submitted_at: '2026-10-20T00:00:00Z' }, false]
   ];
   for (const [over, gated] of people) {
      assertEquals(botStage(noWallet(over), gated, 3), 'wallet');
      assertEquals(botStage(noWallet(over), gated, 3, true), botStage(borrower(over), gated, 3));
   }
   // Lenders and people we turned down: the same either way.
   assertEquals(botStage(noWallet({ user_role: 'lender' }), true, 3, true), 'lender');
   assertEquals(botStage(noWallet({ loan_access_status: 'rejected' }), true, 3, true), 'rejected');
});

Deno.test('wallet last: no reply names the wallet, and every one still fits Messenger', () => {
   const states: LoanState[] = [NO_LOANS, { ...NO_LOANS, requested: true }, active, { ...NO_LOANS, repaidCount: 3 }];
   for (const stage of STAGES.filter((s) => s !== 'wallet'))
      for (const locale of ['en', 'fil'] as const) {
         const texts = [nextStepReply(stage, locale, 'Maria', 2, true), ...states.map((s) => borrowReply(stage, s, locale, 'Maria', 2, true))];
         for (const r of texts) {
            assert(!WALLET.test(JSON.stringify(r)), `${stage}/${locale}: ${r.text}`);
            assert(r.text.length <= 640);
         }
      }
});

Deno.test('switch off: the words are the ones of before', () => {
   const has = (text: string, part: string) => assert(text.includes(part), text);
   has(nextStepReply('wallet', 'en').text, '📍 Your next step (1 of 3): set up your wallet. It takes a few seconds, and your loan arrives there.');
   has(nextStepReply('wallet', 'fil').text, '📍 Susunod mong hakbang (1 sa 3): i-set up ang wallet mo. Ilang segundo lang, at doon papasok ang loan mo.');
   has(nextStepReply('unlinked', 'en').text, '2. In the app: set up your wallet → connect Messenger → tell us about you → book a 15-min video call.\n3. After');
   has(nextStepReply('unlinked', 'fil').text, '2. Sa app: i-set up ang wallet → i-connect ang Messenger → magkuwento tungkol sa iyo → mag-book ng 15-min video call.\n3. Pag');
   has(nextStepReply('messenger', 'en').text, '(2 of 3): connect Messenger');
   has(nextStepReply('about', 'fil').text, '(2 sa 3): magkuwento');
   has(nextStepReply('book_call', 'en').text, '(3 of 3): book your 15-min video call');
   has(borrowReply('wallet', NO_LOANS, 'en').text, '👉 2. Set up your wallet, connect Messenger, tell us about you');
   has(borrowReply('wallet', NO_LOANS, 'en').text, 'Now: set up your wallet. It takes a few seconds.');
   has(borrowReply('book_call', NO_LOANS, 'fil').text, '✅ I-set up ang wallet, i-connect ang Messenger, magkuwento tungkol sa iyo');
});

Deno.test('switch on: the same replies without the wallet', () => {
   const has = (text: string, part: string) => assert(text.includes(part), text);
   has(nextStepReply('unlinked', 'en', null, 0, true).text, '2. In the app: connect Messenger → tell us about you → book a 15-min video call.');
   has(nextStepReply('unlinked', 'fil', null, 0, true).text, '2. Sa app: i-connect ang Messenger → magkuwento tungkol sa iyo → mag-book');
   has(nextStepReply('messenger', 'en', null, 0, true).text, '(1 of 2): connect Messenger');
   has(nextStepReply('about', 'fil', null, 0, true).text, '(1 sa 2): magkuwento');
   has(nextStepReply('book_call', 'en', null, 0, true).text, '(2 of 2): book your 15-min video call');
   has(borrowReply('about', NO_LOANS, 'en', null, 0, true).text, '👉 2. Connect Messenger, tell us about you');
   has(borrowReply('about', NO_LOANS, 'fil', null, 0, true).text, '👉 2. I-connect ang Messenger, magkuwento tungkol sa iyo');
});

Deno.test('a person read from the database: switch off, on, down, and the Indonesia track', async () => {
   const user = { ...noWallet(), id: 'u', is_test: false, display_name: 'Maria Santos' };
   const bot = { messenger_booking_bot: 'on' };
   const off = fakeBotDb({ user, gated: true, settings: bot });
   const was = await loadNextStep(off.svc, 'c', 'en');
   assertEquals(was.stage, 'wallet');
   assert(!was.reply.text.includes('type BOOK'));
   assertEquals(off.reads.filter((r) => r.endsWith(':wallet_last')).length, 1);

   const on = { ...bot, wallet_last: 'on' };
   const now = await loadNextStep(fakeBotDb({ user, gated: true, settings: on }).svc, 'c', 'en');
   assertEquals(now.stage, 'book_call');
   assert(now.reply.text.includes('type BOOK') && !WALLET.test(JSON.stringify(now.reply)));
   const steps = await loadBorrowSteps(fakeBotDb({ user, gated: true, settings: on }).svc, 'c', 'fil');
   assert(steps.reply.text.includes('👉 3. 15-min video call') && !WALLET.test(JSON.stringify(steps.reply)));
   // Nobody yet: the sign-up words.
   assert(!WALLET.test((await loadNextStep(fakeBotDb({ settings: on }).svc, 'c', 'en')).reply.text));

   assertEquals((await loadNextStep(fakeBotDb({ user, gated: true, settings: on, settingsDown: true }).svc, 'c', 'en')).stage, 'wallet');
   const indo = await loadPerson(fakeBotDb({ user: { ...user, market: 'ID' }, gated: true, settings: on }).svc, 'c', 'en');
   assertEquals([indo.stage, indo.walletLast], ['wallet', false]);
});

// ── the interview is with the team (interviewWait.ts) ───────────────────────────────────────────────────────────────

Deno.test('interview sent, no yes or no yet: "the team is looking at your answers", never the call or the wallet', async () => {
   const user = { ...borrower(), id: 'u', is_test: false, prescreen_path: true };
   const sent = { status: 'graded', team_decision: null };
   for (const wallet_last of ['off', 'on'])
      for (const wallet_address of [null, '0x1'])
         for (const locale of ['en', 'fil'] as const) {
            const db = () => fakeBotDb({ user: { ...user, wallet_address }, gated: true, interview: sent, settings: { wallet_last, prescreen: 'on', messenger_booking_bot: 'on' } }).svc;
            const next = await loadNextStep(db(), 'c', locale);
            assertEquals(next.stage, 'answers_wait');
            assert(next.reply.text.includes(locale === 'en' ? 'The team is looking at your answers. We’ll message you on Messenger' : 'Tinitingnan na ng team ang mga sagot mo.'));
            assert(next.reply.buttons[0].url.includes('/screen?lang='));
            const steps = await loadBorrowSteps(db(), 'c', locale);
            assert(steps.reply.text.includes('👉 2. ') && steps.reply.text.includes('▫️ 3. 15-min video call'));
            for (const text of [next.reply.text, steps.reply.text.split('\n\n').slice(2).join()]) assert(!/BOOK|book|wallet/.test(text), text);
         }
});

Deno.test('passed, turned down, a call booked, nothing sent, not on the path, switched off or down: as before', async () => {
   const user = { ...borrower(), id: 'u', is_test: false, prescreen_path: true };
   const on = { prescreen: 'on', messenger_booking_bot: 'on' };
   const sent = { status: 'graded', team_decision: null as string | null };
   const stage = async (over: Record<string, unknown>, db: Parameters<typeof fakeBotDb>[0] = {}) =>
      (await loadNextStep(fakeBotDb({ user: { ...user, ...over }, gated: true, settings: on, interview: sent, ...db }).svc, 'c', 'en')).stage;
   assertEquals(await stage({}), 'answers_wait');
   assertEquals(await stage({}, { interview: { ...sent, team_decision: 'good' } }), 'book_call');
   assertEquals(await stage({}, { interview: { ...sent, team_decision: 'not_fit' } }), 'book_call');
   assertEquals(await stage({ loan_access_status: 'rejected' }), 'rejected');
   assertEquals(await stage({ loan_access_status: 'pending' }), 'call_booked');
   assertEquals(await stage({}, { interview: undefined }), 'book_call');
   assertEquals(await stage({ income_type: null }, { interview: undefined }), 'about');
   assertEquals(await stage({ prescreen_path: false }), 'book_call');
   assertEquals(await stage({ messenger_verified_at: null }), 'messenger');
   assertEquals(await stage({}, { gated: false }), 'apply');
   assertEquals(await stage({}, { settings: { ...on, prescreen: 'off' } }), 'book_call');
   assertEquals(await stage({}, { interviewDown: true }), 'book_call');
   assertEquals(await stage({ user_role: 'lender' }), 'lender');
   const passed = await loadNextStep(fakeBotDb({ user, gated: true, settings: on, interview: { ...sent, team_decision: 'good' } }).svc, 'c', 'en');
   assert(passed.reply.text.includes('book your 15-min video call') && passed.reply.text.includes('type BOOK'));
});
