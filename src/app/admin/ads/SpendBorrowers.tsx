'use client';

import { Link } from 'react-router-dom';

import { AdsIcon } from '@/app/admin/ads/SpendIcon';
import { borrowersWords, dayWords } from '@/app/admin/ads/spendLook';
import type { AdsBorrower, AdsReport, AdsSource } from '@/app/admin/ads/spendModel';
import { BentoState, type BentoTone } from '@/app/admin/bento/Bento';

// Who got a loan, and where each of them came from (George 2026-12-29: "track who was funded and who came from Facebook").

const SOURCES: Record<AdsSource, { words: string; tone: BentoTone }> = {
   ad: { words: 'Our ad', tone: 'good' },
   facebook: { words: 'Facebook, no ad tag', tone: 'plain' },
   other: { words: 'Somewhere else', tone: 'plain' },
   unknown: { words: 'Not known', tone: 'plain' }
};
const dollars = (value: number) => `$${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export function AdsBorrowers({ report }: { report: AdsReport }) {
   const line = (person: AdsBorrower) => (
      <li key={person.id} className="spend-row spend-got">
         <Link className="spend-got-name" to={`/admin/user/${person.id}`}>
            {person.name}
         </Link>
         <span className="spend-got-from">
            {person.source === 'ad' ? (
               <BentoState tone="good">{SOURCES.ad.words}</BentoState>
            ) : (
               <span className="spend-from-plain">{SOURCES[person.source].words}</span>
            )}
         </span>
         <span className="spend-got-fact">
            <span>Joined</span> {dayWords(person.joined)}
         </span>
         <span className="spend-got-fact">
            <span>Loan</span> {dollars(person.lent)}, {dayWords(person.loanOn)}
         </span>
         <span className="spend-got-fact spend-got-state">
            {person.late ? (
               <BentoState tone="bad">Late</BentoState>
            ) : person.paidBack ? (
               <BentoState tone="good">Paid back</BentoState>
            ) : (
               <span className="spend-from-plain">Not due yet</span>
            )}
         </span>
      </li>
   );
   return (
      <div className="bento-tray spend-tray" role="group" aria-labelledby="spend-got-title">
         <div className="spend-head">
            <h2 id="spend-got-title">
               <AdsIcon name="spend-loan" size={36} />
               Who got a loan
            </h2>
            <p className="bento-dim">{borrowersWords(report.people)}</p>
         </div>
         {report.borrowers.length ? <ul className="spend-rows">{report.borrowers.map(line)}</ul> : null}
      </div>
   );
}
