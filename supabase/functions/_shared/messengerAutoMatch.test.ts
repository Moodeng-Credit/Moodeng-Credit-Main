import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { decideAutoMatch, handleLetters, nameMatchStrength, nameTokens, type OpenAttempt } from './messengerAutoMatch.ts';

const T0 = Date.parse('2026-09-15T06:22:25Z');
const min = 60 * 1000;

const lia: OpenAttempt = {
   code: 'MDNG-7E22BE',
   user_id: 'lia',
   created_at: '2026-09-15T06:22:25Z',
   names: ['lia santarosa', 'LIA M SANTARROSA', 'liasantarosa97@example.com', 'liasantarosa97-c4d2e8']
};

Deno.test('name helpers: accents, initials, digits and the username suffix', () => {
   assertEquals(nameTokens('Lia M. Santarrósa'), ['lia', 'santarrosa']);
   assertEquals(handleLetters('liasantarosa97-c4d2e8'), 'liasantarosa');
   assertEquals(handleLetters('liasantarosa97@example.com'), 'liasantarosa');
});

Deno.test('Lia: Facebook "Lia Santarrosa" vs app "lia santarosa" is a strong match', () => {
   assertEquals(nameMatchStrength('Lia Santarrosa', ['lia santarosa']), 'strong');
   // Even with only the run-together email handle to go on.
   assertEquals(nameMatchStrength('Lia Santarrosa', ['liasantarosa97@example.com']), 'strong');
});

Deno.test('first name only is weak; a different person is none', () => {
   assertEquals(nameMatchStrength('Lia Santos', lia.names), 'weak');
   assertEquals(nameMatchStrength('Marco Esteban Delfinado', lia.names), 'none');
   assertEquals(nameMatchStrength('', lia.names), 'none');
   // A one-word Facebook name can never be strong on tokens alone.
   assertEquals(nameMatchStrength('Lia', ['Lia Santarrosa']), 'weak');
});

Deno.test('short names must match exactly — "Ana" is not "Ava"', () => {
   assertEquals(nameMatchStrength('Ana Cruz', ['Ava Cruz']), 'weak');
});

Deno.test('decide: one strong match in the window → auto', () => {
   const d = decideAutoMatch('Lia Santarrosa', T0 + 20_000, [lia]);
   assertEquals(d, { kind: 'auto', attempt: lia });
});

Deno.test('decide: outside the 30-minute window → none', () => {
   assertEquals(decideAutoMatch('Lia Santarrosa', T0 + 31 * min, [lia]), { kind: 'none' });
   assertEquals(decideAutoMatch('Lia Santarrosa', T0 - 5 * min, [lia]), { kind: 'none' });
   // A little early is fine (clock skew).
   assertEquals(decideAutoMatch('Lia Santarrosa', T0 - 1 * min, [lia]).kind, 'auto');
});

Deno.test('decide: two strong matches → ask the team, never guess', () => {
   const twin = { ...lia, user_id: 'twin', code: 'MDNG-000001', names: ['Lia Santarrosa'] };
   const d = decideAutoMatch('Lia Santarrosa', T0 + min, [lia, twin]);
   assertEquals(d.kind, 'suggest');
   assertEquals(d.kind === 'suggest' ? d.attempts.map((a) => a.user_id) : [], ['lia', 'twin']);
});

Deno.test('decide: only weak matches → suggest; nobody → none', () => {
   assertEquals(decideAutoMatch('Lia Santos', T0 + min, [lia]).kind, 'suggest');
   assertEquals(decideAutoMatch('Pedro Reyes', T0 + min, [lia]), { kind: 'none' });
});

Deno.test('a typed name connects by itself only when most of both names fit', () => {
   assertEquals(nameMatchStrength('Maria Dela Cruz', ['Maria Dela Cruz']), 'strong');
   assertEquals(nameMatchStrength('Maria Cruz', ['Maria Lourdes Santos Cruz']), 'strong');
   assertEquals(nameMatchStrength('Jose San Juan', ['jose sanjuan', 'Jose San Juan']), 'strong');
   assertEquals(nameMatchStrength('Angelica Uy', ['angelica uy']), 'strong');
   // A shared surname with its particle is one word, not two.
   assertEquals(nameMatchStrength('Maria Dela Cruz', ['dela Cruz']), 'weak');
   assertEquals(nameMatchStrength('Jo Dela Cruz', ['dela cruz']), 'weak');
   assertEquals(nameMatchStrength('Dela Cruz', ['delacruz97@example.com']), 'weak');
   // Too many words, or too few of them the same.
   assertEquals(nameMatchStrength('Maria Cruz', ['Ana Maria Jose Santos Reyes Cruz']), 'weak');
   assertEquals(nameMatchStrength('Maria Cruz', ['Ana Maria Jose Reyes Cruz']), 'weak');
   // One word never counts twice.
   assertEquals(nameMatchStrength('Juan San Juan', ['Juan Reyes']), 'weak');
});

Deno.test('run-together names: close in length, or two words of the Facebook name inside', () => {
   assertEquals(nameMatchStrength('Lia Santarosa', ['liasantarosareyes-c4d2e8']), 'strong');
   assertEquals(nameMatchStrength('Lia Santarosa', ['joseliasantarosamariacruz']), 'weak');
   assertEquals(nameMatchStrength('Lia Mae Santarosa', ['maesantarosa@example.com']), 'strong');
   assertEquals(nameMatchStrength('Lia Santarosa', ['santarosa@example.com']), 'weak');
   // The mail address behind the @ is not part of a name.
   assertEquals(nameMatchStrength('Lia Example', ['lia@example.com']), 'weak');
});

Deno.test('the name on their ID counts as before', () => {
   assertEquals(nameMatchStrength('Maria Cruz', [], ['ANA MARIA JOSE SANTOS REYES CRUZ']), 'strong');
   const d = decideAutoMatch('Lia Santarrosa', T0 + min, [{ ...lia, names: ['Someone Else'], idNames: ['LIA M SANTARROSA'] }]);
   assertEquals(d.kind, 'auto');
});

Deno.test('decide: a loose typed name next to a real one does not stop the real one', () => {
   const loose = { ...lia, user_id: 'loose', code: 'MDNG-000002', names: ['Ana Lia Jose Reyes Cruz Santarrosa'] };
   const d = decideAutoMatch('Lia Santarrosa', T0 + min, [loose, lia]);
   assertEquals(d, { kind: 'auto', attempt: lia });
   assertEquals(decideAutoMatch('Lia Santarrosa', T0 + min, [loose]).kind, 'suggest');
});

Deno.test('typed names: one shared word in a longer name, or a text too long to be a name, is never enough', () => {
   assertEquals(nameMatchStrength('Santarosa', ['liasantarosa']), 'weak');
   assertEquals(nameMatchStrength('Santarosa', ['Santarosa']), 'strong');
   assertEquals(nameMatchStrength('Lia Santarosa', [`Lia Santarosa ${'@.'.repeat(5000)} `]), 'weak');
});
