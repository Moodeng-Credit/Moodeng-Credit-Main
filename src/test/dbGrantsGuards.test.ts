import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The database now refuses two things the app must not start doing (20261225210230_anon_grants_and_avatars.sql):
// a signed-out visitor asking for a credit limit, and a profile picture that is not a JPEG, PNG or WebP under 5 MB.
const read = (path: string) => readFileSync(path, 'utf8');

describe('what the database expects from the app', () => {
   it('the profile page asks for the credit limit only after the profile has loaded', () => {
      const page = read('src/views/user-profile/UserProfile.tsx');
      const profile = page.indexOf('dispatch(getUserProfile(username)).unwrap()');
      const noProfile = page.indexOf('setUnavailable(await whyProfileUnavailable());\n            return;');
      const limit = page.indexOf(".rpc('get_public_credit_limit'");
      expect(profile).toBeGreaterThan(0);
      expect(noProfile).toBeGreaterThan(profile);
      expect(limit).toBeGreaterThan(noProfile);
   });

   it('profile pictures are saved as a small PNG, whatever file was picked', () => {
      const modal = read('src/views/account/AvatarUploadModal.tsx');
      expect(modal.match(/onSave\(/g)).toHaveLength(1);
      expect(modal).toContain("onSave(new File([blob], 'avatar.png', { type: 'image/png' })");
      expect(read('src/lib/supabase/avatarStorage.ts')).toContain('contentType: file.type');
   });
});
