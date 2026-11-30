import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { gameInvite } from '../video-call-reminders/lib.ts';
import { spinReplyCard, spinReplyText } from './messengerSpinReply.ts';
import { repaidTimingLines, type RewardTiming, unlockRewardLines } from './rewardTiming.ts';
import { loadRewardUnits } from './voucherRewardsMode.ts';

// Voucher-mode follow-up: the server texts in BOTH modes and on a failed lookup. Vouchers mode (and every failure)
// must give the fixtures written before the change (fixtures/voucher-mode-texts.json); Pandesal mode never says food
// or voucher to a borrower.
const FIX = JSON.parse(await Deno.readTextFile(new URL('./fixtures/voucher-mode-texts.json', import.meta.url)));
const URL_ = 'https://moodeng.app/chomp?c=X';
const FOOD = /food|voucher|🎟️/i;
const timing = (over: Partial<RewardTiming>): RewardTiming => ({
   heldHours: 40,
   termHours: 720,
   rewardFrom: '2026-12-01T00:00:00+08:00',
   zone: 'Asia/Manila',
   early: true,
   unlocked: false,
   ...over
});
// A service client whose voucher_rewards_view answers `answer` (or fails).
const svc = (answer: unknown, fail: 'error' | 'throw' | null = null) => ({
   rpc: (fn: string, args: { p_users: string[] }) => {
      if (fail === 'throw') throw new Error('network down');
      if (fail === 'error') return Promise.resolve({ data: null, error: { message: 'function does not exist' } });
      assertEquals(fn, 'voucher_rewards_view');
      assert(Array.isArray(args.p_users));
      return Promise.resolve({ data: answer, error: null });
   }
});
const isPandesal = async (client: unknown, id: string) =>
   // deno-lint-ignore no-explicit-any
   (await loadRewardUnits(client as any, [id])).get(id)?.kind === 'pandesal';

Deno.test('extracted texts, vouchers mode = fixtures (SPIN card, /unlockreward lines)', () => {
   assertEquals(spinReplyCard('PAYDAY'), {
      title: FIX['spinCard.title'],
      button: { title: FIX['spinCard.button'], url: 'https://moodeng.app/spin/PAYDAY' }
   });
   assertEquals(spinReplyCard(null).button.url, 'https://moodeng.app/spin');
   assertEquals(unlockRewardLines.usage(), FIX['unlockReward.usage']);
   assertEquals(unlockRewardLines.result(['streak_3']), FIX['unlockReward.claimable']);
   assertEquals(unlockRewardLines.result([]), FIX['unlockReward.none']);
   // explicit vouchers mode = the same
   assertEquals(spinReplyText(true, false), FIX['spinReplyText.campaign']);
   assertEquals(gameInvite(URL_, true, false), { text: FIX['gameInvite.on.text'], button: FIX['gameInvite.on.button'] });
   assertEquals(repaidTimingLines(timing({}), '@maria', false), FIX['repaidTimingLines.early']);
});

Deno.test('pandesal mode: SPIN reply and card say Pandesal, never food', () => {
   const text = spinReplyText(true, true);
   assertEquals(text, '🎡 Your Moo-Spin is waiting! Read the post, answer 1 question, then spin for Pandesal.');
   assertEquals(spinReplyCard('PAYDAY', true).title, 'Moo-Spin 🎡 Free Pandesal prizes');
   assert(!FOOD.test(text) && !FOOD.test(spinReplyCard(null, true).title));
   assertEquals(spinReplyText(false, true), FIX['spinReplyText.plain']); // no prize named: unchanged
});

Deno.test('pandesal mode: the call reminder line (spin on); spin off = the plain invite in both modes', () => {
   const on = gameInvite(URL_, true, true);
   assertEquals(on.text, `🦈 While you wait: play Shark Chomp! Clear level 3 to win a Moo-Spin, with a chance at Pandesal 🥖 ${URL_}`);
   assertEquals(on.button, FIX['gameInvite.on.button']);
   assert(!FOOD.test(on.text));
   assertEquals(gameInvite(URL_, false, true), { text: FIX['gameInvite.off.text'], button: FIX['gameInvite.off.button'] });
});

Deno.test('pandesal mode: team lines (Loan repaid card, /unlockreward)', () => {
   const lines = repaidTimingLines(timing({}), '@maria', true);
   assertEquals(lines[0], FIX['repaidTimingLines.early'][0]);
   assertEquals(
      lines[1],
      'No streak Pandesal for this one (the usual on-time Pandesal still came). If they ask for it: /unlockreward @maria'
   );
   assertEquals(repaidTimingLines(timing({ early: false, heldHours: 480 }), '@maria', true), FIX['repaidTimingLines.onTime']);
   assert(!FOOD.test(unlockRewardLines.result([], true)));
   // a voucher still honoured (grandfathered) is still named as a voucher
   assertEquals(unlockRewardLines.result(['streak_3'], true), FIX['unlockReward.claimable']);
   assert(!FOOD.test(unlockRewardLines.usage(true)));
});

Deno.test('the per-person lookup: listed = Pandesal; not listed, an error, a throw, an odd answer = food (today)', async () => {
   assert(await isPandesal(svc({ pandesal: ['u1'], awards: {} }), 'u1'));
   assert(!(await isPandesal(svc({ pandesal: ['u2'], awards: {} }), 'u1')));
   assert(!(await isPandesal(svc(null, 'error'), 'u1')));
   assert(!(await isPandesal(svc(null, 'throw'), 'u1')));
   assert(!(await isPandesal(svc('nonsense'), 'u1')));
   // and what the senders then write on a failure is exactly today's text
   const failed = await isPandesal(svc(null, 'error'), 'u1');
   assertEquals(spinReplyText(true, failed), FIX['spinReplyText.campaign']);
   assertEquals(spinReplyCard(null, failed).title, FIX['spinCard.title']);
   assertEquals(gameInvite(URL_, true, failed).text, FIX['gameInvite.on.text']);
   assertEquals(repaidTimingLines(timing({}), '@maria', failed), FIX['repaidTimingLines.early']);
   assertEquals(unlockRewardLines.result([], failed), FIX['unlockReward.none']);
});
