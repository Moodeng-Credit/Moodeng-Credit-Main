'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import { type BookingRow, bookingRows, type BookingScreen, type BookingUser } from '@/app/admin/outstandingModel';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// People → Waiting to book: everyone we said ✅ good fit to on pre-screening who hasn't got a call on the
// calendar yet (and isn't approved or rejected). The same people the 03:30 Telegram digest lists under
// "Good fit but no call booked", but all days in one place. Booked calls sit at the bottom.

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const WINDOW_DAYS = 30;

async function fetchWaiting(): Promise<BookingRow[]> {
   const supabase = getSupabaseBrowserClient();
   const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
   const { data: screens, error } = await supabase
      .from('pre_screenings')
      .select('id,name,score,user_id,team_decided_at,team_decided_by,created_at,book_nudges,book_nudged_at')
      .eq('team_decision', 'good')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500);
   if (error) throw new Error(error.message);
   const list: BookingScreen[] = ((screens ?? []) as Row[]).map((s) => ({
      id: s.id as string,
      name: str(s.name) ?? 'Someone',
      score: typeof s.score === 'number' ? s.score : null,
      userId: str(s.user_id),
      decidedAt: str(s.team_decided_at),
      decidedBy: str(s.team_decided_by),
      createdAt: s.created_at as string,
      bookNudges: typeof s.book_nudges === 'number' ? s.book_nudges : 0,
      bookNudgedAt: str(s.book_nudged_at)
   }));
   const ids = [...new Set(list.map((s) => s.userId).filter((x): x is string => !!x))];
   const users: BookingUser[] = [];
   for (let i = 0; i < ids.length; i += 200) {
      const { data, error: userError } = await supabase
         .from('users')
         .select(
            'id,username,loan_access_status,video_call_starts_at,video_call_booking_uid,video_call_outcome,messenger_psid,whatsapp_number'
         )
         .in('id', ids.slice(i, i + 200));
      if (userError) throw new Error(userError.message);
      for (const u of (data ?? []) as Row[]) {
         users.push({
            id: u.id as string,
            username: str(u.username),
            loanAccessStatus: str(u.loan_access_status),
            callStartsAt: str(u.video_call_starts_at),
            bookingUid: str(u.video_call_booking_uid),
            callOutcome: str(u.video_call_outcome),
            messenger: !!str(u.messenger_psid),
            whatsapp: !!str(u.whatsapp_number)
         });
      }
   }
   return bookingRows(list, users, Date.now());
}

const when = (iso: string | null) =>
   iso
      ? new Date(iso).toLocaleString('en-US', {
           timeZone: 'Asia/Bangkok',
           day: 'numeric',
           month: 'short',
           hour: 'numeric',
           minute: '2-digit'
        })
      : '';

export default function WaitingToBookSection({ onCountChange }: { onCountChange?: (count: number) => void }) {
   const [rows, setRows] = useState<BookingRow[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [filter, setFilter] = useState<'waiting' | 'missed' | 'passed' | 'booked'>('waiting');

   const load = useCallback(async () => {
      try {
         setRows(await fetchWaiting());
         setError(null);
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load.');
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);
   useAdminLiveReload(['users', 'loan_access_requests'], () => load());

   const waiting = useMemo(() => (rows ?? []).filter((r) => r.stage === 'not_booked' || r.stage === 'no_account'), [rows]);
   // A missed call needs a new time, not a yes or no: only the others wait for a decision, like on the Calls list.
   const missed = useMemo(() => (rows ?? []).filter((r) => r.stage === 'call_passed' && r.callOutcome === 'no_show'), [rows]);
   const passed = useMemo(() => (rows ?? []).filter((r) => r.stage === 'call_passed' && r.callOutcome !== 'no_show'), [rows]);
   const booked = useMemo(() => (rows ?? []).filter((r) => r.stage === 'booked'), [rows]);
   useEffect(() => {
      if (rows) onCountChange?.(waiting.length + missed.length + passed.length);
   }, [rows, waiting.length, missed.length, passed.length, onCountChange]);

   const shown = { waiting, missed, passed, booked }[filter];
   const trail = { label: 'Waiting to book', ids: shown.map((r) => r.userId) };
   const chip = (id: typeof filter, label: string) => (
      <button
         type="button"
         onClick={() => setFilter(id)}
         className={`rounded-full px-4 py-1.5 text-sm font-black ${filter === id ? 'bg-[#8336f0] text-white' : 'border border-[#3d1f6e] text-[#c9bde0] hover:bg-[#2a1453]'}`}
      >
         {label}
      </button>
   );

   return (
      <section className="space-y-6">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               Waiting to book {rows ? <span className="text-[#a89bb8]">{waiting.length + missed.length + passed.length}</span> : null}
            </h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               ✅ Good fit on pre-screening and not approved or rejected yet: no call booked, or the call time passed (missed it, or waiting
               for your decision). Longest wait first. Last {WINDOW_DAYS} days.
            </p>
         </div>
         {error ? <p className="rounded-2xl border border-red-900 bg-red-950/60 p-4 text-base font-bold text-red-300">{error}</p> : null}
         {!rows && !error ? <p className="text-lg text-[#a89bb8]">Loading…</p> : null}
         <div className="flex flex-wrap items-center gap-3">
            {chip('waiting', `Not booked ${waiting.length}`)}
            {chip('missed', `Missed their call ${missed.length}`)}
            {chip('passed', `Call passed, no decision ${passed.length}`)}
            {chip('booked', `Call booked ${booked.length}`)}
         </div>
         {rows ? (
            shown.length ? (
               <ul className="space-y-3">
                  {shown.map((row) => (
                     <li key={row.id} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                           <div className="min-w-0">
                              <p className="break-words text-lg font-black text-white">
                                 <PersonLink userId={row.userId} trail={trail} className="hover:underline">
                                    {row.name}
                                 </PersonLink>
                                 {row.score != null ? <span className="ml-2 text-sm font-bold text-[#a89bb8]">{row.score}/100</span> : null}
                              </p>
                              {row.username ? <p className="break-words text-sm text-[#c9bde0]">@{row.username}</p> : null}
                              <p className="mt-0.5 text-sm font-bold text-emerald-300">
                                 ✅ {when(row.decidedAt ?? row.createdAt)}
                                 {row.decidedBy ? ` · by ${row.decidedBy}` : ''}
                              </p>
                              {row.stage === 'call_passed' ? (
                                 <p className="mt-0.5 text-sm font-black text-amber-300">
                                    {row.callOutcome === 'no_show'
                                       ? `🚫 Missed the call ${when(row.callStartsAt)} — needs to rebook`
                                       : `📞 Call was ${when(row.callStartsAt)} — no approve/reject yet`}
                                 </p>
                              ) : row.stage === 'booked' ? (
                                 <p className="mt-0.5 text-sm font-black text-emerald-300">📅 Call {when(row.callStartsAt) || 'booked'}</p>
                              ) : (
                                 <p className={`mt-0.5 text-sm font-black ${row.waitingDays >= 2 ? 'text-amber-300' : 'text-[#c9bde0]'}`}>
                                    ⏳ Waiting{' '}
                                    {row.waitingDays === 0 ? 'since today' : `${row.waitingDays} day${row.waitingDays === 1 ? '' : 's'}`}
                                    {row.stage === 'no_account' ? ' · no account linked' : ''}
                                 </p>
                              )}
                              <p className="mt-0.5 text-sm text-[#a89bb8]">
                                 {row.bookNudges ? `Reminded ${row.bookNudges}× (last ${when(row.bookNudgedAt)})` : 'No reminder yet'}
                                 {' · '}
                                 {[row.messenger ? 'Messenger' : null, row.whatsapp ? 'WhatsApp' : null].filter(Boolean).join(' + ') ||
                                    'no Messenger/WhatsApp'}
                              </p>
                           </div>
                           <div className="flex flex-wrap gap-2">
                              {row.userId ? (
                                 <PersonLink
                                    userId={row.userId}
                                    trail={trail}
                                    className="rounded-xl border border-[#8336f0] px-4 py-2 text-sm font-black text-white hover:bg-[#2a1453]"
                                 >
                                    Account
                                 </PersonLink>
                              ) : null}
                              <Link
                                 to={`/admin/pre-screening?screen=${row.id}`}
                                 className="rounded-xl border border-[#3d1f6e] px-4 py-2 text-sm font-black text-[#c9bde0] hover:bg-[#2a1453]"
                              >
                                 Pre-screening
                              </Link>
                           </div>
                        </div>
                     </li>
                  ))}
               </ul>
            ) : (
               <p className="text-base text-[#a89bb8]">
                  {filter === 'waiting' ? 'Nobody is waiting to book.' : filter === 'booked' ? 'No calls booked.' : 'Nobody here.'}
               </p>
            )
         ) : null}
      </section>
   );
}
