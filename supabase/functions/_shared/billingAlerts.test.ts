import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { billingLines, buildTariffAlert, isPaidTariffError } from './billingAlerts.ts';

Deno.test('isPaidTariffError: the 2026-12-01 SendPulse body', () => {
   assert(isPaidTariffError({ success: false, data: null, errors: { '*': ['Available only on a paid tariff'] }, error_code: 3005 }));
   assert(isPaidTariffError({ success: false, errors: { '*': ['Available only on a paid tariff'] } }));
   assert(isPaidTariffError({ error_code: '3005' }));
});

Deno.test('isPaidTariffError: other failures are not a lapsed plan', () => {
   assert(!isPaidTariffError(null));
   assert(!isPaidTariffError('oops'));
   assert(!isPaidTariffError({ success: false, errors: { contact_id: ['Contact not found'] }, error_code: 404 }));
   assert(!isPaidTariffError({ success: false, message: 'outside the 24h window' }));
});

Deno.test('buildTariffAlert: says what broke, the balance and where to fix it', () => {
   const text = buildTariffAlert('messenger send', 6.55);
   assertStringIncludes(text, 'SendPulse plan has lapsed');
   assertStringIncludes(text, 'Seen in: messenger send');
   assertStringIncludes(text, '$6.55');
   assertStringIncludes(text, 'https://login.sendpulse.com/chatbots/billing');
   assertStringIncludes(buildTariffAlert('x', null), 'could not check');
});

Deno.test('billingLines: healthy balances = one quiet line', () => {
   assertEquals(billingLines(19.94, { amount: 8.2, currency: 'USD', available: true }), ['💳 SendPulse $19.94 · DeepSeek $8.20']);
});

Deno.test('billingLines: low SendPulse warns about the plan renewal', () => {
   const lines = billingLines(6.55, { amount: 8, currency: 'USD', available: true });
   assertEquals(lines[0], '💳 SendPulse ⚠️ $6.55 · DeepSeek $8.00');
   assertStringIncludes(lines[1], 'renews from this balance');
   assertEquals(lines.length, 2);
});

Deno.test('billingLines: low or unavailable DeepSeek warns', () => {
   assertStringIncludes(billingLines(20, { amount: 1.5, currency: 'USD', available: true })[0], 'DeepSeek ⚠️ $1.50');
   const off = billingLines(20, { amount: 0, currency: 'USD', available: false });
   assertStringIncludes(off[0], 'DeepSeek ⚠️ $0.00');
   assertStringIncludes(off[1], 'platform.deepseek.com');
});

Deno.test('billingLines: unknown balances say so without warnings', () => {
   assertEquals(billingLines(null, null), ['💳 SendPulse ❓ could not check · DeepSeek ❓ could not check']);
   assertEquals(billingLines(20, { amount: 50, currency: 'CNY', available: true }), ['💳 SendPulse $20.00 · DeepSeek 50.00 CNY']);
});
