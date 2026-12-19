import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronLeft, Facebook, MessageCircle, RefreshCw } from 'lucide-react';
import { useSelector } from 'react-redux';
import { Link, useSearchParams } from 'react-router-dom';

import {
   fetchFollowUpBoard,
   FOLLOW_UP_SAMPLE,
   type FollowUpBoard,
   type FollowUpKind,
   type FollowUpRow,
   leftInAll,
   rowFact,
   whatsAppLink
} from '@/lib/followUpBoard';
import type { RootState } from '@/store/store';

/**
 * /follow-up: one phone-first page for a team helper (not an admin) who follows up with borrowers by
 * WhatsApp / Facebook. Three tabs, each with contacts; rows close by themselves (server lists are live).
 * /follow-up-preview (dev only) shows made-up people without signing in.
 */

const TABS: { kind: FollowUpKind; label: string; empty: string }[] = [
   { kind: 'overdue', label: 'Overdue', empty: 'Nobody is overdue' },
   { kind: 'soon', label: 'Due soon', empty: 'Nobody is due in the next 10 days' },
   { kind: 'new', label: 'New', empty: 'No new borrowers waiting to cash out' }
];

const isKind = (v: string | null): v is FollowUpKind => v === 'overdue' || v === 'soon' || v === 'new';

function rowsOf(board: FollowUpBoard, kind: FollowUpKind): FollowUpRow[] {
   if (kind === 'overdue') return board.overdue;
   if (kind === 'soon') return board.due_soon;
   return board.new_funded;
}

function Shell({ children, onRefresh, refreshing }: { children: React.ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
   return (
      // Other people's names, numbers and debts: never in session replays or tap tracking
      // (ph-no-capture: PostHog, data-clarity-mask: Clarity). The reply body is dropped in replayMasking.
      <div className="ph-no-capture min-h-screen overflow-x-hidden bg-dv2-page" data-clarity-mask="true">
         <div className="mx-auto max-w-[480px] px-4 pb-16">
            <header className="relative flex h-16 items-end justify-center pb-1">
               <Link
                  to="/"
                  className="absolute bottom-0 left-0 flex h-11 w-11 items-center text-[#594d65] dark:text-[#d9cfe6]"
                  aria-label="Home"
               >
                  <ChevronLeft className="h-6 w-6" strokeWidth={2} />
               </Link>
               <h1 className="text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">Follow-ups</h1>
               {onRefresh ? (
                  <button
                     type="button"
                     onClick={onRefresh}
                     disabled={refreshing}
                     className="absolute bottom-0 right-0 flex h-11 w-11 items-center justify-end text-[#594d65] disabled:opacity-50 dark:text-[#d9cfe6]"
                     aria-label="Refresh"
                  >
                     <RefreshCw className={clsx('h-5 w-5', refreshing && 'animate-spin')} strokeWidth={2} />
                  </button>
               ) : null}
            </header>
            {children}
         </div>
      </div>
   );
}

function ContactButtons({ row, kind }: { row: FollowUpRow; kind: FollowUpKind }) {
   const wa = whatsAppLink(row, kind);
   const fbText = !row.facebook_url && row.facebook_name ? row.facebook_name : null;
   if (!wa && !row.facebook_url && !fbText) {
      return <p className="mt-3 text-[14px] text-[#7b6b8c] dark:text-[#a99cba]">No contact saved</p>;
   }
   return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
         {wa ? (
            <a
               href={wa}
               target="_blank"
               rel="noopener noreferrer"
               className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#128c7e] px-4 text-[15px] font-semibold text-white active:opacity-80"
            >
               <MessageCircle className="h-5 w-5 shrink-0" aria-hidden />
               WhatsApp
            </a>
         ) : null}
         {row.facebook_url ? (
            <a
               href={row.facebook_url}
               target="_blank"
               rel="noopener noreferrer"
               className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#1877f2] px-4 text-[15px] font-semibold text-white active:opacity-80"
            >
               <Facebook className="h-5 w-5 shrink-0" aria-hidden />
               Facebook
            </a>
         ) : null}
         {wa && !row.whatsapp_verified ? (
            <p className="basis-full text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
               Number not confirmed. Check it is them before you talk about the loan.
            </p>
         ) : null}
         {fbText ? (
            <p className="flex min-w-0 basis-full items-center gap-1.5 text-[14px] text-[#45556c] dark:text-[#b9adc9]">
               <Facebook className="h-4 w-4 shrink-0 text-[#1877f2]" aria-hidden />
               <span className="min-w-0 break-words">
                  Facebook: <span className="font-semibold">{fbText}</span>
               </span>
            </p>
         ) : null}
      </div>
   );
}

function RowCard({ row, kind }: { row: FollowUpRow; kind: FollowUpKind }) {
   return (
      <li className="rounded-[14px] bg-dv2-card p-4">
         <p className="break-words text-[17px] font-semibold leading-6 text-[#2f2540] dark:text-[#f3edf9]">
            {row.full_name || row.first_name}
         </p>
         {row.username ? <p className="break-all text-[13px] leading-4 text-[#7b6b8c] dark:text-[#a99cba]">@{row.username}</p> : null}
         <p
            className={clsx(
               'mt-2 text-[15px] font-semibold leading-5',
               kind === 'overdue' ? 'text-[#c2410c] dark:text-[#fb923c]' : 'text-[#6b55f7] dark:text-[#b3a6ff]'
            )}
         >
            {rowFact(row, kind)}
         </p>
         {kind !== 'new' && leftInAll(row) ? <p className="text-[13px] text-[#7b6b8c] dark:text-[#a99cba]">{leftInAll(row)}</p> : null}
         {row.loans > 1 ? <p className="text-[13px] text-[#7b6b8c] dark:text-[#a99cba]">{row.loans} loans</p> : null}
         <ContactButtons row={row} kind={kind} />
      </li>
   );
}

function DoneLine({ done }: { done: NonNullable<FollowUpBoard['done']> }) {
   return (
      <div className="mt-3 text-[13px] leading-[18px] text-[#45556c] dark:text-[#b9adc9]">
         <p>
            Repaid this month: {done.this_month.on_time} on time, {done.this_month.late} late
         </p>
         <p className="text-[#7b6b8c] dark:text-[#a99cba]">
            Last month: {done.last_month.on_time} on time, {done.last_month.late} late
         </p>
      </div>
   );
}

export default function FollowUpPage({ sample = false }: { sample?: boolean }) {
   const [searchParams, setSearchParams] = useSearchParams();
   const tabParam = searchParams.get('tab');
   const tab: FollowUpKind = isKind(tabParam) ? tabParam : 'overdue';
   const userId = useSelector((state: RootState) => state.auth?.user?.id);
   const query = useQuery({
      // Per account, so the next person to sign in on this phone never sees a cached board.
      queryKey: ['follow-up-board', userId ?? 'none'],
      queryFn: fetchFollowUpBoard,
      staleTime: 30_000,
      enabled: !sample
   });
   const board: FollowUpBoard | undefined = sample ? FOLLOW_UP_SAMPLE : query.data;

   const setTab = (kind: FollowUpKind) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', kind);
      setSearchParams(next, { replace: true });
   };

   if (!sample && query.isLoading) {
      return (
         <Shell>
            <div className="mt-6 flex flex-col gap-3" aria-busy="true" aria-label="Loading follow-ups">
               {['l1', 'l2', 'l3'].map((id) => (
                  <div key={id} className="h-[120px] animate-pulse rounded-[14px] bg-[#ece9f1] dark:bg-dv2-card" />
               ))}
            </div>
         </Shell>
      );
   }

   if (!sample && query.error) {
      return (
         <Shell onRefresh={() => void query.refetch()} refreshing={query.isFetching}>
            <div className="mt-8 rounded-[14px] bg-dv2-card p-5 text-center">
               <p className="text-[17px] font-semibold text-[#594d65] dark:text-[#e6def2]">Could not load the list</p>
               <button
                  type="button"
                  onClick={() => void query.refetch()}
                  className="mt-4 min-h-[44px] rounded-[12px] bg-[#6b55f7] px-5 text-[15px] font-semibold text-white"
               >
                  Try again
               </button>
            </div>
         </Shell>
      );
   }

   if (!board || !board.allowed) {
      return (
         <Shell>
            <div className="mt-8 rounded-[14px] bg-dv2-card p-5 text-center">
               <p className="text-[18px] font-semibold text-[#594d65] dark:text-[#e6def2]">This page is for the Moodeng team</p>
               <Link
                  to="/"
                  className="mt-4 inline-flex min-h-[44px] items-center font-semibold text-[#6b55f7] underline underline-offset-2"
               >
                  Go home
               </Link>
            </div>
         </Shell>
      );
   }

   const rows = rowsOf(board, tab);
   const current = TABS.find((t) => t.kind === tab) ?? TABS[0];

   return (
      <Shell onRefresh={sample ? undefined : () => void query.refetch()} refreshing={sample ? false : query.isFetching}>
         <div role="tablist" aria-label="Follow-up lists" className="mt-4 grid grid-cols-3 gap-1 rounded-[14px] bg-dv2-card p-1">
            {TABS.map((t) => {
               const active = t.kind === tab;
               return (
                  <button
                     key={t.kind}
                     type="button"
                     role="tab"
                     aria-selected={active}
                     onClick={() => setTab(t.kind)}
                     className={clsx(
                        'flex min-h-[44px] min-w-0 items-center justify-center gap-1 rounded-[10px] px-1 text-[14px] font-semibold',
                        active ? 'bg-[#6b55f7] text-white' : 'text-[#594d65] dark:text-[#d9cfe6]'
                     )}
                  >
                     <span className="truncate">{t.label}</span>
                     <span className={clsx('shrink-0 tabular-nums', active ? 'text-white/85' : 'text-[#7b6b8c] dark:text-[#a99cba]')}>
                        {rowsOf(board, t.kind).length}
                     </span>
                  </button>
               );
            })}
         </div>
         {board.done ? <DoneLine done={board.done} /> : null}
         <div role="tabpanel" aria-label={current.label}>
            {rows.length === 0 ? (
               <p className="mt-8 text-center text-[16px] text-[#594d65] dark:text-[#d9cfe6]">{current.empty}</p>
            ) : (
               <ul className="mt-4 flex flex-col gap-3">
                  {rows.map((row) => (
                     <RowCard key={row.key} row={row} kind={tab} />
                  ))}
               </ul>
            )}
         </div>
         <p className="mt-6 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#a99cba]">
            Be kind and short. Never share anyone&apos;s number or what they owe with anyone else.
         </p>
      </Shell>
   );
}
