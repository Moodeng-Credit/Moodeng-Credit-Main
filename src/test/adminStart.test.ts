import { describe, expect, it } from 'vitest';

import { adminFileFor } from '@/lib/adminStart';

describe('the admin file starts to download at once', () => {
   it('for every admin page, and for one person', () => {
      for (const path of ['/admin', '/admin/', '/admin/stuck', '/admin/home/', '/admin/income-checks'])
         expect(adminFileFor(path, true), path).toBe('panel');
      expect(adminFileFor('/admin/user/abc', true)).toBe('person');
   });

   it('never for a borrower page, a page with its own file, or somebody who is not signed in here', () => {
      for (const path of ['/', '/dashboard', '/repay', '/administrator', '/admin/income-checks/abc', '/admin/lessons-preview'])
         expect(adminFileFor(path, true), path).toBeNull();
      expect(adminFileFor('/admin/stuck', false)).toBeNull();
      expect(adminFileFor('/admin/user/abc', false)).toBeNull();
   });
});
