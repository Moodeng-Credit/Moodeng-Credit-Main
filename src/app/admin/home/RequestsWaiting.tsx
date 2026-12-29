'use client';

import { useEffect } from 'react';

import { Link } from 'react-router-dom';

import '@/app/admin/bento/missing.css';
import { type HomeWorkGroup, waitingWords } from '@/app/admin/home/homeWorkModel';

// On top of every Admin page: a loan request waits for one of us (George, 2026-12-28: "no one is telling us, there's no
// notifications on admin"; before it was only a small number on a chip). The same count as Home and the Requests page, read
// live: it comes by itself, goes when somebody decides, and the browser tab says "(1)" meanwhile. Telegram says it too
// (migration 20261228010000).

const NAMED = 3;

export default function RequestsWaiting({ group, now = Date.now() }: { group: HomeWorkGroup | undefined; now?: number }) {
   // Counted again but not ready: what we knew stays; never known = nothing is said.
   const items = group && group.state !== 'failed' ? group.items : [];
   const n = items.length ? (group?.total ?? items.length) : 0;
   useEffect(() => {
      if (!n) return undefined;
      const plain = () => document.title.replace(/^\(\d+\) /, '');
      document.title = `(${n}) ${plain()}`;
      return () => {
         document.title = plain();
      };
   }, [n]);
   return (
      // Always there, so a screen reader hears it when it fills.
      <div role="status" data-testid="requests-waiting">
         {n ? (
            <div className="bento bento-alert">
               <span aria-hidden className="bento-miss-dot" />
               <p>
                  <b>{n === 1 ? 'A loan request waits for you' : `${n} loan requests wait for you`}</b>
               </p>
               <ul>
                  {items.slice(0, NAMED).map((i) => {
                     const waiting = i.waitingSince ? waitingWords(i.waitingSince, now) : '';
                     return (
                        <li key={i.id}>
                           <Link className="bento-btn" to={i.href}>
                              {i.title}
                              <span className="bento-alert-dim">{[i.detail?.split(' · ')[0], waiting].filter(Boolean).join(', ')}</span>
                           </Link>
                        </li>
                     );
                  })}
                  {n > NAMED ? (
                     <li>
                        <Link className="bento-link" to={group?.seeAllHref ?? '/admin/requests'}>
                           {n - NAMED} more
                        </Link>
                     </li>
                  ) : null}
               </ul>
            </div>
         ) : null}
      </div>
   );
}
