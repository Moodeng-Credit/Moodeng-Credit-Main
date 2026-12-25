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
