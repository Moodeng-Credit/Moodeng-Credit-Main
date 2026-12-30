'use client';

import { type ReactNode, useEffect, useState } from 'react';

import { Check } from 'lucide-react';

import { type CallFollowupSuggestion, createProofRequest, getCallFollowups, openProofLinks } from '@/app/admin/adminSupabase';
import { AskWarningNote } from '@/app/admin/proof/BeforeYouAsk';
import { alreadyAsked, blockingLinks, linkAsksLine, ON_LINK, reasonRows, refusedForReason } from '@/app/admin/proof/sameAsk';
import { type AskWarning, type NeededPaper, type WhyAgain, whyAgainText } from '@/app/admin/proof/stillNeeded';
import { useStillNeeded } from '@/app/admin/proof/useStillNeeded';
import { LinkBox, SendLinkAgain } from '@/app/admin/ProofRequestComposer';
import StillOwesNote from '@/app/admin/StillOwesNote';
import { owesMoney, useStillOwes } from '@/app/admin/useStillOwes';
import { type OpenProofLink, openProofLinkStatus } from '@/lib/proofRequests';

// Call sheet Done → "Ask them for these?" The AI only ticks Emma's fixed menu (bank statement always;
// whole-month payslips, GScore, the bill when needed) and adds the host's own "ask:" lines word for
// word. The host sees why each one is ticked, changes the ticks, and taps Send — nothing goes out by
// itself. When they send it back, the AI reads it and posts to the KYC chat (see callFollowups.ts).
// What an open link of theirs already asks for, and a paper that needs a reason (we hold it, it waits for a look, or it was
// asked for 3 times in 24 hours), can not be ticked (proof/sameAsk.ts).

const FROM_LABEL: Record<CallFollowupSuggestion['from'], string> = {
   always: 'Asked every time',
   ai: 'AI',
   guess: 'AI is down',
   host: 'Your ask line',
   skipped: 'Your skip line'
};

/** This box has no place for a reason, the "Ask for proof" form has. */
const needsReason = (why: WhyAgain, paper?: NeededPaper): AskWarning => ({
   level: why === 'often' ? 'stop' : 'have',
   text: `${whyAgainText(why, paper).replace(' A person decides: say why.', '')} Need it again? Use “Ask for proof” and say why.`
});

export default function CallFollowupsPanel({
   userId,
   name,
   firstName,
   notes,
   redFlags,
   decision,
   onBack,
   onFinish
}: {
   userId: string;
   name: string;
   firstName: string | null;
   notes: string;
   redFlags: string;
   /** The decision buttons for this call, shown under the asks. */
   decision?: ReactNode;
   /** Back to the sheet (keep it open). */
   onBack: () => void;
   /** Close the whole sheet. */
   onFinish: () => void;
}) {
   const [list, setList] = useState<CallFollowupSuggestion[] | null>(null);
   const [ticked, setTicked] = useState<Set<string>>(new Set());
   const [unknownSkips, setUnknownSkips] = useState<string[]>([]);
   const [aiOk, setAiOk] = useState(true);
   // Their open links, newest first; undefined = still looking.
   const [links, setLinks] = useState<OpenProofLink[] | undefined>(undefined);
   const owes = useStillOwes(userId);
   const needed = useStillNeeded(userId);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [made, setMade] = useState<{ token: string } | null>(null);
   // Rows (by id) the database wants a reason for, when our own read of the list did not know it.
   const [reasonThere, setReasonThere] = useState<Record<string, WhyAgain>>({});

   useEffect(() => {
      let live = true;
      openProofLinks(userId)
         .then((r) => live && setLinks(r))
         .catch(() => live && setLinks([]));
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
   const offered = (list ?? []).map((s) => s.item);
   const onLink = alreadyAsked(offered, links ?? []);
   // The link to send again is the one that asks for a row below, not always the newest.
   const blocking = blockingLinks(onLink, links ?? []);
   const shownLinks = blocking.length ? blocking : (links ?? []).slice(0, 1);
   const reasonHere = reasonRows(offered, needed);
   const blockedBy = (id: string): AskWarning | undefined => {
      if (onLink[id]) return ON_LINK;
      const here = reasonHere[id];
      return here ? needsReason(here.why, here.paper) : reasonThere[id] ? needsReason(reasonThere[id]) : undefined;
   };
   const items = offered.filter((i) => ticked.has(i.id) && !blockedBy(i.id));

   const send = async () => {
      setBusy(true);
      setError('');
      try {
         const result = await createProofRequest({ userId, items, message: null, send: true });
         setMade({ token: result.token });
      } catch (err) {
         const text = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
         const refused = refusedForReason(text, items);
         if (refused) setReasonThere((there) => ({ ...there, ...Object.fromEntries(refused.rows.map((i) => [i.id, refused.why])) }));
         setError(text);
      } finally {
         setBusy(false);
      }
   };

   return (
      <div
         aria-modal="true"
         className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/40 px-3 py-6 text-[#1c1530]"
         role="dialog"
      >
         <div className="w-full max-w-[600px] rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-[18px] font-bold">{made ? `Sent to ${name}` : `Ask ${name} for these?`}</h2>
            {made ? (
               <div className="mt-3 space-y-3">
                  <p className="rounded-md bg-[#eefbf2] p-3 text-[14px] font-semibold text-[#1f6b33]">
                     Sending their link on Messenger, Telegram and app notifications (whichever they have). When they send it back, the AI
                     reads it and posts what it saw to the KYC chat.
                  </p>
                  <LinkBox firstName={firstName} items={items} token={made.token} />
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
                  <p className="text-sm text-[#6b6280]">
                     Only these can be asked: the bank statement, whole-month payslips, GScore, the bill, and your own{' '}
                     <code className="rounded bg-[#f2f2f2] px-1">ask:</code> lines. Untick anything you don’t want.
                  </p>
                  <div className="mt-3 empty:hidden">
                     <StillOwesNote owes={owes} />
                  </div>
                  {shownLinks.length ? (
                     <div className="mt-2 space-y-3 rounded-md bg-[#fff6e5] p-2 text-[13px] text-[#8a5a00]">
                        {shownLinks.map((link, n) => (
                           <div key={link.id}>
                              <p>
                                 They {n ? 'also' : 'already'} have an open link ({openProofLinkStatus(link)}).
                              </p>
                              <p className="mb-2 break-words">{linkAsksLine(link)}</p>
                              <SendLinkAgain linkId={link.id} />
                           </div>
                        ))}
                     </div>
                  ) : null}
                  {!list && !error ? <p className="mt-4 text-[14px] text-[#7a7a7a]">Reading your notes and their file…</p> : null}
                  {list ? (
                     <ul className="mt-3 space-y-1.5">
                        {list.map((s) => {
                           const blocked = blockedBy(s.item.id);
                           const on = ticked.has(s.item.id) && !blocked;
                           return (
                              <li key={s.item.id}>
                                 <button
                                    aria-pressed={on}
                                    className={`flex w-full items-start gap-2 rounded-md border px-3 py-2 text-left transition ${
                                       on
                                          ? 'border-[#6d3cff] bg-[#f6f3fc]'
                                          : 'border-[#d9d0f0] bg-white enabled:hover:bg-[#fafafa] disabled:cursor-not-allowed disabled:bg-[#fafafa]'
                                    }`}
                                    disabled={Boolean(blocked)}
                                    onClick={() => toggle(s.item.id)}
                                    type="button"
                                 >
                                    <span
                                       className={`mt-0.5 grid size-[16px] shrink-0 place-items-center rounded border ${
                                          on ? 'border-[#6d3cff] bg-[#6d3cff] text-white' : 'border-[#d4d4d4]'
                                       }`}
                                    >
                                       {on ? <Check aria-hidden="true" className="size-3" strokeWidth={3} /> : null}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                       <span className="block text-[14px] font-semibold">{s.item.label}</span>
                                       <span className="block text-[13px] text-[#6b6280]">
                                          <span className="font-semibold">{FROM_LABEL[s.from]}:</span> {s.why}
                                       </span>
                                    </span>
                                 </button>
                                 <AskWarningNote warning={blocked} />
                              </li>
                           );
                        })}
                     </ul>
                  ) : null}
                  {list && !aiOk ? (
                     <p className="mt-2 text-[13px] text-[#8a5200]">
                        The AI didn’t answer, so only the bank statement and your ask: lines are ticked. Tick anything else you need.
                     </p>
                  ) : null}
                  {unknownSkips.length ? (
                     <p className="mt-2 text-[13px] text-[#8a5200]">
                        Didn’t match a skip: line to anything: “{unknownSkips.join('”, “')}”. Untick it yourself.
                     </p>
                  ) : null}
                  {error ? <p className="mt-3 rounded-md bg-[#fde8e8] p-2 text-[13px] font-semibold text-[#b42318]">{error}</p> : null}
                  <div className="mt-4 flex flex-wrap gap-2">
                     <button
                        className="flex-1 rounded-md bg-[#6d3cff] px-3 py-2 text-[14px] font-semibold text-white disabled:opacity-40"
                        disabled={
                           busy || owes === undefined || links === undefined || needed === undefined || !items.length || items.length > 10
                        }
                        onClick={() => void send()}
                        type="button"
                     >
                        {busy ? 'Sending…' : `Send to them${owesMoney(owes) ? ' anyway' : ''} (${items.length})`}
                     </button>
                     <button
                        className="rounded-md border border-[#d9d0f0] px-3 py-2 text-[14px] font-semibold text-[#37352f]"
                        onClick={onFinish}
                        type="button"
                     >
                        Nothing to ask, close
                     </button>
                     <button
                        className="rounded-md border border-[#d9d0f0] px-3 py-2 text-[14px] font-semibold text-[#37352f]"
                        onClick={onBack}
                        type="button"
                     >
                        Back to sheet
                     </button>
                  </div>
               </>
            )}
            {decision ? <div className="mt-5 border-t border-[#e7e1f4] pt-4">{decision}</div> : null}
         </div>
      </div>
   );
}
