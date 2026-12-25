import type { ReactNode } from 'react';

import { Link, useLocation } from 'react-router-dom';

import { saveTrail } from '@/app/admin/trail/adminTrail';

/** The list a person link sits on: its name and its people in the order shown. */
export interface PersonLinkTrail {
   label: string;
   ids: ReadonlyArray<string | null | undefined>;
   /** Where the list lives; this page, with its query, when left out. */
   path?: string;
}

type Props = {
   userId: string | null | undefined;
   children: ReactNode;
   className?: string;
   title?: string;
   /** Give the list and the person page offers "Back to <list>", Previous and Next. */
   trail?: PersonLinkTrail;
};

/** Opens a person's page and remembers the list it was opened from. Plain text when we don't know who they are. */
export default function PersonLink({ userId, children, className, title = 'Open everything about this person', trail }: Props) {
   const location = useLocation();
   if (!userId) return <span className={className}>{children}</span>;
   return (
      <Link
         to={`/admin/user/${userId}`}
         title={title}
         className={className}
         onClick={() => {
            if (!trail) return;
            saveTrail({
               label: trail.label,
               path: trail.path ?? `${location.pathname}${location.search}`,
               ids: trail.ids,
               scrollY: typeof window === 'undefined' ? undefined : window.scrollY
            });
         }}
      >
         {children}
      </Link>
   );
}
