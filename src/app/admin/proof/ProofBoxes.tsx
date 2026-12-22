'use client';

import { Fragment, type ReactNode, useId, useState } from 'react';

import { ChevronDown, CircleAlert, CircleCheck, CircleDashed, CircleHelp, type LucideIcon } from 'lucide-react';

import { BentoState, Peso } from '@/app/admin/bento/Bento';
import '@/app/admin/proof/proof.css';
import { PROOF_TONE, type ProofItem, type ProofKey, type ProofPart } from '@/app/admin/proof/proofModel';
import WorryProof from '@/app/admin/proof/WorryProof';

// Job, income and identity, large, at the top of a person: proven or not. Tap one to read why. The rules are in
// proofModel.ts.

const PART: Record<ProofPart['state'], { Icon: LucideIcon; said: string }> = {
   yes: { Icon: CircleCheck, said: 'Yes' },
   no: { Icon: CircleDashed, said: 'Not yet' },
   look: { Icon: CircleAlert, said: 'Look at this' },
   ask: { Icon: CircleAlert, said: 'Ask about this' },
   unknown: { Icon: CircleHelp, said: 'Not known' }
};

export default function ProofBoxes({ items, links }: { items: ProofItem[]; links?: Partial<Record<ProofKey, ReactNode>> }) {
   const [open, setOpen] = useState<ProofKey | null>(null);
   const id = useId();
   return (
      <section aria-label="What is proven" className="bento bento-proof-room">
         <div className="bento-proof">
            {items.map((it) => {
               const shown = open === it.key;
               const ready = it.parts.length > 0;
               return (
                  <Fragment key={it.key}>
                     <button
                        type="button"
                        className="bento-proof-box"
                        data-key={it.key}
                        data-state={it.state}
                        aria-expanded={shown}
                        aria-controls={shown ? `${id}-${it.key}` : undefined}
                        aria-busy={it.state === 'loading' || undefined}
                        disabled={!ready}
                        onClick={() => setOpen(shown ? null : it.key)}
                     >
                        <span className="bento-proof-label">
                           {it.label}
                           {ready ? <ChevronDown aria-hidden="true" className="bento-proof-turn" /> : null}
                        </span>
                        {it.big ? (
                           <span className="bento-num bento-proof-big" data-long={it.big.length > 26 ? '' : undefined}>
                              <Peso>{it.big}</Peso>
                           </span>
                        ) : null}
                        {it.small ? <span className="bento-proof-small">{it.small}</span> : null}
                        <BentoState tone={PROOF_TONE[it.state]} pill className="bento-proof-word">
                           {it.word}
                        </BentoState>
                        {it.line ? <span className="bento-proof-line">{it.line}</span> : null}
                     </button>
                     {shown && ready ? (
                        <div id={`${id}-${it.key}`} role="region" aria-label={`${it.label}: why`} className="bento-proof-why">
                           <h3>
                              {it.label}: {it.word.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}. Why?
                           </h3>
                           <ul>
                              {it.parts.map((p, i) => {
                                 const { Icon, said } = PART[p.state];
                                 return (
                                    <li key={`${p.title}-${i}`} data-state={p.state} data-wide={p.worry ? '' : undefined}>
                                       <Icon aria-label={said} role="img" strokeWidth={2.4} />
                                       <div className="min-w-0">
                                          <b>{p.title}</b>
                                          {p.fact ? <span>{p.fact}</span> : null}
                                          {p.worry ? <WorryProof worry={p.worry} /> : null}
                                       </div>
                                    </li>
                                 );
                              })}
                           </ul>
                           {it.todo ? (
                              <p className="bento-proof-todo">
                                 <b>{it.state === 'no' || it.state === 'part' ? 'What would prove it: ' : 'What to do: '}</b>
                                 {it.todo}
                              </p>
                           ) : null}
                           {links?.[it.key]}
                        </div>
                     ) : null}
                  </Fragment>
               );
            })}
         </div>
      </section>
   );
}
