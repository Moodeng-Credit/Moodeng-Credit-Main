'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import { BentoState } from '@/app/admin/bento/Bento';
import { BentoFold } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/calls.css';
import { type BookingRow, bookingRows, type BookingScreen, type BookingUser } from '@/app/admin/outstandingModel';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Calls → Waiting to book: everyone we said ✅ good fit to on pre-screening who hasn't got a call on the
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
   const state = (row: BookingRow) =>
      row.stage === 'call_passed' ? (
         <BentoState tone="warn">
            {row.callOutcome === 'no_show'
               ? `Missed the call on ${when(row.callStartsAt)}. They need a new time.`
               : `The call was on ${when(row.callStartsAt)}. No yes or no yet.`}
         </BentoState>
      ) : row.stage === 'booked' ? (
         <BentoState tone="good">Call {when(row.callStartsAt) || 'booked'}</BentoState>
      ) : (
         <BentoState tone={row.waitingDays >= 2 ? 'warn' : 'plain'}>
            Waiting {row.waitingDays === 0 ? 'since today' : `${row.waitingDays} day${row.waitingDays === 1 ? '' : 's'}`}
            {row.stage === 'no_account' ? ', no account linked' : ''}
         </BentoState>
      );

   return (
      <section className="calls-book">
         <BentoFold hint="Good fit, no call yet" title="Who is on this list">
            <p>
               People we said “good fit” to on pre-screening who are not approved or rejected yet: no call booked, or the call time passed
               (they missed it, or it waits for your decision). Longest wait first. Last {WINDOW_DAYS} days.
            </p>
         </BentoFold>
         {error ? (
            <p className="bento-notice" role="alert">
               <BentoState tone="bad">Could not load the list. ({error})</BentoState>
            </p>
         ) : null}
         <div className="calls-tabs" role="group" aria-label="Which people">
            {(
               [
                  ['waiting', 'Not booked', waiting.length],
                  ['missed', 'Missed their call', missed.length],
                  ['passed', 'Call passed, no decision', passed.length],
                  ['booked', 'Call booked', booked.length]
               ] as const
            ).map(([id, label, count]) => (
               <button aria-pressed={filter === id} key={id} onClick={() => setFilter(id)} type="button">
                  {label}
                  {rows ? <b>{count}</b> : null}
               </button>
            ))}
         </div>
         {!rows && !error ? (
            <div aria-busy="true" className="bento-tray calls-wait" role="status">
               <div className="bento-box" data-tone="white">
                  <BentoIcon name="phone-clock" size={56} />
                  <p>Loading the list…</p>
               </div>
            </div>
         ) : null}
         {rows ? (
            <div className="bento-tray calls-group">
               <h2 className="calls-group-title">
                  Waiting to book <span>{waiting.length + missed.length + passed.length}</span>
               </h2>
               {shown.length ? (
                  <ul>
                     {shown.map((row) => (
                        <li className="calls-row" data-tone={row.stage === 'call_passed' ? 'butter' : undefined} key={row.id}>
                           <div className="calls-row-line">
                              <span className="calls-row-who">
                                 <span className="calls-row-name">
                                    <PersonLink userId={row.userId} trail={trail} className="calls-name">
                                       {row.name}
                                    </PersonLink>
                                    {row.score != null ? <span className="calls-quiet">{row.score}/100</span> : null}
                                 </span>
                                 {row.username ? <span className="calls-row-sub">@{row.username}</span> : null}
                              </span>
                              <span className="calls-row-acts">
                                 {row.userId ? (
                                    <PersonLink userId={row.userId} trail={trail} className="bento-btn">
                                       Account
                                    </PersonLink>
                                 ) : null}
                                 <Link to={`/admin/pre-screening?screen=${row.id}`} className="bento-btn">
                                    Pre-screening
                                 </Link>
                              </span>
                           </div>
                           <div className="calls-book-facts">
                              {state(row)}
                              <span>
                                 Good fit since {when(row.decidedAt ?? row.createdAt)}
                                 {row.decidedBy ? `, by ${row.decidedBy}` : ''}
                              </span>
                              <span>
                                 {row.bookNudges
                                    ? `Reminded ${row.bookNudges} ${row.bookNudges === 1 ? 'time' : 'times'}, last ${when(row.bookNudgedAt)}`
                                    : 'No reminder yet'}
                              </span>
                              <span>
                                 {[row.messenger ? 'Messenger' : null, row.whatsapp ? 'WhatsApp' : null].filter(Boolean).join(' and ') ||
                                    'No Messenger or WhatsApp'}
                              </span>
                           </div>
                        </li>
                     ))}
                  </ul>
               ) : (
                  <p className="calls-none">
                     {filter === 'waiting' ? 'Nobody is waiting to book.' : filter === 'booked' ? 'No calls booked.' : 'Nobody here.'}
                  </p>
               )}
            </div>
         ) : null}
      </section>
   );
}
