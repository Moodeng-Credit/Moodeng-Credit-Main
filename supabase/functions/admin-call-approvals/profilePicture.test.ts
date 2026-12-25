import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { profilePicture } from './profilePicture.ts';

const OWN = 'https://project.supabase.co';
const pic = (url: unknown) => profilePicture({ avatar_url: url }, OWN);

Deno.test('pictures from the sign-in providers and our own avatars are shown', () => {
   for (const url of [
      'https://lh3.googleusercontent.com/a/x=s96-c',
      'https://platform-lookaside.fbsbx.com/platform/profilepic/?asid=1&hash=a',
      'https://scontent-bom2-3.xx.fbcdn.net/v/t1/x.jpg?oh=1',
      'https://t.me/i/userpic/320/x.jpg',
      'https://profile.line-scdn.net/0h1',
      'https://p16-common-sign.tiktokcdn.com/x.jpeg',
      `${OWN}/storage/v1/object/public/avatars/u/1.jpg`
   ])
      assertEquals(pic(url), url);
});

Deno.test('any other address is not shown', () => {
   for (const url of [
      'https://example.com/x.jpg',
      'http://lh3.googleusercontent.com/x',
      'https://other.googleusercontent.com/x',
      'https://lh3.googleusercontent.com.example.com/x',
      'https://lh3.googleusercontent.com@example.com/x',
      'https://lh3.googleusercontent.com:8443/x',
      'https://fakefbcdn.net/x',
      'https://other.supabase.co/storage/v1/object/public/avatars/x.jpg',
      `${OWN}/functions/v1/x`,
      `${OWN}/storage/v1/object/public/avatars/../../../../../functions/v1/x`,
      'data:image/png;base64,AA',
      '',
      7,
      null
   ])
      assertEquals(pic(url), null);
});

Deno.test('an unknown address does not hide a good one behind it', () => {
   const picture = 'https://lh3.googleusercontent.com/a/x';
   assertEquals(profilePicture({ avatar_url: 'https://example.com/x', picture }, OWN), picture);
   assertEquals(profilePicture(null, OWN), null);
   assertEquals(profilePicture({ picture }, ''), picture);
});
