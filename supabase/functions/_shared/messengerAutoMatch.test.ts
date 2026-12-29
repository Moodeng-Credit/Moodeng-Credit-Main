import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   decideAutoMatch,
   handleLetters,
   nameMatchStrength,
   nameTokens,
   type OpenAttempt,
   strongUnderOldRule
} from './messengerAutoMatch.ts';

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

Deno.test('decide: a loose typed name next to a closer one → ask the team, closer one first', () => {
   const loose = { ...lia, user_id: 'loose', code: 'MDNG-000002', names: ['Ana Lia Jose Reyes Cruz Santarrosa'] };
   const d = decideAutoMatch('Lia Santarrosa', T0 + min, [loose, lia]);
   assertEquals(d, { kind: 'suggest', attempts: [lia, loose] });
   assertEquals(decideAutoMatch('Lia Santarrosa', T0 + min, [loose]).kind, 'suggest');
});

Deno.test('typed names: one shared word in a longer name, or a text too long to be a name, is never enough', () => {
   assertEquals(nameMatchStrength('Santarosa', ['liasantarosa']), 'weak');
   assertEquals(nameMatchStrength('Santarosa', ['Santarosa']), 'strong');
   assertEquals(nameMatchStrength('Lia Santarosa', [`Lia Santarosa ${'@.'.repeat(5000)} `]), 'weak');
});

const typed = (user_id: string, name: string, secondsLater = 0): OpenAttempt => ({
   code: `MDNG-${user_id}`,
   user_id,
   created_at: new Date(T0 + secondsLater * 1000).toISOString(),
   names: [name]
});
const cards = (facebookName: string, attempts: OpenAttempt[]) => {
   const d = decideAutoMatch(facebookName, T0 + min, attempts);
   return d.kind === 'suggest' ? d.attempts.map((a) => a.user_id) : d.kind;
};

Deno.test('the old rule: any two words, or one run-together name inside the other', () => {
   assertEquals(strongUnderOldRule('Maria Dela Cruz', ['Dela Cruz']), true);
   assertEquals(strongUnderOldRule('Christian', ['Christian Reyes']), true);
   assertEquals(strongUnderOldRule('Maria Cruz', [], ['ANA MARIA SANTOS CRUZ']), true);
   assertEquals(strongUnderOldRule('Lia Santos', ['Lia Reyes']), false);
});

Deno.test('decide: the owner typed only part of their name, another account fits closer → cards for both', () => {
   const cases: Array<[facebook: string, owner: string, other: string]> = [
      ['Christian', 'Christian Reyes', 'Christian'],
      ['Maria Dela Cruz', 'Dela Cruz', 'Maria Dela Cruz'],
      ['Ana Maria Lourdes Santos Reyes', 'Ana Reyes', 'Maria Santos Reyes']
   ];
   for (const [facebook, owner, other] of cases) {
      assertEquals(nameMatchStrength(facebook, [owner]), 'weak');
      assertEquals(nameMatchStrength(facebook, [other]), 'strong');
      assertEquals(cards(facebook, [typed('owner', owner), typed('other', other)]), ['other', 'owner']);
   }
});

Deno.test('decide: one clear strong match still connects, also next to a weak one', () => {
   const owner = typed('owner', 'Maria Santos');
   assertEquals(decideAutoMatch('Maria Santos', T0 + min, [owner]), { kind: 'auto', attempt: owner });
   assertEquals(decideAutoMatch('Maria Santos', T0 + min, [typed('weak', 'Maria Lopez', 5), owner]), { kind: 'auto', attempt: owner });
});

Deno.test('decide: someone close but outside the window does not stop the match', () => {
   const owner = typed('owner', 'Maria Dela Cruz');
   assertEquals(decideAutoMatch('Maria Dela Cruz', T0 + min, [typed('gone', 'Dela Cruz', -31 * 60), owner]), {
      kind: 'auto',
      attempt: owner
   });
});

Deno.test('decide: strong only under the new rule never connects by itself', () => {
   const name = 'maes\u00e1ntarosa-abcdef';
   assertEquals(nameMatchStrength('Lia Mae Santarosa', [name]), 'strong');
   assertEquals(strongUnderOldRule('Lia Mae Santarosa', [name]), false);
   assertEquals(cards('Lia Mae Santarosa', [typed('new', name)]), ['new']);
});

Deno.test('decide: cards come new-strong first, then old-strong, then weak, newest code first in each', () => {
   const attempts = [
      typed('weak-old', 'Maria Lopez', 1),
      typed('weak-new', 'Maria Garcia', 50),
      typed('loose-old', 'Dela Cruz', 2),
      typed('loose-new', 'Dela Cruz', 40),
      typed('strong-old', 'Maria Dela Cruz', 3),
      typed('strong-new', 'Maria Dela Cruz', 30),
      typed('nobody', 'Pedro Reyes', 55)
   ];
   assertEquals(cards('Maria Dela Cruz', attempts), ['strong-new', 'strong-old', 'loose-new', 'loose-old', 'weak-new', 'weak-old']);
   // Two strong ones alone still ask.
   assertEquals(cards('Maria Dela Cruz', attempts.slice(4, 6)), ['strong-new', 'strong-old']);
});
