import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import '@/components/agency/companyApp.css';

import {
   activityLine,
   COMPANY_COPY,
   type CompanyActions,
   companyInitials,
   type CompanyPage,
   initials,
   lateDayChoices,
   lateToast,
   listAsText,
   listDay,
   listPill,
   type ListRow,
   longDay,
   money,
   NOT_TAKEN_REASONS,
   type PaydayList,
   paydaysLabel,
   prettyStaffCode,
   rowLine,
   sentDayChoices,
   shortDay,
   sortLists,
   staffLine,
   staffPill,
   type StaffRow
} from '@/lib/agency/company';
import { copyTextFromTap } from '@/lib/inAppHandoff';

// The company page (moodeng.app/company, and the public demo at /company/demo): Staff, Payday lists, Activity.
// It shows only what `page` holds, and `page` holds only what a company may see: names, statuses, amounts to
// take, dates. The real page and the demo share every pixel; only `actions` differs (the server, or a copy in
// memory). English only (data-i18n-skip): the reader is the person who runs payroll.

const LOGO = '/landing/assets/brand/moodeng-logo-small.png';

type Tab = 'staff' | 'lists' | 'activity';
type Tone = 'ok' | 'bad';
type Run = <T>(key: string, job: () => Promise<T>) => Promise<T | null>;
type Say = (text: string, tone?: Tone) => void;
type SectionProps = { page: CompanyPage; actions: CompanyActions; busy: string | null; run: Run; say: Say };

const PATHS: Record<string, ReactNode> = {
   staff: (
      <>
         <circle cx="9" cy="8" r="3.2" />
         <path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" />
         <path d="M16 5.2a3 3 0 0 1 0 5.6M18.4 14.6c1.5.8 2.3 2.2 2.6 4.4" />
      </>
   ),
   lists: (
      <>
         <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
         <path d="M8 8.5h8M8 12.5h8M8 16.5h5" />
      </>
   ),
   activity: (
      <>
         <circle cx="12" cy="12" r="8.5" />
         <path d="M12 7.5V12l3 2" />
      </>
   ),
   hidden: (
      <>
         <path d="M3 3l18 18" />
         <path d="M10.6 6.1A9.4 9.4 0 0 1 12 6c5 0 8.5 4.2 9.5 6-.4.8-1.3 2-2.6 3.2M6.3 7.7C4.4 9 3.1 10.8 2.5 12c1 1.8 4.5 6 9.5 6 1.4 0 2.7-.3 3.8-.8" />
         <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      </>
   ),
   check: <path d="M5 12.5l4.2 4.2L19 7" />,
   more: (
      <>
         <circle cx="5.5" cy="12" r="1.2" />
         <circle cx="12" cy="12" r="1.2" />
         <circle cx="18.5" cy="12" r="1.2" />
      </>
   )
};

const Icon = ({ name }: { name: keyof typeof PATHS }) => (
   <svg aria-hidden="true" className="cx-ico" viewBox="0 0 24 24">
      {PATHS[name]}
   </svg>
);

const Avatar = ({ name }: { name: string }) => (
   <span aria-hidden="true" className="cx-ava">
      {initials(name)}
   </span>
);

// ── Staff ────────────────────────────────────────────────────────────────────────────────────────────────
function DayPicker({ busy, onCancel, onPick }: { busy: boolean; onCancel: () => void; onPick: (days: number[]) => void }) {
   const [days, setDays] = useState<number[]>([]);
   const toggle = (day: number) =>
      setDays((now) => (now.includes(day) ? now.filter((d) => d !== day) : now.length < 2 ? [...now, day] : [now[1], day]));
   return (
      <div className="cx-panel cx-panel--days">
         <b>{COMPANY_COPY.whichDays}</b>
         <p className="cx-days">
            {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
               <button aria-pressed={days.includes(day)} className="cx-day" key={day} onClick={() => toggle(day)} type="button">
                  {day === 31 ? COMPANY_COPY.lastDay : day}
               </button>
            ))}
         </p>
         <p className="cx-panel-act">
            <button
               className="cx-btn cx-btn--go"
               disabled={busy || days.length === 0}
               onClick={() => onPick([...days].sort((a, b) => a - b))}
               type="button"
            >
               {COMPANY_COPY.confirm}
            </button>
            <button className="cx-btn" onClick={onCancel} type="button">
               {COMPANY_COPY.cancel}
            </button>
         </p>
      </div>
   );
}

const STAFF_ORDER: Record<StaffRow['status'], number> = { asked: 0, confirmed: 1, withdrawn: 2, left: 3, declined: 4 };

function StaffSection({ page, actions, busy, run, say }: SectionProps) {
   const [picker, setPicker] = useState<string | null>(null);
   const [more, setMore] = useState<string | null>(null);
   const [copied, setCopied] = useState(false);
   const companyDays = paydaysLabel(page.company.paydayDays);
   const staff = useMemo(
      () => [...page.staff].sort((a, b) => STAFF_ORDER[a.status] - STAFF_ORDER[b.status] || a.name.localeCompare(b.name)),
      [page.staff]
   );
   const pill = staffPill(page.staff);
   const waiting = page.staff.some((s) => s.status === 'asked');
   const code = prettyStaffCode(page.company.staffCode);

   const copyCode = async () => {
      try {
         await navigator.clipboard.writeText(code);
         setCopied(true);
         window.setTimeout(() => setCopied(false), 1800);
      } catch {
         // No clipboard here: the code is on screen to read out.
      }
   };

   const confirm = async (person: StaffRow, days: number[] | null) => {
      const reply = await run(person.key, () => actions.confirmStaff(person.key, days));
      if (reply === 'confirmed') {
         setPicker(null);
         say(`${person.name} is confirmed.`);
      } else if (reply && reply !== 'already') say(COMPANY_COPY.failed, 'bad');
   };
   const decline = async (person: StaffRow) => {
      const reply = await run(person.key, () => actions.notWithUs(person.key));
      if (reply === 'declined') say(`${person.name}: not with you. They can still pay Moodeng themselves.`);
      else if (reply && reply !== 'already') say(COMPANY_COPY.failed, 'bad');
   };
   const left = async (person: StaffRow) => {
      const reply = await run(person.key, () => actions.staffLeft(person.key));
      if (reply === 'left') {
         setMore(null);
         say(`${person.name} is off your lists. They pay Moodeng themselves.`);
      } else if (reply && reply !== 'already') say(COMPANY_COPY.failed, 'bad');
   };

   return (
      <section aria-labelledby="cx-staff-title" className="cx-sec">
         <p className="cx-head">
            <b id="cx-staff-title">{COMPANY_COPY.staff}</b>
            {pill ? <span className={`cx-pill cx-pill--${pill.tone}`}>{pill.text}</span> : null}
         </p>

         <div className="cx-code">
            <span>
               <small>{COMPANY_COPY.staffCode}</small>
               <b>{code}</b>
            </span>
            <button className="cx-btn" onClick={copyCode} type="button">
               {copied ? COMPANY_COPY.copied : COMPANY_COPY.copy}
            </button>
            <p>{COMPANY_COPY.staffCodeHelp}</p>
         </div>

         {waiting && companyDays ? (
            <p className="cx-hint">
               <b>{COMPANY_COPY.confirm}</b> means they work with you and are paid on {companyDays}.
            </p>
         ) : null}

         {staff.length === 0 ? (
            <div className="cx-empty">
               <b>{COMPANY_COPY.noStaffTitle}</b>
               <p>{COMPANY_COPY.noStaffBody}</p>
            </div>
         ) : (
            <ul className="cx-table">
               {staff.map((person) => {
                  const isBusy = busy === person.key;
                  const quiet = person.status !== 'asked' && person.status !== 'confirmed';
                  return (
                     <li className={quiet ? 'is-quiet' : undefined} key={person.key}>
                        <Avatar name={person.name} />
                        <span className="cx-who">
                           {person.name}
                           <small>{staffLine(person)}</small>
                        </span>
                        {person.status === 'asked' ? (
                           <span className="cx-act">
                              <button
                                 className="cx-btn cx-btn--go"
                                 disabled={busy !== null}
                                 onClick={() => (companyDays ? confirm(person, null) : setPicker(person.key))}
                                 type="button"
                              >
                                 {isBusy ? '…' : COMPANY_COPY.confirm}
                              </button>
                              <button className="cx-btn" disabled={busy !== null} onClick={() => decline(person)} type="button">
                                 {COMPANY_COPY.notWithUs}
                              </button>
                           </span>
                        ) : null}
                        {person.status === 'confirmed' ? (
                           <span className="cx-act cx-act--ok">
                              <span className="cx-ok">
                                 <Icon name="check" />
                                 <span>{COMPANY_COPY.confirmed}</span>
                              </span>
                              <button
                                 aria-expanded={more === person.key}
                                 aria-label={`More for ${person.name}`}
                                 className="cx-more"
                                 onClick={() => setMore(more === person.key ? null : person.key)}
                                 type="button"
                              >
                                 <Icon name="more" />
                              </button>
                           </span>
                        ) : null}
                        {person.status === 'asked' && companyDays && picker !== person.key ? (
                           <button className="cx-link cx-row-extra" onClick={() => setPicker(person.key)} type="button">
                              {COMPANY_COPY.otherDays}
                           </button>
                        ) : null}
                        {picker === person.key ? (
                           <div className="cx-row-extra">
                              <DayPicker busy={busy !== null} onCancel={() => setPicker(null)} onPick={(days) => confirm(person, days)} />
                           </div>
                        ) : null}
                        {more === person.key ? (
                           <p className="cx-row-extra cx-ask">
                              <span>No longer with you?</span>
                              <button className="cx-btn cx-btn--go" disabled={busy !== null} onClick={() => left(person)} type="button">
                                 {COMPANY_COPY.noLongerWithUs}
                              </button>
                              <button className="cx-btn" onClick={() => setMore(null)} type="button">
                                 {COMPANY_COPY.keep}
                              </button>
                           </p>
                        ) : null}
                     </li>
                  );
               })}
            </ul>
         )}
      </section>
   );
}

// ── Payday lists ─────────────────────────────────────────────────────────────────────────────────────────
const chipNote = (list: PaydayList): string => {
   if (list.status === 'open') return list.total > 0 ? money(list.total) : COMPANY_COPY.nothingToSend;
   if (list.status === 'sent') return 'Sent';
   if (list.status === 'landed') return 'Landed';
   if (list.status === 'paid') return 'Paid';
   return 'Closed';
};

function ListCard({ list, page, actions, busy, run, say }: SectionProps & { list: PaydayList }) {
   const [panel, setPanel] = useState<'late' | 'send' | null>(null);
   const [lateDay, setLateDay] = useState<string | null>(null);
   const [sentOn, setSentOn] = useState(page.today);
   const [reference, setReference] = useState('');
   const [rowOpen, setRowOpen] = useState<string | null>(null);
   const [copied, setCopied] = useState(false);
   const pill = listPill(list, page.today);
   const lateDays = lateDayChoices(list, page.rules.moveMaxDays);
   const open = list.status === 'open';
   const isBusy = busy === list.key;
   // While a list is open, the company can say it could not take someone's repayment (and undo that).
   const canEditRows = open && !list.auto;

   const listText = canEditRows ? listAsText(list) : '';
   const canMoveDay = open && lateDays.length > 0;

   const copyList = async () => {
      const reply = await copyTextFromTap(listText);
      if (!reply.ok) return say(COMPANY_COPY.failed, 'bad');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      say(COMPANY_COPY.listCopied);
   };
   const moveDay = async () => {
      if (!lateDay) return;
      const reply = await run(list.key, () => actions.payLate(list.key, lateDay));
      if (!reply) return;
      if (reply.status === 'moved') {
         setPanel(null);
         setLateDay(null);
         say(lateToast(reply));
      } else if (reply.status === 'used_up') say('This pay day was already moved once. Ask your Moodeng contact.', 'bad');
      else if (reply.status === 'too_far') say('That day is too far. Ask your Moodeng contact.', 'bad');
      else say(COMPANY_COPY.failed, 'bad');
   };
   const send = async () => {
      const reply = await run(list.key, () => actions.markSent(list.key, sentOn, list.total, reference));
      if (!reply) return;
      if (reply.status === 'sent' || reply.status === 'already') {
         setPanel(null);
         say(COMPANY_COPY.sentThanks);
      } else if (reply.status === 'changed') {
         setPanel(null);
         say(COMPANY_COPY.listChanged, 'bad');
      } else say(COMPANY_COPY.failed, 'bad');
   };
   const setRow = async (row: ListRow, take: boolean, reason: (typeof NOT_TAKEN_REASONS)[number]['key'] | null) => {
      const reply = await run(row.key, () => actions.setRow(row.key, take, reason));
      if (reply === 'listed' || reply === 'not_taken') setRowOpen(null);
      else if (reply) say(COMPANY_COPY.failed, 'bad');
   };

   return (
      <article className="cx-card">
         <p className="cx-head cx-head--list">
            <b>{COMPANY_COPY.paydayList}</b>
            <span className="cx-date">
               {list.newPayOn ? (
                  <>
                     <s>{longDay(list.payOn)}</s>
                     <em>{longDay(list.newPayOn)}</em>
                  </>
               ) : (
                  longDay(list.payOn)
               )}
            </span>
            <span className={`cx-pill cx-pill--${pill.tone}`}>{pill.text}</span>
            {listText || canMoveDay ? (
               <span className="cx-head-act">
                  {listText ? (
                     <button className="cx-btn" onClick={copyList} type="button">
                        {copied ? COMPANY_COPY.copied : COMPANY_COPY.copyList}
                     </button>
                  ) : null}
                  {canMoveDay ? (
                     <button
                        aria-expanded={panel === 'late'}
                        className="cx-btn"
                        onClick={() => setPanel(panel === 'late' ? null : 'late')}
                        type="button"
                     >
                        {COMPANY_COPY.payLate}
                     </button>
                  ) : null}
               </span>
            ) : null}
         </p>

         {panel === 'late' ? (
            <div className="cx-panel cx-panel--late">
               <b>{COMPANY_COPY.newPayday}</b>
               <p className="cx-days cx-days--late">
                  {lateDays.map((day) => (
                     <button aria-pressed={lateDay === day} className="cx-day" key={day} onClick={() => setLateDay(day)} type="button">
                        {shortDay(day)}
                     </button>
                  ))}
               </p>
               <p className="cx-fine">One move per pay day. Your staff’s dates move with it.</p>
               <p className="cx-panel-act">
                  <button className="cx-btn cx-btn--go" disabled={!lateDay || busy !== null} onClick={moveDay} type="button">
                     {isBusy ? '…' : COMPANY_COPY.movePayday}
                  </button>
                  <button className="cx-btn" onClick={() => setPanel(null)} type="button">
                     {COMPANY_COPY.cancel}
                  </button>
               </p>
            </div>
         ) : null}

         <ul className={`cx-table cx-table--pay${canEditRows ? ' cx-table--act' : ''}`}>
            {list.rows.map((row) => (
               <li className={row.status === 'take' ? undefined : 'is-quiet'} key={row.key}>
                  <Avatar name={row.name} />
                  <span className="cx-who">
                     {row.name}
                     <small>{rowLine(row, list.auto)}</small>
                  </span>
                  <span className="cx-amt">
                     {row.status === 'take' ? money(row.amount) : row.status === 'done' ? <Icon name="check" /> : '—'}
                  </span>
                  {canEditRows && row.status === 'take' ? (
                     <button
                        aria-expanded={rowOpen === row.key}
                        aria-label={`${COMPANY_COPY.couldNotTake}: ${row.name}`}
                        className="cx-more"
                        disabled={busy !== null}
                        onClick={() => setRowOpen(rowOpen === row.key ? null : row.key)}
                        type="button"
                     >
                        <Icon name="more" />
                     </button>
                  ) : null}
                  {canEditRows && row.status === 'not_taken' ? (
                     <button className="cx-link" disabled={busy !== null} onClick={() => setRow(row, true, null)} type="button">
                        {COMPANY_COPY.undo}
                     </button>
                  ) : null}
                  {rowOpen === row.key && row.status === 'take' ? (
                     <p className="cx-row-extra cx-ask">
                        <span>{COMPANY_COPY.couldNotTake}?</span>
                        {NOT_TAKEN_REASONS.map((reason) => (
                           <button
                              className="cx-btn"
                              disabled={busy !== null}
                              key={reason.key}
                              onClick={() => setRow(row, false, reason.key)}
                              type="button"
                           >
                              {reason.label}
                           </button>
                        ))}
                        <button className="cx-link" onClick={() => setRowOpen(null)} type="button">
                           {COMPANY_COPY.cancel}
                        </button>
                     </p>
                  ) : null}
               </li>
            ))}
         </ul>

         {list.status === 'closed' ? null : list.auto ? (
            <div className="cx-total">
               <span>
                  {COMPANY_COPY.comesOutItself}
                  <b>{money(list.total)}</b>
               </span>
               <p className="cx-fine">{COMPANY_COPY.autoBody}</p>
            </div>
         ) : list.total <= 0 ? (
            open ? (
               <div className="cx-total">
                  <span>{COMPANY_COPY.nothingToSend}</span>
               </div>
            ) : null
         ) : (
            <div className="cx-total">
               <span>
                  {open ? COMPANY_COPY.sendToMoodeng : 'Sent to Moodeng'}
                  <b>{money(list.total)}</b>
               </span>
               {open && list.canSend && panel !== 'send' ? (
                  <button className="cx-btn cx-btn--go cx-btn--big" disabled={busy !== null} onClick={() => setPanel('send')} type="button">
                     {COMPANY_COPY.markSent}
                  </button>
               ) : null}
               {!open && list.sentOn ? (
                  <span className="cx-sent">
                     <Icon name="check" />
                     Sent, {shortDay(list.sentOn)}
                  </span>
               ) : null}
            </div>
         )}

         {panel === 'send' && open ? (
            <div className="cx-panel cx-panel--send">
               <b>{COMPANY_COPY.whenSent}</b>
               <p className="cx-days cx-days--sent">
                  {sentDayChoices(page.today).map((choice) => (
                     <button
                        aria-pressed={sentOn === choice.day}
                        className="cx-day"
                        key={choice.day}
                        onClick={() => setSentOn(choice.day)}
                        type="button"
                     >
                        {choice.label}
                        <small>{choice.sub}</small>
                     </button>
                  ))}
               </p>
               <label className="cx-field">
                  <span>{COMPANY_COPY.reference}</span>
                  <input
                     autoComplete="off"
                     maxLength={80}
                     onChange={(event) => setReference(event.target.value)}
                     type="text"
                     value={reference}
                  />
               </label>
               <p className="cx-panel-act">
                  <button className="cx-btn cx-btn--go" disabled={busy !== null} onClick={send} type="button">
                     {isBusy ? '…' : `Mark ${money(list.total)} as sent`}
                  </button>
                  <button className="cx-btn" onClick={() => setPanel(null)} type="button">
                     {COMPANY_COPY.cancel}
                  </button>
               </p>
            </div>
         ) : null}

         {open && !list.auto && list.total > 0 && page.company.payNote ? <p className="cx-fine cx-note">{page.company.payNote}</p> : null}
         {list.sentRef ? <p className="cx-fine cx-note">Reference: {list.sentRef}</p> : null}
      </article>
   );
}

function ListsSection(props: SectionProps) {
   const lists = useMemo(() => sortLists(props.page.paydays, props.page.today), [props.page.paydays, props.page.today]);
   // Opens on the first list that still needs something; the list on screen stays put after it is sent.
   const [picked, setPicked] = useState<string | null>(() => (lists.find((l) => l.status === 'open') ?? lists[0])?.key ?? null);
   const current = lists.find((l) => l.key === picked) ?? lists[0];

   if (!current) {
      return (
         <section aria-labelledby="cx-lists-title" className="cx-sec">
            <p className="cx-head">
               <b id="cx-lists-title">{COMPANY_COPY.lists}</b>
            </p>
            <div className="cx-empty">
               <b>{COMPANY_COPY.noListsTitle}</b>
               <p>{COMPANY_COPY.noListsBody}</p>
            </div>
         </section>
      );
   }

   return (
      <section aria-label={COMPANY_COPY.lists} className="cx-sec">
         {lists.length > 1 ? (
            <p aria-label="Pay days" className="cx-chips" role="group">
               {lists.map((list) => (
                  <button
                     aria-pressed={list.key === current.key}
                     className="cx-chip"
                     key={list.key}
                     onClick={() => setPicked(list.key)}
                     type="button"
                  >
                     <b>{shortDay(listDay(list))}</b>
                     <span>{chipNote(list)}</span>
                  </button>
               ))}
            </p>
         ) : null}
         <ListCard key={current.key} {...props} list={current} />
      </section>
   );
}

// ── Activity ─────────────────────────────────────────────────────────────────────────────────────────────
function ActivitySection({ page }: { page: CompanyPage }) {
   return (
      <section aria-labelledby="cx-activity-title" className="cx-sec">
         <p className="cx-head">
            <b id="cx-activity-title">{COMPANY_COPY.activity}</b>
         </p>
         {page.activity.length === 0 ? (
            <div className="cx-empty">
               <b>{COMPANY_COPY.noActivity}</b>
            </div>
         ) : (
            <ol className="cx-log">
               {page.activity.map((item) => {
                  const line = activityLine(item);
                  return (
                     <li key={`${item.at}-${item.kind}-${item.name ?? ''}`}>
                        <span>{line.text}</span>
                        <time dateTime={item.at}>{line.when}</time>
                     </li>
                  );
               })}
            </ol>
         )}
      </section>
   );
}

// ── The page ─────────────────────────────────────────────────────────────────────────────────────────────
export type CompanyAppProps = {
   page: CompanyPage;
   actions: CompanyActions;
   /** After every tap that changed something: read the page again (the real page), or nothing (the demo). */
   onChanged?: () => Promise<unknown> | void;
   /** The public demo: a "Sample" strip on top and "Start again". */
   demo?: { onRestart: () => void };
   /** Which section opens first (screens for the team's previews). */
   startAt?: Tab;
};

export default function CompanyApp({ page, actions, onChanged, demo, startAt }: CompanyAppProps) {
   const waiting = page.staff.filter((s) => s.status === 'asked').length;
   const [tab, setTab] = useState<Tab>(() => startAt ?? (waiting > 0 || page.paydays.length === 0 ? 'staff' : 'lists'));
   const [busy, setBusy] = useState<string | null>(null);
   const [toast, setToast] = useState<{ text: string; tone: Tone } | null>(null);
   const busyRef = useRef(false);
   const toastTimer = useRef<number | undefined>(undefined);

   const say = useCallback<Say>((text, tone = 'ok') => {
      window.clearTimeout(toastTimer.current);
      setToast({ text, tone });
      toastTimer.current = window.setTimeout(() => setToast(null), 6000);
   }, []);
   useEffect(() => () => window.clearTimeout(toastTimer.current), []);

   const run = useCallback<Run>(
      async (key, job) => {
         if (busyRef.current) return null;
         busyRef.current = true;
         setBusy(key);
         try {
            const reply = await job();
            await onChanged?.();
            return reply;
         } catch {
            say(COMPANY_COPY.failed, 'bad');
            return null;
         } finally {
            busyRef.current = false;
            setBusy(null);
         }
      },
      [onChanged, say]
   );

   const tabs: Array<{ key: Tab; label: string; icon: keyof typeof PATHS; badge?: number }> = [
      { key: 'staff', label: COMPANY_COPY.staff, icon: 'staff', badge: waiting || undefined },
      { key: 'lists', label: COMPANY_COPY.lists, icon: 'lists' },
      { key: 'activity', label: COMPANY_COPY.activity, icon: 'activity' }
   ];
   const section: SectionProps = { page, actions, busy, run, say };

   return (
      <div className="cx" data-i18n-skip data-testid="company-app">
         {demo ? (
            <p className="cx-demo">
               <span className="cx-sample">Sample</span>
               <span>Made-up company and names. Nothing is saved.</span>
               <button className="cx-link" onClick={demo.onRestart} type="button">
                  Start again
               </button>
            </p>
         ) : null}
         <div className="cx-app">
            <aside className="cx-side">
               <p className="cx-brand">
                  <img alt="" height={28} src={LOGO} width={28} />
                  Moodeng
               </p>
               <p className="cx-co">
                  <span aria-hidden="true">{companyInitials(page.company.name)}</span>
                  {page.company.name}
               </p>
               <nav aria-label="Sections" className="cx-nav">
                  {tabs.map((item) => (
                     <button
                        aria-current={tab === item.key ? 'page' : undefined}
                        key={item.key}
                        onClick={() => setTab(item.key)}
                        type="button"
                     >
                        <Icon name={item.icon} />
                        <span>{item.label}</span>
                        {item.badge ? <em aria-label={`${item.badge} waiting`}>{item.badge}</em> : null}
                     </button>
                  ))}
               </nav>
               <p className="cx-never">
                  <Icon name="hidden" />
                  {COMPANY_COPY.neverSee}
               </p>
            </aside>
            <main className="cx-main">
               {tab === 'staff' ? <StaffSection {...section} /> : null}
               {tab === 'lists' ? <ListsSection {...section} /> : null}
               {tab === 'activity' ? <ActivitySection page={page} /> : null}
               <p className="cx-never cx-never--foot">
                  <Icon name="hidden" />
                  {COMPANY_COPY.neverSee}
               </p>
            </main>
         </div>
         <p aria-live="polite" className={`cx-toast${toast ? ' is-on' : ''}${toast?.tone === 'bad' ? ' is-bad' : ''}`} role="status">
            {toast ? (
               <>
                  {toast.tone === 'ok' ? <Icon name="check" /> : null}
                  {toast.text}
               </>
            ) : null}
         </p>
      </div>
   );
}

/** The page when the link is closed, loading, or the read failed. */
export function CompanyShell({ children }: { children: ReactNode }) {
   return (
      <div className="cx cx--shell" data-i18n-skip data-testid="company-shell">
         <div className="cx-shell">
            <p className="cx-brand">
               <img alt="" height={28} src={LOGO} width={28} />
               Moodeng Credit
            </p>
            {children}
         </div>
      </div>
   );
}
