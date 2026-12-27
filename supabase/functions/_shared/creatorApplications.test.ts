import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { creatorApprovedEmail } from './creatorApplications.ts';

Deno.test('approved partner email: earnings and transaction IDs, never "shows your friends"', () => {
   const mail = creatorApprovedEmail({ full_name: 'Ina Made Up', app_number: 'MC-1', referral_code: 'INA', invite_token: 'tok' });
   for (const body of [mail.text, mail.html]) {
      assert(body.includes('your dashboard shows what you earn, with a transaction ID for each reward.'));
      assert(body.includes('it never shows who your friends are.'));
      assert(body.includes('https://moodeng.app/partner/tok'));
      assertEquals(body.includes('shows your friends'), false);
   }
});
