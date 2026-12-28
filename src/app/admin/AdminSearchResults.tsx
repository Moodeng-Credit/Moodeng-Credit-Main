import { useEffect, useRef } from 'react';

import { Link } from 'react-router-dom';

import { ADMIN_ICONS, isAdminTab } from '@/app/admin/adminNav';
import type { AdminSearchResult } from '@/app/admin/adminSearchModel';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';

// The rows under the admin search box, shared by every place that has one: a heading per kind, the row itself, and
// on a person the small links to their call sheet and requests when they have them.

export interface SearchRow {
   key: string;
   heading: string;
   result: AdminSearchResult;
}

export const searchRowId = (key: string) => `admin-search-${key.replace(/[^\w-]/g, '-')}`;

const EXTRA_LINK = 'shrink-0 text-xs font-bold text-[#b99cff] underline';

interface Props {
   rows: SearchRow[];
   activeKey: string | null;
   /** The arrow keys moved the highlight: keep it in view. */
   follow: boolean;
   onHover: (key: string) => void;
   onChoose: (row: SearchRow) => void;
   /** A person opened in a new tab, or one of their small links: the box only has to close / remember the list. */
   onNewTab: (row: SearchRow) => void;
   onExtraLink: () => void;
}

export default function AdminSearchResults({ rows, activeKey, follow, onHover, onChoose, onNewTab, onExtraLink }: Props) {
   const activeRef = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (follow) activeRef.current?.scrollIntoView?.({ block: 'nearest' });
   }, [activeKey, follow]);

   return (
      <>
         {rows.map((row, index) => {
            const { result } = row;
            const active = row.key === activeKey;
            const person = result.kind === 'user' ? result : null;
            const body = (
               <>
                  {isAdminTab(result.id) ? <BentoIcon className="self-center" name={ADMIN_ICONS[result.id]} size={24} /> : null}
                  <span className="shrink-0 text-sm font-black text-white">{result.title}</span>
                  <span className={`min-w-0 text-xs text-[#a89bb8] ${result.kind === 'ai' ? '' : 'truncate'}`}>{result.detail}</span>
               </>
            );
            const main = {
               id: searchRowId(row.key),
               role: 'option',
               'aria-selected': active,
               className: 'flex min-w-0 flex-1 items-baseline gap-3 py-2 text-left'
            };
            return (
               <div key={row.key}>
                  {index === 0 || rows[index - 1].heading !== row.heading ? (
                     <p className="px-3 pb-1 pt-2 text-[11px] font-black uppercase tracking-wider text-[#a89bb8]">{row.heading}</p>
                  ) : null}
                  <div
                     ref={active ? activeRef : undefined}
                     onMouseEnter={() => onHover(row.key)}
                     className={`flex w-full min-w-0 items-baseline gap-3 rounded-lg px-3 ${active ? 'bg-[#2a1453]' : ''}`}
                  >
                     {person ? (
                        <Link
                           {...main}
                           to={`/admin/user/${person.id}`}
                           onClick={(event) => {
                              if (event.metaKey || event.ctrlKey || event.shiftKey) {
                                 onNewTab(row);
                                 return;
                              }
                              event.preventDefault();
                              onChoose(row);
                           }}
                        >
                           {body}
                        </Link>
                     ) : (
                        <button type="button" {...main} onClick={() => onChoose(row)}>
                           {body}
                        </button>
                     )}
                     {person?.hasCall ? (
                        <Link to={`/admin/calls?sheet=${person.id}`} onClick={onExtraLink} className={EXTRA_LINK}>
                           Call sheet
                        </Link>
                     ) : null}
                     {person?.hasRequest ? (
                        <Link to={`/admin/requests?user=${person.id}`} onClick={onExtraLink} className={EXTRA_LINK}>
                           Requests
                        </Link>
                     ) : null}
                  </div>
               </div>
            );
         })}
      </>
   );
}
