import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { idOutsideMarket, outsideMarketFlag, phoneInMarket } from './marketCountry.ts';

Deno.test('ID country: only the Philippines and Indonesia can borrow; unknown is not a block', () => {
   assertEquals(idOutsideMarket('ESP'), true);
   assertEquals(idOutsideMarket('mys'), true);
   assertEquals(idOutsideMarket('PHL'), false);
   assertEquals(idOutsideMarket('IDN'), false);
   assertEquals(idOutsideMarket(null), false);
   assertEquals(idOutsideMarket(''), false);
});

Deno.test('phone in our countries: +63 / +62 and local 09… / 08…', () => {
   assertEquals(phoneInMarket('+63 951 234 5678'), true);
   assertEquals(phoneInMarket('639512345678'), true);
   assertEquals(phoneInMarket('09512345678'), true);
   assertEquals(phoneInMarket('+6281234567890'), true);
   assertEquals(phoneInMarket('+34637123456'), false);
   assertEquals(phoneInMarket('+85366123456'), false);
   assertEquals(phoneInMarket(null), false);
});

Deno.test('pre-screening flag: only when the internet AND the phone are both outside', () => {
   // The Spain case
   assertEquals(typeof outsideMarketFlag(['ES', 'ES'], '+34637123456'), 'string');
   // An overseas worker in Macau who kept a Philippine number: fine
   assertEquals(outsideMarketFlag(['MO'], '+639512345678'), null);
   // Ever on Philippine internet: fine
   assertEquals(outsideMarketFlag(['SA', 'PH'], '+966512345678'), null);
   // Nothing logged: no flag
   assertEquals(outsideMarketFlag([], '+34637123456'), null);
   // Abroad with no phone at all: flagged
   assertEquals(typeof outsideMarketFlag(['DE', null], null), 'string');
});
