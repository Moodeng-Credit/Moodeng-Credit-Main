'use client';

import { useState } from 'react';

import { Link } from 'react-router-dom';

import IndonesiaBadge from '@/components/IndonesiaBadge';

import { shortDay } from '@/app/admin/charts/chartModel';
import { saidWords } from '@/app/admin/collect/chatPromises';
import { type CollectActivity, sendContact } from '@/app/admin/collect/collectData';
import { agoWords, contactWords, facebookLink, promiseOf, promiseWords, saidNow, whatsappLink } from '@/app/admin/collect/contactModel';
import { type BookRow, whenWords } from '@/app/admin/collect/lateBook';
import RowNotes from '@/app/admin/collect/RowNotes';
import { Pill, usd } from '@/app/admin/creditLineUi';
import { partyName } from '@/app/admin/directoryLoanFilter';
import { MONEY_VIEW, NOT_COUNTED_VIEW } from '@/app/admin/loanLabels';
import type { TeamNote } from '@/app/admin/teamNotesApi';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { AdminLiveRow } from '@/app/admin/useAdminLive';

// Admin → Collect: one loan to chase. Who, how much now, how late, what we already did, and every next step.

const BTN = 'min-h-[36px] rounded-full px-3 py-1 text-xs font-black disabled:opacity-50';
const QUIET = `${BTN} inline-flex items-center bg-[#241044] text-[#cfc6dd] hover:text-white`;

/** The same name as on Users; the username only when there is no real one. */
export const personName = (row: BookRow): string => partyName(row.person, 'No name');

/** What we did last, and what they promised. A read that failed says so: it is not "never". */
function History({
   row,
   activity,
   loading,
   today,
   now
}: {
   row: BookRow;
   activity: CollectActivity | null;
   loading: boolean;
   today: string;
   now: number;
}) {
   if (!activity) return <p className="text-sm text-[#a89bb8]">{loading ? 'Loading last contact…' : 'Could not load the last contact.'}</p>;
   const call = activity.calls?.get(row.loanId);
   const mine = activity.contacts?.filter((contact) => contact.userId === row.userId) ?? [];
   const last = mine[0];
   const promise = promiseOf(mine, row.loanId, call, activity.said?.get(row.loanId));
   const said = saidNow(mine, row.loanId, activity.said?.get(row.loanId));
   const overdue = promise != null && promise < today;
   const tried = call?.tried ?? 0;
   return (
      <div className="space-y-0.5 text-sm text-[#a89bb8]">
         {said ? (
            <>
               <p
                  className={`font-black ${overdue ? 'text-red-300' : promise ? 'text-emerald-300' : 'text-amber-300'}`}
                  data-testid="collect-said"
               >
                  {saidWords(said, promise, today)}
               </p>
               <p className="break-words text-[#cfc6dd]">{`They wrote ${agoWords(said.saidAt, now)}: “${said.words}”`}</p>
            </>
         ) : promise ? (
            <p className={`font-black ${overdue ? 'text-red-300' : 'text-emerald-300'}`}>{promiseWords(promise, today)}</p>
         ) : null}
         {activity.said ? null : <p>Could not load what they said on Messenger.</p>}
         <p className={last ? 'font-bold text-white' : undefined}>
            {activity.contacts == null ? 'Could not load the last contact.' : last ? contactWords(last, now) : 'No contact saved yet'}
         </p>
         {last?.note ? <p className="break-words">“{last.note}”</p> : null}
         {tried > 0 ? <p>{`On the call list: tried ${tried} time${tried === 1 ? '' : 's'}`}</p> : null}
      </div>
   );
}

export default function CollectRow({
   row,
   trail,
   notes,
   activity,
   activityLoading,
   today,
   now,
   onTalk,
   onSent
}: {
   row: BookRow;
   trail: PersonLinkTrail;
   /** The team's open notes on this person. */
   notes: TeamNote[];
   activity: CollectActivity | null;
   activityLoading: boolean;
   today: string;
   now: number;
   onTalk: (row: BookRow) => void;
   /** A message went out: read the last contact again. */
   onSent: () => void;
}) {
   const [sending, setSending] = useState<'nudge' | 'checkIn' | null>(null);
   const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
   const whatsapp = whatsappLink(row.person?.whatsapp_number);
   const facebook = facebookLink(row.person?.facebook_name, row.person?.facebook_profile_url);
   const telegram = (row.person?.telegram_username ?? '').trim().replace(/^@/, '');
   const late = row.daysLate ?? 0;

   const send = async (kind: 'nudge' | 'checkIn') => {
      setSending(kind);
      setSaid(null);
      try {
         const { channels, saved } = await sendContact(row, kind);
         if (!channels.length) setSaid({ ok: false, text: 'Nothing sent: no email or Telegram on file.' });
         else if (saved) setSaid({ ok: true, text: `Sent by ${channels.join(' and ')}.` });
         else setSaid({ ok: false, text: `Sent by ${channels.join(' and ')}, but not saved as last contact. Do not send it again.` });
         if (channels.length) onSent();
      } catch (error) {
         setSaid({ ok: false, text: error instanceof Error ? error.message : 'Could not send it.' });
      } finally {
         setSending(null);
      }
   };

   return (
      <li data-testid="collect-row">
         <AdminLiveRow className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4" ids={[row.loanId]}>
            <div className="grid gap-3 min-[900px]:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,1.2fr)]">
               <div className="min-w-0 space-y-1.5">
                  <p className="flex flex-wrap items-center gap-1.5 text-lg font-black text-white">
                     <PersonLink className="break-all hover:underline" trail={trail} userId={row.userId}>
                        {personName(row)}
                     </PersonLink>
                     {row.indonesia ? <IndonesiaBadge compact /> : null}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                     {row.first ? <Pill tone="warn">Contact first</Pill> : null}
                     {row.team ? <Pill tone="info">Team account</Pill> : null}
                     {row.notCounted ? (
                        <span title={NOT_COUNTED_VIEW[row.notCounted].title}>
                           <Pill tone="neutral">{NOT_COUNTED_VIEW[row.notCounted].label}</Pill>
                        </span>
                     ) : null}
                     {row.money ? (
                        <span title={MONEY_VIEW[row.money].title}>
                           <Pill tone="neutral">{MONEY_VIEW[row.money].label}</Pill>
                        </span>
                     ) : null}
                  </div>
                  {row.trackingId || row.person?.username ? (
                     <p className="break-all text-xs text-[#a89bb8]">
                        {[row.person?.username ? `@${row.person.username}` : null, row.trackingId].filter(Boolean).join(' · ')}
                     </p>
                  ) : null}
               </div>
               <div className="min-w-0">
                  <p className="text-xl font-black tabular-nums text-white">{usd(row.dueDollars)}</p>
                  <p className={`text-sm font-bold ${late > 7 ? 'text-red-300' : late >= 0 ? 'text-amber-300' : 'text-[#c9bde0]'}`}>
                     {whenWords(row.daysLate)}
                     {row.dueOn ? <span className="font-semibold text-[#a89bb8]"> · {shortDay(row.dueOn)}</span> : null}
                  </p>
                  {row.part ? <p className="text-xs font-bold text-[#a89bb8]">{row.part}</p> : null}
                  {row.leftDollars > row.dueDollars ? (
                     <p className="text-xs text-[#a89bb8]">{usd(row.leftDollars)} left on the whole loan</p>
                  ) : null}
               </div>
               <History activity={activity} loading={activityLoading} now={now} row={row} today={today} />
            </div>
            <RowNotes notes={notes} />
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#2a1453] pt-3">
               <button className={`${BTN} bg-[#8336f0] text-white`} onClick={() => onTalk(row)} type="button">
                  Talked to them
               </button>
               <button
                  className={QUIET}
                  disabled={sending != null}
                  onClick={() => void send('nudge')}
                  title="Sends the repayment reminder by email and Telegram"
                  type="button"
               >
                  {sending === 'nudge' ? 'Sending…' : 'Send reminder'}
               </button>
               <button
                  className={QUIET}
                  disabled={sending != null}
                  onClick={() => void send('checkIn')}
                  title="Sends a friendly check-in by email and Telegram: a free call and ways to earn. Not about the money owed."
                  type="button"
               >
                  {sending === 'checkIn' ? 'Sending…' : 'Send check-in'}
               </button>
               {whatsapp ? (
                  <a className={QUIET} href={whatsapp} rel="noopener noreferrer" target="_blank">
                     WhatsApp
                  </a>
               ) : null}
               {facebook ? (
                  <a className={QUIET} href={facebook} rel="noopener noreferrer" target="_blank">
                     Facebook
                  </a>
               ) : null}
               {/^\w{4,}$/.test(telegram) ? (
                  <a className={QUIET} href={`https://t.me/${telegram}`} rel="noopener noreferrer" target="_blank">
                     Telegram
                  </a>
               ) : null}
               <Link className={QUIET} to={`/admin/collect?view=extend&loan=${row.loanId}`}>
                  Extend
               </Link>
               <PersonLink className={QUIET} trail={trail} userId={row.userId}>
                  Open person
               </PersonLink>
               {said ? (
                  <span className={`text-sm font-bold ${said.ok ? 'text-emerald-300' : 'text-amber-300'}`} role="status">
                     {said.text}
                  </span>
               ) : null}
            </div>
         </AdminLiveRow>
      </li>
   );
}
