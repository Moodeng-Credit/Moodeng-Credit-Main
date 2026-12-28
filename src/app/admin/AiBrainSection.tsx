'use client';

import { useCallback, useEffect, useState } from 'react';

import { PageIcon } from '@/app/admin/PageIcon';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Risk → AI brain (George, 2026-12-01): the one place the AIs' lessons live. Every Monday the
// learning job looks at finished loans and proposes lessons; nothing reaches an AI until someone taps
// Approve here. Retire takes a lesson out again. The team can also write a lesson of its own (live at
// once). Today the borrower-review AI (the Fund popup's "AI read") uses the live lessons.

type BrainLesson = {
   id: string;
   area: string;
   lesson: string;
   evidence: { n?: number; why?: string; week_of?: string } | null;
   status: 'proposed' | 'live' | 'retired';
   source: string;
   created_at: string;
   decided_at: string | null;
};

const STATUS_STYLE: Record<BrainLesson['status'], string> = {
   proposed: 'bg-[#4a3500] text-[#ffd27a]',
   live: 'bg-[#0f3d22] text-[#7ee2a1]',
   retired: 'bg-[#2a2236] text-[#a89bb8]'
};

const errorText = (err: unknown, fallback: string) => (err as { message?: string } | null)?.message || fallback;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');

export default function AiBrainSection() {
   const [lessons, setLessons] = useState<BrainLesson[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [busyId, setBusyId] = useState<string | null>(null);
   const [draft, setDraft] = useState('');
   const [area, setArea] = useState<'lending' | 'papers'>('lending');
   const [adding, setAdding] = useState(false);
   const [showRetired, setShowRetired] = useState(false);

   const load = useCallback(async () => {
      setError(null);
      const { data, error: rpcError } = await getSupabaseBrowserClient().rpc('admin_ai_brain_list');
      if (rpcError) setError(errorText(rpcError, 'Could not load the lessons.'));
      else setLessons((data ?? []) as BrainLesson[]);
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   const decide = async (id: string, status: 'live' | 'retired') => {
      setBusyId(id);
      setError(null);
      const { data, error: rpcError } = await getSupabaseBrowserClient().rpc('admin_ai_brain_decide', { p_id: id, p_status: status });
      if (rpcError) setError(errorText(rpcError, 'Could not save.'));
      else setLessons((data ?? []) as BrainLesson[]);
      setBusyId(null);
   };

   const add = async () => {
      if (draft.trim().length < 5) return;
      setAdding(true);
      setError(null);
      const { data, error: rpcError } = await getSupabaseBrowserClient().rpc('admin_ai_brain_add', { p_lesson: draft.trim(), p_area: area });
      if (rpcError) setError(errorText(rpcError, 'Could not add the lesson.'));
      else {
         setLessons((data ?? []) as BrainLesson[]);
         setDraft('');
      }
      setAdding(false);
   };

   const visible = (lessons ?? []).filter((l) => showRetired || l.status !== 'retired');
   const counts = {
      proposed: (lessons ?? []).filter((l) => l.status === 'proposed').length,
      live: (lessons ?? []).filter((l) => l.status === 'live').length,
      retired: (lessons ?? []).filter((l) => l.status === 'retired').length
   };

   return (
      <section className="space-y-6">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl"><PageIcon tab="ai-brain" />AI brain</h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               What our AI has learned from past loans. Every Monday at 09:30 it looks at finished loans and proposes lessons in the team
               chat, and what it missed on papers that week. Nothing is used until you approve it here. Live lessons go into the borrower
               AI read in the Fund popup; the ones marked “papers” go to the AI that reads payslips and histories.
            </p>
            <p className="mt-2 text-sm text-[#a89bb8]">
               {counts.live} live · {counts.proposed} waiting · {counts.retired} retired
            </p>
         </div>

         {error ? <p className="rounded-xl bg-[#3d0f0f] p-3 text-sm text-[#ffb4b4]">{error}</p> : null}

         <div className="space-y-3 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
            <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Add your own lesson</p>
            <textarea
               value={draft}
               onChange={(e) => setDraft(e.target.value)}
               rows={2}
               maxLength={400}
               placeholder="e.g. A loan to pay another loan is a hold, whatever the income."
               className="w-full rounded-xl border border-[#2a1453] bg-[#140630] p-3 text-sm text-white"
            />
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-white">
               {(
                  [
                     ['lending', 'About who repays'],
                     ['papers', 'About reading papers']
                  ] as const
               ).map(([value, label]) => (
                  <label className="flex min-h-11 items-center gap-2" key={value}>
                     <input checked={area === value} name="lesson-area" onChange={() => setArea(value)} type="radio" value={value} />
                     {label}
                  </label>
               ))}
            </div>
            <button
               type="button"
               onClick={add}
               disabled={adding || draft.trim().length < 5}
               className="rounded-full bg-[#8336f0] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
            >
               {adding ? 'Adding…' : 'Add (live now)'}
            </button>
         </div>

         <div className="space-y-3">
            {lessons === null ? <p className="text-sm text-[#a89bb8]">Loading…</p> : null}
            {lessons && !visible.length ? (
               <p className="text-sm text-[#a89bb8]">No lessons yet. The first weekly run is Monday 09:30; it only proposes one when the numbers are clear.</p>
            ) : null}
            {visible.map((l) => (
               <div key={l.id} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                     <span className={`rounded-full px-2 py-0.5 font-black uppercase ${STATUS_STYLE[l.status]}`}>{l.status}</span>
                     <span className="text-[#a89bb8]">{l.area}</span>
                     <span className="text-[#a89bb8]">· {l.source === 'team' ? 'written by the team' : `proposed ${day(l.created_at)}`}</span>
                     {l.evidence?.n ? <span className="text-[#a89bb8]">· {l.evidence.n} loans</span> : null}
                  </div>
                  <p className="mt-2 text-base text-white">{l.lesson}</p>
                  {l.evidence?.why ? <p className="mt-1 text-sm text-[#a89bb8]">{l.evidence.why}</p> : null}
                  <div className="mt-3 flex gap-2">
                     {l.status !== 'live' ? (
                        <button
                           type="button"
                           onClick={() => decide(l.id, 'live')}
                           disabled={busyId === l.id}
                           className="rounded-full bg-[#1f7a3d] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
                        >
                           Approve
                        </button>
                     ) : null}
                     {l.status !== 'retired' ? (
                        <button
                           type="button"
                           onClick={() => decide(l.id, 'retired')}
                           disabled={busyId === l.id}
                           className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8] disabled:opacity-50"
                        >
                           {l.status === 'proposed' ? 'Reject' : 'Retire'}
                        </button>
                     ) : null}
                  </div>
               </div>
            ))}
            {counts.retired ? (
               <button type="button" onClick={() => setShowRetired((v) => !v)} className="text-sm font-black text-[#a89bb8] underline">
                  {showRetired ? 'Hide retired' : `Show retired (${counts.retired})`}
               </button>
            ) : null}
         </div>
      </section>
   );
}
