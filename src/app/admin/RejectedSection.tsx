'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { useSearchParams } from 'react-router-dom';

import { buildRejectionEvent, buildUserEvents } from '@/app/admin/adminLiveData';
import { type AdminCallApprovalRow, approveAdminUser } from '@/app/admin/adminSupabase';
import CallSheet from '@/app/admin/CallSheet';
import { PageIcon } from '@/app/admin/PageIcon';
import PersonLink from '@/app/admin/trail/PersonLink';
import { useKeepInAddress } from '@/app/admin/trail/useKeepInAddress';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// People → Rejected: everyone whose loan access is 'rejected', newest first. Shows when and by whom,
// and whether it's for good or "for now" (users.loan_access_retry_at — an hourly job reopens them on
// that day). Also why, when a reason was saved, and apart from it what they wrote when they asked. Approve after all = the same approve_user action as the Directory and the Telegram card.

interface RejectedRow {
   userId: string;
   name: string;
   username: string | null;
   facebookName: string | null;
   retryAt: string | null;
   rejectedAt: string | null;
   decidedBy: string | null;
   /** Why the team or the AI said no, when that was saved. */
   why: string | null;
   /** The borrower's own words when they asked for access, not our reason. */
   theirWords: string | null;
   callStartsAt: string | null;
}

type Row = Record<string, unknown>;
const str = (value: unknown) => (typeof value === 'string' && value ? value : null);

async function fetchRejected(): Promise<RejectedRow[]> {
   const supabase = getSupabaseBrowserClient();
   const { data: users, error } = await supabase
      .from('users')
      .select(
         'id,username,display_name,facebook_name,loan_access_retry_at,updated_at,video_call_starts_at,loan_access_status,loan_access_approved_at,loan_access_reject_reason,blocked_for_good_at,ghosted_at,ghosted_by'
      )
      .eq('loan_access_status', 'rejected')
      .limit(1000);
   if (error) throw new Error(error.message);
   const ids = (users ?? []).map((u) => (u as Row).id as string);
   const latest = new Map<string, Row>();
   const prescreens = new Map<string, Row[]>();
   for (let i = 0; i < ids.length; i += 200) {
      const some = ids.slice(i, i + 200);
      const [{ data: requests, error: reqError }, { data: screens, error: screenError }] = await Promise.all([
         supabase
            .from('loan_access_requests')
            .select('user_id,status,reason,display_name,decided_at,decided_by,created_at')
            .in('user_id', some)
            .eq('status', 'rejected')
            .order('decided_at', { ascending: false, nullsFirst: false }),
         supabase
            .from('pre_screenings')
            .select('user_id,team_decision,team_decided_at,team_decided_by,team_reason')
            .in('user_id', some)
            .eq('team_decision', 'not_fit')
      ]);
      if (reqError ?? screenError) throw new Error((reqError ?? screenError)?.message);
      for (const p of (screens ?? []) as Row[]) prescreens.set(p.user_id as string, [...(prescreens.get(p.user_id as string) ?? []), p]);
      for (const r of (requests ?? []) as Row[]) if (!latest.has(r.user_id as string)) latest.set(r.user_id as string, r);
   }
   const rows = ((users ?? []) as Row[]).map((u): RejectedRow => {
      const req = latest.get(u.id as string);
      // The same words the person's own history shows for the rejection.
      const event = buildRejectionEvent(u, buildUserEvents(u), prescreens.get(u.id as string) ?? [], null)[0];
      return {
         userId: u.id as string,
         name: str(u.display_name) ?? str(req?.display_name) ?? str(u.facebook_name) ?? str(u.username) ?? 'Borrower',
         username: str(u.username),
         facebookName: str(u.facebook_name),
         retryAt: str(u.loan_access_retry_at),
         rejectedAt: str(req?.decided_at) ?? str(event?.at) ?? str(u.updated_at),
         decidedBy: str(req?.decided_by) ?? (req ? null : str(event?.actorName)),
         why: str(event?.detail),
         theirWords: str(req?.reason),
         callStartsAt: str(u.video_call_starts_at)
      };
   });
   return rows.sort((a, b) => Date.parse(b.rejectedAt ?? '') - Date.parse(a.rejectedAt ?? '') || 0);
}

const formatDate = (iso: string | null) =>
   iso
      ? new Date(iso).toLocaleString('en-US', {
           timeZone: 'Asia/Bangkok',
           day: 'numeric',
           month: 'short',
           hour: 'numeric',
           minute: '2-digit'
        })
      : '';

const asSheetRow = (row: RejectedRow): AdminCallApprovalRow => ({
   userId: row.userId,
   name: row.name,
   username: row.username,
   facebookName: row.facebookName,
   loanAccessStatus: 'rejected',
   callStartsAt: row.callStartsAt,
   host: null,
   joinUrl: null,
   attendance: null,
   outcome: null,
   outcomeAt: null,
   request: null
});

const SHOWN = ['all', 'for_good', 'for_now'] as const;
type Shown = (typeof SHOWN)[number];

export default function RejectedSection({ onCountChange }: { onCountChange?: (count: number) => void }) {
   const [rows, setRows] = useState<RejectedRow[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [busyId, setBusyId] = useState<string | null>(null);
   const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
   const [sheetRow, setSheetRow] = useState<AdminCallApprovalRow | null>(null);
   const [params] = useSearchParams();
   const [query, setQuery] = useState(() => params.get('find') ?? '');
   const [filter, setFilter] = useState<Shown>(() => SHOWN.find((s) => s === params.get('show')) ?? 'all');
   useKeepInAddress({ show: filter === 'all' ? '' : filter, find: query.trim() });

   const load = useCallback(async () => {
      try {
         setRows(await fetchRejected());
         setError(null);
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load rejected people.');
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);
   useAdminLiveReload(['users', 'loan_access_requests'], () => load());

   useEffect(() => {
      if (rows) onCountChange?.(rows.length);
   }, [rows, onCountChange]);

   const shown = useMemo(() => {
      const q = query.trim().toLowerCase();
      return (rows ?? []).filter((r) => {
         if (filter === 'for_good' && r.retryAt) return false;
         if (filter === 'for_now' && !r.retryAt) return false;
         return !q || `${r.name} ${r.username ?? ''} ${r.facebookName ?? ''}`.toLowerCase().includes(q);
      });
   }, [rows, query, filter]);

   const trail = { label: 'Rejected', ids: shown.map((r) => r.userId) };
   const forNowCount = (rows ?? []).filter((r) => r.retryAt).length;

   const approve = async (row: RejectedRow) => {
      if (!window.confirm(`Approve ${row.name} for a LOAN after all?\n\nThey're told now that they can borrow.`)) return;
      setBusyId(row.userId);
      setNotice(null);
      try {
         const result = await approveAdminUser(row.userId);
         setNotice({ ok: result.ok, text: result.summary });
         await load();
      } catch (err) {
         setNotice({ ok: false, text: err instanceof Error ? err.message : 'Could not approve.' });
      } finally {
         setBusyId(null);
      }
   };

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
         {sheetRow ? <CallSheet onClose={() => setSheetRow(null)} row={sheetRow} /> : null}
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               <PageIcon tab="rejected" />
               Rejected {rows ? <span className="text-[#a89bb8]">{rows.length}</span> : null}
            </h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               Everyone we said no to, newest first. They can&apos;t book a call or ask again. “For now” people reopen by themselves on
               their date; “for good” stay closed unless you approve them here.
            </p>
         </div>
         {notice ? (
            <p
               className={`rounded-2xl border p-4 text-base font-bold ${notice.ok ? 'border-emerald-900 bg-emerald-950/60 text-emerald-300' : 'border-amber-900 bg-amber-950/60 text-amber-300'}`}
            >
               {notice.text}
            </p>
         ) : null}
         {error ? <p className="rounded-2xl border border-red-900 bg-red-950/60 p-4 text-base font-bold text-red-300">{error}</p> : null}
         {!rows && !error ? <p className="text-lg text-[#a89bb8]">Loading…</p> : null}
         <div className="flex flex-wrap items-center gap-3">
            <input
               type="search"
               value={query}
               onChange={(e) => setQuery(e.target.value)}
               placeholder="Search by name, username or Facebook name"
               className="w-full max-w-md rounded-xl border border-[#3d1f6e] bg-[#1c0a3a] px-4 py-2.5 text-base text-white placeholder:text-[#a89bb8]"
            />
            {chip('all', 'All')}
            {chip('for_good', `For good ${(rows?.length ?? 0) - forNowCount}`)}
            {chip('for_now', `For now ${forNowCount}`)}
         </div>
         {rows ? (
            shown.length ? (
               <ul className="space-y-3">
                  {shown.map((row) => (
                     <li key={row.userId} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                           <div className="min-w-0">
                              <PersonLink
                                 className="break-words text-lg font-black text-white underline underline-offset-4"
                                 trail={trail}
                                 userId={row.userId}
                              >
                                 {row.name}
                              </PersonLink>
                              {row.username || row.facebookName ? (
                                 <p className="break-words text-sm text-[#c9bde0]">
                                    {[row.username ? `@${row.username}` : null, row.facebookName ? `FB: ${row.facebookName}` : null]
                                       .filter(Boolean)
                                       .join(' · ')}
                                 </p>
                              ) : null}
                              <p className="mt-0.5 text-sm font-bold text-red-300">
                                 Rejected {formatDate(row.rejectedAt)}
                                 {row.decidedBy ? ` · by ${row.decidedBy}` : ''}
                              </p>
                              <p className={`mt-0.5 text-sm font-black ${row.retryAt ? 'text-amber-300' : 'text-[#a89bb8]'}`}>
                                 {row.retryAt ? `⏳ For now — can ask again ${formatDate(row.retryAt)}` : '🚫 For good'}
                              </p>
                              <p className="mt-1 break-words text-sm text-[#c9bde0]">
                                 {row.why ? `Why we said no: ${row.why}` : 'No reason was saved.'}
                              </p>
                              {row.theirWords ? (
                                 <p className="mt-0.5 break-words text-sm text-[#a89bb8]">What they wrote: “{row.theirWords}”</p>
                              ) : null}
                           </div>
                           <div className="flex flex-wrap gap-2">
                              <button
                                 type="button"
                                 onClick={() => setSheetRow(asSheetRow(row))}
                                 className="rounded-xl border border-[#8336f0] px-4 py-2 text-sm font-black text-white hover:bg-[#2a1453]"
                              >
                                 📋 Call sheet
                              </button>
                              <button
                                 type="button"
                                 disabled={busyId === row.userId}
                                 onClick={() => approve(row)}
                                 className="rounded-xl border border-emerald-700 px-4 py-2 text-sm font-black text-emerald-300 hover:bg-emerald-950 disabled:opacity-50"
                              >
                                 ✅ Approve for loan after all
                              </button>
                           </div>
                        </div>
                     </li>
                  ))}
               </ul>
            ) : (
               <p className="text-base text-[#a89bb8]">{query || filter !== 'all' ? 'No match.' : 'Nobody is rejected.'}</p>
            )
         ) : null}
      </section>
   );
}
