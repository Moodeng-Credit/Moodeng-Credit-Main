import { describe, expect, it } from 'vitest';

import { forget, openPageCache, recall, remember } from '@/app/admin/adminPageCache';

describe('admin page cache: what the panel loaded last', () => {
   it('keeps a value for the same signed-in person', () => {
      openPageCache('admin-1');
      remember('users', ['a', 'b']);
      openPageCache('admin-1');
      expect(recall<string[]>('users')).toEqual(['a', 'b']);
   });

   it('starts empty for a different person, and when nobody is signed in', () => {
      openPageCache('admin-1');
      remember('users', ['a']);
      openPageCache('admin-2');
      expect(recall('users')).toBeUndefined();
      openPageCache(null);
      remember('users', ['never kept']);
      expect(recall('users')).toBeUndefined();
   });

   it('forgets one name on request', () => {
      openPageCache('admin-3');
      remember('admin', { id: 1 });
      forget('admin');
      expect(recall('admin')).toBeUndefined();
   });
});
