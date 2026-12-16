import { useCallback, useEffect, useState } from 'react';

import { fundWithoutProof, getLoanProofAsk, type ProofAsk } from '@/lib/loanNotes/api';

// The first stop in the Fund popup: did this borrower send the info we asked for? (George, 2026-12-15: a loan was
// funded while three proofs were still missing.) Not sent → nothing can be funded until a reason is written; the
// reason goes to the team. Sent but not reviewed → a note, never a stop. Read live each time the popup opens.

const primaryButton =
   'flex w-full items-center justify-center gap-2 rounded-md-lg bg-md-primary-1200 py-md-3 text-md-b1 font-semibold text-md-neutral-100 transition-all duration-150 hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

type State = ProofAsk | 'gone' | null | 'checking' | 'error';

export function useProofAsk(loanId: string) {
   const [state, setState] = useState<State>('checking');
   const check = useCallback(() => {
      setState('checking');
      getLoanProofAsk(loanId)
         .then(setState)
         .catch(() => setState('error'));
   }, [loanId]);
   useEffect(check, [check]);
   // Anything we can't confirm blocks: money can't be taken back.
   const blocking =
      state === 'checking' || state === 'error' || state === 'gone' || (state !== null && state.state === 'open' && !state.fund_anyway);
   return { loanId, state, setState, check, blocking };
}

export default function ProofAskGate({ ask, name, userId }: { ask: ReturnType<typeof useProofAsk>; name: string; userId: string | null }) {
   const { loanId, state, setState, check } = ask;
   const [reason, setReason] = useState('');
   const [open, setOpen] = useState(false);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);

   if (state === null) return null;
   if (state === 'checking') {
      return <p className="rounded-[16px] bg-[#faf8fc] px-md-3 py-2.5 text-md-b3 text-md-neutral-1500">Checking if they sent the info we asked for…</p>;
   }
   if (state === 'error') {
      return (
         <div className="space-y-md-2">
            <p className="rounded-[16px] bg-[#fff1f1] px-md-3 py-2.5 text-md-b3 text-[#b42318]">Couldn’t check if they sent the info we asked for.</p>
            <button type="button" onClick={check} className={primaryButton}>
               Try again
            </button>
         </div>
      );
   }
   if (state === 'gone') {
      return (
         <div className="rounded-[16px] bg-[#fff1f1] px-md-3 py-2.5" role="alert">
            <p className="text-md-b1 font-semibold text-[#b42318]">This request is gone</p>
            <p className="mt-1 text-md-b3 text-[#b42318]">It was removed or already funded. Don’t send money. Refresh the page.</p>
         </div>
      );
   }

   // Something came in (or our system asked for one more paper by itself): what it finds of the papers. Its view, never a fact: one upload can hold several.
   const seen = state.state === 'open' && state.elsewhere ? state.team_view : null;
   const missing = seen?.missing ?? [];
   const have = seen?.in ?? [];
   const unsure = seen?.unsure ?? [];
   const list = (
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
         {state.labels.map((label, i) => (
            <li key={`${i}-${label}`}>{label}</li>
         ))}
      </ul>
   );

   if (state.state === 'submitted') {
      return (
         <div className="mb-md-3 rounded-[16px] border border-[#f5c56b] bg-[#fff6e0] p-md-3 text-md-b3 text-[#8a5300]">
            <p className="text-md-b2 font-semibold">They sent the info. Nobody has reviewed it yet.</p>
            {list}
            <a href="/admin/proof-requests" target="_blank" rel="noreferrer" className="mt-1 inline-block font-semibold underline">
               Review it first
            </a>
         </div>
      );
   }
   if (state.fund_anyway) {
      return (
         <p className="mb-md-3 rounded-[16px] bg-[#faf8fc] px-md-3 py-2.5 text-md-b3 text-md-neutral-1500">
            Funding without their info: {state.fund_anyway.reason}
         </p>
      );
   }

   const submit = async () => {
      setBusy(true);
      setError(null);
      try {
         setState(await fundWithoutProof(loanId, reason.trim()));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not save your reason');
      } finally {
         setBusy(false);
      }
   };

   return (
      <div className="space-y-md-2">
         <div className="rounded-[16px] bg-[#fff1f1] px-md-3 py-2.5 text-md-b3 text-[#b42318]" role="alert">
            <p className="text-md-b1 font-semibold">
               ⛔{' '}
               {!state.elsewhere
                  ? `${name} has not sent the info we asked for`
                  : state.ours
                    ? `Our system asked ${name} for one more paper by itself. Nothing new came in yet.`
                    : `${name} sent something. Please check it first.`}
            </p>
            {seen ? null : list}
            {missing.length ? (
               <p className="mt-1">Our system can’t find: {missing.join(', ')}.{state.ours ? '' : ' One upload can hold several papers, so please check.'}</p>
            ) : null}
            {have.length ? <p className="mt-1">In, or waiting for you to check: {have.join(', ')}</p> : null}
            {unsure.length ? <p className="mt-1">Our system can’t tell if this came, please look: {unsure.join(', ')}</p> : null}
            <p className="mt-1">
               Asked{state.asked_by ? ` by ${state.asked_by}` : ''} {bkk(state.asked_at)} · {state.opened_at ? 'they opened it' : 'not opened yet'}
            </p>
            {state.elsewhere ? (
               <p className="mt-1 font-semibold">
                  {state.ours ? '' : 'Something came in since we asked. '}
                  <a href="/admin/proof-requests" target="_blank" rel="noreferrer" className="underline">
                     {state.ours ? 'See what we asked for' : 'Check if it is what we asked for'}
                  </a>
               </p>
            ) : null}
            {state.remove_at ? <p className="mt-1">The request is removed on its own {bkk(state.remove_at)} if nothing comes.</p> : null}
         </div>
         {userId ? (
            <a
               href={`/admin/user/${userId}`}
               target="_blank"
               rel="noreferrer"
               className="block w-full rounded-md-lg border border-[#e6e1ec] py-md-3 text-center text-md-b2 font-semibold text-md-heading"
            >
               Open their page
            </a>
         ) : null}
         {open ? (
            <>
               <label className="block text-md-b2 font-semibold text-md-heading" htmlFor="proof-ask-reason">
                  Why fund it without the info?
               </label>
               <textarea
                  id="proof-ask-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  className="w-full rounded-[14px] border border-[#d8d0e2] bg-white px-3 py-2 text-md-b2 text-md-heading focus:border-md-primary-900 focus:outline-none focus:ring-2 focus:ring-md-primary-100"
               />
               {error ? <p className="rounded-[16px] bg-[#fff1f1] px-md-3 py-2.5 text-md-b3 text-[#b42318]">{error}</p> : null}
               <button type="button" onClick={submit} disabled={busy || reason.trim().length < 10} className={primaryButton}>
                  {busy ? 'Saving…' : 'Fund without the info'}
               </button>
               <p className="text-center text-md-b3 text-md-neutral-1200">Your reason goes to the team. This loan only.</p>
            </>
         ) : (
            <button type="button" onClick={() => setOpen(true)} className="w-full text-center text-md-b3 font-semibold text-md-neutral-1500 underline">
               Fund it anyway
            </button>
         )}
      </div>
   );
}
