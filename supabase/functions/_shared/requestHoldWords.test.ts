import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { holdCardNote, holdWords } from './requestHoldWords.ts';

// Reasons the new-request card has no longer note for (index.ts has its own for the rest).
const REASONS = ['no_show', 'rebooked', 'id_payout_in_progress', 'paid_scammer', 'team_hidden', 'risk_stop'];

Deno.test('only a missed call says they missed their call', () => {
   assertStringIncludes(holdCardNote('no_show'), 'missed their video call');
   for (const r of REASONS.filter((x) => x !== 'no_show')) assert(!/missed/.test(holdCardNote(r)), r);
});

Deno.test('every note is one line, not shown to lenders, and tags nobody', () => {
   for (const r of [...REASONS, 'brand_new_hold', null]) {
      const note = holdCardNote(r);
      assertStringIncludes(note, 'not shown to lenders');
      assert(note.startsWith('⏸ ') && note.endsWith('.\n\n') && note.trim().split('\n').length === 1, note);
      assert(!note.includes('@'), note);
   }
});

Deno.test('a reason nobody wrote words for shows its code and asks for a person', () => {
   assertEquals(holdCardNote('brand_new_hold'), '⏸ On hold, not shown to lenders: held (brand_new_hold), a person must look.\n\n');
   assertEquals(holdCardNote(null), '⏸ On hold, not shown to lenders: held (no reason saved), a person must look.\n\n');
   assertEquals(holdWords('toString').badge, 'Held: toString');
});
