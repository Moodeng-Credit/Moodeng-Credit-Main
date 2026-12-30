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

/** The parts of a person's page a link can open at. Each is the id of a box on that page. */
export type PersonPart = 'files' | 'loans' | 'person' | 'call' | 'evidence-card' | 's-decided' | 's-loans' | 's-sent';

type Props = {
   userId: string | null | undefined;
   children: ReactNode;
   className?: string;
   title?: string;
   /** Give the list and the person page offers "Back to <list>", Previous and Next. */
   trail?: PersonLinkTrail;
   /** Open their page at this part, not at the top. */
   part?: PersonPart;
   /** A second link to the same place right beside the first (the face next to the name): for a tap, not read out or tabbed to twice. */
   twin?: boolean;
};

/** Where a person's page lives, at the top or at one of its parts. */
function personPath(userId: string, part?: PersonPart): string {
   return `/admin/user/${userId}${part ? `#${part}` : ''}`;
}

/** Opens a person's page and remembers the list it was opened from. Plain text when we don't know who they are. */
export default function PersonLink({ userId, children, className, title = 'Open everything about this person', trail, part, twin }: Props) {
   const location = useLocation();
   if (!userId) return <span className={className}>{children}</span>;
   return (
      <Link
         to={personPath(userId, part)}
         title={title}
         className={className}
         aria-hidden={twin || undefined}
         tabIndex={twin ? -1 : undefined}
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
