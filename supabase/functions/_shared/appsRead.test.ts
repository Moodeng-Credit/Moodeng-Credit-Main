// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/appsRead.test.ts
// EVIDENCE apps recording: the small reader's prompt, parser and the code check of its grouping. Games are never
// betting. Made-up apps and people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   APPS_LIST_MAX,
   APPS_NAME_MAX,
   APPS_SYSTEM,
   APPS_VALUE_MAX,
   appsEvidenceValue,
   appsIntakeRead,
   appsOk,
   KNOWN_GAMES,
   listGroupOf,
   normalizeApps,
   reclassifyApps
} from './appsRead.ts';
import { GAMBLING_SEED, LENDER_SEED, matchGambling } from './intakeInterviewSignals.ts';

const LISTS = { merchants: GAMBLING_SEED, lenders: LENDER_SEED };

Deno.test('the prompt says games are never betting and asks for the fixed shape', () => {
   assert(APPS_SYSTEM.includes('A game is NEVER betting'));
   for (const k of ['is_app_screens', 'quality', 'banks_wallets', 'lending', 'betting', 'games', 'other_count'])
      assert(APPS_SYSTEM.includes(`"${k}"`), k);
   assert(APPS_SYSTEM.includes('Mobile Legends') && APPS_SYSTEM.includes('Codashop'));
});

Deno.test('the parser keeps games and betting apart, drops unknown keys, caps lists and names', () => {
   const long = 'A'.repeat(80);
   const r = normalizeApps({
      is_app_screens: true,
      quality: 'ok',
      banks_wallets: ['GCash', 'Maya', ' BDO  Pay ', 'GCash', 7, null, long],
      lending: ['Tala'],
      betting: ['BingoPlus'],
      games: ['Mobile Legends', 'Roblox', 'BingoPlus'],
      other_count: '23',
      extra_key: 'ignored'
   });
   assertEquals(r.betting, ['BingoPlus']);
   assertEquals(r.games, ['Mobile Legends', 'Roblox']);
   assertEquals(r.banks_wallets, ['GCash', 'Maya', 'BDO Pay', 'A'.repeat(APPS_NAME_MAX)]);
   assertEquals(r.other_count, 23);
   assertEquals(Object.keys(r).sort(), ['banks_wallets', 'betting', 'games', 'is_app_screens', 'lending', 'other_count', 'quality']);
   const many = normalizeApps({ is_app_screens: true, quality: 'ok', games: Array.from({ length: 50 }, (_, i) => `Game ${i}`) });
   assertEquals(many.games.length, APPS_LIST_MAX);
});

Deno.test('odd replies are safe: not app screens, unknown quality, nothing at all', () => {
   assertEquals(normalizeApps(null), {
      is_app_screens: false,
      quality: 'not_home_screen',
      banks_wallets: [],
      lending: [],
      betting: [],
      games: [],
      other_count: 0
   });
   assertEquals(normalizeApps({ is_app_screens: true, quality: 'great' }).quality, 'ok');
   assertEquals(normalizeApps({ is_app_screens: 'yes', quality: 'ok' }).quality, 'not_home_screen');
   assertEquals(normalizeApps({ is_app_screens: true, quality: 'too_fast', other_count: -4 }).other_count, 0);
   assert(appsOk(normalizeApps({ is_app_screens: true, quality: 'ok' })));
   for (const q of ['too_fast', 'looks_edited', 'not_home_screen']) assert(!appsOk(normalizeApps({ is_app_screens: true, quality: q })), q);
});

Deno.test('code checks the grouping: a game on the betting list by the AI goes back to games; a betting name goes to betting', () => {
   const { read, moved } = reclassifyApps(
      normalizeApps({
         is_app_screens: true,
         quality: 'ok',
         banks_wallets: ['GCash', 'Tala'],
         betting: ['Mobile Legends: Bang Bang', 'Codashop'],
         games: ['BINGO PLUS', 'Roblox', 'Call of Duty'],
         lending: []
      }),
      LISTS
   );
   assertEquals(read.betting, ['BINGO PLUS']);
   assertEquals(read.games, ['Mobile Legends: Bang Bang', 'Codashop', 'Roblox', 'Call of Duty']);
   assertEquals(read.lending, ['Tala']);
   assertEquals(read.banks_wallets, ['GCash']);
   assertEquals(moved.length, 4);
});

Deno.test('the known games list never matches the betting list, and common games and banks are not betting', () => {
   for (const g of KNOWN_GAMES) assertEquals(matchGambling(g, GAMBLING_SEED), null, g);
   for (const g of ['Mobile Legends: Bang Bang', 'Garena Free Fire', 'PUBG MOBILE', 'Genshin Impact', 'Steam', 'Codashop', 'Roblox'])
      assertEquals(listGroupOf(g, LISTS), 'games', g);
   for (const b of ['GCash', 'Maya', 'GoTyme', 'BDO', 'BPI', 'UnionBank', 'SeaBank', 'ShopeePay', 'GrabPay', 'Palawan Pay', 'Metrobank'])
      assertEquals(listGroupOf(b, LISTS), null, b);
   for (const b of ['BingoPlus', 'ArenaPlus', 'OKBet', 'Casino Plus', 'PCSO Lotto']) assertEquals(listGroupOf(b, LISTS), 'betting', b);
   for (const l of ['Tala', 'JuanHand', 'Digido', 'BillEase', 'Home Credit']) assertEquals(listGroupOf(l, LISTS), 'lending', l);
});

Deno.test('the read the phone gets: status, readable and quality only, never a group, a name or a count', () => {
   const r = normalizeApps({
      is_app_screens: true,
      quality: 'ok',
      betting: ['BingoPlus'],
      banks_wallets: ['GCash'],
      games: ['Roblox'],
      other_count: 9
   });
   const out = appsIntakeRead('t/intake-apps-1.mp4', r);
   assertEquals(out, {
      path: 't/intake-apps-1.mp4',
      status: 'read',
      readable: true,
      doc_type: 'apps',
      monthly_php: null,
      period_days: null,
      currency: null,
      warnings: [],
      apps: { quality: 'ok' }
   });
   const text = JSON.stringify(out);
   for (const word of ['BingoPlus', 'GCash', 'Roblox', 'betting', 'banks', 'games', 'lending', 'count']) assert(!text.includes(word), word);
   assertEquals(appsIntakeRead('p', normalizeApps({ is_app_screens: true, quality: 'too_fast' })).status, 'unreadable');
   assertEquals(appsIntakeRead('p', null, { failed: true }), {
      ...appsIntakeRead('p', null, { failed: true }),
      status: 'failed',
      readable: false,
      apps: { quality: null }
   });
});

Deno.test('the team row: groups and counts apart, games never betting, fallback named, trimmed under the cap', () => {
   const r = normalizeApps({
      is_app_screens: true,
      quality: 'ok',
      betting: ['BingoPlus'],
      games: ['Roblox'],
      banks_wallets: ['GCash', 'Maya'],
      other_count: 12
   });
   const v = appsEvidenceValue({
      via: 'recording',
      read: r,
      paths: ['t/intake-apps-1.mp4'],
      readOn: '2026-12-07',
      model: 'gemini-x',
      bytes: 1234
   });
   assertEquals(v.status, 'read');
   assertEquals(v.betting, ['BingoPlus']);
   assertEquals(v.games, ['Roblox']);
   assertEquals(v.counts, { banks_wallets: 2, lending: 0, betting: 1, games: 1, other: 12 });
   assertEquals([v.via, v.path, v.model, v.bytes, 'paths' in v], ['recording', 't/intake-apps-1.mp4', 'gemini-x', 1234, false]);
   const shots = appsEvidenceValue({
      via: 'screenshots',
      read: null,
      failed: true,
      paths: ['a/1.jpg', 'a/2.jpg'],
      readOn: '2026-12-07',
      model: null
   });
   assertEquals([shots.status, shots.paths], ['failed', ['a/1.jpg', 'a/2.jpg']]);
   const big = (p: string) => Array.from({ length: 30 }, (_, i) => `${p} ${'x'.repeat(30)} ${i}`);
   const full = normalizeApps({
      is_app_screens: true,
      quality: 'ok',
      banks_wallets: big('Bank'),
      lending: big('Loan'),
      betting: big('Bet'),
      games: big('Game')
   });
   const fv = appsEvidenceValue({ via: 'recording', read: full, paths: ['p'], readOn: '2026-12-07', model: 'm' });
   assert(JSON.stringify(fv).length <= APPS_VALUE_MAX);
   assertEquals((fv.betting as string[]).length, 30);
   assertEquals((fv.counts as Record<string, number>).games, 30);
});
