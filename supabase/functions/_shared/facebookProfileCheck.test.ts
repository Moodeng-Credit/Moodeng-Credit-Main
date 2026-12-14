import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { contactPhotoUrl, hasNonLatinLetters, nameFlags, rejectingFlags, splitFacebookName } from './facebookProfileCheck.ts';

Deno.test('nameFlags: a normal name passes', () => {
   assertEquals(nameFlags('Maria', 'Santos'), []);
   assertEquals(nameFlags('Juan Miguel', 'dela Cruz'), []);
   assertEquals(nameFlags('Ana', 'de los Santos'), []);
   assertEquals(nameFlags('Mary-Ann', "O'Neil"), []);
});

Deno.test('nameFlags: missing or fake last name', () => {
   assertEquals(nameFlags('Maria', ''), ['no_last_name']);
   assertEquals(nameFlags('Maria', '.'), ['no_last_name']);
   assertEquals(nameFlags('Maria', 'S'), ['no_last_name']);
   assertEquals(nameFlags('Maria', 'Maria'), ['no_last_name']);
});

Deno.test('nameFlags: not capitalised', () => {
   assertEquals(nameFlags('claire', 'Santos'), ['lowercase_name']);
   assertEquals(nameFlags('Claire', 'santos'), ['lowercase_name']);
   assertEquals(nameFlags('claire', ''), ['no_last_name', 'lowercase_name']);
});

Deno.test('nameFlags: no name from SendPulse flags nothing', () => {
   assertEquals(nameFlags('', ''), []);
});

Deno.test('splitFacebookName: falls back to the full name', () => {
   assertEquals(splitFacebookName({ name: 'Maria Clara Santos' }), { first: 'Maria', last: 'Clara Santos' });
   assertEquals(splitFacebookName({ first_name: 'Maria', last_name: null }), { first: 'Maria', last: '' });
});

Deno.test('contactPhotoUrl: finds the picture field', () => {
   assertEquals(contactPhotoUrl({ id: 'c', channel_data: { profile_pic: 'https://x.test/p.jpg' } as never }), 'https://x.test/p.jpg');
   assertEquals(contactPhotoUrl({ id: 'c', channel_data: { name: 'A' } }), null);
   assertEquals(contactPhotoUrl(null), null);
});

Deno.test('rejectingFlags: one name alone never rejects (2026-11-23)', () => {
   assertEquals(rejectingFlags(nameFlags('Maria', '')), []);
   assertEquals(rejectingFlags(['no_last_name']), []);
   assertEquals(rejectingFlags(['no_last_name', 'lowercase_name']), ['lowercase_name']);
   assertEquals(rejectingFlags(['no_photo', 'no_last_name']), ['no_photo']);
});

Deno.test('nameFlags: a name not in English letters rejects (2026-12-03)', () => {
   assertEquals(nameFlags('Иван', 'Петров'), ['non_latin_name']);
   assertEquals(nameFlags('タロウ', 'ヤマダ'), ['non_latin_name']);
   assertEquals(nameFlags('علي', 'حسن'), ['non_latin_name']);
   assertEquals(nameFlags('Maria', 'Сантос'), ['non_latin_name']);
   assertEquals(rejectingFlags(nameFlags('Иван', 'Петров')), ['non_latin_name']);
});

Deno.test('hasNonLatinLetters: accents, fancy fonts, emoji and dots pass', () => {
   assertEquals(hasNonLatinLetters('José Peñaflor'), false);
   assertEquals(hasNonLatinLetters('Nguyễn Thị'), false);
   assertEquals(hasNonLatinLetters('𝐌𝐚𝐫𝐢𝐚 𝐒𝐚𝐧𝐭𝐨𝐬'), false);
   assertEquals(hasNonLatinLetters('Ⓜⓐⓡⓘⓐ'), false);
   assertEquals(hasNonLatinLetters('Maria 🌸 Santos.'), false);
   assertEquals(hasNonLatinLetters('Иван'), true);
});
