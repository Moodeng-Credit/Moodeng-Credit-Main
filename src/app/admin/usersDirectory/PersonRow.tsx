'use client';

import type { ReactNode } from 'react';

import { Link } from 'react-router-dom';

import { deriveBorrowerStatus } from '@/app/admin/adminStatus';
import AdminStatusBadge from '@/app/admin/AdminStatusBadge';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { directoryName } from '@/app/admin/directoryLoanFilter';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { type DirectoryScores, DirectoryScoreStrip } from '@/app/admin/scorecard/DirectoryScores';
import { band, boxText, type CellKey } from '@/app/admin/scorecard/scorecardModel';
import type { StoredScorecard } from '@/app/admin/scorecard/scorecardStore';
import { AdminLiveRow } from '@/app/admin/useAdminLive';
import { ageText, type ListAge } from '@/app/admin/usersDirectory/listAges';
import {
   ambitionIsAi,
   avatarTone,
   initials,
   moneyView,
   otherDots,
   ROW_GRID,
   ROW_LABEL,
   ROW_MUSTS,
   seenWords,
   showsNumbers,
   whoFallback
} from '@/app/admin/usersDirectory/personRowModel';

// Admin → Users: one person = one tidy line on wide screens (two or three on narrow ones). Left to right: avatar,
// name + who they are, money, the three musts, the other eight numbers as dots, Manage. The columns line up with
// the header (UsersDirectory.tsx) through the same grid. Team only.

const AVATAR: Record<'go' | 'careful' | 'stop' | 'none', string> = {
   go: 'bg-emerald-900/50 text-emerald-300',
   careful: 'bg-amber-900/50 text-amber-300',
   stop: 'bg-red-900/50 text-red-300',
   none: 'bg-[#34234f] text-[#c9bde0]'
};
const AVATAR_TITLE = { go: 'Risk check: Go', careful: 'Risk check: Careful', stop: 'Risk check: Stop', none: 'No risk check stored yet' };

const BOX: Record<'good' | 'check' | 'weak', string> = {
   good: 'bg-emerald-500 text-[#06281b]',
   check: 'bg-amber-400 text-[#2b1a00]',
   weak: 'bg-red-500 text-white'
};
const DOT: Record<'good' | 'check' | 'weak', string> = { good: 'bg-emerald-500', check: 'bg-amber-400', weak: 'bg-red-500' };

const GAMBLING_TITLE: Record<string, string> = {
   None: 'none found in the money history we read',
   Said: 'none found, but they mentioned betting or game money',
   Found: 'betting found in their money history'
};

function MustBox({ k, value, ai }: { k: CellKey; value: number | null | undefined; ai: boolean }) {
   // A low number that rests only on an AI read is drawn amber (check it), never red: an AI read cannot fail a must.
   const real = band(value);
   const b = ai && real === 'weak' ? 'check' : real;
   const title =
      value == null
         ? `${ROW_LABEL[k]}: not seen yet`
         : `${ROW_LABEL[k]}: ${k === 'gambling' ? GAMBLING_TITLE[boxText(k, value)] : value}${ai ? ' · AI read (no host tap yet), never fails a must' : ''}`;
   return (
      <span className="flex min-w-0 flex-col items-center gap-0.5" data-must={k} title={title}>
         <span className="text-[10px] font-bold uppercase tracking-wide text-[#8c7fa3]">{ROW_LABEL[k]}</span>
         {value == null || b === 'none' ? (
            <span
               className="grid h-6 w-12 place-items-center rounded-md border border-dashed border-[#4a3a66] text-xs font-black text-[#8c7fa3]"
               data-band="none"
            >
               ?
            </span>
         ) : (
            <span
               className={`flex h-6 w-12 items-center justify-center rounded-md text-xs font-black tabular-nums ${BOX[b]}`}
               data-band={b}
            >
               {boxText(k, value)}
               {ai ? (
                  <sup className="ml-0.5 text-[8px] font-black leading-none opacity-80" data-testid="must-ai">
                     AI
                  </sup>
               ) : null}
            </span>
         )}
      </span>
   );
}

function Cell({ className = '', children }: { className?: string; children?: ReactNode }) {
   return <div className={`min-w-0 ${className}`}>{children}</div>;
}

export interface PersonRowProps {
   user: AdminDirectoryUser;
   scores: DirectoryScores;
   aiRead: AiRead | undefined;
   age: ListAge | undefined;
   open: boolean;
   onToggleManage: () => void;
   detailOpen: boolean;
   onToggleDetail: () => void;
   /** The Manage panel, shown under the row while open. */
   manage: ReactNode;
}

export default function PersonRow({ user, scores, aiRead, age, open, onToggleManage, detailOpen, onToggleDetail, manage }: PersonRowProps) {
   const name = directoryName(user);
   const usable = scores.ready && !scores.failed;
   const row: StoredScorecard | undefined = usable ? scores.stored.get(user.id) : undefined;
   const tone = avatarTone(row);
   const money = moneyView(user);
   const numbers = showsNumbers(user);
   const who = aiRead?.who ?? whoFallback(user, Date.now());
   const dots = otherDots(row);
   const seen = seenWords(row);
   const aiAmbition = ambitionIsAi(row, aiRead);
   const ageShown = age ? ageText(age) : null;

   return (
      <article
         className="scroll-mt-32 border-b border-[#2a1453] last:overflow-hidden last:rounded-b-3xl last:border-b-0"
         data-person={user.id}
         id={`admin-user-${user.id}`}
      >
         <AdminLiveRow className="px-4 py-2.5" ids={[user.id]}>
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${ROW_GRID}`}>
               {/* Person */}
               <Cell className="flex flex-1 basis-[12rem] items-center gap-3">
                  <span
                     aria-hidden="true"
                     className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-black ${AVATAR[tone]}`}
                     data-verdict={tone}
                     title={AVATAR_TITLE[tone]}
                  >
                     {initials(name)}
                  </span>
                  <div className="min-w-0 flex-1">
                     <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-nowrap">
                        <Link
                           className="max-w-full truncate text-base font-black text-white underline decoration-2 underline-offset-4"
                           title="Open full account"
                           to={`/admin/user/${user.id}`}
                        >
                           {name}
                        </Link>
                        {ageShown ? (
                           <span
                              className="shrink-0 whitespace-nowrap text-sm font-bold tabular-nums text-[#c9bde0]"
                              data-testid="row-age"
                              title={ageShown.title}
                           >
                              {ageShown.text}
                           </span>
                        ) : null}
                        <AdminStatusBadge className="shrink-0" status={deriveBorrowerStatus(user)} />
                     </div>
                     {who ? (
                        <p
                           className="mt-0.5 truncate text-sm text-[#a89bb8]"
                           data-testid="row-who"
                           title={aiRead?.who ? `AI read: ${who}` : who}
                        >
                           {who}
                        </p>
                     ) : null}
                  </div>
               </Cell>

               {/* Money */}
               <Cell className="order-2 shrink-0 pl-[3.25rem] text-left sm:order-none sm:w-48 sm:pl-0 sm:text-right xl:w-auto">
                  <p
                     className={`whitespace-nowrap text-sm tabular-nums ${money.quiet ? 'font-bold text-[#8c7fa3]' : 'font-black text-white'}`}
                  >
                     {money.main}
                     {money.overdue ? <span className="font-black text-red-300"> {money.overdue}</span> : null}
                  </p>
                  {money.sub ? <p className="mt-0.5 whitespace-nowrap text-xs tabular-nums text-[#8c7fa3]">{money.sub}</p> : null}
               </Cell>

               {/* Manage: last on wide screens, beside the name on narrow ones. */}
               <Cell className="order-1 ml-auto shrink-0 sm:order-none xl:order-last xl:ml-0">
                  <button
                     aria-expanded={open}
                     className="rounded-xl bg-[#34234f] px-4 py-2 text-sm font-black text-white"
                     onClick={onToggleManage}
                     type="button"
                  >
                     Manage {open ? '▴' : '▾'}
                  </button>
               </Cell>

               {/* The three musts and the other eight: their own columns on wide screens, a second line on narrow ones. */}
               <div className="order-3 flex basis-full flex-wrap items-center gap-x-6 gap-y-2 pl-[3.25rem] sm:order-none xl:contents">
                  <Cell className="flex items-center gap-2 xl:justify-start">
                     {numbers && usable
                        ? ROW_MUSTS.map((k) => <MustBox ai={k === 'ambition' ? aiAmbition : false} k={k} key={k} value={row?.[k]} />)
                        : null}
                  </Cell>
                  <Cell>
                     {numbers && usable ? (
                        row ? (
                           <button
                              aria-expanded={detailOpen}
                              className="flex items-center gap-2 rounded-lg px-1 py-1 text-left"
                              data-testid="row-dots"
                              onClick={onToggleDetail}
                              title="Show all 11 numbers"
                              type="button"
                           >
                              <span className="flex w-[6.75rem] shrink-0 items-center gap-1">
                                 {dots.map((d) => (
                                    <span
                                       className={`size-2.5 shrink-0 rounded-full ${DOT[band(d.value) as 'good' | 'check' | 'weak']}`}
                                       data-dot={d.key}
                                       key={d.key}
                                       title={d.title}
                                    />
                                 ))}
                              </span>
                              <span className="whitespace-nowrap text-xs font-bold text-[#8c7fa3]">
                                 {seen} {detailOpen ? '▴' : '▾'}
                              </span>
                           </button>
                        ) : (
                           <span className="whitespace-nowrap text-xs font-bold text-[#8c7fa3]">Not worked out yet</span>
                        )
                     ) : null}
                  </Cell>
               </div>
            </div>
            {detailOpen && row != null ? (
               <div className="pl-[3.25rem]">
                  <DirectoryScoreStrip scores={scores} user={user} />
               </div>
            ) : null}
         </AdminLiveRow>
         {open ? manage : null}
      </article>
   );
}
