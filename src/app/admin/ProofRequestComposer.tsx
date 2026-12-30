'use client';

import { useEffect, useRef, useState } from 'react';

import { Check, Plus, X } from 'lucide-react';

import { agentProofPicks, createProofRequest, openProofLinks, resendProofRequest } from '@/app/admin/adminSupabase';
import AgentProofPicks from '@/app/admin/AgentProofPicks';
import { INPUT, MAIN_BUTTON, QUIET_BUTTON, TEXT_LINK } from '@/app/admin/call/callParts';
import BeforeYouAsk, { AskWarningNote } from '@/app/admin/proof/BeforeYouAsk';
import {
   alreadyAsked,
   blockingLinks,
   heldRows,
   linkAskedOften,
   linkAsksLine,
   manyQuestions,
   ON_LINK,
   type Reason,
   reasonLine,
   reasonRows,
   refusedForReason,
   whyEnough
} from '@/app/admin/proof/sameAsk';
import { onlyMissing, presetHint, warningFor, type WhyAgain } from '@/app/admin/proof/stillNeeded';
import { useStillNeeded } from '@/app/admin/proof/useStillNeeded';
import StillOwesNote from '@/app/admin/StillOwesNote';
import { owesMoney, useStillOwes } from '@/app/admin/useStillOwes';
import {
   customItemId,
   MAX_ITEMS,
   type OpenProofLink,
   openProofLinkStatus,
   PROOF_PRESETS,
   type ProofItem,
   proofLink,
   proofLinkMessage,
   QUESTION_PRESETS
} from '@/lib/proofRequests';

import { agentItems, type Picked } from '../../../supabase/functions/_shared/agentProof';

// "Ask for proof": pick what we need from them (works at a company, visa abroad, business…), add
// any questions, write a short note, and get one link for them — sent on push / Messenger / Telegram
// right away, and ready to copy into the chat too. Their links that still work are at the top, with what they ask for and
// a button that sends the same link again; a row that is on one of them is left off the new link; a paper we already hold,
// that waits for a look or that was asked for 3 times in 24 hours needs a reason (proof/sameAsk.ts, the database has the same rule). Somebody who still owes us gets a red line on top
// (stillOwes.ts). "Before you ask" shows what is on file, what is missing and what we asked in the last 24 hours
// (proof/stillNeeded.ts). Used from the Call sheet and Admin → Proof requests.

type Custom = ProofItem & { draft: true };

function Tick({ on, onClick, title, hint }: { on: boolean; onClick: () => void; title: string; hint?: string | null }) {
   return (
      <button
         aria-pressed={on}
         className={`flex w-full items-start gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm leading-snug ${
            on ? 'border-[#6d3cff] bg-[#f4f1ff]' : 'border-[#d9d0f0] bg-white hover:bg-[#fafafa]'
         }`}
         onClick={onClick}
         type="button"
      >
         <span
            className={`mt-px grid size-[16px] shrink-0 place-items-center rounded border ${
               on ? 'border-[#6d3cff] bg-[#6d3cff] text-white' : 'border-[#8f82a6]'
            }`}
         >
            {on ? <Check aria-hidden="true" className="size-3" strokeWidth={3} /> : null}
         </span>
         <span className="min-w-0">
            <span className="font-semibold text-[#1c1530]">{title}</span>
            {hint ? <span className="block text-[13px] text-[#6b6280]">{hint}</span> : null}
         </span>
      </button>
   );
}

/** The borrower's link in a read-only field, with Copy link and the ready-made Messenger message. */
export function LinkBox({ token, firstName, items }: { token: string; firstName: string | null; items?: ProofItem[] }) {
   // 'manual' = the browser blocked copying, so the text is selected and they press ⌘C / Ctrl+C.
   const [copied, setCopied] = useState<{ what: 'link' | 'message'; how: 'done' | 'manual' } | null>(null);
   const linkRef = useRef<HTMLInputElement>(null);
   const messageRef = useRef<HTMLTextAreaElement>(null);
   const copy = async (what: 'link' | 'message') => {
      const field = what === 'link' ? linkRef.current : messageRef.current;
      let how: 'done' | 'manual' = 'done';
      try {
         await navigator.clipboard.writeText(what === 'link' ? proofLink(token) : proofLinkMessage(firstName, token, items));
      } catch {
         how = 'manual';
         field?.focus();
         field?.select();
      }
      setCopied({ what, how });
      window.setTimeout(() => setCopied(null), how === 'done' ? 1800 : 4000);
   };
   const label = (what: 'link' | 'message', idle: string) =>
      copied?.what === what ? (copied.how === 'done' ? 'Copied' : 'Selected. Press ⌘C or Ctrl+C') : idle;
   return (
      <div className="space-y-3">
         <div className="flex items-center gap-2">
            <input
               aria-label="Their link"
               className={`${INPUT} font-mono text-[13px]`}
               onFocus={(e) => e.currentTarget.select()}
               readOnly
               ref={linkRef}
               value={proofLink(token)}
            />
            <button
               className="shrink-0 rounded-md bg-[#1f1f1f] px-3 py-1.5 text-[13px] font-semibold text-white"
               onClick={() => void copy('link')}
               type="button"
            >
               {label('link', 'Copy link')}
            </button>
         </div>
         <div>
            <p className="mb-1 text-[13px] font-semibold text-[#6b6280]">Or paste this in your Messenger / WhatsApp chat with them:</p>
            <textarea
               aria-label="Message with their link"
               className={`${INPUT} h-[92px] resize-none text-[13px]`}
               readOnly
               ref={messageRef}
               value={proofLinkMessage(firstName, token, items)}
            />
            <button
               className="mt-1 rounded-md border border-[#d9d0f0] px-3 py-1 text-[13px] font-semibold"
               onClick={() => void copy('message')}
               type="button"
            >
               {label('message', 'Copy message')}
            </button>
         </div>
      </div>
   );
}

/** Sends an open link once more. `often` = a paper on it was asked for 3 times in 24 hours: the first tap only says so. */
export function SendLinkAgain({ linkId, often = false }: { linkId: string; often?: boolean }) {
   const [state, setState] = useState<'busy' | 'sent' | 'failed' | null>(null);
   const [asked, setAsked] = useState(false);
   const send = async () => {
      setState('busy');
      try {
         await resendProofRequest(linkId);
         setState('sent');
      } catch {
         setState('failed');
      }
   };
   if (state === 'sent')
      return (
         <p className="text-[13px] font-semibold text-[#1f6b33]" role="status">
            Sent again.
         </p>
      );
   return (
      <div>
         {often && asked ? (
            <div className="mb-2">
               <AskWarningNote warning={{ level: 'stop', text: 'Asked 3 times in the last 24 hours. A chat or a call may work better.' }} />
            </div>
         ) : null}
         {state === 'failed' ? (
            <p className="mb-1 text-[13px] font-semibold text-[#b42318]" role="alert">
               That did not send. Try again.
            </p>
         ) : null}
         <button
            className={QUIET_BUTTON}
            disabled={state === 'busy'}
            onClick={(e) => {
               if (!often) return void send();
               // The second click of a double click is not a second decision.
               if (e.detail > 1) return;
               if (asked) void send();
               else setAsked(true);
            }}
            type="button"
         >
            {state === 'busy' ? 'Sending…' : often && asked ? 'Send anyway' : 'Send the same link again'}
         </button>
      </div>
   );
}

const labelsOf = (items: ProofItem[]) => items.map((i) => i.label).join(', ');

function ManyQuestions({ text }: { text: string }) {
   return manyQuestions(text) ? <p className="mt-1 text-[13px] text-[#6b6280]">One question per row gets answered best.</p> : null;
}

export default function ProofRequestComposer({
   userId,
   name,
   firstName,
   onClose,
   onCreated
}: {
   userId: string;
   name: string;
   firstName?: string | null;
   onClose: () => void;
   onCreated?: () => void;
}) {
   const [picked, setPicked] = useState<string[]>([]);
   const [customs, setCustoms] = useState<Custom[]>([]);
   const [message, setMessage] = useState('');
   const [send, setSend] = useState(true);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [made, setMade] = useState<{ token: string; items: ProofItem[]; whyLost: boolean } | null>(null);
   // Their open links, newest first; undefined = still checking. One read when the modal opens, no polling.
   const [links, setLinks] = useState<OpenProofLink[] | undefined>(undefined);
   // Why a paper is asked for again.
   const [why, setWhy] = useState('');
   // Rows (by id) the database wants a reason for, when the form's own read of the list did not know it.
   const [reasonThere, setReasonThere] = useState<Record<string, WhyAgain>>({});
   const owes = useStillOwes(userId);
   const needed = useStillNeeded(userId);
   // The sentence with the missing days, in place of a ready-made item's own hint.
   const [hints, setHints] = useState<Record<string, string>>({});
   // The list they pressed the button for once, when something on it was asked three times in 24 hours. Another list = ask again.
   const [sureOf, setSureOf] = useState<string | null>(null);
   // "Proof they are an agent": picks = the casino payments they have to show, each checked on the picture. Read on the first tick.
   const [agent, setAgent] = useState<{ on: boolean; busy: boolean; unsure: boolean; sites: string[]; picks: Picked | null }>({
      on: false,
      busy: false,
      unsure: false,
      sites: [],
      picks: null
   });
   const toggleAgent = async () => {
      const on = !agent.on;
      setAgent((a) => ({ ...a, on }));
      if (!on || agent.picks || agent.busy) return;
      setAgent((a) => ({ ...a, busy: true }));
      setError('');
      try {
         const { picks, unsure, sites } = await agentProofPicks(userId);
         setAgent((a) => ({ ...a, busy: false, sites, picks, unsure }));
      } catch {
         // They can still add the payments by hand.
         setAgent((a) => ({ ...a, busy: false, picks: { paid: [], back: [] } }));
         setError('We could not read their history just now. Add the payments by hand, or try again.');
      }
   };

   useEffect(() => {
      let live = true;
      openProofLinks(userId)
         .then((r) => live && setLinks(r))
         .catch(() => live && setLinks([]));
      return () => {
         live = false;
      };
   }, [userId]);

   const toggle = (id: string) => {
      setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
      setHints((h) => Object.fromEntries(Object.entries(h).filter(([k]) => k !== id)));
   };
   const askOnlyMissing = () => {
      if (!needed) return;
      const missing = onlyMissing(needed);
      setPicked(missing.map((i) => i.id));
      setHints(Object.fromEntries(missing.map((i) => [i.id, i.hint ?? ''])));
      setCustoms([]);
      setAgent((a) => ({ ...a, on: false }));
   };
   const addCustom = (kind: ProofItem['kind']) =>
      setCustoms((c) => [...c, { id: customItemId(kind), kind, label: '', hint: '', draft: true }]);
   const editCustom = (id: string, patch: Partial<Custom>) => setCustoms((c) => c.map((x) => (x.id === id ? { ...x, ...patch } : x)));

   const hintOf = (p: ProofItem) => hints[p.id] ?? presetHint(p, needed, picked);
   const items: ProofItem[] = [
      ...(agent.on && agent.picks ? (agentItems(agent.picks) ?? []) : []),
      ...PROOF_PRESETS.filter((p) => picked.includes(p.id)).map((p) => ({
         id: p.id,
         kind: p.kind,
         label: p.label,
         hint: hintOf(p)
      })),
      ...customs
         .filter((c) => c.kind === 'proof' && c.label.trim())
         .map(({ id, kind, label, hint }) => ({ id, kind, label: label.trim(), hint: hint?.trim() || null })),
      ...QUESTION_PRESETS.filter((q) => picked.includes(q.id)),
      ...customs.filter((c) => c.kind === 'question' && c.label.trim()).map(({ id, kind, label }) => ({ id, kind, label: label.trim() }))
   ];
   const onLink = alreadyAsked(items, links ?? []);
   // The three newest, and always one that keeps a chosen row off the new link: that is the link to send again.
   const blocking = blockingLinks(onLink, links ?? []);
   const shownLinks = (links ?? []).filter((l, n) => n < 3 || blocking.includes(l));
   // Only these go on the new link.
   const fresh = items.filter((i) => !onLink[i.id]);
   const reasonHere = reasonRows(fresh, needed);
   const reasonOf = (i: ProofItem): Reason | undefined =>
      reasonHere[i.id] ?? (reasonThere[i.id] ? { why: reasonThere[i.id] } : undefined);
   const needsWhy = fresh.some(reasonOf);
   const whyMissing = needsWhy && !whyEnough(why);
   const tooMany = fresh.length > MAX_ITEMS;
   const warnings = warningFor(picked, needed);
   const list = fresh.map((i) => i.id).join();
   // A row that needs a reason has it typed: that is the second thought already.
   const askSure = fresh.some((i) => warnings[i.id]?.level === 'stop' && !reasonOf(i));
   const sure = askSure && sureOf === list;
   const things = `${fresh.length} ${fresh.length === 1 ? 'thing' : 'things'}`;

   const create = async () => {
      setBusy(true);
      setError('');
      try {
         const result = await createProofRequest({
            userId,
            items: fresh,
            message: message.trim() || null,
            send,
            why: needsWhy ? why.trim() : null
         });
         setMade({ token: result.token, items: fresh, whyLost: needsWhy && !result.whySaved });
         onCreated?.();
      } catch (err) {
         const text = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
         const refused = refusedForReason(text, fresh);
         // The box for the reason opens and names them: no red line that says the same.
         if (refused?.rows.length && !needsWhy)
            setReasonThere((there) => ({ ...there, ...Object.fromEntries(refused.rows.map((i) => [i.id, refused.why])) }));
         else setError(text);
      } finally {
         setBusy(false);
      }
   };

   return (
      <div
         aria-modal="true"
         className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/40 px-3 py-6 text-[#1c1530]"
         onClick={onClose}
         role="dialog"
      >
         <div className="w-full max-w-[640px] rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
               <div>
                  <h2 className="text-[18px] font-bold">Ask {name} for proof</h2>
                  <p className="text-[13px] text-[#6b6280]">
                     Pick what you need from them. They get one link: no sign-in, no automatic checks.
                  </p>
               </div>
               <button className={QUIET_BUTTON} onClick={onClose} type="button">
                  {made ? 'Done' : 'Cancel'}
               </button>
            </div>

            {made ? (
               <div className="mt-4 space-y-3">
                  <p className="rounded-md bg-[#eefbf2] p-3 text-[14px] font-semibold text-[#1f6b33]">
                     {send
                        ? 'Link made. Sending it to them on Messenger, Telegram and app notifications (whichever they have). You can also copy it below.'
                        : 'Link made, not sent. Copy it below and send it to them yourself.'}
                  </p>
                  <LinkBox firstName={firstName ?? null} items={made.items} token={made.token} />
                  <p className="text-[13px] text-[#6b6280]">
                     You’ll get a ping in the KYC Telegram group and Discord #kyc when they send it. Review in Admin → People → Proof
                     requests.
                  </p>
                  {made.whyLost ? (
                     <p className="text-[13px] text-[#6b6280]">Your reason was not saved: the database does not take it yet.</p>
                  ) : null}
               </div>
            ) : (
               <div className="mt-4 space-y-4">
                  <StillOwesNote owes={owes} />
                  {links?.length ? (
                     <section className="rounded-lg border border-[#d9d2ff] bg-[#f7f5ff] p-3">
                        <p className="text-[14px] font-bold">
                           {links.length > 1 ? `They already have ${links.length} links that work` : 'They already have a link that works'}
                        </p>
                        {shownLinks.map((link, n) => {
                           const heldOnIt = heldRows(link.items ?? [], needed);
                           const asks = linkAsksLine(link);
                           return (
                              <div className={n ? 'mt-3 border-t border-[#d9d2ff] pt-3' : ''} key={link.id}>
                                 <p className="text-[13px] text-[#6b6280]">{openProofLinkStatus(link)}</p>
                                 {asks ? <p className="mt-1 break-words text-[14px]">{asks}</p> : null}
                                 {heldOnIt.length ? (
                                    <AskWarningNote
                                       warning={{
                                          level: 'asked',
                                          text: `We already have: ${labelsOf(heldOnIt)}. This link still asks for it.`
                                       }}
                                    />
                                 ) : null}
                                 <div className="mt-2">
                                    <SendLinkAgain linkId={link.id} often={linkAskedOften(link, needed)} />
                                 </div>
                                 {n === 0 ? (
                                    <div className="mt-3">
                                       <LinkBox firstName={firstName ?? null} items={link.items} token={link.token} />
                                    </div>
                                 ) : null}
                              </div>
                           );
                        })}
                        <p className="mt-3 text-[13px] text-[#6b6280]">Need something that is not on it? Pick it below.</p>
                     </section>
                  ) : null}
                  {needed ? <BeforeYouAsk needed={needed} onAskMissing={askOnlyMissing} /> : null}
                  <section>
                     <p className="mb-2 text-[15px] font-bold text-[#1c1530]">Proof to upload</p>
                     <div className="mb-1.5">
                        <Tick
                           hint="They say the casino money is their players’. We pick payments from their history, they send the receipts."
                           on={agent.on}
                           onClick={() => void toggleAgent()}
                           title="Proof they are an agent of a betting site"
                        />
                        {agent.on && agent.busy ? (
                           <p className="mt-1.5 text-[13px] text-[#6b6280]" role="status">
                              Checking each payment on the pictures of their history. This can take a minute.
                           </p>
                        ) : null}
                        {agent.on && agent.picks ? (
                           <AgentProofPicks
                              onChange={(picks) => setAgent((a) => ({ ...a, picks }))}
                              picked={agent.picks}
                              sites={agent.sites}
                              unsure={agent.unsure}
                           />
                        ) : null}
                     </div>
                     <div className="grid gap-1.5 sm:grid-cols-2">
                        {PROOF_PRESETS.map((p) => (
                           <div key={p.id}>
                              <Tick hint={hintOf(p)} on={picked.includes(p.id)} onClick={() => toggle(p.id)} title={p.label} />
                              <AskWarningNote warning={onLink[p.id] ? ON_LINK : warnings[p.id]} />
                           </div>
                        ))}
                     </div>
                     {customs
                        .filter((c) => c.kind === 'proof')
                        .map((c) => (
                           <div className="mt-1.5" key={c.id}>
                              <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                                 <input
                                    className={INPUT}
                                    maxLength={140}
                                    onChange={(e) => editCustom(c.id, { label: e.target.value })}
                                    placeholder="What to send, e.g. Your PRC license"
                                    value={c.label}
                                 />
                                 <input
                                    className={INPUT}
                                    maxLength={200}
                                    onChange={(e) => editCustom(c.id, { hint: e.target.value })}
                                    placeholder="Hint (optional)"
                                    value={c.hint ?? ''}
                                 />
                                 <button
                                    aria-label="Remove"
                                    className="grid min-h-9 w-9 place-items-center rounded-lg text-[#6b6280] hover:bg-[#f6f3fc]"
                                    onClick={() => setCustoms((x) => x.filter((y) => y.id !== c.id))}
                                    type="button"
                                 >
                                    <X aria-hidden="true" className="size-4" />
                                 </button>
                              </div>
                              <ManyQuestions text={c.label} />
                              <AskWarningNote warning={onLink[c.id] ? ON_LINK : undefined} />
                           </div>
                        ))}
                     <button
                        className={`mt-2 inline-flex items-center gap-1 text-sm ${TEXT_LINK}`}
                        onClick={() => addCustom('proof')}
                        type="button"
                     >
                        <Plus aria-hidden="true" className="size-4" /> Something else to upload
                     </button>
                  </section>

                  <section>
                     <p className="mb-2 text-[15px] font-bold text-[#1c1530]">Questions to answer</p>
                     <div className="grid gap-1.5 sm:grid-cols-2">
                        {QUESTION_PRESETS.map((q) => (
                           <div key={q.id}>
                              <Tick on={picked.includes(q.id)} onClick={() => toggle(q.id)} title={q.label} />
                              <AskWarningNote warning={onLink[q.id] ? ON_LINK : undefined} />
                           </div>
                        ))}
                     </div>
                     {customs
                        .filter((c) => c.kind === 'question')
                        .map((c) => (
                           <div className="mt-1.5" key={c.id}>
                              <div className="grid grid-cols-[1fr_auto] gap-1.5">
                                 <input
                                    className={INPUT}
                                    maxLength={140}
                                    onChange={(e) => editCustom(c.id, { label: e.target.value })}
                                    placeholder="Your question"
                                    value={c.label}
                                 />
                                 <button
                                    aria-label="Remove"
                                    className="grid min-h-9 w-9 place-items-center rounded-lg text-[#6b6280] hover:bg-[#f6f3fc]"
                                    onClick={() => setCustoms((x) => x.filter((y) => y.id !== c.id))}
                                    type="button"
                                 >
                                    <X aria-hidden="true" className="size-4" />
                                 </button>
                              </div>
                              <ManyQuestions text={c.label} />
                              <AskWarningNote warning={onLink[c.id] ? ON_LINK : undefined} />
                           </div>
                        ))}
                     <button
                        className={`mt-2 inline-flex items-center gap-1 text-sm ${TEXT_LINK}`}
                        onClick={() => addCustom('question')}
                        type="button"
                     >
                        <Plus aria-hidden="true" className="size-4" /> Your own question
                     </button>
                  </section>

                  <section>
                     <p className="mb-2 text-[15px] font-bold text-[#1c1530]">
                        Note to them <span className="font-normal text-[#6b6280]">(optional, shown at the top)</span>
                     </p>
                     <textarea
                        className={`${INPUT} h-[64px] resize-none`}
                        maxLength={500}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="e.g. You said you work as a nurse in Dubai. Please send your visa and a payslip so we can approve you."
                        value={message}
                     />
                  </section>

                  <label className="flex items-center gap-2 text-[14px]">
                     <input checked={send} onChange={(e) => setSend(e.target.checked)} type="checkbox" />
                     Send the link to them now (Messenger, Telegram, app notification)
                  </label>

                  {needsWhy ? (
                     <section>
                        <p className="mb-2 text-[14px]">{reasonLine(fresh, reasonOf)}</p>
                        <p className="mb-2 text-[15px] font-bold text-[#1c1530]">
                           Why do you need it again? <span className="font-normal text-[#6b6280]">(only the team sees this)</span>
                        </p>
                        <textarea
                           aria-label="Why do you need it again?"
                           className={`${INPUT} h-[64px] resize-none`}
                           maxLength={500}
                           onChange={(e) => setWhy(e.target.value)}
                           placeholder="e.g. The file stops on Dec 10 and their payday was Dec 15."
                           value={why}
                        />
                     </section>
                  ) : null}

                  {error ? <p className="rounded-md bg-[#fde8e8] p-2 text-[13px] font-semibold text-[#b42318]">{error}</p> : null}
                  {tooMany ? <p className="text-[13px] font-semibold text-[#b42318]">Max {MAX_ITEMS} things in one link.</p> : null}

                  <button
                     className={`w-full ${MAIN_BUTTON}`}
                     disabled={
                        busy ||
                        agent.busy ||
                        links === undefined ||
                        owes === undefined ||
                        needed === undefined ||
                        !fresh.length ||
                        whyMissing ||
                        tooMany
                     }
                     onClick={(e) => {
                        if (!askSure) return void create();
                        // The second click of a double click is not a second decision.
                        if (e.detail > 1) return;
                        if (sure) void create();
                        else setSureOf(list);
                     }}
                     type="button"
                  >
                     {busy
                        ? 'Making the link…'
                        : links === undefined
                          ? 'Checking for a link they already have…'
                          : owes === undefined
                            ? 'Checking if they still owe us…'
                            : needed === undefined
                              ? 'Checking what we already asked…'
                              : !items.length
                                ? 'Pick at least one thing'
                                : !fresh.length
                                  ? 'All of this is on their link already'
                                  : whyMissing
                                    ? 'Say why you need it again'
                                    : sure
                                      ? 'Send anyway'
                                      : `Make ${links.length ? 'a new' : 'the'} link ${owesMoney(owes) ? 'anyway, ' : ''}for ${things}`}
                  </button>
               </div>
            )}
         </div>
      </div>
   );
}
