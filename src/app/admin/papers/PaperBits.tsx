'use client';

import type { ReactNode } from 'react';

import { Clock, FileText } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { BentoFold } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/papers.css';
import { type PaperCheck, type Person, someNames, whoOf } from '@/app/admin/papers/paperWords';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';

// The pieces a card of Income papers and of Proof requests is made of. The look is bento/papers.css.

/** Who it is, why it waits, and for how long. `children` = what stands at the right: a state, small buttons. */
export function PaperHead({
   person,
   trail,
   isNew = false,
   waiting,
   why,
   children
}: {
   person: Person;
   /** The list this card sits on: the name then opens the person's page. */
   trail?: PersonLinkTrail;
   isNew?: boolean;
   /** "waiting 5 days", only while it is ours to decide. */
   waiting?: string | null;
   why?: string | null;
   children?: ReactNode;
}) {
   const { name, handle } = whoOf(person);
   return (
      <div className="papers-head">
         <div className="papers-who">
            <h3 className="papers-name">
               {trail && person ? (
                  <PersonLink trail={trail} userId={person.id}>
                     {name}
                  </PersonLink>
               ) : (
                  name
               )}
            </h3>
            {handle ? <span className="papers-handle">{handle}</span> : null}
            {why ? <span className="papers-handle">{why}</span> : null}
         </div>
         <div className="papers-side">
            {isNew ? (
               <span className="papers-pill" data-tone="new">
                  New
               </span>
            ) : null}
            {waiting ? (
               <span className="papers-pill" data-tone="wait">
                  <Clock aria-hidden strokeWidth={2.6} />
                  {waiting.charAt(0).toUpperCase() + waiting.slice(1)}
               </span>
            ) : null}
            {children}
         </div>
      </div>
   );
}

export type PaperFile = { path: string; name?: string; mime?: string };

/** The files as pictures to tap: a photo shows itself, a PDF its name. `small` = in a short row. */
export function PaperShots({
   files,
   urls,
   onOpen,
   small = false
}: {
   files: readonly PaperFile[];
   urls: Record<string, string>;
   onOpen: (path: string) => void;
   small?: boolean;
}) {
   return (
      <div className="papers-shots" data-small={small ? '' : undefined}>
         {files.map((f, i) => {
            const name = f.name ?? `File ${i + 1}`;
            const kind = f.mime === 'application/pdf' ? 'PDF' : 'Photo';
            return (
               <button
                  aria-label={`Open ${kind === 'PDF' ? 'the PDF' : 'the photo'} ${name}`}
                  className="papers-shot"
                  key={f.path}
                  onClick={() => onOpen(f.path)}
                  title={name}
                  type="button"
               >
                  {urls[f.path] ? (
                     <img alt="" src={urls[f.path]} />
                  ) : (
                     <span className="papers-shot-file">
                        <FileText aria-hidden strokeWidth={2.2} />
                        <span>{name}</span>
                     </span>
                  )}
                  <span className="papers-shot-tag">
                     {i + 1}. {kind}
                  </span>
               </button>
            );
         })}
      </div>
   );
}

/**
 * The checks: every one that is not fine in its own box with the reason, the fine ones together in one quiet part that
 * names them when opened.
 */
export function CheckBoxes({ checks }: { checks: readonly PaperCheck[] }) {
   if (!checks.length) return null;
   const rank = { bad: 0, warn: 1, plain: 2, good: 3 } as const;
   const open = checks.filter((c) => c.tone !== 'good').sort((a, b) => rank[a.tone] - rank[b.tone]);
   const fine = checks.filter((c) => c.tone === 'good');
   return (
      <div className="papers-checks" data-testid="paper-checks">
         {open.map((c) => (
            <div className="papers-check" data-tone={c.tone} key={c.key}>
               <BentoState tone={c.tone}>{c.label}</BentoState>
               {c.notes.map((note) => (
                  <p key={note}>{note}</p>
               ))}
            </div>
         ))}
         {fine.length ? (
            <BentoFold
               hint={someNames(fine.map((c) => c.label))}
               title={open.length ? `${fine.length} ${fine.length === 1 ? 'check' : 'checks'} fine` : `All ${fine.length} checks fine`}
            >
               <ul className="papers-fine">
                  {fine.map((c) => (
                     <li key={c.key}>
                        <BentoState tone="good">{c.label}</BentoState>
                        {c.notes.map((note) => (
                           <small key={note}>{note}</small>
                        ))}
                     </li>
                  ))}
               </ul>
            </BentoFold>
         ) : null}
      </div>
   );
}

/** Cards that are still loading. */
export function PaperLoading() {
   return (
      <div aria-busy="true" aria-label="Loading" className="grid gap-3" role="status">
         <div className="papers-wait" />
         <div className="papers-wait" />
      </div>
   );
}

/** The list with nothing in it. */
export function PaperEmpty({ art = 'tick', children }: { art?: BentoIconName; children: ReactNode }) {
   return (
      <p className="bento-box papers-empty" data-tone="white">
         <BentoIcon name={art} size={40} />
         <span>{children}</span>
      </p>
   );
}

/** A read or an action that failed. */
export function PaperError({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
   return (
      <div className="papers-error" role="alert">
         <BentoState tone="bad">{children}</BentoState>
         {onRetry ? (
            <button className="bento-btn" onClick={onRetry} type="button">
               Try again
            </button>
         ) : null}
      </div>
   );
}
