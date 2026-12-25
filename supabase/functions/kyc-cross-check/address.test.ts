import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';
import { streetKey } from './address.ts';

Deno.test('Zone/Purok alone is not an address: different towns never match', () => {
   assertNotEquals(
      streetKey('Zone 5, Bagong Silang (Pob.), Santa Fe, Davao Del Sur, Philippines, 8001'),
      streetKey('Zone 5, Maligaya, Kalayaan, Laguna')
   );
   assertNotEquals(streetKey('Purok 6, Bagumbayan, City Of Naga, Camarines Sur'), streetKey('Purok 6, Magsaysay, Alicia, Quirino'));
   assertEquals(streetKey('Purok 6'), null);
});

Deno.test('same Zone in the same barangay and town still matches', () => {
   const a = streetKey('Zone 5, Maligaya, Kalayaan, Laguna');
   assert(a);
   assertEquals(a, streetKey('ZONE 5, MALIGAYA, KALAYAAN, LAGUNA, PHILIPPINES'));
});

Deno.test('Indonesian street + RT/RW keys are unchanged', () => {
   assertEquals(
      streetKey('Melati Indah Blok C.5/21, 003/007, Melati, Serang, Provinsi Banten'),
      'melati indah blok c 5 21|003/007'
   );
});
