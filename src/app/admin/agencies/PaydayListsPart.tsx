import { useState } from 'react';

import {
   LANDED_PILL,
   landedButton,
   landedReplyNote,
   lateText,
   listActions,
   listMoney,
   MARKS_NOTHING_PAID,
   moveRange,
   moveReplyNote,
   parseAmount,
   rowStateText
} from '@/app/admin/agencies/agenciesModel';
import { FIELD, useAgencyActions } from '@/app/admin/agencies/agencyActions';
import { Button, FirstFew, Labelled, PlaceNote, Section } from '@/app/admin/agencies/AgencyBits';
import BorrowerNameLink from '@/app/admin/BorrowerNameLink';
import { CARD, Empty, Pill } from '@/app/admin/user/pageParts';
import {
   type AgencyEmployer,
   type AgencyPayday,
   type AgencyPaydayRow,
   markAgencyLanded,
   markAgencyNoPay,
   moveAgencyPayday
} from '@/lib/agency/admin';
import { type ListCurrency, longDay, money, shortDay } from '@/lib/agency/company';

type FormProps = { payday: AgencyPayday; place: string; onClose: () => void };

function NoteField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
   return (
      <Labelled label="Note (optional)">
         <input className={FIELD} maxLength={300} onChange={(e) => onChange(e.target.value)} value={value} />
      </Labelled>
   );
}

function MoveForm({ payday, place, onClose }: FormProps) {
   const { run } = useAgencyActions();
   const [day, setDay] = useState('');
   const [note, setNote] = useState('');
   const range = moveRange(payday);
   const move = async () => {
      const done = await run(place, () => moveAgencyPayday(payday.id, day, note.trim()), moveReplyNote);
      if (done.ok && done.reply.status !== 'too_far') onClose();
   };
   if (!range) {
      return (
         <div className="mt-3 space-y-3">
            <p className="text-sm font-semibold text-white">This pay day cannot move further.</p>
            <Button onClick={onClose}>Close</Button>
         </div>
      );
   }
   return (
      <div className="mt-3 space-y-3">
         <Labelled label={`New pay day (${shortDay(range.from)} to ${shortDay(range.to)})`}>
            <input className={FIELD} max={range.to} min={range.from} onChange={(e) => setDay(e.target.value)} type="date" value={day} />
         </Labelled>
         <NoteField onChange={setNote} value={note} />
         <div className="flex flex-wrap gap-2">
            <Button disabled={!day} main onClick={() => void move()}>
               Move pay day
            </Button>
            <Button onClick={onClose}>Cancel</Button>
         </div>
      </div>
   );
}

function LandedForm({ payday, place, onClose, today }: FormProps & { today: string }) {
   const { run } = useAgencyActions();
   const [day, setDay] = useState(payday.landed_on ?? today);
   const [amountText, setAmountText] = useState(payday.landed_amount == null ? '' : payday.landed_amount.toFixed(2));
   const [note, setNote] = useState(payday.landed_note ?? '');
   const amount = parseAmount(amountText);
   const pesos = payday.currency === 'PHP';
   const save = async () => {
      if (amount === undefined) return;
      const done = await run(place, () => markAgencyLanded(payday.id, day, amount, note.trim()), landedReplyNote);
      if (done.ok) onClose();
   };
   return (
      <div className="mt-3 space-y-3">
         <Labelled label="Day it landed">
            <input className={FIELD} max={today} onChange={(e) => setDay(e.target.value)} type="date" value={day} />
         </Labelled>
         <Labelled label={`Amount received in ${pesos ? 'pesos' : 'USD'} (optional)`}>
            <input
               className={FIELD}
               inputMode="decimal"
               onChange={(e) => setAmountText(e.target.value)}
               placeholder={(payday.sent_amount ?? payday.to_take).toFixed(pesos ? 0 : 2)}
               value={amountText}
            />
         </Labelled>
         {amount === undefined ? (
            <p className="text-sm font-semibold text-red-300">Write the amount like {pesos ? '3180' : '49.50'}.</p>
         ) : null}
         <NoteField onChange={setNote} value={note} />
         <p className="text-sm text-[#a89bb8]">{MARKS_NOTHING_PAID}</p>
         <div className="flex flex-wrap gap-2">
            <Button disabled={!day || day > today || amount === undefined} main onClick={() => void save()}>
               {payday.landed_on ? 'Save' : 'Transfer landed'}
            </Button>
            <Button onClick={onClose}>Cancel</Button>
         </div>
      </div>
   );
}

function NoPayForm({ payday, place, onClose }: FormProps) {
   const { run } = useAgencyActions();
   const [note, setNote] = useState('');
   const save = async () => {
      const done = await run(
         place,
         () => markAgencyNoPay(payday.id, note.trim()),
         (reply) =>
            reply.status === 'no_pay'
               ? { tone: 'good', text: 'Saved. Everyone on this list pays Moodeng themselves.' }
               : { tone: 'warn', text: 'This list is already closed. Nothing changed.' }
      );
      if (done.ok) onClose();
   };
   return (
      <div className="mt-3 space-y-3">
         <p className="text-sm font-semibold text-white">Everyone on this list pays Moodeng themselves.</p>
         <NoteField onChange={setNote} value={note} />
         <div className="flex flex-wrap gap-2">
            <Button main onClick={() => void save()}>
               Pay did not come
            </Button>
            <Button onClick={onClose}>Cancel</Button>
         </div>
      </div>
   );
}

function ListRow({ row, noPay, currency }: { row: AgencyPaydayRow; noPay: boolean; currency: ListCurrency }) {
   const { preview } = useAgencyActions();
   return (
      <li className="border-t border-[#2a1453] py-2 text-sm">
         <div className="flex items-start justify-between gap-3">
            <p className="min-w-0 break-words font-semibold text-white">
               <BorrowerNameLink userId={preview ? null : row.user_id} username={row.name} />
            </p>
            {/* The server gives what is LEFT to pay, so a paid loan has no amount to show. */}
            {row.paid ? null : (
               <p className="shrink-0 text-right font-semibold text-white">
                  {row.take === null ? money(row.amount) : listMoney(row.take, row.take_usd, currency)}
               </p>
            )}
         </div>
         <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[#cfc6dd]">
            {row.paid ? (
               <Pill tone="good">{`Paid ${shortDay(row.paid_on)}`.trim()}</Pill>
            ) : (
               <>
                  <span>
                     {rowStateText(row, noPay)}
                     {row.due_on ? ` · Due ${shortDay(row.due_on)}` : ''}
                  </span>
                  {row.late ? <Pill tone="bad">Late</Pill> : null}
               </>
            )}
         </p>
         {row.rest ? <p className="text-[#a89bb8]">Over the limit: they pay {money(row.rest)} themselves, same date.</p> : null}
         {row.vault ? <p className="text-[#a89bb8]">BitRepo loan: its own date does not move.</p> : null}
      </li>
   );
}

function PaydayCard({ payday, today }: { payday: AgencyPayday; today: string }) {
   const [form, setForm] = useState<'move' | 'landed' | 'no_pay' | null>(null);
   const place = `payday:${payday.id}`;
   const pill = LANDED_PILL[payday.landed];
   const late = lateText(payday);
   const noPay = payday.landed === 'no';
   const can = listActions(payday);
   const toggle = (id: 'move' | 'landed' | 'no_pay') => setForm((now) => (now === id ? null : id));
   const formProps = { payday, place, onClose: () => setForm(null) };
   return (
      <article className={`${CARD} min-w-0 !p-4`}>
         <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
               <h4 className="break-words text-lg font-bold text-white">{longDay(payday.pay_on)}</h4>
               <p className="break-words text-sm font-semibold text-[#cfc6dd]">{payday.employer}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
               <Pill tone={pill.tone}>{pill.text}</Pill>
               {late ? <Pill tone={late === 'On time' ? 'good' : 'bad'}>{late}</Pill> : null}
            </div>
         </div>
         <div className="mt-2 space-y-0.5 text-sm text-[#cfc6dd]">
            {payday.moved_to ? (
               <p className="font-semibold text-amber-300">
                  Moved to {longDay(payday.moved_to)}
                  {payday.moved_by ? ` by ${payday.moved_by}` : ''}
                  {payday.moved_in_time == null ? '' : payday.moved_in_time ? ' · told us in time' : ' · told us late'}
               </p>
            ) : null}
            {noPay ? (
               <p>Everyone on this list pays Moodeng themselves.</p>
            ) : payday.waiting ? (
               <p className="font-semibold text-amber-300">No peso rate yet. The company sees no amounts until it comes.</p>
            ) : (
               <p className="text-base font-bold text-white">To take {listMoney(payday.to_take, payday.to_take_usd, payday.currency)}</p>
            )}
            {payday.rate ? (
               <p>
                  Rate ₱{payday.rate.toFixed(2)} to $1{payday.rate_on ? `, price of ${shortDay(payday.rate_on)}` : ''}
               </p>
            ) : null}
            {payday.sent_on ? (
               <p className="break-words">
                  Sent {shortDay(payday.sent_on)} · {money(payday.sent_amount, payday.currency)}
                  {payday.sent_ref ? ` · ref ${payday.sent_ref}` : ''}
               </p>
            ) : null}
            {payday.landed_on ? (
               <p>
                  Landed {shortDay(payday.landed_on)} ·{' '}
                  {payday.landed_amount == null
                     ? `amount not given, we expected ${money(payday.expected_amount, payday.currency)}`
                     : `${money(payday.landed_amount, payday.currency)} of ${money(payday.expected_amount, payday.currency)}`}
               </p>
            ) : null}
            {payday.landed_note ? <p className="break-words">Note: {payday.landed_note}</p> : null}
            {payday.no_pay_note ? <p className="break-words">Note: {payday.no_pay_note}</p> : null}
         </div>
         {payday.rows.length ? (
            <ul className="mt-3">
               {payday.rows.map((r) => (
                  <ListRow currency={payday.currency} key={r.loan_id} noPay={noPay} row={r} />
               ))}
            </ul>
         ) : null}
         <div className="border-t border-[#2a1453] pt-3">
            <div className="flex flex-wrap gap-2">
               {can.includes('move') ? (
                  <Button expanded={form === 'move'} onClick={() => toggle('move')}>
                     Move pay day
                  </Button>
               ) : null}
               <Button expanded={form === 'landed'} onClick={() => toggle('landed')}>
                  {landedButton(payday)}
               </Button>
               {can.includes('no_pay') ? (
                  <Button expanded={form === 'no_pay'} onClick={() => toggle('no_pay')}>
                     Pay did not come
                  </Button>
               ) : null}
            </div>
            {form === 'move' && can.includes('move') ? <MoveForm {...formProps} /> : null}
            {form === 'landed' ? <LandedForm {...formProps} today={today} /> : null}
            {form === 'no_pay' && can.includes('no_pay') ? <NoPayForm {...formProps} /> : null}
         </div>
         <PlaceNote place={place} />
      </article>
   );
}

export default function PaydayListsPart({
   paydays,
   employers,
   today
}: {
   paydays: AgencyPayday[];
   employers: AgencyEmployer[];
   today: string;
}) {
   const [company, setCompany] = useState('');
   const shown = paydays.filter((p) => !company || p.employer_id === company);
   return (
      <Section count={shown.length} title="Pay day lists">
         {employers.length > 1 ? (
            <div className="max-w-sm">
               <Labelled label="Company">
                  <select className={FIELD} onChange={(e) => setCompany(e.target.value)} value={company}>
                     <option value="">All companies</option>
                     {employers.map((e) => (
                        <option key={e.id} value={e.id}>
                           {e.name}
                        </option>
                     ))}
                  </select>
               </Labelled>
            </div>
         ) : null}
         {shown.length ? (
            <FirstFew first={12} items={shown}>
               {(lists) => (
                  <div className="grid items-start gap-3 min-[900px]:grid-cols-2">
                     {lists.map((p) => (
                        <PaydayCard key={p.id} payday={p} today={today} />
                     ))}
                  </div>
               )}
            </FirstFew>
         ) : (
            <Empty>No pay day lists yet.</Empty>
         )}
      </Section>
   );
}
