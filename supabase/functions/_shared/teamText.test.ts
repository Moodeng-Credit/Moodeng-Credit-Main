// deno test supabase/functions/_shared/teamText.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { cutRich, richText } from './teamText.ts';

const marked = (r: ReturnType<typeof richText>) => r.entities.map((e) => r.text.slice(e.offset, e.offset + e.length));

Deno.test('a link after an emoji points at the right name', () => {
   const r = richText([{ text: '🔴 LATE', bold: true }, '\n👩‍🌾 3d · ', { text: 'Ana Cruz', url: 'https://example.com/a' }, ' · 🇮🇩 ', { text: 'Bén 🙂', url: 'https://example.com/b' }]);
   assertEquals(r.text, '🔴 LATE\n👩‍🌾 3d · Ana Cruz · 🇮🇩 Bén 🙂');
   assertEquals(marked(r), ['🔴 LATE', 'Ana Cruz', 'Bén 🙂']);
   assertEquals(r.entities[0], { type: 'bold', offset: 0, length: 7 });
   assertEquals(r.entities[1].url, 'https://example.com/a');
});

Deno.test('no words or no address: plain text', () => {
   assertEquals(richText(['a ', { text: '', url: 'https://example.com' }, { text: 'Ana', url: '' }]), { text: 'a Ana', entities: [] });
});

Deno.test('cut at a line end, and what falls past the cut is gone', () => {
   const r = richText([{ text: 'Head', bold: true }, '\n', { text: 'Ana', url: 'u1' }, '\n', { text: 'Ben Reyes', url: 'u2' }]);
   assertEquals(cutRich(r, 100), r);
   const cut = cutRich(r, 13);
   assertEquals(cut.text, 'Head\nAna\n…');
   assertEquals(marked(cut), ['Head', 'Ana']);
   // The line ends exactly at the limit
   assertEquals(cutRich(r, 10).text, 'Head\nAna\n…');
   assertEquals(cutRich(r, 9).text, 'Head\n…');
   // One long line: the bold is shortened, no emoji is cut in half
   const long = cutRich(richText([{ text: 'ab🙂🙂🙂', bold: true }]), 7);
   assertEquals(long.text, 'ab🙂…');
   assertEquals(marked(long), ['ab🙂']);
   assert(long.text.length <= 7);
});
