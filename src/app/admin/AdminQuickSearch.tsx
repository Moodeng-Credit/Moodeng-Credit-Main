import { useMemo } from 'react';

import { useNavigate } from 'react-router-dom';

import { navGroups } from '@/app/admin/adminNav';
import AdminSearch from '@/app/admin/AdminSearch';
import { TAB_HINTS } from '@/app/admin/adminSearchHints';
import type { AdminSearchResult, SearchablePage, SearchableRequest, SearchableUser } from '@/app/admin/adminSearchModel';

// The admin search box for a page that has no lists loaded (one person's page): everyone comes from the server, plus
// the people opened last and every admin page. Same box, same keys as the one at the top of the admin.

const NO_USERS: SearchableUser[] = [];
const NO_REQUESTS: SearchableRequest[] = [];

/** `pages`: leave out for every page in the menu. */
export default function AdminQuickSearch({ pages }: { pages?: SearchablePage[] }) {
   const navigate = useNavigate();
   const allPages = useMemo<SearchablePage[]>(
      () =>
         pages ??
         navGroups.flatMap((group) =>
            group.items.map((item) => ({ id: item.id, label: item.label, group: group.label, hint: TAB_HINTS[item.id] }))
         ),
      [pages]
   );
   const open = (result: AdminSearchResult) => navigate(result.kind === 'user' ? `/admin/user/${result.id}` : `/admin/${result.id}`);
   return <AdminSearch pages={allPages} users={NO_USERS} requests={NO_REQUESTS} onSelect={open} />;
}
