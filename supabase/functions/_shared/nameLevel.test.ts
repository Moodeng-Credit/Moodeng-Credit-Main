import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { nameLevel } from './nameLevel.ts';

// Everyone here is made up.
const ID = 'Lina Santos Villar';
const cases: Array<[string | null, string, string | null]> = [
   ['LINA S VILLAR', ID, 'same'],
   ['VILLAR, LINA S.', ID, 'same'],
   ['Lina Santos', ID, 'same'],
   ['L. Villar', ID, 'same'],
   ['LI** VI****', ID, 'same'],
   ['Lina', ID, 'same'],
   ['Lina Villar Ramos', ID, 'same'],
   ['LIMA S VELLAR', ID, 'close'],
   ['LINA S VILAR', ID, 'close'],
   ['Lisa Santos Villar', ID, 'close'],
   ['Leena Marie Santos Villar', 'Liena Marie Santos Villar', 'same'],
   ['Carlo Santos Villar', ID, 'different'],
   ['Lina Ramos', ID, 'different'],
   ['MARICEL G TORRES', ID, 'different'],
   ['Residential', ID, null],
   [null, ID, null],
   ['Lina Villar', '', null],
   ['Ma. Cristina Reyes', 'Maria Cristina Lopez Reyes', 'same'],
   ['CRISTINA REYES', 'Maria Cristina Lopez Reyes', 'same'],
   ['MARIACRISTINA REYES', 'Maria Cristina Lopez Reyes', 'same'],
   ['Jose Dela Cruz', 'Jose Ramos de la Cruz', 'same'],
   ['Eva Cruz', 'Ana Cruz', 'different'],
   ['Niño Peña', 'Nino Pena Lopez', 'same'],
   ['Madonna', 'Madonna', 'same']
];
for (const [paper, id, want] of cases) Deno.test(`${paper} against "${id}" is ${want}`, () => assertEquals(nameLevel(paper, id), want));
