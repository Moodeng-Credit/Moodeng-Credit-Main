'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { BentoState } from '@/app/admin/bento/Bento';
import OldLoanContractLine from '@/app/admin/OldLoanContractLine';
import {
   addOldLoanPlan,
   limitLine,
   loadOldLoanPlans,
   newLoanLine,
   oldLoanLine,
   type OldLoanPlanRow,
   planState,
   planTotals,
   restarts,
   setOldLoanPlan,
   startedLine,
   undoLimit,
   usd
} from '@/app/admin/oldLoanPlans';
import { PageIcon } from '@/app/admin/PageIcon';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';

// Money → Mahjid program (/admin/old-loan-plans). Never recorded: names and amounts.

function Row({
   row,
   trail,
   busy,
   onSet
}: {
   row: OldLoanPlanRow;
   trail: PersonLinkTrail;
   busy: boolean;
   onSet: (id: string, action: 'start' | 'cancel') => void;
}) {
   const [ask, setAsk] = useState<'start' | 'cancel' | null>(null);
   const state = planState(row);
   const open = row.status === 'offered';
   const backTo = undoLimit(row);
   // Undo opens the old loan again: only before a new loan carries the extra (the server says the same).
   const canUndo = open || row.status === 'closed' || (row.status === 'active' && !row.loans.length);
   return (
      <li className="bento-box" data-status={row.status} data-tone={open ? 'butter' : undefined}>
         <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
               <h3 className="text-xl">
                  <PersonLink className="break-words text-inherit no-underline hover:underline" trail={trail} userId={row.user_id}>
                     {row.name}
                  </PersonLink>
               </h3>
               <p className="mt-1">{oldLoanLine(row)}</p>
               {limitLine(row) ? <p className="bento-dim">{limitLine(row)}</p> : null}
               {startedLine(row) ? <p className="bento-dim">{startedLine(row)}</p> : null}
               <OldLoanContractLine className="bento-dim" row={row} />
               {row.loans.map((l) => (
                  <p className="bento-dim" key={l.loan_id}>
                     {newLoanLine(l)}
                  </p>
               ))}
            </div>
            <BentoState pill tone={state.tone}>
               {state.text}
            </BentoState>
         </div>
         {row.blocked ? (
            <BentoState className="mt-2" tone="bad">
               This account can&apos;t send loan requests
            </BentoState>
         ) : null}
         {ask ? (
            <div className="mt-3">
               <p className="font-bold">
                  {ask === 'start'
                     ? `This closes the old loan now. You then pay the vault ${usd(row.owed)}.${restarts(row) ? ` Their limit starts again at ${usd(row.start_limit ?? 0)}.` : ''}`
                     : row.status === 'active'
                       ? `This opens the old loan again, with the same due date.${backTo ? ` Their limit is ${usd(backTo)} again.` : ''}`
                       : 'This takes the offer away.'}
               </p>
               <div className="mt-2 flex flex-wrap gap-2">
                  <button className="bento-btn" data-kind="ink" disabled={busy} onClick={() => onSet(row.id, ask)} type="button">
                     {ask === 'start' ? 'Yes, close the old loan' : row.status === 'active' ? 'Yes, open it again' : 'Yes, remove'}
                  </button>
                  <button className="bento-btn" disabled={busy} onClick={() => setAsk(null)} type="button">
                     Cancel
                  </button>
               </div>
            </div>
         ) : open || canUndo ? (
            <div className="mt-3 flex flex-wrap gap-2">
               {open ? (
                  <button className="bento-btn" data-kind="ink" disabled={busy} onClick={() => setAsk('start')} type="button">
                     They said yes
                  </button>
               ) : null}
               {canUndo ? (
                  <button className="bento-btn" disabled={busy} onClick={() => setAsk('cancel')} type="button">
                     {row.status === 'active' ? 'Undo' : 'Remove'}
                  </button>
               ) : null}
            </div>
         ) : null}
      </li>
   );
}

export default function OldLoanPlansSection() {
   const [rows, setRows] = useState<OldLoanPlanRow[] | null>(null);
   const [failed, setFailed] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   const [find, setFind] = useState('');

   const run = useCallback(async (work?: () => Promise<unknown>): Promise<boolean> => {
      setBusy(true);
      setFailed(null);
      try {
         await work?.();
         setRows(await loadOldLoanPlans());
         return true;
      } catch (error) {
         setFailed(error instanceof Error ? error.message : 'That did not work. Try again.');
         return false;
      } finally {
         setBusy(false);
      }
   }, []);
   useEffect(() => void run(), [run]);

   const add = async (event: FormEvent) => {
      event.preventDefault();
      if (find.trim() && (await run(() => addOldLoanPlan(find)))) setFind('');
   };
   const totals = planTotals(rows ?? []);
   const trail: PersonLinkTrail = { label: 'Mahjid program', ids: (rows ?? []).map((r) => r.user_id) };

   return (
      <section className="bento ph-no-capture mx-auto max-w-[900px]" data-clarity-mask="true" data-testid="old-loan-plans">
         <h1>
            <PageIcon tab="old-loan-plans" />
            Mahjid program
         </h1>
         <p className="mt-2 max-w-[60ch]">
            For people whose loan money went to Mahjid. We close the old loan, they get a new one, and $1 from each new loan pays us back.
            Everyone starts again at $15; a lower limit stays. They sign a contract in the app before their next loan.
         </p>
         {failed ? (
            <p className="mt-3 font-bold text-[#b60413]" role="alert">
               {failed}
            </p>
         ) : null}
         {rows ? (
            <div className="bento-tray mt-5 space-y-3">
               <div className="bento-box" data-tone="nori">
                  <p className="bento-num text-4xl">{usd(totals.left)}</p>
                  <p className="mt-1">
                     still to come back, of {usd(totals.closed)} closed for {totals.people} {totals.people === 1 ? 'person' : 'people'}.{' '}
                     {[
                        totals.waiting && `${totals.waiting} still to say yes.`,
                        totals.unsigned && `${totals.unsigned} still to sign the contract.`
                     ]
                        .filter(Boolean)
                        .join(' ')}
                  </p>
               </div>
               {rows.length ? (
                  <ul className="space-y-3">
                     {rows.map((row) => (
                        <Row
                           busy={busy}
                           key={`${row.id}-${row.status}`}
                           onSet={(id, action) => void run(() => setOldLoanPlan(id, action))}
                           row={row}
                           trail={trail}
                        />
                     ))}
                  </ul>
               ) : (
                  <p className="bento-box">Nobody yet.</p>
               )}
               <form className="bento-box" data-tone="white" onSubmit={(e) => void add(e)}>
                  <label className="font-bold" htmlFor="old-loan-find">
                     Add a person
                  </label>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                     <input
                        className="bento-field"
                        id="old-loan-find"
                        onChange={(e) => setFind(e.target.value)}
                        placeholder="Username or loan ID"
                        value={find}
                     />
                     <button className="bento-btn" disabled={busy || !find.trim()} type="submit">
                        Offer it
                     </button>
                  </div>
                  <p className="bento-dim mt-2">They see the offer on their home screen. Nothing changes until they say yes.</p>
               </form>
               <p className="px-2 pb-1">
                  A closed loan still has to be paid to the vault:{' '}
                  <Link className="bento-link" to="/admin/credit-line">
                     Credit line, pay the vault
                  </Link>
               </p>
            </div>
         ) : failed ? null : (
            <p className="bento-dim mt-5">Loading…</p>
         )}
      </section>
   );
}
