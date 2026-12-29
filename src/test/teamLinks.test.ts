import { describe, expect, it } from 'vitest';

import { facebookLinks } from '@/app/admin/user/userDossierModel';
import { FACEBOOK_HOSTS, knownLink, MEETING_HOSTS, SOCIAL_HOSTS } from '@/lib/teamLinks';

// Borrowers and applicants type these addresses; the team taps them from a page they trust.

describe('knownLink', () => {
   it('opens the sites we know, with or without https://', () => {
      expect(knownLink('https://m.facebook.com/x', FACEBOOK_HOSTS)).toBe('https://m.facebook.com/x');
      expect(knownLink(' facebook.com/x ', FACEBOOK_HOSTS)).toBe('https://facebook.com/x');
      expect(knownLink('https://us06web.zoom.us/j/9', MEETING_HOSTS)).toBe('https://us06web.zoom.us/j/9');
      expect(knownLink('https://app.cal.com/video/abc', MEETING_HOSTS)).toBe('https://app.cal.com/video/abc');
      expect(knownLink('https://vt.tiktok.com/x', SOCIAL_HOSTS)).toBe('https://vt.tiktok.com/x');
      expect(knownLink('https://youtu.be/x', SOCIAL_HOSTS)).toBe('https://youtu.be/x');
   });

   it('refuses everything else, look-alikes included', () => {
      for (const raw of [
         'https://facebook.com.evil.test/x',
         'https://facebook.com@evil.test',
         'https://evilfacebook.com',
         'https://evil.test/?u=facebook.com',
         'javascript:alert(1)',
         'maria.santos',
         'integrations:daily',
         '',
         null,
         undefined
      ]) {
         expect(knownLink(raw, [...SOCIAL_HOSTS, ...MEETING_HOSTS]), String(raw)).toBeNull();
      }
   });
});

describe('facebookLinks with a typed profile', () => {
   const user = (facebook_profile_url: string | null, messenger_psid: string | null, facebook_name: string | null) => ({
      facebook_profile_url,
      messenger_psid,
      facebook_name
   });
   const BAD = 'https://facebook.com.evil.test/login';

   it('a real profile still comes first', () => {
      const links = facebookLinks(user('https://www.facebook.com/sample.person', '123', 'Sample Person'));
      expect(links.main).toBe('https://www.facebook.com/sample.person');
      expect(links.search).toBeNull();
   });

   it('another site is never opened: their chat, then the name search, then nothing', () => {
      expect(facebookLinks(user(BAD, '123', 'Sample Person')).main).toContain('login.sendpulse.com');
      expect(facebookLinks(user(BAD, null, 'Sample Person')).main).toContain('facebook.com/search/people');
      expect(facebookLinks(user(BAD, null, null)).main).toBeNull();
   });
});
