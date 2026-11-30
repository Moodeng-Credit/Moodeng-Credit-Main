// The server texts follow voucher_rewards exactly as the screens do: Pandesal wording only for people the
// server lists (voucher_rewards_view), the food voucher text otherwise and on any failure. Made-up ids.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { buildRepayRewardLine, buildRewardReply, type RepayRewardPreview } from './repayReward.ts';
import { loadRewardUnits, rewardUnitsFrom } from './voucherRewardsMode.ts';

const VIEW = { pandesal: ['u-p'], awards: { on_time: 10, streak_3: 15, streak_5: 25, streak_10: 50 } };
const earnNow: RepayRewardPreview = { current: 2, best: 2, nextStep: 3, toGo: 1, nextPhp: 50 };
const grow: RepayRewardPreview = { current: 2, best: 2, nextStep: 5, toGo: 3, nextPhp: 50 };
const svc = (answer: { data?: unknown; error?: unknown } | Error) =>
   ({ rpc: () => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)) }) as unknown as SupabaseClient;

Deno.test("vouchers mode (nobody listed): the reminder lines are exactly today's", () => {
   const units = rewardUnitsFrom(VIEW);
   const unit = units.get('u-v');
   assertEquals(unit, undefined);
   assertEquals(buildRepayRewardLine({ ...earnNow, unit }, 'final_reminder'), '🎁 Pay on time and get ₱50 food.');
   assertEquals(buildRepayRewardLine({ ...earnNow, unit }, 'due_today'), '🎁 Pay today and get ₱50 food.');
   assertEquals(buildRepayRewardLine({ ...grow, unit }, 'final_reminder'), '🔥 Pay on time to reach streak 3. ₱50 food at streak 5.');
   assertEquals(buildRepayRewardLine({ ...earnNow, unit }, 'final_reminder', 'fil'), '🎁 Magbayad on time at makakuha ng ₱50 food.');
});
Deno.test("pandesal mode (listed by the server): the screens' Pandesal amounts by streak step", () => {
   const unit = rewardUnitsFrom(VIEW).get('u-p');
   assertEquals(unit, { kind: 'pandesal', byStep: { 1: 10, 3: 15, 5: 25 } });
   assertEquals(buildRepayRewardLine({ ...earnNow, unit }, 'final_reminder'), '🎁 Pay on time and get 15 Pandesal.');
   assertEquals(buildRepayRewardLine({ ...earnNow, unit }, 'due_today'), '🎁 Pay today and get 15 Pandesal.');
   assertEquals(buildRepayRewardLine({ ...grow, unit }, 'final_reminder'), '🔥 Pay on time to reach streak 3. 25 Pandesal at streak 5.');
   assertEquals(buildRepayRewardLine({ ...earnNow, unit }, 'final_reminder', 'fil'), '🎁 Magbayad on time at makakuha ng 15 Pandesal.');
   // The Messenger "REWARD" answer carries the same line.
   const reply = buildRewardReply({
      streak: 2,
      rewardLine: buildRepayRewardLine({ ...earnNow, unit }, 'final_reminder'),
      owed: 11,
      dueLabel: 'tomorrow'
   });
   assertEquals(reply.includes('15 Pandesal') && !reply.includes('₱'), true);
   // An amount the server did not send: just "Pandesal", never a made-up number.
   assertEquals(
      buildRepayRewardLine({ ...earnNow, unit: { kind: 'pandesal', byStep: {} } }, 'final_reminder'),
      '🎁 Pay on time and get Pandesal.'
   );
});
Deno.test('any failure, a missing function or an odd answer: everyone keeps the food voucher text', async () => {
   assertEquals((await loadRewardUnits(svc({ data: null, error: { message: '42883 function does not exist' } }), ['u-p'])).size, 0);
   assertEquals((await loadRewardUnits(svc(new Error('down')), ['u-p'])).size, 0);
   assertEquals(rewardUnitsFrom('nonsense').size, 0);
   assertEquals(rewardUnitsFrom({ pandesal: 'u-p' }).size, 0);
   assertEquals((await loadRewardUnits(svc({ data: VIEW, error: null }), ['u-p', 'u-v'])).get('u-p')?.kind, 'pandesal');
   assertEquals((await loadRewardUnits(svc({ data: VIEW, error: null }), [])).size, 0);
});
