import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { adminProfileUrl, OPEN_PROFILE_TEXT, withProfileButton } from './adminProfile.ts';

const USER = '00000000-0000-4000-8000-0000000000aa';
const profile = { text: OPEN_PROFILE_TEXT, url: `https://moodeng.app/admin/user/${USER}` };

Deno.test('the profile link is the admin user page', () => {
   assertEquals(OPEN_PROFILE_TEXT, '👤 Open profile');
   assertEquals(adminProfileUrl(USER), `https://moodeng.app/admin/user/${USER}`);
});

Deno.test('beside a lone short link button, else its own row; existing buttons kept', () => {
   const doc = { text: '👀 Open this document', url: 'https://moodeng.app/admin/income-docs?doc=x' };
   const decide = [
      { text: '✅ Approve', callback_data: 'pi:a:x' },
      { text: '❌ Reject', callback_data: 'pi:d:x' }
   ];
   assertEquals(withProfileButton([[doc], decide], USER), [[doc, profile], decide]);
   // Decision buttons first, the link row after: the link row gets it.
   assertEquals(withProfileButton([decide, [doc]], USER), [decide, [doc, profile]]);
   // A long link label, two links in a row, or no link at all: its own row at the end.
   const long = { text: '❌ AUTO NOT A FIT · ▶️ Watch the answers', url: 'https://moodeng.app/admin/pre-screening?screen=x' };
   assertEquals(withProfileButton([[long]], USER), [[long], [profile]]);
   assertEquals(withProfileButton([[doc, doc]], USER), [[doc, doc], [profile]]);
   assertEquals(withProfileButton([decide], USER), [decide, [profile]]);
   assertEquals(withProfileButton([], USER), [[profile]]);
});

Deno.test('once only, and nothing without a user id', () => {
   const doc = { text: '👀 Open this document', url: 'https://moodeng.app/admin/income-docs?doc=x' };
   const once = withProfileButton([[doc]], USER);
   assertEquals(withProfileButton(once, USER), once);
   assertEquals(withProfileButton([[doc]], null), [[doc]]);
   assertEquals(withProfileButton([[doc]], undefined), [[doc]]);
});
