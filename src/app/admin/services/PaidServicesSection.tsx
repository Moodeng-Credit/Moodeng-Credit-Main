'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { ChevronDown, RotateCw } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import { BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/services.css';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { PageIcon } from '@/app/admin/PageIcon';
import { loadServices, lookAgain, type PaidService, saveService, ServicesOffError } from '@/app/admin/services/servicesApi';
import {
   ago,
   comingPayments,
   creditOf,
   formOf,
   groupServices,
   monthlyPlans,
   overall,
   patchOf,
   paymentOf,
   statusOf
} from '@/app/admin/services/servicesModel';

import { bangkokDay, dayWords, inDays, priceWords } from '../../../../supabase/functions/_shared/serviceRules';

// Money → Paid services (/admin/services): is every service we depend on working, what credit is left in it, and when is
// it paid next. While the page is open it asks for a new look every minute; the server also looks every 15 minutes and
// tells the team chat about what needs us. Links: ?service=<key> opens that row.

const LIVE_MS = 60_000;
/** The server looks every 15 minutes. Nothing for this long means the checker itself has stopped. */
const STOPPED_MS = 40 * 60_000;
/** Where a payment day would stand, for what has none. */
const NO_DAY = { free: 'Free', credit: 'When it runs low', usage: 'By what we use', plan: 'Day not known' } as const;
const errorWords = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');

type Props = {
   /** For tests and the look check: skip the database. services = null: the database does not have the list yet. */
   preview?: { services: PaidService[] | null; now: number };
};

export default function PaidServicesSection({ preview }: Props) {
   const [services, setServices] = useState<PaidService[] | null>(preview?.services ?? null);
   const [off, setOff] = useState(preview ? preview.services === null : false);
   const [error, setError] = useState<string | null>(null);
   const [lookFailed, setLookFailed] = useState(false);
   const [busy, setBusy] = useState(false);
   const [now, setNow] = useState(preview?.now ?? Date.now());
   const [params] = useSearchParams();
   const [openKey, setOpenKey] = useState<string | null>(params.get('service'));
   const mounted = useRef(true);

   const load = useCallback(async () => {
      try {
         const list = await loadServices();
         if (!mounted.current) return;
         setServices(list);
         setOff(false);
         setError(null);
         setNow(Date.now());
      } catch (err) {
         if (!mounted.current) return;
         if (err instanceof ServicesOffError) setOff(true);
         else setError(errorWords(err));
      }
   }, []);

   // What was saved shows at once; the new look comes in behind it.
   const look = useCallback(
      async (again = false) => {
         setBusy(true);
         try {
            await lookAgain(again);
            if (mounted.current) setLookFailed(false);
         } catch (err) {
            console.error('Paid services: a new look failed', err);
            if (mounted.current) setLookFailed(true);
         }
         await load();
         if (mounted.current) setBusy(false);
      },
      [load]
   );

   useEffect(() => {
      mounted.current = true;
      if (preview) return;
      void load().then(() => look());
      const live = window.setInterval(() => {
         if (document.visibilityState === 'visible') void look();
      }, LIVE_MS);
      // The words "20 seconds ago" move on their own.
      const clock = window.setInterval(() => setNow(Date.now()), 5_000);
      return () => {
         mounted.current = false;
         window.clearInterval(live);
         window.clearInterval(clock);
      };
   }, [preview, load, look]);

   if (off) {
      return (
         <section className="bento bento-services" data-testid="paid-services">
            <h1>
               <PageIcon tab="services" />
               Paid services
            </h1>
            <p className="mt-3">This list is not ready yet. It shows here as soon as it is switched on.</p>
         </section>
      );
   }

   const today = bangkokDay(now);
   const list = services ?? [];
   const groups = groupServices(list);
   const top = overall(list);
   const coming = comingPayments(list, today);
   const next = coming[0];
   const plans = monthlyPlans(list);
   const lastLook = list.reduce<string | null>(
      (newest, s) => (s.check && (!newest || s.check.checked_at > newest) ? s.check.checked_at : newest),
      null
   );
   const stopped = lastLook !== null && now - Date.parse(lastLook) > STOPPED_MS;
   const row = (service: PaidService) => (
      <Row
         key={service.key}
         service={service}
         now={now}
         today={today}
         open={openKey === service.key}
         onToggle={() => setOpenKey((key) => (key === service.key ? null : service.key))}
         onSaved={async () => {
            await look(true);
            homeWorkDone('services');
         }}
      />
   );

   return (
      <section className="bento bento-services" data-testid="paid-services">
         <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <h1>
               <PageIcon tab="services" />
               Paid services
            </h1>
            {preview ? null : (
               <button type="button" className="bento-link" disabled={busy} onClick={() => void look()}>
                  <RotateCw
                     aria-hidden
                     className={`size-[18px] ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`}
                     strokeWidth={2.4}
                  />
                  {busy ? 'Looking' : 'Look again'}
               </button>
            )}
            {lastLook ? <span className="bento-dim">Live, looked {ago(lastLook, now)}</span> : null}
         </div>

         {error || lookFailed || stopped ? (
            <p role="alert" className="bento-notice">
               <BentoState tone="bad">
                  {error
                     ? `${list.length ? 'Couldn’t refresh, so this may be old.' : 'Couldn’t load the list.'} (${error})`
                     : `The checker did not answer${lastLook ? `, so this is from ${ago(lastLook, now)}` : ''}.`}
               </BentoState>
            </p>
         ) : null}

         {!services && !error ? (
            <div aria-busy="true" aria-label="Loading the list" className="bento-tray bento-services-tray grid gap-2">
               {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="bento-wait h-[64px]" />
               ))}
            </div>
         ) : null}

         {services ? (
            <>
               <div className="bento-tray bento-services-tray">
                  <div className="bento-services-top">
                     <div className="bento-box" data-tone="nori">
                        <p className="bento-services-label">Next payment</p>
                        {next ? (
                           <>
                              <p className="bento-num bento-services-big">{next.service.name}</p>
                              <p>
                                 {next.service.price ? `${priceWords(next.service.price, next.service.price_currency)} on ` : ''}
                                 {dayWords(next.day)}, {inDays(next.inDays)}
                              </p>
                           </>
                        ) : (
                           <p className="bento-num bento-services-big">No day known</p>
                        )}
                     </div>
                     <div className="bento-box" data-tone="white">
                        <p className="bento-services-label">Fixed plans</p>
                        <p className="bento-num bento-services-big">{priceWords(plans.usd, 'USD')} a month</p>
                        <p className="bento-dim">
                           {plans.plans} {plans.plans === 1 ? 'plan' : 'plans'}. What we use on top is not in here.
                        </p>
                     </div>
                     <div className="bento-box" data-tone={top.tone === 'bad' ? 'blush' : 'white'}>
                        <p className="bento-services-label">Right now</p>
                        <BentoState tone={top.tone} className="bento-services-now">
                           {top.words}
                        </BentoState>
                     </div>
                  </div>

                  {groups.needs.length ? (
                     <div role="group" aria-label="Needs you" className="bento-services-group">
                        <h2>
                           Needs you <span>{groups.needs.length}</span>
                        </h2>
                        <ul className="bento-services-needs">
                           {groups.needs.map((service) => (
                              <li
                                 key={service.key}
                                 className="bento-services-need"
                                 data-tone={service.check!.needs.some((need) => need.level === 'now') ? 'blush' : 'butter'}
                              >
                                 <div className="min-w-0">
                                    <b>{service.name}</b>
                                    {service.check!.needs.map((need) => (
                                       <p key={need.kind}>{need.words}</p>
                                    ))}
                                 </div>
                                 {service.pay_url ? (
                                    <a className="bento-btn" href={service.pay_url} target="_blank" rel="noreferrer">
                                       Open {service.name}
                                    </a>
                                 ) : null}
                              </li>
                           ))}
                        </ul>
                     </div>
                  ) : null}
               </div>

               {(
                  [
                     ['We pay for these', groups.paid],
                     ['Free, but we need them', groups.free],
                     ['Not used now', groups.off]
                  ] as const
               ).map(([title, members]) =>
                  members.length ? (
                     <div key={title} role="group" aria-label={title} className="bento-tray bento-services-tray bento-services-group">
                        <h2>
                           {title} <span>{members.length}</span>
                        </h2>
                        <div className="bento-services-head" aria-hidden>
                           <span>Service</span>
                           <span>Working</span>
                           <span>Left in it</span>
                           <span>Next payment</span>
                        </div>
                        <ul className="bento-services-list">{members.map(row)}</ul>
                     </div>
                  ) : null
               )}
            </>
         ) : null}
      </section>
   );
}

type RowProps = { service: PaidService; now: number; today: string; open: boolean; onToggle: () => void; onSaved: () => Promise<void> };

/** One service = one line. A tap opens what we use it for, what stops with it, and what can be changed. */
function Row({ service, now, today, open, onToggle, onSaved }: RowProps) {
   const status = statusOf(service);
   const credit = creditOf(service, now);
   const payment = paymentOf(service, today);
   const [editing, setEditing] = useState(false);
   return (
      <li className="bento-sv" data-open={open ? '' : undefined}>
         <button type="button" className="bento-sv-line" aria-expanded={open} onClick={onToggle}>
            <span className="bento-sv-name">
               <b>{service.name}</b>
               <span>{service.what_for}</span>
            </span>
            <span className="bento-sv-state">
               <BentoState tone={status.tone}>{status.words}</BentoState>
            </span>
            <span className="bento-sv-cell" data-empty={credit ? undefined : ''}>
               <span className="bento-sv-label">Left in it </span>
               {credit ? (
                  <>
                     {credit.amount ? <b>{credit.amount}</b> : null}
                     {credit.line ? <span>{credit.line}</span> : null}
                  </>
               ) : (
                  <span>–</span>
               )}
            </span>
            <span className="bento-sv-cell" data-empty={payment ? undefined : ''}>
               <span className="bento-sv-label">Next payment </span>
               {payment ? (
                  <>
                     <b>{payment.when}</b>
                     {payment.line ? <span>{payment.line}</span> : null}
                  </>
               ) : (
                  <span>{NO_DAY[service.pays]}</span>
               )}
            </span>
            <ChevronDown aria-hidden className="bento-sv-fold" strokeWidth={2.6} />
         </button>
         {open ? (
            <div className="bento-sv-panel">
               {service.if_it_stops ? (
                  <p>
                     <b>If it stops:</b> {service.if_it_stops}
                  </p>
               ) : null}
               {service.check?.used_words ? <p>{service.check.used_words}.</p> : null}
               {service.note ? <p>{service.note}</p> : null}
               {editing ? (
                  <Change service={service} onClose={() => setEditing(false)} onSaved={onSaved} />
               ) : (
                  <div className="flex flex-wrap gap-2">
                     {service.pay_url ? (
                        <a className="bento-btn" href={service.pay_url} target="_blank" rel="noreferrer">
                           Open {service.name}
                        </a>
                     ) : null}
                     <button type="button" className="bento-btn" onClick={() => setEditing(true)}>
                        Change
                     </button>
                  </div>
               )}
            </div>
         ) : null}
      </li>
   );
}

/** Price, payment day, when to warn, and the credit for a service that cannot be read live. */
function Change({ service, onClose, onSaved }: { service: PaidService; onClose: () => void; onSaved: () => Promise<void> }) {
   const [form, setForm] = useState(() => formOf(service));
   const [saving, setSaving] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   const set = (field: keyof typeof form) => (event: { target: { value: string } }) =>
      setForm((was) => ({ ...was, [field]: event.target.value }));
   const live = service.check?.balance != null;

   const save = async () => {
      const got = patchOf(service, form);
      if ('error' in got) return setFailed(got.error);
      if (!Object.keys(got.patch).length) return onClose();
      setSaving(true);
      setFailed(null);
      try {
         await saveService(service.key, got.patch);
         await onSaved();
         onClose();
      } catch (err) {
         setFailed(`Not saved: ${errorWords(err)}`);
         setSaving(false);
      }
   };

   return (
      <form
         className="bento-sv-form"
         onSubmit={(event) => {
            event.preventDefault();
            void save();
         }}
      >
         <label>
            Price ({service.price_currency})
            <input className="bento-field" inputMode="decimal" value={form.price} onChange={set('price')} />
         </label>
         <label>
            Paid
            <select className="bento-field" value={form.pay_every} onChange={set('pay_every')}>
               <option value="month">Every month</option>
               <option value="year">Every year</option>
               <option value="">No fixed day</option>
            </select>
         </label>
         <label>
            {service.next_is === 'ends' ? 'Ends on' : 'A payment day'}
            <input className="bento-field" type="date" value={form.next_on} onChange={set('next_on')} />
         </label>
         {service.unit ? (
            <label>
               Warn when under ({service.unit})
               <input className="bento-field" inputMode="decimal" value={form.low_at} onChange={set('low_at')} />
            </label>
         ) : null}
         {service.unit && !live ? (
            <label>
               Credit you see there today ({service.unit})
               <input className="bento-field" inputMode="decimal" value={form.seen_balance} onChange={set('seen_balance')} />
            </label>
         ) : null}
         <label className="bento-sv-wide">
            Note
            <textarea className="bento-field py-2" maxLength={500} rows={2} value={form.note} onChange={set('note')} />
         </label>
         {failed ? (
            <p role="alert" className="bento-sv-wide">
               <BentoState tone="bad">{failed}</BentoState>
            </p>
         ) : null}
         <div className="bento-sv-wide flex flex-wrap gap-2">
            <button type="submit" className="bento-btn" data-kind="ink" disabled={saving}>
               {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="bento-btn" disabled={saving} onClick={onClose}>
               Cancel
            </button>
         </div>
      </form>
   );
}
