import { useState } from 'react';

import { CURRENCIES, daysFromPicks, listsLine, railLabel, RAILS, when } from '@/app/admin/agencies/agenciesModel';
import { FIELD, useAgencyActions } from '@/app/admin/agencies/agencyActions';
import { Button, ConfirmStep, CopyButton, Labelled, PaydayPicker, PlaceNote, Section } from '@/app/admin/agencies/AgencyBits';
import { CARD, Empty, Pill } from '@/app/admin/user/pageParts';
import { type AgencyContact, type AgencyEmployer, newAgencyLink, revokeAgencyLink, saveAgencyEmployer } from '@/lib/agency/admin';
import { limitRule, type ListCurrency, parseLimit, paydaysLabel, type PayRail, prettyStaffCode } from '@/lib/agency/company';
import { companyLink } from '@/lib/agency/link';

const LINK_PILL = {
   live: { text: 'Link live', tone: 'good' },
   off: { text: 'Link off', tone: 'default' },
   expired: { text: 'Link expired', tone: 'warn' },
   none: { text: 'No link', tone: 'default' }
} as const;

function CompanyForm({ employer, place, onClose }: { employer: AgencyEmployer | null; place: string; onClose: () => void }) {
   const { run } = useAgencyActions();
   const [name, setName] = useState(employer?.name ?? '');
   const [payRail, setPayRail] = useState<PayRail>(employer?.pay_rail ?? 'bank');
   const [picks, setPicks] = useState<[string, string]>([
      String(employer?.payday_days?.[0] ?? ''),
      String(employer?.payday_days?.[1] ?? '')
   ]);
   const [currency, setCurrency] = useState<ListCurrency>(employer?.currency ?? 'USD');
   const [limitTyped, setLimitTyped] = useState(employer?.limit == null ? '' : String(employer.limit));
   const [isTest, setIsTest] = useState(employer?.is_test ?? false);
   const [active, setActive] = useState(employer?.active ?? true);
   const [note, setNote] = useState(employer?.note ?? '');
   const [payNote, setPayNote] = useState(employer?.pay_note ?? '');

   // Paying in USDC: each repayment comes out whole, by itself, in dollars.
   const auto = payRail === 'usdc';
   const limit = auto || !limitTyped.trim() ? null : parseLimit(limitTyped, currency);
   const limitWrong = !auto && limitTyped.trim() !== '' && limit === null;

   const save = async () => {
      const saved = await run(
         place,
         () =>
            saveAgencyEmployer({
               id: employer?.id ?? null,
               name: name.trim(),
               payRail,
               paydayDays: daysFromPicks(picks),
               isTest,
               active,
               note,
               payNote,
               currency: auto ? 'USD' : currency,
               limit
            }),
         () => ({ tone: 'good', text: employer ? 'Saved.' : 'Company added. Its staff code is on its card.' })
      );
      if (saved.ok) onClose();
   };

   const check = (label: string, value: boolean, set: (value: boolean) => void) => (
      <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#cfc6dd]">
         <input checked={value} className="size-5" onChange={(e) => set(e.target.checked)} type="checkbox" />
         {label}
      </label>
   );
   return (
      <div className="mt-3 space-y-3">
         <Labelled label="Company name">
            <input className={FIELD} maxLength={80} onChange={(e) => setName(e.target.value)} value={name} />
         </Labelled>
         <Labelled label="How it pays">
            <select className={FIELD} onChange={(e) => setPayRail(e.target.value as PayRail)} value={payRail}>
               {RAILS.map((r) => (
                  <option key={r.id} value={r.id}>
                     {r.label}
                  </option>
               ))}
            </select>
         </Labelled>
         {auto ? null : (
            <>
               <Labelled label="Money on its lists">
                  <select
                     className={FIELD}
                     onChange={(e) => {
                        setCurrency(e.target.value as ListCurrency);
                        // 3000 pesos is not 3000 dollars.
                        setLimitTyped('');
                     }}
                     value={currency}
                  >
                     {CURRENCIES.map((c) => (
                        <option key={c.id} value={c.id}>
                           {c.label}
                        </option>
                     ))}
                  </select>
               </Labelled>
               <Labelled label="Most from one person's pay each pay day (empty = no limit)">
                  <input
                     className={FIELD}
                     inputMode="decimal"
                     maxLength={10}
                     onChange={(e) => setLimitTyped(e.target.value)}
                     value={limitTyped}
                  />
               </Labelled>
               {limitWrong ? <p className="text-sm font-semibold text-red-300">{limitRule(currency)}</p> : null}
            </>
         )}
         <PaydayPicker onChange={setPicks} picks={picks} />
         <div className="flex flex-wrap gap-x-6">
            {check('Test company', isTest, setIsTest)}
            {check('Active', active, setActive)}
         </div>
         <Labelled label="Team note (only we see this)">
            <textarea className={FIELD} maxLength={500} onChange={(e) => setNote(e.target.value)} rows={2} value={note} />
         </Labelled>
         <Labelled label="How to send the total (the company sees this)">
            <textarea className={FIELD} maxLength={300} onChange={(e) => setPayNote(e.target.value)} rows={2} value={payNote} />
         </Labelled>
         <div className="flex flex-wrap gap-2">
            <Button disabled={name.trim().length < 2 || limitWrong} main onClick={() => void save()}>
               Save
            </Button>
            <Button onClick={onClose}>Cancel</Button>
         </div>
      </div>
   );
}

function ContactRow({
   contact,
   place,
   onNewLink
}: {
   contact: AgencyContact;
   place: string;
   onNewLink: (contact: AgencyContact) => Promise<boolean>;
}) {
   const { run } = useAgencyActions();
   const [step, setStep] = useState<'new' | 'off' | null>(null);
   const pill = LINK_PILL[contact.link];
   const makeNew = async () => {
      if (await onNewLink(contact)) setStep(null);
   };
   const turnOff = async () => {
      const done = await run(
         place,
         () => revokeAgencyLink(contact.id),
         (wasLive) => ({ tone: 'good', text: wasLive ? `${contact.name}'s link is off.` : 'That link was already off.' })
      );
      if (done.ok) setStep(null);
   };
   return (
      <li className="border-t border-[#2a1453] py-3">
         <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
               <p className="break-words font-semibold text-white">{contact.name}</p>
               {contact.email ? <p className="break-all text-sm text-[#cfc6dd]">{contact.email}</p> : null}
               <p className="text-sm text-[#a89bb8]">
                  {contact.last_seen_at ? `Last opened ${when(contact.last_seen_at)}` : 'Never opened'}
               </p>
            </div>
            <Pill tone={pill.tone}>{pill.text}</Pill>
         </div>
         {step === 'new' ? (
            <ConfirmStep
               ask={contact.link === 'none' ? 'This makes their first private link.' : 'The old link stops working.'}
               onNo={() => setStep(null)}
               onYes={() => void makeNew()}
               yes="Make new link"
            />
         ) : step === 'off' ? (
            <ConfirmStep ask="Turn this link off?" onNo={() => setStep(null)} onYes={() => void turnOff()} yes="Turn link off" />
         ) : (
            <div className="mt-2 flex flex-wrap gap-2">
               <Button onClick={() => setStep('new')}>New link</Button>
               {contact.link === 'live' ? <Button onClick={() => setStep('off')}>Turn link off</Button> : null}
            </div>
         )}
      </li>
   );
}

function AddContact({ onAdd, onClose }: { onAdd: (name: string, email: string) => Promise<boolean>; onClose: () => void }) {
   const [name, setName] = useState('');
   const [email, setEmail] = useState('');
   const add = async () => {
      if (await onAdd(name.trim(), email.trim())) onClose();
   };
   return (
      <div className="space-y-3 border-t border-[#2a1453] pt-3">
         <Labelled label="Contact name">
            <input className={FIELD} maxLength={80} onChange={(e) => setName(e.target.value)} value={name} />
         </Labelled>
         <Labelled label="Email (optional)">
            <input
               autoCapitalize="none"
               className={FIELD}
               inputMode="email"
               maxLength={200}
               onChange={(e) => setEmail(e.target.value)}
               value={email}
            />
         </Labelled>
         <div className="flex flex-wrap gap-2">
            <Button disabled={!name.trim()} main onClick={() => void add()}>
               Add and make link
            </Button>
            <Button onClick={onClose}>Cancel</Button>
         </div>
      </div>
   );
}

function CompanyCard({ employer }: { employer: AgencyEmployer }) {
   const { run } = useAgencyActions();
   const [editing, setEditing] = useState(false);
   const [adding, setAdding] = useState(false);
   // The private link just made. It lives here only: not in a cache, a log or an address, and it is gone on reload.
   const [fresh, setFresh] = useState<{ name: string; link: string } | null>(null);
   const place = `employer:${employer.id}`;

   const makeLink = async (contactId: string | null, name: string, email: string): Promise<boolean> => {
      setFresh(null);
      const made = await run(
         place,
         () => newAgencyLink({ employerId: employer.id, contactId, name, email }),
         () => null
      );
      if (made.ok) setFresh({ name, link: companyLink(made.reply.token) });
      return made.ok;
   };

   const days = paydaysLabel(employer.payday_days);
   const lists = listsLine(employer);
   return (
      <article className={`${CARD} min-w-0`}>
         <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
               <h4 className="break-words text-lg font-bold text-white">{employer.name}</h4>
               <div className="mt-1 flex flex-wrap gap-1.5">
                  {employer.is_test ? <Pill tone="warn">Test</Pill> : null}
                  {employer.active ? null : <Pill tone="bad">Off</Pill>}
               </div>
            </div>
            {editing ? null : <Button onClick={() => setEditing(true)}>Edit</Button>}
         </div>
         {editing ? (
            <CompanyForm employer={employer} onClose={() => setEditing(false)} place={place} />
         ) : (
            <div className="mt-2 space-y-1 text-sm text-[#cfc6dd]">
               <p className="flex flex-wrap items-center gap-2">
                  Staff code <span className="font-mono text-base font-bold text-white">{prettyStaffCode(employer.staff_code)}</span>
                  <CopyButton text={prettyStaffCode(employer.staff_code)} />
               </p>
               <p>Pays by: {railLabel(employer.pay_rail)}</p>
               {lists ? <p>Lists in: {lists}</p> : null}
               <p>Pay days: {days || 'not set'}</p>
               <p className="font-semibold text-white">
                  {employer.asked} waiting · {employer.confirmed} confirmed
               </p>
               {employer.note ? <p className="break-words">Team note: {employer.note}</p> : null}
               <p className="break-words">Shown to the company: {employer.pay_note || 'nothing yet'}</p>
            </div>
         )}
         <PlaceNote place={place} />
         {fresh ? (
            <div className="mt-3 rounded-xl border border-[#3d1f6e] bg-[#241044] p-3">
               <p className="text-sm font-semibold text-white">{fresh.name}&apos;s private link</p>
               <p className="mt-1 select-all break-all font-mono text-sm text-white">{fresh.link}</p>
               <p className="mt-1 text-sm font-semibold text-amber-300">Copy it now. It is not shown again.</p>
               <div className="mt-2 flex flex-wrap gap-2">
                  <CopyButton label="Copy link" text={fresh.link} />
                  <Button onClick={() => setFresh(null)}>Hide</Button>
               </div>
            </div>
         ) : null}
         <h5 className="mb-2 mt-4 text-sm font-bold text-[#a89bb8]">Contacts</h5>
         {employer.contacts.length ? (
            <ul>
               {employer.contacts.map((c) => (
                  <ContactRow
                     contact={c}
                     key={c.id}
                     onNewLink={(contact) => makeLink(contact.id, contact.name, contact.email ?? '')}
                     place={place}
                  />
               ))}
            </ul>
         ) : null}
         {adding ? (
            <AddContact onAdd={(name, email) => makeLink(null, name, email)} onClose={() => setAdding(false)} />
         ) : (
            <Button onClick={() => setAdding(true)}>Add contact</Button>
         )}
      </article>
   );
}

export default function CompaniesPart({ employers }: { employers: AgencyEmployer[] }) {
   const [adding, setAdding] = useState(false);
   return (
      <Section
         count={employers.length}
         right={
            adding ? null : (
               <Button main onClick={() => setAdding(true)}>
                  Add company
               </Button>
            )
         }
         title="Companies"
      >
         {adding ? (
            <div className={CARD}>
               <h4 className="text-lg font-bold text-white">New company</h4>
               <CompanyForm employer={null} onClose={() => setAdding(false)} place="employer:new" />
            </div>
         ) : null}
         <PlaceNote place="employer:new" />
         {employers.length ? (
            <div className="grid items-start gap-3 min-[900px]:grid-cols-2">
               {employers.map((e) => (
                  <CompanyCard employer={e} key={e.id} />
               ))}
            </div>
         ) : (
            <Empty>No companies yet.</Empty>
         )}
      </Section>
   );
}
