import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';
import { streetKey } from './address.ts';

Deno.test('Zone/Purok alone is not an address: different towns never match', () => {
   assertNotEquals(
      streetKey('Zone 5, Moncado (Pob.), Island Garden City Of Samal, Davao Del Norte, Philippines, 8119'),
      streetKey('Zone 5, Mercado, Hagonoy, Bulacan')
   );
   assertNotEquals(streetKey('Purok 6, Santo Cristo, City Of Tabaco, Albay'), streetKey('Purok 6, Vira, Roxas, Isabela'));
   assertEquals(streetKey('Purok 6'), null);
});

Deno.test('same Zone in the same barangay and town still matches', () => {
   const a = streetKey('Zone 5, Mercado, Hagonoy, Bulacan');
   assert(a);
   assertEquals(a, streetKey('ZONE 5, MERCADO, HAGONOY, BULACAN, PHILIPPINES'));
});

Deno.test('Indonesian street + RT/RW keys are unchanged', () => {
   assertEquals(
      streetKey('Ciater Permai Blok D.3/17, 004/004, Ciater, Serpong, Provinsi Banten'),
      'ciater permai blok d 3 17|004/004'
   );
});
