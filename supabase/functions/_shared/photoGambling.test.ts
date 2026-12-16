// deno test --no-check -A supabase/functions/_shared/photoGambling.test.ts
// What the team is told about betting in a history sent as photos. Made-up files and names.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { bettingFound, bettingNotes, bettingView, type MarkedFile, notCheckedWords } from './photoGambling.ts';

const shot = (gambling?: MarkedFile['gambling'], problem: string | null = null): MarkedFile => ({ path: 'u/a.jpg', mime: 'image/jpeg', problem, gambling });
const say = (s: Parameters<typeof bettingView>[0]) => bettingNotes(bettingView(s));

Deno.test('clean: every photo read and nothing found, so ₱0 can be said', () => {
   assertEquals(say({ bet_total_php: 0, files: [shot({ ok: true }), shot({ ok: true })] }), { instead: null, more: [] });
   // A PDF with text has no mark and needs none.
   assertEquals(say({ bet_total_php: 0, files: [{ path: 'u/a.pdf', mime: 'application/pdf' }] }), { instead: null, more: [] });
});

Deno.test('failed read, or a photo from before this check: never ₱0', () => {
   assertEquals(say({ bet_total_php: 0, files: [shot({ ok: false })] }).instead, 'the photo couldn’t be checked for gambling');
   assertEquals(say({ bet_total_php: 0, files: [shot({ ok: true }), shot(), shot({ ok: false })] }).instead, '2 of 3 photos couldn’t be checked for gambling');
   // A scanned PDF has a mark, so it counts as photos too.
   assertEquals(bettingView({ files: [{ path: 'u/scan.pdf', mime: 'application/pdf', gambling: { ok: false } }] }).unchecked, 1);
});

Deno.test('found: a listed name is said, also when the amount was not read', () => {
   const v = bettingView({ bet_total_php: 0, bet_names: ['ArionPlay'], files: [shot({ ok: true, names: ['ArionPlay'] })] });
   assertEquals([bettingFound(v), v.maybe], [true, []]);
   assertEquals(bettingNotes(v), { instead: 'betting found: ArionPlay (amount not read)', more: [] });
   // With an amount the amount is said as before; what is still open comes after it.
   assertEquals(say({ bet_total_php: 900, bet_names: ['ArionPlay'], files: [shot({ ok: false })] }), { instead: null, more: ['the photo couldn’t be checked for gambling'] });
});

Deno.test('only the AI calls it betting: something to look at, not a find', () => {
   const v = bettingView({ bet_total_php: 0, files: [shot({ ok: true, ai: ['New Site'] })] });
   assertEquals([bettingFound(v), v.maybe], [false, ['New Site']]);
   assertEquals(bettingNotes(v).more, ['🎰 may be betting, please look: New Site']);
});

Deno.test('files that are not part of the history are not counted; a name on one is for the team', () => {
   const v = bettingView({ bet_total_php: 0, files: [shot(undefined, 'upload_failed'), shot({ ok: false }, 'unreadable'), shot({ ok: true, names: ['ArionPlay'] }, 'wrong_doc')] });
   assertEquals([v.photos, v.unchecked, v.maybe, notCheckedWords(v)], [0, 0, ['ArionPlay'], null]);
});

Deno.test('the risk check has counts instead of files', () => {
   assertEquals(say({ bet_total_php: 0, gambling_photos: 3, gambling_unchecked: 1, gambling_ai: ['New Site'] }), {
      instead: '1 of 3 photos couldn’t be checked for gambling',
      more: ['🎰 may be betting, please look: New Site']
   });
   assertEquals(say({ bet_total_php: 0 }), { instead: null, more: [] });
});
