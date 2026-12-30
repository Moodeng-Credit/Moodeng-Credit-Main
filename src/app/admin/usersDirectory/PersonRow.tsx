'use client';

import type { ReactNode } from 'react';

import { Link, useLocation } from 'react-router-dom';

import type { AdminCallFace, AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import { directoryName } from '@/app/admin/directoryLoanFilter';
import { MONEY_VIEW, NOT_COUNTED_VIEW } from '@/app/admin/loanLabels';
import { type OldLoanPlanRow, planMark, planState } from '@/app/admin/oldLoanPlans';
import { saveTrail } from '@/app/admin/trail/adminTrail';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { AdminLiveRow } from '@/app/admin/useAdminLive';
import type { PersonTags, RowCell } from '@/app/admin/usersDirectory/personRowModel';

// Admin → Users: one person = one line. Photo, name and who they are, three columns that line up down the page
// (personRowModel.ts says what is in them), Open and Manage. Everything else about them is inside Manage. Team only.

function Cell({ cell, place }: { cell: RowCell; place: 'a' | 'b' | 'c' }) {
   const pill = cell.kind === 'late' || cell.kind === 'today';
   // Clear without its column name on a narrow screen: "$44", "$44 owed", "4 days late", "Due Dec 28".
   const plain = pill || cell.kind === 'state' || cell.label === 'Now' || (cell.kind === 'money' && (cell.label === 'Owes' || !!cell.sub));
   return (
      <div className="bento-ur-cell" data-kind={cell.kind} data-place={place}>
         {/* The column names are at the top on a wide screen; narrow ones show them here. Always there to be read out. */}
         <span className="bento-ur-label" data-hide={plain ? '' : undefined}>
            {cell.label}{' '}
         </span>
         {pill || cell.kind === 'state' ? (
            <BentoState pill={pill} tone={cell.tone ?? 'plain'}>
               {cell.main}
            </BentoState>
         ) : (
            <span className={cell.kind === 'money' ? 'bento-num' : 'bento-ur-main'}>
               {cell.kind === 'count' ? (
                  <>
                     <b className="bento-num">{cell.main.split(' ')[0]}</b> {cell.main.split(' ').slice(1).join(' ')}
                  </>
               ) : (
                  cell.main
               )}
            </span>
         )}
         {cell.sub ? <span className="bento-ur-sub"> {cell.sub}</span> : null}
      </div>
   );
}

export interface PersonRowProps {
   user: AdminDirectoryUser;
   who: string;
   cells: readonly [RowCell, RowCell, RowCell];
   /** "4 days late"; null when nothing is late. */
   late: string | null;
   /** Their place in the Mahjid program, when they are in it. */
   plan?: OldLoanPlanRow;
   /** Whose money their open loans are, and any "not counted" mark (loanLabels.ts). */
   tags?: PersonTags;
   face: AdminCallFace | undefined;
   /** The list as shown, so their page can go back to it and on to the next person. */
   trail: PersonLinkTrail;
   open: boolean;
   onToggleManage: () => void;
   /** The Manage panel, shown under the row while open. */
   manage: ReactNode;
}

export default function PersonRow({ user, who, cells, late, plan, tags, face, trail, open, onToggleManage, manage }: PersonRowProps) {
   const name = directoryName(user);
   const location = useLocation();
   // Tabs without a Due column still say it in words, never by the pink alone.
   const lateWords = cells.some((cell) => cell.kind === 'late') ? null : late;
   const panelId = `admin-manage-${user.id}`;
   return (
      <article
         className="bento-ur"
         data-late={late ? '' : undefined}
         data-open={open ? '' : undefined}
         data-person={user.id}
         id={`admin-user-${user.id}`}
      >
         <AdminLiveRow ids={[user.id]}>
            <div className="bento-ur-line">
               <BentoPhoto className="bento-ur-photo" face={face} name={name} trail={trail} userId={user.id} />
               <div className="bento-ur-who">
                  <h3>
                     <PersonLink title={name} trail={trail} userId={user.id}>
                        {name}
                     </PersonLink>
                  </h3>
                  {who || lateWords ? (
                     <p data-testid="row-who" title={who}>
                        {lateWords ? <BentoState tone="bad">{lateWords}</BentoState> : null} {who}
                     </p>
                  ) : null}
                  {plan ? (
                     <p
                        className="bento-ur-plan ph-no-capture"
                        data-clarity-mask="true"
                        data-testid="row-plan"
                        title={planState(plan).text}
                     >
                        <BentoState tone={planState(plan).tone}>{planMark(plan)}</BentoState>
                     </p>
                  ) : null}
                  {tags ? (
                     <p className="bento-ur-tags ph-no-capture" data-clarity-mask="true" data-testid="row-tags">
                        {tags.notCounted.map((kind) => (
                           <span data-tag="not-counted" key={kind} title={NOT_COUNTED_VIEW[kind].title}>
                              {NOT_COUNTED_VIEW[kind].label}, not counted
                           </span>
                        ))}
                        {tags.money.map((kind) => (
                           <span data-tag="money" key={kind} title={MONEY_VIEW[kind].title}>
                              {MONEY_VIEW[kind].label}
                           </span>
                        ))}
                     </p>
                  ) : null}
               </div>
               <Cell cell={cells[0]} place="a" />
               <Cell cell={cells[1]} place="b" />
               <Cell cell={cells[2]} place="c" />
               <div className="bento-ur-acts">
                  {/* The same as PersonLink, which cannot carry this button's label and look. */}
                  <Link
                     aria-label={`Open ${name}`}
                     className="bento-btn"
                     data-kind="ink"
                     onClick={() => saveTrail({ ...trail, path: `${location.pathname}${location.search}`, scrollY: window.scrollY })}
                     to={`/admin/user/${user.id}`}
                  >
                     Open
                  </Link>
                  <button
                     aria-controls={open ? panelId : undefined}
                     aria-expanded={open}
                     aria-label={`Manage ${name}`}
                     className="bento-btn"
                     onClick={onToggleManage}
                     type="button"
                  >
                     Manage
                  </button>
               </div>
            </div>
         </AdminLiveRow>
         {open ? (
            <div className="bento-ur-panel" id={panelId}>
               {manage}
            </div>
         ) : null}
      </article>
   );
}
