'use client';

import { useEffect, useState } from 'react';

import {
   type CallFollowupSuggestion,
   createProofRequest,
   getCallFollowups,
   latestOpenProofLink
} from '@/app/admin/adminSupabase';
import { LinkBox } from '@/app/admin/ProofRequestComposer';
import { type OpenProofLink, openProofLinkStatus } from '@/lib/proofRequests';

// Call sheet Done → "Ask them for these?" The AI only ticks Emma's fixed menu (bank statement always;
// whole-month payslips, GScore, the bill when needed) and adds the host's own "ask:" lines word for
// word. The host sees why each one is ticked, changes the ticks, and taps Send — nothing goes out by
// itself. When they send it back, the AI reads it and posts to the KYC chat (see callFollowups.ts).

const FROM_LABEL: Record<CallFollowupSuggestion['from'], string> = {
   always: 'always',
   ai: 'AI',
   guess: 'AI down',
   host: 'your ask:',
   skipped: 'your skip:'
};

export default function CallFollowupsPanel({
   userId,
   name,
   firstName,
   notes,
   redFlags,
   onBack,
   onFinish
}: {
   userId: string;
   name: string;
   firstName: string | null;
   notes: string;
   redFlags: string;
   /** Back to the sheet (keep it open). */
   onBack: () => void;
   /** Close the whole sheet. */
   onFinish: () => void;
}) {
   const [list, setList] = useState<CallFollowupSuggestion[] | null>(null);
   const [ticked, setTicked] = useState<Set<string>>(new Set());
   const [unknownSkips, setUnknownSkips] = useState<string[]>([]);
   const [aiOk, setAiOk] = useState(true);
   const [existing, setExisting] = useState<OpenProofLink | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [made, setMade] = useState<{ token: string } | null>(null);

   useEffect(() => {
      let live = true;
      void latestOpenProofLink(userId)
         .then((r) => live && setExisting(r))
         .catch(() => undefined);
      getCallFollowups(userId, notes, redFlags)
         .then((r) => {
            if (!live) return;
            setList(r.suggestions);
            setTicked(new Set(r.suggestions.filter((s) => s.ask).map((s) => s.item.id)));
            setUnknownSkips(r.unknownSkips);
            setAiOk(r.ai);
         })
         .catch((err) => live && setError(err instanceof Error ? err.message : 'Could not work out what to ask.'));
      return () => {
         live = false;
      };
   }, [userId, notes, redFlags]);

   const toggle = (id: string) =>
      setTicked((t) => {
         const next = new Set(t);
         if (next.has(id)) next.delete(id);
         else next.add(id);
         return next;
      });
   const items = (list ?? []).filter((s) => ticked.has(s.item.id)).map((s) => s.item);

   const send = async () => {
      setBusy(true);
      setError('');
      try {
         const result = await createProofRequest({ userId, items, message: null, send: true });
         setMade({ token: result.token });
      } catch (err) {
         setError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
      } finally {
         setBusy(false);
      }
   };

   return (
      <div
         aria-modal="true"
         className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/40 px-3 py-6 text-[#1f1f1f]"
         role="dialog"
      >
         <div className="w-full max-w-[600px] rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-[18px] font-bold">{made ? `Sent to ${name}` : `Ask ${name} for these?`}</h2>
            {made ? (
               <div className="mt-3 space-y-3">
                  <p className="rounded-md bg-[#eefbf2] p-3 text-[14px] font-semibold text-[#1f6b33]">
                     ✅ Sending their link on Messenger, Telegram and app notifications (whichever they have). When they send it back, the
                     AI reads it and posts what it saw to the KYC chat.
                  </p>
                  <LinkBox firstName={firstName} token={made.token} />
                  <button
                     className="w-full rounded-md bg-[#1f1f1f] py-2 text-[14px] font-semibold text-white"
                     onClick={onFinish}
                     type="button"
                  >
                     Close the sheet
                  </button>
               </div>
            ) : (
               <>
                  <p className="text-[13px] text-[#7a7a7a]">
                     Only these can be asked: the bank statement, whole-month payslips, GScore, the bill, and your own{' '}
                     <code className="rounded bg-[#f2f2f2] px-1">ask:</code> lines. Untick anything you don’t want.
                  </p>
                  {existing ? (
                     <p className="mt-2 rounded-md bg-[#fff6e5] p-2 text-[13px] text-[#8a5a00]">
                        They already have an open link ({openProofLinkStatus(existing)}). Sending makes a second one.
                     </p>
                  ) : null}
                  {!list && !error ? <p className="mt-4 text-[14px] text-[#7a7a7a]">Reading your notes and their file…</p> : null}
                  {list ? (
                     <ul className="mt-3 space-y-1.5">
                        {list.map((s) => {
                           const on = ticked.has(s.item.id);
                           return (
                              <li key={s.item.id}>
                                 <button
                                    aria-pressed={on}
                                    className={`flex w-full items-start gap-2 rounded-md border px-3 py-2 text-left transition ${
                                       on ? 'border-[#6b55f7] bg-[#f4f1ff]' : 'border-[#e3e3e3] bg-white hover:bg-[#fafafa]'
                                    }`}
                                    onClick={() => toggle(s.item.id)}
                                    type="button"
                                 >
                                    <span
                                       className={`mt-0.5 grid size-[16px] shrink-0 place-items-center rounded border text-[10px] font-bold ${
                                          on ? 'border-[#6b55f7] bg-[#6b55f7] text-white' : 'border-[#d4d4d4]'
                                       }`}
                                    >
                                       {on ? '✓' : ''}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                       <span className="block text-[14px] font-semibold">
                                          {s.item.kind === 'question' ? '❓ ' : '📎 '}
                                          {s.item.label}
                                       </span>
                                       <span className="block text-[12px] text-[#7a7a7a]">
                                          <span className="font-semibold">{FROM_LABEL[s.from]}:</span> {s.why}
                                       </span>
                                    </span>
                                 </button>
                              </li>
                           );
                        })}
                     </ul>
                  ) : null}
                  {list && !aiOk ? (
                     <p className="mt-2 text-[12px] text-[#8a5a00]">The AI didn’t answer, so only the bank statement and your ask: lines are ticked. Tick anything else you need.</p>
                  ) : null}
                  {unknownSkips.length ? (
                     <p className="mt-2 text-[12px] text-[#8a5a00]">
                        Didn’t match a skip: line to anything: “{unknownSkips.join('”, “')}”. Untick it yourself.
                     </p>
                  ) : null}
                  {error ? <p className="mt-3 rounded-md bg-[#fde8e8] p-2 text-[13px] font-semibold text-[#b42318]">{error}</p> : null}
                  <div className="mt-4 flex flex-wrap gap-2">
                     <button
                        className="flex-1 rounded-md bg-[#6b55f7] px-3 py-2 text-[14px] font-semibold text-white disabled:opacity-40"
                        disabled={busy || !items.length || items.length > 10}
                        onClick={() => void send()}
                        type="button"
                     >
                        {busy ? 'Sending…' : `📤 Send to them (${items.length})`}
                     </button>
                     <button
                        className="rounded-md border border-[#e3e3e3] px-3 py-2 text-[14px] font-semibold text-[#37352f]"
                        onClick={onFinish}
                        type="button"
                     >
                        Nothing to ask · close
                     </button>
                     <button
                        className="rounded-md border border-[#e3e3e3] px-3 py-2 text-[14px] font-semibold text-[#37352f]"
                        onClick={onBack}
                        type="button"
                     >
                        Back to sheet
                     </button>
                  </div>
               </>
            )}
         </div>
      </div>
   );
}
