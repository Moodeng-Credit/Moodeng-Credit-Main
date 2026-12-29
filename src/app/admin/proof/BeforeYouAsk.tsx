'use client';

import type { ReactNode } from 'react';

import { QUIET_BUTTON } from '@/app/admin/call/callParts';
import { askLine, type AskWarning, onlyMissing, rangesText, type StillNeeded } from '@/app/admin/proof/stillNeeded';

const WARNING_LOOK: Record<AskWarning['level'], string> = {
   have: 'bg-[#f3f1f7] text-[#6b6280]',
   asked: 'bg-[#fff6e5] text-[#8a5a00]',
   stop: 'bg-[#fde8e8] text-[#b42318]'
};

/** The note under a chosen item: we have it, or we asked for it today already. */
export function AskWarningNote({ warning }: { warning: AskWarning | undefined }) {
   return warning ? (
      <p className={`mt-1 rounded-md px-2.5 py-1.5 text-[13px] font-semibold ${WARNING_LOOK[warning.level]}`} role="status">
         {warning.text}
      </p>
   ) : null;
}

function Lines({ title, children }: { title: string; children: ReactNode }) {
   return (
      <div className="mt-2">
         <p className="text-[13px] font-semibold text-[#6b6280]">{title}</p>
         <ul className="text-[14px] leading-snug">{children}</ul>
      </div>
   );
}

/** On top of the list of things to ask for: what is on file, what is missing, what we asked in the last 24 hours. */
export default function BeforeYouAsk({ needed, onAskMissing }: { needed: StillNeeded; onAskMissing: () => void }) {
   const { papers, asks, asked24h, openLinks } = needed;
   const onFile = papers.filter((p) => p.done || p.have.length);
   const missing = papers.filter((p) => !p.done);
   if (!papers.length && !asks.length && !openLinks) return null;
   return (
      <section aria-label="Before you ask" className="rounded-lg border border-[#e7e1f4] bg-[#fafafa] p-3">
         <p className="text-[15px] font-bold">Before you ask</p>
         {openLinks ? (
            <p className="text-[13px] font-semibold text-[#8a5a00]">
               They already have {openLinks} {openLinks === 1 ? 'link' : 'links'} waiting. A new link is a second place to answer.
            </p>
         ) : null}
         {onFile.length ? (
            <Lines title="On file">
               {onFile.map((p) => (
                  <li key={p.id}>{p.done ? `✓ ${p.label}` : `${p.label}: have ${rangesText(p.have)}`}</li>
               ))}
            </Lines>
         ) : null}
         {missing.length ? (
            <Lines title="Still missing">
               {missing.map((p) => (
                  <li key={p.id}>{p.missing.length ? `${p.label}: ${rangesText(p.missing)}` : p.label}</li>
               ))}
            </Lines>
         ) : null}
         {asks.length ? (
            <Lines title={`Asked in the last 24 hours (${asked24h})`}>
               {asks.map((a) => (
                  <li className="truncate text-[13px]" key={`${a.at} ${a.words}`}>
                     {askLine(a)}
                  </li>
               ))}
            </Lines>
         ) : null}
         {onlyMissing(needed).length ? (
            <button className={`mt-3 ${QUIET_BUTTON}`} onClick={onAskMissing} type="button">
               Ask only for what is missing
            </button>
         ) : null}
      </section>
   );
}
