import { useState } from 'react';

import { ArrowLeftRight } from 'lucide-react';

import { BUTTON } from '@/app/admin/user/pageParts';
import { bkkDateTime } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Move Messenger" on /admin/user/:id (2026-12-06): when a borrower lost their Facebook (restricted, hacked) and
// writes to the Page from a new one, the team points the account at the new thread. Lists Page threads from the
// last 30 days that belong to nobody (admin_messenger_move_candidates), names like theirs first; picking one runs
// admin_move_messenger (migration 20261206120000), which reminders, bot replies and inbound messages then follow.
// Team-only on purpose: a borrower-side switch would let anyone put their Facebook on an approved account.

export interface MessengerCandidate {
   contact_id: string;
   facebook_name: string | null;
   first_seen_at: string;
   last_seen_at: string;
   message_count: number;
   last_text: string | null;
}

export const parseCandidates = (res: unknown): MessengerCandidate[] =>
   Array.isArray(res)
      ? (res as Record<string, unknown>[])
           .filter((r) => typeof r.contact_id === 'string')
           .map((r) => ({
              contact_id: r.contact_id as string,
              facebook_name: typeof r.facebook_name === 'string' ? r.facebook_name : null,
              first_seen_at: typeof r.first_seen_at === 'string' ? r.first_seen_at : '',
              last_seen_at: typeof r.last_seen_at === 'string' ? r.last_seen_at : '',
              message_count: Number(r.message_count ?? 0),
              last_text: typeof r.last_text === 'string' ? r.last_text : null
           }))
      : [];

const nameWords = (s: string | null | undefined) =>
   (s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z\s]/g, '')
      .split(/\s+/)
      .filter((w) => w.length >= 3);

/** How much a thread's name looks like theirs: words sharing their first 3 letters. Pure. */
export const nameScore = (candidate: string | null, names: Array<string | null | undefined>): number => {
   const mine = names.flatMap(nameWords).map((w) => w.slice(0, 3));
   return nameWords(candidate).filter((w) => mine.includes(w.slice(0, 3))).length;
};

/** Name matches first, then newest; a typed filter keeps only names containing it. Pure. */
export const rankCandidates = (rows: MessengerCandidate[], names: Array<string | null | undefined>, filter = ''): MessengerCandidate[] => {
   const q = filter.trim().toLowerCase();
   return rows
      .filter((r) => !q || (r.facebook_name ?? '').toLowerCase().includes(q))
      .map((r) => ({ r, score: nameScore(r.facebook_name, names) }))
      .sort((a, b) => b.score - a.score || b.r.last_seen_at.localeCompare(a.r.last_seen_at))
      .map(({ r }) => r);
};

export default function MoveMessengerButton({
   userId,
   names,
   onMoved
}: {
   userId: string;
   /** Their Facebook name and real/display name, to put look-alike threads first. */
   names: Array<string | null | undefined>;
   onMoved: () => void;
}) {
   const [open, setOpen] = useState(false);
   const [rows, setRows] = useState<MessengerCandidate[] | null>(null);
   const [filter, setFilter] = useState('');
   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState<string | null>(null);

   const show = async () => {
      setOpen(true);
      setMessage(null);
      setRows(null);
      const { data, error } = await getSupabaseBrowserClient().rpc('admin_messenger_move_candidates' as never, { p_user: userId } as never);
      if (error) {
         setMessage(error.message);
         setRows([]);
         return;
      }
      setRows(parseCandidates(data));
   };

   const move = async (row: MessengerCandidate) => {
      if (
         !window.confirm(
            `Move this account's Messenger to "${row.facebook_name ?? 'this thread'}"? Reminders and replies will go there from now on.`
         )
      ) {
         return;
      }
      setBusy(true);
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'admin_move_messenger' as never,
         { p_user: userId, p_contact: row.contact_id } as never
      );
      setBusy(false);
      const res = data as { ok?: boolean; error?: string } | null;
      if (error || !res?.ok) {
         setMessage(error?.message ?? res?.error ?? 'Could not move it.');
         return;
      }
      setOpen(false);
      onMoved();
   };

   if (!open) {
      return (
         <button
            type="button"
            onClick={() => void show()}
            title="They lost their Facebook and write from a new one: link the new Messenger thread"
            className={BUTTON}
         >
            <ArrowLeftRight aria-hidden="true" className="size-4 text-[#a89bb8]" /> Move Messenger
         </button>
      );
   }

   const list = rows ? rankCandidates(rows, names, filter) : null;
   return (
      <div className="mt-2 w-full rounded-2xl border border-[#3d1f6e] bg-[#1c0a3a] p-4">
         <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold text-white">Which Messenger thread is theirs now?</p>
            <button type="button" onClick={() => setOpen(false)} className="ml-auto text-sm font-bold text-[#a89bb8]">
               Cancel
            </button>
         </div>
         <p className="mt-1 text-xs text-[#a89bb8]">
            New Page chats from the last 30 days not linked to any account. Names like theirs are on top.
         </p>
         <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by Facebook name"
            className="mt-3 w-full rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-sm text-white placeholder:text-[#7d6b99]"
         />
         {message ? <p className="mt-2 text-sm font-bold text-red-300">{message}</p> : null}
         {list === null ? (
            <p className="mt-3 text-sm text-[#a89bb8]">Loading…</p>
         ) : list.length === 0 ? (
            <p className="mt-3 text-sm text-[#a89bb8]">
               No unlinked threads{filter ? ' with that name' : ''}. Ask them to message the Page first.
            </p>
         ) : (
            <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
               {list.map((row) => (
                  <li key={row.contact_id} className="flex items-start gap-3 rounded-xl bg-[#241044] px-3 py-2">
                     <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white">
                           {row.facebook_name ?? 'No name'}
                           {nameScore(row.facebook_name, names) > 0 ? (
                              <span className="ml-2 text-xs text-emerald-300">name matches</span>
                           ) : null}
                        </p>
                        <p className="text-xs text-[#a89bb8]">
                           {row.message_count} messages · first {bkkDateTime(row.first_seen_at)} · last {bkkDateTime(row.last_seen_at)}
                        </p>
                        {row.last_text ? <p className="mt-1 break-words text-xs text-[#cfc6dd]">“{row.last_text}”</p> : null}
                        <a
                           href={`https://login.sendpulse.com/chatbots/chats?contact_id=${encodeURIComponent(row.contact_id)}&channel=messenger`}
                           target="_blank"
                           rel="noreferrer"
                           className="text-xs text-[#b48cff]"
                        >
                           Open chat
                        </a>
                     </div>
                     <button
                        type="button"
                        disabled={busy}
                        onClick={() => void move(row)}
                        className="shrink-0 rounded-lg bg-[#8336f0] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                     >
                        {busy ? 'Moving…' : 'Use this one'}
                     </button>
                  </li>
               ))}
            </ul>
         )}
      </div>
   );
}
