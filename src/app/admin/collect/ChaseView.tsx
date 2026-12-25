'use client';

import { useMemo, useRef, useState } from 'react';

import { useSearchParams } from 'react-router-dom';

import { ChartCard, useLiveSeries } from '@/app/admin/charts/chartKit';
import { shortDay } from '@/app/admin/charts/chartModel';
import DueCalendarChart from '@/app/admin/charts/DueCalendarChart';
import LateAgingChart from '@/app/admin/charts/LateAgingChart';
import { type CollectActivity, loadCollectActivity, loadLateBook, saveTalk, type Talk } from '@/app/admin/collect/collectData';
import CollectRow, { personName } from '@/app/admin/collect/CollectRow';
import {
   agingBands,
   type BandKey,
   bandLabel,
   BANDS,
   type BookRow,
   collectCounts,
   dueDays,
   firstBand,
   readBand,
   rowsInBand,
   rowsOnDay,
   searchBook,
   sumBand,
   sumRows
} from '@/app/admin/collect/lateBook';
import TalkSheet from '@/app/admin/collect/TalkSheet';
import { secondaryButton, usd } from '@/app/admin/creditLineUi';
import { loadOpenTeamNotes } from '@/app/admin/teamNotesApi';
import type { PersonLinkTrail } from '@/app/admin/trail/PersonLink';

// Admin → Collect → Chase: pick how late (or a day), then work down the list, most urgent first. The band and the day
// live in the address, so Back returns to the same list; search words do not (they are people's names).

// The big groups. How late exactly is one tap on a bar of the chart under them, so nothing is on the page twice.
const CHIPS: BandKey[] = ['today', 'week', 'late', 'not-counted', 'later'];
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export default function ChaseView() {
   const [params, setParams] = useSearchParams();
   const [search, setSearch] = useState(() => params.get('q') ?? '');
   const [talking, setTalking] = useState<BookRow | null>(null);
   const [notice, setNotice] = useState<string | null>(null);
   const listTop = useRef<HTMLDivElement>(null);

   const book = useLiveSeries(['loans', 'admin_audit_logs'], () => loadLateBook());
   const data = book.data;
   const activity = useLiveSeries<CollectActivity | null>(
      ['admin_audit_logs'],
      async () => (data ? loadCollectActivity(data) : null),
      data ? data.rows.map((row) => row.loanId).join(',') : ''
   );
   const notes = useLiveSeries([], loadOpenTeamNotes);
   const days = useMemo(() => (data ? dueDays(data) : []), [data]);

   if (!data) {
      return (
         <div className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5">
            {book.state === 'failed' ? (
               <div role="alert">
                  <p className="text-lg font-black text-red-300">Could not load who owes what.</p>
                  <button className={`${secondaryButton} mt-3`} onClick={book.reload} type="button">
                     Try again
                  </button>
               </div>
            ) : (
               <p className="text-lg text-[#a89bb8]">Loading…</p>
            )}
         </div>
      );
   }

   const asked = params.get('day');
   const day = days.find((option) => option.date === asked)?.date ?? null;
   const band = readBand(params.get('band')) ?? firstBand(data);
   const words = search.trim();
   const rows = words ? searchBook(data, words) : day ? rowsOnDay(data, day) : rowsInBand(data, band);
   const title = words ? 'Search' : day ? `Due ${shortDay(day)}` : bandLabel(band);
   const listed = words || day ? sumRows(rows) : sumBand(data, band);
   // On a day of the calendar: only what comes in that day, not all a late loan owes.
   const sum = words || !day ? listed : { ...listed, dollars: days.find((option) => option.date === day)?.dollars ?? 0 };
   const counts = collectCounts(data);
   const bands = agingBands(data);
   const active = words || day ? null : band;
   const trail: PersonLinkTrail = { label: `Collect · ${title}`, ids: rows.map((row) => row.userId) };
   const now = Date.now();

   const pick = (next: { band?: BandKey; day?: string }) => {
      setSearch('');
      const to = new URLSearchParams();
      if (next.band) to.set('band', next.band);
      if (next.day) to.set('day', next.day);
      setParams(to, { replace: true });
   };
   // On a narrow screen the charts sit under the list: a tap on a bar goes up to the people it picked.
   const pickOnChart = (next: { band?: BandKey; day?: string }) => {
      pick(next);
      const top = listTop.current;
      if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start' });
   };
   const onSaveTalk = async (row: BookRow, talk: Talk) => {
      // Saved before the call list came in: read it first, or the talk would miss it.
      const { calls } = activity.data ?? (await loadCollectActivity(data));
      const result = await saveTalk(row, talk, calls?.get(row.loanId));
      setTalking(null);
      setNotice(result === 'closed' ? `${personName(row)} already paid.` : `Saved for ${personName(row)}.`);
      activity.reload();
      if (result === 'closed') book.reload();
   };

   const worst = bands.filter((item) => item.tone === 'warn' || item.tone === 'bad').sort((a, b) => b.dollars - a.dollars)[0];
   const ahead = days.reduce((total, option) => total + option.dollars, 0);

   return (
      <div className="flex flex-col gap-4">
         {book.stale ? (
            <p className="rounded-xl border border-red-900 bg-red-950/40 px-4 py-2 text-sm font-bold text-red-300" role="alert">
               Could not refresh. These numbers may be old.{' '}
               <button className="underline" onClick={book.reload} type="button">
                  Try again
               </button>
            </p>
         ) : null}
         {data.labelsMissing ? (
            <p className="rounded-xl border border-amber-800 bg-amber-950 px-4 py-2 text-sm font-bold text-amber-300">
               Could not read the “not counted” marks, so those loans are in the late numbers for now.
            </p>
         ) : null}

         <div aria-label="How late" className="flex flex-wrap gap-2" role="group">
            {CHIPS.map((key) => {
               const total = sumBand(data, key);
               if ((key === 'later' || key === 'not-counted') && !total.loans) return null;
               return (
                  <button
                     aria-pressed={active === key}
                     className={`rounded-2xl border px-3 py-2 text-left ${
                        active === key ? 'border-[#8336f0] bg-[#2a1453] text-white' : 'border-[#2a1453] text-[#a89bb8] hover:text-white'
                     }`}
                     key={key}
                     onClick={() => pick({ band: key })}
                     type="button"
                  >
                     <span className="block text-xs font-bold">{bandLabel(key)}</span>
                     <span className="block text-sm font-black tabular-nums">
                        {total.people ? `${people(total.people)} · ${usd(total.dollars)}` : 'Nobody'}
                     </span>
                  </button>
               );
            })}
         </div>

         <div className="order-last grid gap-4 min-[1100px]:order-none min-[1100px]:grid-cols-2">
            <ChartCard
               takeaway={
                  counts.lateLoans && worst
                     ? `${people(counts.latePeople)} late with ${usd(counts.lateDollars)}. Most of it: ${worst.label.toLowerCase()}.`
                     : 'Nobody is late.'
               }
               title="Who owes what, by how late"
               updatedAt={book.updatedAt}
            >
               <LateAgingChart
                  activeKey={active}
                  bands={bands}
                  onPick={(key) => pickOnChart({ band: BANDS.find((option) => option.key === key)?.key })}
               />
            </ChartCard>
            <ChartCard
               takeaway={
                  ahead > 0
                     ? `${usd(ahead)} should come in over the next ${days.length} days.`
                     : `Nothing is due in the next ${days.length} days.`
               }
               title="Coming due, day by day"
               updatedAt={book.updatedAt}
            >
               <DueCalendarChart activeDate={words ? null : day} days={days} onPick={(date) => pickOnChart({ day: date })} />
            </ChartCard>
         </div>

         <div className="flex scroll-mt-32 flex-wrap items-end justify-between gap-3" ref={listTop}>
            <div>
               <h3 className="text-2xl font-black text-white">{title}</h3>
               <p className="text-sm text-[#a89bb8]">
                  {rows.length
                     ? `${people(sum.people)} · ${sum.loans} loan${sum.loans === 1 ? '' : 's'} · ${usd(sum.dollars)} ${words ? 'to pay now' : day ? 'to come in that day' : band === 'not-counted' ? 'still owed in all' : 'to pay now'}`
                     : 'Nobody here.'}
               </p>
            </div>
            <input
               aria-label="Find a person or a loan"
               className="w-full rounded-xl border border-[#3d1f6e] bg-[#241044] px-4 py-3 text-base font-bold text-white placeholder:text-[#6f6385] min-[700px]:w-80"
               onChange={(event) => setSearch(event.target.value)}
               placeholder="Find a person or a loan"
               type="search"
               value={search}
            />
         </div>

         {notice ? (
            <p className="rounded-xl border border-[#2a1453] bg-[#1c0a3a] px-4 py-2 text-sm font-bold text-emerald-300" role="status">
               {notice}
            </p>
         ) : null}

         {notes.state === 'failed' && rows.length ? (
            <p className="text-sm font-bold text-amber-300" role="alert">
               Could not load the team notes. Look at their page before you write or call.
            </p>
         ) : null}

         {rows.length ? (
            <ul className="space-y-3">
               {rows.map((row) => (
                  <CollectRow
                     activity={activity.data}
                     activityLoading={activity.state !== 'failed'}
                     key={row.loanId}
                     notes={notes.data?.filter((note) => note.userId === row.userId) ?? []}
                     now={now}
                     onSent={activity.reload}
                     onTalk={setTalking}
                     row={row}
                     today={data.today}
                     trail={trail}
                  />
               ))}
            </ul>
         ) : (
            <p className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-lg font-black text-[#a89bb8]">
               {words ? 'Nobody who owes money matches that.' : 'Nobody to chase here.'}
            </p>
         )}

         {talking ? (
            <TalkSheet
               call={activity.data?.calls?.get(talking.loanId)}
               name={personName(talking)}
               onClose={() => setTalking(null)}
               onSave={onSaveTalk}
               row={talking}
               today={data.today}
            />
         ) : null}
      </div>
   );
}
