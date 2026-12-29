import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { facebookProfileLink } from './facebookLink.ts';
import { buildRepaymentTeamFeedMessage } from './loanNotifications.ts';
import { facebookLine, facebookLink } from './teamFacebook.ts';

Deno.test('a saved profile counts only on Facebook and Messenger, over https', () => {
   assertEquals(facebookProfileLink(' https://www.facebook.com/profile.php?id=100 '), 'https://www.facebook.com/profile.php?id=100');
   assertEquals(facebookProfileLink('http://m.facebook.com/ana.reyes'), 'https://m.facebook.com/ana.reyes');
   for (const ok of ['https://fb.com/ana', 'https://fb.me/ana', 'https://m.me/ana', 'https://www.messenger.com/t/ana', 'https://FACEBOOK.com/ana']) assert(facebookProfileLink(ok), ok);
   for (const bad of [
      null,
      '',
      'facebook.com/ana',
      'https://example.com/facebook.com',
      'https://facebook.com.example.com/ana',
      'https://notfacebook.com/ana',
      'https://facebook.com@example.com/ana',
      'https://ana@facebook.com/ana',
      'javascript:alert(1)',
      'https://facebook.com/ana\nSecond line',
      'https://facebook.com/a na',
      'https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.com',
      'https://www.facebook.com/l.php?u=https%3A%2F%2Fexample.com',
      'https://www.facebook.com/profile.php',
      `https://facebook.com/${'a'.repeat(300)}`
   ]) assertEquals(facebookProfileLink(bad), null, String(bad));
});

Deno.test('only the page itself is kept of a link', () => {
   assertEquals(facebookProfileLink('https://www.facebook.com/share/abc/?mibextid=x1'), 'https://www.facebook.com/share/abc/');
   assertEquals(facebookProfileLink('https://facebook.com/some/page?next=https%3A%2F%2Fexample.com#x'), 'https://facebook.com/some/page');
   assertEquals(facebookProfileLink('https://facebook.com/profile.php?id=100&next=https%3A%2F%2Fexample.com'), 'https://facebook.com/profile.php?id=100');
});

Deno.test('anything else is never shown as a link', () => {
   assertEquals(facebookLink({ id: 'u', facebook_profile_url: 'https://example.com/x', messenger_psid: 'c-1' }), null);
   assertEquals(
      facebookLine({ id: 'u', facebook_name: 'Ana', facebook_profile_url: 'https://example.com/x', messenger_psid: 'c-1' }),
      '👤 Facebook: Ana — search this name in the Page inbox'
   );
   assertEquals(facebookLine({ id: 'u', facebook_name: 'Ana', facebook_profile_url: 'http://facebook.com/ana' }), '👤 Facebook: Ana — https://facebook.com/ana');
});

Deno.test('the repaid post in the team chat shows the profile only as a parsed link', () => {
   // deno-lint-ignore no-explicit-any
   const loan = { tracking_id: 'T-1', loan_amount: 10, total_repayment_amount: 11, repaid_amount: 11, due_date: null, funded_at: null, borrower_user_id: 'u', lender_user_id: null } as any;
   const post = (facebook_profile_url: string) =>
      buildRepaymentTeamFeedMessage(loan, { username: 'ana', telegram_username: null, facebook_name: 'Ana', facebook_profile_url }, null).text;
   assert(post('https://facebook.com/ana').includes('Facebook: Ana — https://facebook.com/ana'));
   assert(post('https://example.com/x\nSecond line').includes('Facebook: Ana'));
   assert(!post('https://example.com/x\nSecond line').includes('example.com'));
});
