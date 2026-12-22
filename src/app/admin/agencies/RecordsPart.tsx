import { eventText, latePayByCompany, manilaDay, MOVE_WHY, plural, rowStateText, when } from '@/app/admin/agencies/agenciesModel';
import { useAgencyActions } from '@/app/admin/agencies/agencyActions';
import { FirstFew, Section } from '@/app/admin/agencies/AgencyBits';
import BorrowerNameLink from '@/app/admin/BorrowerNameLink';
import { CARD, Empty, Pill } from '@/app/admin/user/pageParts';
import type { AgencyBoard } from '@/lib/agency/admin';
import { money, shortDay } from '@/lib/agency/company';

// The read-only half of Admin → Agencies: who pays by themselves, moved due dates, late pay per company, activity.

const ROW = 'border-t border-[#2a1453] py-2.5 text-sm text-[#cfc6dd] first:border-t-0';

export default function RecordsPart({ board }: { board: AgencyBoard }) {
   const { preview } = useAgencyActions();
   const person = (userId: string, name: string) => (
      <span className="font-semibold text-white">
         <BorrowerNameLink userId={preview ? null : userId} username={name} />
      </span>
   );
   const late = latePayByCompany(board.paydays);
   return (
      <>
         <Section count={board.self_loans.length} title="Paying themselves">
            {board.self_loans.length ? (
               <ul className={`${CARD} !py-2`}>
                  {board.self_loans.map((l) => (
                     <li className={ROW} key={l.loan_id}>
                        <div className="flex items-start justify-between gap-3">
                           <p className="min-w-0 break-words">
                              {person(l.user_id, l.name)} · {l.employer}
                           </p>
                           <p className="shrink-0 font-semibold text-white">{money(l.amount)}</p>
                        </div>
                        <p>
                           {[l.due_on ? `Due ${shortDay(l.due_on)}` : '', rowStateText(l), l.pay_on ? `list of ${shortDay(l.pay_on)}` : '']
                              .filter(Boolean)
                              .join(' · ')}
                        </p>
                     </li>
                  ))}
               </ul>
            ) : (
               <Empty>Nobody.</Empty>
            )}
         </Section>

         <Section count={board.moves.length} title="Moved due dates">
            {board.moves.length ? (
               <div className={`${CARD} !py-2`}>
                  <FirstFew first={10} items={board.moves}>
                     {(moves) => (
                        <ul>
                           {moves.map((m) => (
                              <li className={ROW} key={`${m.loan_id}-${m.created_at}`}>
                                 <p className="break-words">
                                    {person(m.user_id, m.name)}
                                    {m.employer ? ` · ${m.employer}` : ''}
                                 </p>
                                 <p className="font-semibold text-white">
                                    +{plural(m.days, 'day')} · {shortDay(manilaDay(m.previous_due_date))} →{' '}
                                    {shortDay(manilaDay(m.new_due_date))}
                                 </p>
                                 <p className="break-words">
                                    {MOVE_WHY[m.kind] ?? m.kind}
                                    {m.moved_by ? ` · by ${m.moved_by}` : ''}
                                 </p>
                                 <p className="text-[#a89bb8]">{when(m.created_at)}</p>
                              </li>
                           ))}
                        </ul>
                     )}
                  </FirstFew>
               </div>
            ) : (
               <Empty>No due date was moved.</Empty>
            )}
         </Section>

         <Section title="Late pay by company">
            {late.length ? (
               <ul className={`${CARD} !py-2`}>
                  {late.map((c) => (
                     <li className={ROW} key={c.employerId}>
                        <p className="break-words font-semibold text-white">{c.employer}</p>
                        <p>
                           {plural(c.lists, 'list')} · {c.landedLate} landed late · longest delay {plural(c.longestDelay, 'day')} · pay did
                           not come {plural(c.noPay, 'time')}
                        </p>
                        <p className="mt-1.5 flex flex-wrap gap-1.5">
                           {c.recent.map((r) => (
                              <Pill key={r.id} tone={r.tone}>
                                 {r.text}
                              </Pill>
                           ))}
                        </p>
                     </li>
                  ))}
               </ul>
            ) : (
               <Empty>No pay day lists yet.</Empty>
            )}
         </Section>

         <Section title="Activity">
            {board.events.length ? (
               <div className={`${CARD} !py-2`}>
                  <FirstFew first={15} items={board.events}>
                     {(events) => (
                        <ul>
                           {events.map((e) => (
                              <li className={ROW} key={[e.created_at, e.kind, e.employer, e.name, e.actor].join('|')}>
                                 <p className="break-words text-white">{eventText(e)}</p>
                                 <p className="break-words">
                                    {[e.name, e.employer, e.actor ? `by ${e.actor}` : ''].filter(Boolean).join(' · ')}
                                 </p>
                                 <p className="text-[#a89bb8]">{when(e.created_at)}</p>
                              </li>
                           ))}
                        </ul>
                     )}
                  </FirstFew>
               </div>
            ) : (
               <Empty>Nothing has happened yet.</Empty>
            )}
         </Section>
      </>
   );
}
