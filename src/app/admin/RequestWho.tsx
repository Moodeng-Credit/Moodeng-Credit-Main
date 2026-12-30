'use client';

import { type RefObject, useEffect, useMemo, useState } from 'react';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import ProofBoxes from '@/app/admin/proof/ProofBoxes';
import { useProof } from '@/app/admin/proof/useProof';
import type { PipelineRow } from '@/app/admin/requestPipeline';
import { type DossierLoad, loansOf, type LoanState } from '@/app/admin/requestWalkModel';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { loadDiditMedia } from '@/app/admin/user/userDossierModel';

// The first box of an opened request: their face, their name, and every time they borrowed. Each of them opens the
// part of their page that has all of it.

const LOAN_TONE: Record<LoanState, BentoTone> = { good: 'good', late: 'warn', overdue: 'bad', open: 'plain', unknown: 'plain' };
const FEW_LOANS = 5;

/** With no intro video and no photo of theirs, the selfie from their ID check goes before a sign-in picture. */
function useFace(userId: string, face: AdminCallFace | undefined): AdminCallFace | undefined {
   const [selfie, setSelfie] = useState<string | null>(null);
   const none = Boolean(face && !face.clip && !face.photos.length);
   useEffect(() => {
      let live = true;
      setSelfie(null);
      if (none)
         void loadDiditMedia(userId).then(({ sessions }) => {
            const shot = sessions.flatMap((s) => s.photos).find((p) => p.label === 'Selfie' || p.label === 'Liveness');
            if (live && shot) setSelfie(shot.url);
         });
      return () => {
         live = false;
      };
   }, [none, userId]);
   return selfie && face ? { ...face, photos: [{ label: 'Selfie', url: selfie }] } : face;
}

type LoansProps = { d: DossierLoad; again: () => void; now: number; userId: string; trail?: PersonLinkTrail };

function Loans({ d, again, now, userId, trail }: LoansProps) {
   const [all, setAll] = useState(false);
   const loans = useMemo(() => loansOf(d, now), [d, now]);
   if (loans === 'loading')
      return (
         <div className="bento-who-loans" aria-busy="true">
            <p className="bento-dim">Loading their loans</p>
            <span className="bento-wait mt-2 h-8 w-56" />
         </div>
      );
   if (loans === 'failed')
      return (
         <div className="bento-who-loans">
            <p role="alert">
               <BentoState tone="bad">Could not load their loans</BentoState>
            </p>
            <button type="button" onClick={again} className="bento-link">
               Try again
            </button>
         </div>
      );
   const { count, lines, summary } = loans;
   return (
      <div className="bento-who-loans">
         <h3>
            {count ? (
               <PersonLink className="bento-who-go" part="loans" title="Open their loans, with every payment" trail={trail} userId={userId}>
                  Borrowed <em>{count}</em> time{count === 1 ? '' : 's'}
               </PersonLink>
            ) : (
               'First time borrowing'
            )}
         </h3>
         {count > FEW_LOANS ? <p className="bento-dim mt-1">{summary}</p> : null}
         {count ? (
            <ol aria-label="Their loans, newest first">
               {(all ? lines : lines.slice(0, FEW_LOANS)).map((l) => (
                  <li key={l.id}>
                     <span className="bento-dim">{l.day}</span>
                     <span className="bento-num">{l.amount}</span>
                     <BentoState tone={LOAN_TONE[l.state]}>{l.words}</BentoState>
                  </li>
               ))}
            </ol>
         ) : null}
         {count > FEW_LOANS ? (
            <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="bento-link">
               {all ? 'Show fewer' : `Show all ${count} loans`}
            </button>
         ) : null}
      </div>
   );
}

type Props = {
   row: PipelineRow;
   face: AdminCallFace | undefined;
   d: DossierLoad;
   again: () => void;
   now: number;
   /** On a phone the reader starts here when a person is opened. */
   nameRef: RefObject<HTMLHeadingElement | null>;
   /** The list this request was opened from, so their page can go back to it. */
   trail?: PersonLinkTrail;
};

export default function RequestWho({ row, face, d, again, now, nameRef, trail }: Props) {
   const proof = useProof(row.userId, d);
   const shownFace = useFace(row.userId, face);
   const to = { trail, userId: row.userId };
   // The same words as on their page, where these lead.
   const proofLinks = {
      job: (
         <PersonLink {...to} className="bento-link" part="files">
            See the papers they sent
         </PersonLink>
      ),
      income: (
         <PersonLink {...to} className="bento-link" part="evidence-card">
            See everything that backs it
         </PersonLink>
      ),
      identity: (
         <PersonLink {...to} className="bento-link" part="person">
            See the ID check and its photos
         </PersonLink>
      )
   };
   return (
      <div className="bento-box bento-who">
         <BentoPhoto {...to} face={shownFace} name={row.name} className="bento-who-photo" />
         <div className="min-w-0">
            <h2 ref={nameRef} tabIndex={-1}>
               <PersonLink {...to} className="bento-who-go">
                  {row.name}
               </PersonLink>
            </h2>
            {row.username ? <p className="bento-dim break-words">@{row.username}</p> : null}
            <div className="bento-who-state">
               <PersonLink {...to} className="bento-who-go" part="s-decided" title="Open what we decided about them, and why">
                  {row.access === 'approved' ? (
                     <BentoState tone="good">Approved to borrow</BentoState>
                  ) : row.access === 'rejected' ? (
                     <BentoState tone="bad">Rejected</BentoState>
                  ) : (
                     <BentoState tone="warn">{row.stage === 'call' ? 'Loan not approved yet: call first' : 'Not approved yet'}</BentoState>
                  )}
               </PersonLink>
            </div>
         </div>
         <div className="bento-who-proof">
            <ProofBoxes key={row.userId} items={proof} links={proofLinks} />
         </div>
         <Loans {...to} d={d} again={again} now={now} />
      </div>
   );
}
