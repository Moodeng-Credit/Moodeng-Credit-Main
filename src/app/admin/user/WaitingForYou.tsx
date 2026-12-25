import { Link } from 'react-router-dom';

import { waitingFor } from '@/app/admin/home/homeWorkModel';
import { useHomeWork } from '@/app/admin/home/homeWorkStore';
import { BUTTON } from '@/app/admin/user/pageParts';

// Top of a person's page: what the team still has to do for them, by the same rules as Home and the chips, each with a
// button to the exact place. Nothing at all when nothing waits. Being late is not here: "Overdue now" already says it.
export default function WaitingForYou({ userId }: { userId: string }) {
   const lines = waitingFor(useHomeWork(), userId);
   if (!lines.length) return null;
   return (
      <section
         aria-label="Waiting for you"
         className="mt-5 rounded-2xl border border-amber-700 bg-amber-950/40 px-4 py-1"
         data-testid="waiting-for-you"
      >
         <ul>
            {lines.map((line) => (
               <li
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-amber-900/60 py-2.5 first:border-t-0"
                  key={line.key}
               >
                  <p className="min-w-0 flex-1 text-sm text-white">
                     <span className="font-bold">{line.title}</span>
                     {line.detail ? <span className="text-[#c9bde0]">{` · ${line.detail}`}</span> : null}
                     {line.waiting ? <span className="font-bold text-amber-300">{` · ${line.waiting}`}</span> : null}
                  </p>
                  <Link className={BUTTON} to={line.href}>
                     Open
                  </Link>
               </li>
            ))}
         </ul>
      </section>
   );
}
