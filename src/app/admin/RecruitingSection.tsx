'use client';

import { useCallback, useEffect, useState } from 'react';

import { ExternalLink } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { BentoFold } from '@/app/admin/bento/BentoPage';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';
import {
   type AdminRecruitBoard,
   type AdminRecruitPerson,
   fetchAdminRecruitBoard,
   FOLLOWERS_NAME,
   PLATFORM_NAME,
   STAGE_NAME,
   stopRecruit
} from '@/lib/recruitBoard';
import { knownLink, SOCIAL_HOSTS } from '@/lib/teamLinks';

/**
 * Admin → Affiliates, "Partners in the making": who the person on /recruit found and who said yes to hearing more. Pay and
 * the yes stay in the application card right under it (CreatorApplicationsSection). While nobody is set up it says so in one line.
 */
export default function RecruitingSection({ sample }: { sample?: AdminRecruitBoard }) {
   const [board, setBoard] = useState<AdminRecruitBoard | null>(sample ?? null);
   const [error, setError] = useState<string | null>(null);

   const load = useCallback(async () => {
      if (sample) return;
      try {
         setBoard(await fetchAdminRecruitBoard());
         setError(null);
      } catch (err) {
         setError((err as Error)?.message || 'Could not load.');
      }
   }, [sample]);
   useEffect(() => {
      void load();
   }, [load]);

   const stop = async (p: AdminRecruitPerson) => {
      if (!window.confirm(`Take ${p.name} off the list? Nobody can write to them again.`)) return;
      try {
         if (!sample) await stopRecruit(p.id);
         setBoard((b) => (b ? { ...b, people: b.people.filter((x) => x.id !== p.id) } : b));
      } catch (err) {
         setError((err as Error)?.message || 'Not saved.');
      }
   };

   const forUs = board?.people.filter((p) => p.stage !== 'replied') ?? [];
   const talking = board?.people.filter((p) => p.stage === 'replied') ?? [];
   const setup = board ? setupProblem(board) : null;
   const c = board?.counts;

   return (
      <section className="bento space-y-4" aria-label="Partners in the making">
         <h2 className="break-words text-2xl font-black sm:text-3xl">Partners in the making</h2>
         {error ? (
            <BentoState tone="bad">
               {error}{' '}
               <button type="button" className="bento-link" onClick={() => void load()}>
                  Try again
               </button>
            </BentoState>
         ) : null}
         {!board && !error ? <p className="bento-dim">Loading</p> : null}
         {board && !board.recruiters.length ? (
            <div className="bento-tray">
               <BentoState tone="plain">Nobody looks for partners yet. The page moodeng.app/recruit is closed.</BentoState>
            </div>
         ) : null}
         {board?.recruiters.length ? (
            <div className="bento-tray space-y-3">
               {setup ? <BentoState tone="warn">{setup}</BentoState> : null}
               {board.warnings.map((w) => (
                  <BentoState key={`${w.platform}-${w.at}`} tone="bad">
                     {w.by} got a warning from {PLATFORM_NAME[w.platform]} on{' '}
                     {new Date(w.at).toLocaleDateString('en-GB', { timeZone: 'Asia/Manila', day: 'numeric', month: 'short' })}
                  </BentoState>
               ))}
               {forUs.length ? (
                  <ul className="grid gap-3 lg:grid-cols-2">
                     {forUs.map((p) => (
                        <PersonBox key={p.id} person={p} onStop={() => void stop(p)} />
                     ))}
                  </ul>
               ) : (
                  <BentoState tone="good">Nobody waits for you</BentoState>
               )}
               {talking.length ? (
                  <BentoFold title={`Still talking (${talking.length})`} hint={talking.map((p) => p.name).join(', ')}>
                     <ul className="grid gap-3 lg:grid-cols-2">
                        {talking.map((p) => (
                           <PersonBox key={p.id} person={p} onStop={() => void stop(p)} />
                        ))}
                     </ul>
                  </BentoFold>
               ) : null}
               {c ? (
                  <BentoFold title="Last 30 days" hint={`${c.wrote} written, ${c.replied} replied, ${c.approved} approved`}>
                     <StatGrid three>
                        <Stat label="Written to">{String(c.wrote)}</Stat>
                        <Stat label="Replied">{String(c.replied)}</Stat>
                        <Stat label="Given to us">{String(c.handed_over)}</Stat>
                        <Stat label="Approved">{String(c.approved)}</Stat>
                        <Stat label="Brought someone" note="All time">
                           {String(c.active)}
                        </Stat>
                        <Stat label="Asked us to stop">{String(c.asked_to_stop)}</Stat>
                     </StatGrid>
                  </BentoFold>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}

/** What still keeps the page shut, in words. Null = it is open. */
export function setupProblem(b: Pick<AdminRecruitBoard, 'recruiters' | 'has_contract' | 'has_texts'>): string | null {
   const two = b.recruiters.filter((r) => r.access === 'two_jobs').map((r) => r.name);
   if (two.length) return `Closed for ${two.join(' and ')}: still has the follow-up list or a partner code.`;
   if (!b.has_contract) return 'Closed: there is no contract text yet.';
   if (!b.has_texts) return 'The texts are not all there yet.';
   const unsigned = b.recruiters.filter((r) => !r.signed).map((r) => r.name);
   return unsigned.length ? `${unsigned.join(' and ')} did not sign the contract yet.` : null;
}

function PersonBox({ person: p, onStop }: { person: AdminRecruitPerson; onStop: () => void }) {
   const href = knownLink(p.link, SOCIAL_HOSTS);
   return (
      <li className="bento-box space-y-2" data-tone={p.stage === 'replied' ? undefined : 'butter'}>
         <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="min-w-0 break-words text-lg font-bold">{p.name}</h3>
            <span className="bento-dim">{p.stage === 'handed_over' ? 'Wants to know more' : STAGE_NAME[p.stage]}</span>
         </div>
         <p className="break-words">
            {p.why}. {PLATFORM_NAME[p.platform]}. {FOLLOWERS_NAME[p.followers]}. Found by {p.by}.
         </p>
         {p.member ? <BentoState tone="warn">Also has an account with us. Only the team sees this.</BentoState> : null}
         {p.stage === 'applied' ? <p>Application {p.app_number} is below. Agree the pay, then approve it there.</p> : null}
         <div className="flex flex-wrap gap-2">
            {href ? (
               <a className="bento-btn" href={href} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden className="size-4" />
                  Open page
               </a>
            ) : null}
            {p.stage === 'applied' ? null : (
               <button type="button" className="bento-link" onClick={onStop}>
                  Take off the list
               </button>
            )}
         </div>
      </li>
   );
}
