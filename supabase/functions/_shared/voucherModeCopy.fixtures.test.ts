import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { spinReplyText } from './messengerSpinReply.ts';
import { repaidTimingLines, type RewardTiming } from './rewardTiming.ts';
import { gameInvite } from '../video-call-reminders/lib.ts';

// Vouchers mode must stay byte-identical (follow-up "voucher-mode-copy"): fixtures/voucher-mode-texts.json was
// written from the release (944d1362c) before any text changed. Every call here passes no mode = today's text.
const FIX = JSON.parse(await Deno.readTextFile(new URL('./fixtures/voucher-mode-texts.json', import.meta.url)));
const URL_ = 'https://moodeng.app/chomp?c=X';
const timing = (over: Partial<RewardTiming>): RewardTiming => ({
   heldHours: 40,
   termHours: 720,
   rewardFrom: '2026-12-01T00:00:00+08:00',
   zone: 'Asia/Manila',
   early: true,
   unlocked: false,
   ...over
});

Deno.test('vouchers mode fixtures: Messenger SPIN reply text', () => {
   assertEquals(spinReplyText(true), FIX['spinReplyText.campaign']);
   assertEquals(spinReplyText(false), FIX['spinReplyText.plain']);
});

Deno.test('vouchers mode fixtures: call reminder Shark Chomp line', () => {
   assertEquals(gameInvite(URL_, true), { text: FIX['gameInvite.on.text'], button: FIX['gameInvite.on.button'] });
   assertEquals(gameInvite(URL_, false), { text: FIX['gameInvite.off.text'], button: FIX['gameInvite.off.button'] });
});

Deno.test('vouchers mode fixtures: team Loan repaid timing lines', () => {
   assertEquals(repaidTimingLines(timing({}), '@maria'), FIX['repaidTimingLines.early']);
   assertEquals(repaidTimingLines(timing({ rewardFrom: null }), null), FIX['repaidTimingLines.earlyNoHandle']);
   assertEquals(repaidTimingLines(timing({ early: false, heldHours: 480 }), '@maria'), FIX['repaidTimingLines.onTime']);
});
