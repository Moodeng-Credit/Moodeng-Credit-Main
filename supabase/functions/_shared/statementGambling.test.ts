import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { GAMBLING_SEED } from './intakeInterviewSignals.ts';
import { plainRedFlags } from './preScreeningAsk.ts';
import {
   aiLineHits,
   benchScore,
   chunk,
   cleanLine,
   gamblingInLines,
   gamblingMerchantsFrom,
   gamblingName,
   gamblingNotCheckedLine,
   gamblingRedFlag,
   keepEarlierGambling,
   salvageLines,
   scanForGambling,
   summarizeGambling,
   toAiLines
} from './statementGambling.ts';

// Lines shaped like a GCash PDF history (made up, no real account numbers).
const GCASH = [
   '2026-10-31 09:44 PM Payment to ArionPlay 1234567890123 120.00 0.52',
   '2026-11-01 11:06 PM Payment to Gamezone OLWP 1234567890123 811.00 0.52',
   '2026-11-01 11:21 PM Received GCash from Gamemaster Integrated Inc_GameZone FDS CI 1234567890123 160.00 160.52',
   '2026-11-02 08:20 AM Received GCash from PayMongo with account ending in 2824 and',
   '2026-11-02 09:00 AM Transfer from 09171234567 to 09181234567 1234567890123 610.00 80.52',
   '2026-11-03 07:10 PM Payment to BINGO PLUS 1234567890123 300.00 10.00',
   '2026-11-04 10:00 AM Payment to Puregold 1234567890123 450.00 5.00'
];

Deno.test('every listed gambling line in a GCash history is found, normal lines are not', () => {
   const hits = gamblingInLines(GCASH, GAMBLING_SEED);
   assertEquals(hits.length, 4);
   assertEquals(new Set(hits.map((h) => h.name)), new Set(['ArionPlay', 'GameZone', 'BingoPlus']));
   assert(
      hits.every((h) => !/\d{7,}/.test(h.line)),
      'account numbers are cut'
   );
});

Deno.test('a surname like Casiño/Casino is not a casino', () => {
   assertEquals(gamblingName('Account name: LARA MAE CASINO', GAMBLING_SEED, ['Lara Mae Casiño']), null);
   assertEquals(gamblingName('Payment to Casino Plus', GAMBLING_SEED, ['Lara Mae Casiño']), 'Casino Plus');
   assertEquals(gamblingName('Elizabeth Santos', GAMBLING_SEED), null);
});

Deno.test('red flag line names the sites, most lines first', () => {
   const g = summarizeGambling(gamblingInLines(GCASH, GAMBLING_SEED), { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   assertEquals(g.count, 4);
   assertEquals(gamblingRedFlag(g), '🎰 Gambling in their statement: GameZone ×2, ArionPlay, BingoPlus (4 lines)');
   assertEquals(gamblingRedFlag(summarizeGambling([], g.checked)), null);
});

Deno.test('gambling in the grade blocks auto ✅ (plain red flag)', () => {
   const gambling = summarizeGambling(gamblingInLines(GCASH, GAMBLING_SEED), { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   const flags = plainRedFlags({ answers: [], gambling } as never);
   assert(flags.some((f) => f.startsWith('🎰 Gambling')));
   assertEquals(
      plainRedFlags({ answers: [] } as never).some((f) => f.startsWith('🎰')),
      false
   );
});

Deno.test('AI lines: the list first, then lines only the AI calls betting; shops and gateways stay out', () => {
   const lines = toAiLines({
      lines: [
         { text: 'Cash In via BingoPlus', amount: 500, dir: 'out', betting: true, name: 'BingoPlus' },
         { text: 'Payment to NewCasinoSite PH', amount: 200, dir: 'out', betting: true, name: 'NewCasinoSite' },
         { text: 'Received from Starpay Corporation', amount: 511, dir: 'in', betting: false, name: null },
         { text: 'Payment to 7-Eleven', amount: 80, dir: 'out', betting: false, name: null },
         { text: '', amount: 1, dir: 'in', betting: true, name: 'x' }
      ]
   });
   assertEquals(lines.length, 4);
   const hits = aiLineHits(lines, GAMBLING_SEED, ['Juan Dela Cruz']);
   assertEquals(
      hits.map((h) => h.name),
      ['BingoPlus', 'NewCasinoSite']
   );
   assertEquals(toAiLines(null), []);
});

Deno.test('cleanLine cuts long numbers and spaces', () => {
   assertEquals(cleanLine('Payment   to  GameZone 1234567890123  811.00'), 'Payment to GameZone # 811.00');
});

Deno.test('a re-grade that cannot open the locked PDF keeps the earlier find', () => {
   const before = summarizeGambling(gamblingInLines(GCASH, GAMBLING_SEED), { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   const now = summarizeGambling([], { pdfs: 0, images: 0, lines: 0, skipped: 1 });
   assertEquals(keepEarlierGambling(now, before), before);
   assertEquals(keepEarlierGambling(null, before), before);
   const cleanNow = summarizeGambling([], { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   assertEquals(keepEarlierGambling(cleanNow, before), cleanNow);
   assertEquals(keepEarlierGambling(cleanNow, null), cleanNow);
});

Deno.test('the card says when the check could not run', () => {
   assertEquals(
      gamblingNotCheckedLine(summarizeGambling([], { pdfs: 0, images: 0, lines: 0, skipped: 1 })),
      '🎰 A locked PDF couldn’t be checked for gambling'
   );
   assert(
      gamblingNotCheckedLine(summarizeGambling([], { pdfs: 0, images: 0, lines: 0, skipped: 0 }, 'gemini 500'))?.includes('couldn’t read')
   );
   assertEquals(gamblingNotCheckedLine(summarizeGambling([], { pdfs: 1, images: 0, lines: 9, skipped: 0 })), null);
});

Deno.test('images without a Gemini key: not silently clean', async () => {
   const g = await scanForGambling({
      files: [{ name: 'a.jpg', mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) }],
      geminiKey: null,
      merchants: GAMBLING_SEED
   });
   assertEquals(g?.count, 0);
   assertEquals(g?.error, 'no Gemini key');
   assertEquals(await scanForGambling({ files: [], geminiKey: null, merchants: GAMBLING_SEED }), null);
   // …and it blocks auto ✅ like a find does (fail closed).
   assert(plainRedFlags({ answers: [], gambling: g } as never).some((f) => f.startsWith('🎰')));
});

Deno.test('a cut-off or broken AI reply still gives the lines it has', () => {
   const cut =
      '{"lines":[{"text":"Payment to OKBet","betting":true,"name":"OKBet"},{"text":"Payment to Jollibee","betting":false,"name":null},{"text":"Cash in via Bingo';
   assertEquals(
      salvageLines(cut).map((l) => l.text),
      ['Payment to OKBet', 'Payment to Jollibee']
   );
   const noComma = '{"lines":[{"text":"Payment to P1 GAMING" "betting":true,"name":"P1 Gaming"}]}';
   assertEquals(salvageLines(noComma), [{ text: 'Payment to P1 GAMING', amount: null, dir: null, betting: true, name: 'P1 Gaming' }]);
   assertEquals(salvageLines('nonsense'), []);
});

Deno.test('screenshots go in groups of two', () => {
   assertEquals(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
   assertEquals(chunk([], 2), []);
});

Deno.test('bench score', () => {
   const r = (id: string, expected: boolean, found: number) => ({
      id,
      expected,
      found,
      names: [],
      checked: null,
      error: null,
      ok: expected === found > 0
   });
   const s = benchScore([r('aaaaaaaa-1', true, 3), r('bbbbbbbb-1', true, 0), r('cccccccc-1', false, 0), r('dddddddd-1', false, 2)]);
   assertEquals(s, { caught: '1/2', false_alarms: '1/2', missed: ['bbbbbbbb'], wrongly_flagged: ['dddddddd'] });
});

Deno.test('gamblingMerchantsFrom: the stored list plus the seed; anything else = the seed', () => {
   assertEquals(gamblingMerchantsFrom(null), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom(undefined), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('not json'), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('[]'), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('{"a": 1}'), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('[" Lucky Test Bet ", "x", 7]'), [...new Set(['Lucky Test Bet', ...GAMBLING_SEED])]);
});
