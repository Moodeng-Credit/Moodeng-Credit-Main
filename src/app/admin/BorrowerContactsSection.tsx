'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { NOT_COUNTED_VIEW } from '@/app/admin/loanLabels';
import { byNewestRead, isReadNoReply, messengerReadLine } from '@/app/admin/messengerReadModel';
import PersonLink from '@/app/admin/trail/PersonLink';
import { AdminLiveRow, useAdminLiveReload } from '@/app/admin/useAdminLive';
import { csvCell } from '@/lib/csvCell';
import { FACEBOOK_HOSTS, knownLink } from '@/lib/teamLinks';

import { CONTACT_STEP_EXEMPT_USER_IDS } from '../../config/contactVerification';
import {
   type BorrowerContactRow,
   canRemind,
   getMessengerProfiles,
   listBorrowerContacts,
   logAdminAction,
   type MessengerProfile,
   sendMessengerToBorrower
} from './adminSupabase';

// Every way to reach each borrower in one list — so the team can message a late payer, check who
// still hasn't added Facebook, or export the lot. Borrowers only; lenders never appear here.

type Filter = 'all' | 'no-facebook' | 'late' | 'no-reminders' | 'read-no-reply';

// Messenger only delivers free-form messages within 24h of the borrower's last message to the Page.
// Outside it, the team replies from the Page inbox (Meta Business Suite) instead.
const PAGE_INBOX_URL = 'https://business.facebook.com/latest/inbox/messenger?asset_id=1148756028310286';

const SEND_ERRORS: Record<string, string> = {
   outside_24h_window: "They haven't messaged the Page in the last 24h, so Messenger won't deliver it. Reply from the Page inbox instead.",
   contact_not_found: "Couldn't find their Messenger contact in SendPulse.",
   not_verified: "They haven't confirmed Messenger yet.",
   sendpulse_not_configured: 'SendPulse API key is not set on the server.'
};

const hasFacebook = (r: BorrowerContactRow) => Boolean(r.messengerVerifiedAt || r.facebookContact);
const isLatePayer = (r: BorrowerContactRow) => r.repaidLateCount > 0 || r.overdueNowCount > 0;

const shortDate = (iso: string | null) =>
   iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';

const shortDateTime = (iso: string) =>
   new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function downloadCsv(rows: BorrowerContactRow[], fbNames: Map<string, string>) {
   const header = [
      'username',
      'name (KYC)',
      'display name',
      'email',
      'facebook name',
      'facebook messenger verified',
      'last messaged us',
      'times messaged us',
      'facebook (profile)',
      'whatsapp',
      'whatsapp verified',
      'telegram',
      'line',
      'funded loans',
      'repaid late',
      'overdue now',
      'phone notifications (devices)',
      'whatsapp reminders',
      'viber reminders',
      'telegram reminders',
      'messenger (24h only)',
      'reminders reach them'
   ];
   const lines = rows.map((r) =>
      [
         r.username,
         r.kycName,
         r.displayName,
         r.email,
         fbNames.get(r.id) ?? null,
         shortDate(r.messengerVerifiedAt),
         shortDate(r.messengerContactDates[0] ?? null),
         r.messengerContactDates.length,
         r.facebookContact,
         r.whatsappNumber,
         shortDate(r.whatsappVerifiedAt),
         r.telegramUsername ? `@${r.telegramUsername}` : null,
         r.lineId,
         r.fundedLoanCount,
         r.repaidLateCount,
         r.overdueNowCount,
         r.reminders ? (r.reminders.pushOff ? 'turned off' : r.reminders.pushDevices) : null,
         r.reminders ? (r.reminders.whatsappOn ? 'on' : r.reminders.whatsappStopped ? 'STOP' : '') : null,
         r.reminders?.viberOn ? `+${r.reminders.viberNumber}` : '',
         r.reminders ? (r.reminders.telegramOn ? 'on' : '') : null,
         r.reminders ? (r.reminders.messenger ? 'yes' : '') : null,
         r.reminders ? (canRemind(r.reminders) ? 'yes' : 'email only') : null
      ]
         .map((v) => csvCell(v))
         .join(',')
   );
   const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
   const url = URL.createObjectURL(blob);
   const a = document.createElement('a');
   a.href = url;
   a.download = `moodeng-borrower-contacts-${new Date().toISOString().slice(0, 10)}.csv`;
   a.click();
   URL.revokeObjectURL(url);
}

function Chip({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'good' | 'warn' | 'bad' }) {
   const cls =
      tone === 'good'
         ? 'bg-emerald-900/50 text-emerald-300'
         : tone === 'warn'
           ? 'bg-amber-900/50 text-amber-300'
           : tone === 'bad'
             ? 'bg-red-950/60 text-red-300'
             : 'bg-[#241044] text-[#d8cce8]';
   return <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-bold ${cls}`}>{children}</span>;
}

// Where due-date reminders go for this borrower. Messenger only delivers within 24h of their last
// message to the Page, and email is easy to miss, so neither counts as "reaches them".
export function ReminderChips({ reach }: { reach: NonNullable<BorrowerContactRow['reminders']> }) {
   return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
         <span className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Reminders</span>
         {reach.pushOff ? (
            <Chip tone="bad">🔔 Notifications turned off</Chip>
         ) : reach.pushDevices > 0 ? (
            <Chip tone="good">
               🔔 Notifications on{reach.pushDevices > 1 ? ` (${reach.pushDevices} devices)` : ''}
            </Chip>
         ) : (
            <Chip tone="warn">🔔 No notifications</Chip>
         )}
         {reach.whatsappOn ? <Chip tone="good">WhatsApp on</Chip> : reach.whatsappStopped ? <Chip tone="bad">WhatsApp: sent STOP</Chip> : null}
         {reach.viberOn ? <Chip tone="good">Viber +{reach.viberNumber}</Chip> : null}
         {reach.telegramOn ? <Chip tone="good">Telegram on</Chip> : null}
         {reach.messenger ? <Chip>Messenger (24h only)</Chip> : null}
         {reach.emailOk ? <Chip>Email</Chip> : null}
         {canRemind(reach) ? null : <Chip tone="bad">Only {reach.emailOk ? 'email' : 'nothing'} reaches them</Chip>}
      </div>
   );
}

// "Read, no reply · We wrote … · They read …": did they open our last Messenger message (messengerReadModel.ts).
function MessengerReadLine({ read }: { read: BorrowerContactRow['messengerRead'] }) {
   const line = messengerReadLine(read);
   if (!line) return null;
   return (
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#d8cce8]">
         <Chip tone={line.tone}>{line.label}</Chip>
         {line.parts.map((part) => (
            <span className="break-words" key={part.label}>
               {part.label} {shortDateTime(part.at)}
            </span>
         ))}
      </div>
   );
}

export default function BorrowerContactsSection() {
   const [rows, setRows] = useState<BorrowerContactRow[]>([]);
   const [loading, setLoading] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [filter, setFilter] = useState<Filter>('all');
   const [search, setSearch] = useState('');
   const [profiles, setProfiles] = useState<Map<string, MessengerProfile>>(new Map());
   const [composingFor, setComposingFor] = useState<string | null>(null);
   const [draft, setDraft] = useState('');
   const [sending, setSending] = useState(false);
   const [sendNote, setSendNote] = useState<{ userId: string; ok: boolean; text: string } | null>(null);

   const fbNames = useMemo(() => {
      const names = new Map<string, string>();
      for (const r of rows) if (r.facebookName) names.set(r.id, r.facebookName);
      for (const [id, p] of profiles) if (p.name) names.set(id, p.name);
      return names;
   }, [profiles, rows]);

   const load = useCallback(async () => {
      setLoading(true);
      setError(null);
      try {
         const loaded = await listBorrowerContacts();
         setRows(loaded);
         // Facebook names come from SendPulse — best-effort, the list works without them.
         const verified = loaded.filter((r) => r.messengerVerifiedAt).map((r) => r.id);
         getMessengerProfiles(verified)
            .then((list) => setProfiles(new Map(list.map((p) => [p.userId, p]))))
            .catch(() => setProfiles(new Map()));
      } catch (err) {
         setError((err as { message?: string } | null)?.message || 'Could not load borrower contacts.');
      } finally {
         setLoading(false);
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);
   // "Overdue now" is in here too, and marking a loan "not counted" only writes to the log.
   useAdminLiveReload(['users', 'loans', 'admin_audit_logs'], load);

   const visible = useMemo(() => {
      const q = search.trim().toLowerCase();
      const kept = rows.filter((r) => {
         if (filter === 'read-no-reply' && !isReadNoReply(r.messengerRead)) return false;
         if (filter === 'no-facebook' && (hasFacebook(r) || CONTACT_STEP_EXEMPT_USER_IDS.has(r.id))) return false;
         if (filter === 'late' && !isLatePayer(r)) return false;
         if (filter === 'no-reminders' && (!r.reminders || canRemind(r.reminders))) return false;
         if (!q) return true;
         return [r.username, r.kycName, r.displayName, r.email, fbNames.get(r.id), r.telegramUsername, r.facebookContact, r.whatsappNumber, r.lineId]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q));
      });
      // Whoever read most recently is the one to write to first.
      return filter === 'read-no-reply' ? byNewestRead(kept) : kept;
   }, [rows, filter, search, fbNames]);

   const send = async (row: BorrowerContactRow) => {
      const text = draft.trim();
      if (!text || sending) return;
      setSending(true);
      const result = await sendMessengerToBorrower(row.id, text);
      setSending(false);
      if (result.ok) {
         setSendNote({ userId: row.id, ok: true, text: 'Sent on Messenger ✓' });
         setDraft('');
         setComposingFor(null);
         void logAdminAction({
            action: 'messenger_message_sent',
            target_user_id: row.id,
            metadata: { length: text.length }
         }).catch(() => undefined);
      } else {
         setSendNote({ userId: row.id, ok: false, text: SEND_ERRORS[result.reason ?? ''] ?? `Couldn't send (${result.reason ?? 'error'}).` });
      }
   };

   const counts = useMemo(
      () => ({
         all: rows.length,
         'no-facebook': rows.filter((r) => !hasFacebook(r) && !CONTACT_STEP_EXEMPT_USER_IDS.has(r.id)).length,
         late: rows.filter(isLatePayer).length,
         'no-reminders': rows.filter((r) => r.reminders && !canRemind(r.reminders)).length,
         'read-no-reply': rows.filter((r) => isReadNoReply(r.messengerRead)).length
      }),
      [rows]
   );

   const FILTERS: Array<{ id: Filter; label: string }> = [
      { id: 'all', label: 'All borrowers' },
      { id: 'no-facebook', label: 'Missing Facebook' },
      { id: 'late', label: 'Late / overdue' },
      { id: 'no-reminders', label: 'No reminders' },
      { id: 'read-no-reply', label: 'Read, no reply' }
   ];

   return (
      <div className="space-y-4">
         <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map((f) => (
               <button
                  className={`rounded-full px-4 py-1.5 text-sm font-black ${filter === f.id ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  type="button"
               >
                  {f.label} ({counts[f.id]})
               </button>
            ))}
            <input
               className="min-w-48 flex-1 rounded-full border border-[#2a1453] bg-[#1c0a3a] px-4 py-1.5 text-sm font-bold text-white placeholder:text-[#7a6b8f]"
               onChange={(e) => setSearch(e.target.value)}
               placeholder="Search name, username, handle…"
               value={search}
            />
            <button
               className="rounded-full bg-[#1c053d] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
               disabled={loading}
               onClick={() => void load()}
               type="button"
            >
               {loading ? 'Loading…' : 'Refresh'}
            </button>
            <button
               className="rounded-full bg-[#1c053d] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
               disabled={!visible.length}
               onClick={() => downloadCsv(visible, fbNames)}
               type="button"
            >
               Download CSV
            </button>
         </div>

         {filter === 'read-no-reply' ? (
            <p className="break-words rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4 text-base text-[#d8cce8]">
               These people opened our Messenger chat after our last message and have not written back. Newest read first. It
               only counts from the day read marks were turned on, and only messages we have a time for: a message typed by hand
               in the Page inbox is not counted. Someone who hides when they read never shows here.
            </p>
         ) : null}

         {error ? <div className="rounded-2xl border border-red-900 bg-red-950/40 p-4 text-lg font-bold text-red-300">{error}</div> : null}

         {!loading && !visible.length && !error ? <p className="text-lg text-[#a89bb8]">No borrowers match.</p> : null}

         <ul className="space-y-3">
            {visible.map((r) => (
               <li className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4" key={r.id}>
                  <AdminLiveRow ids={[r.id]} />
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                     <div className="min-w-0">
                        <p className="break-words text-xl font-black">
                           <PersonLink className="text-inherit no-underline hover:underline" userId={r.id}>
                              {r.kycName ?? r.displayName ?? r.username}
                           </PersonLink>
                        </p>
                        <p className="break-all text-sm text-[#a89bb8]">
                           @{r.username}
                           {r.email ? ` · ${r.email}` : ''}
                        </p>
                     </div>
                     <div className="flex flex-wrap gap-2">
                        {r.overdueNowCount ? <Chip tone="bad">Overdue now ({r.overdueNowCount})</Chip> : null}
                        {r.lateNotCounted?.map((mark) => (
                           <span key={mark} title={NOT_COUNTED_VIEW[mark].title}>
                              <Chip>{NOT_COUNTED_VIEW[mark].label}, not counted</Chip>
                           </span>
                        ))}
                        {r.repaidLateCount ? <Chip tone="warn">Repaid late ×{r.repaidLateCount}</Chip> : null}
                        <Chip>{r.fundedLoanCount} funded loan{r.fundedLoanCount === 1 ? '' : 's'}</Chip>
                        {CONTACT_STEP_EXEMPT_USER_IDS.has(r.id) ? <Chip tone="good">Facebook not required</Chip> : null}
                     </div>
                  </div>

                  <MessengerReadLine read={r.messengerRead} />

                  <div className="mt-3 flex flex-wrap gap-2">
                     {r.messengerVerifiedAt ? (
                        <Chip tone="good">
                           Facebook{fbNames.get(r.id) ? `: ${fbNames.get(r.id)}` : ''} · Messenger ✓ {shortDate(r.messengerVerifiedAt)}
                        </Chip>
                     ) : r.facebookContact || CONTACT_STEP_EXEMPT_USER_IDS.has(r.id) ? null : (
                        <Chip tone="warn">No Facebook yet</Chip>
                     )}
                     {r.facebookContact ? (
                        knownLink(r.facebookContact, FACEBOOK_HOSTS) ? (
                           <a className="underline" href={knownLink(r.facebookContact, FACEBOOK_HOSTS) ?? undefined} rel="noreferrer" target="_blank">
                              <Chip>Facebook: {r.facebookContact.replace(/^https?:\/\/(www\.)?/i, '')}</Chip>
                           </a>
                        ) : (
                           <Chip>Facebook: {r.facebookContact}</Chip>
                        )
                     ) : null}
                     {r.whatsappNumber ? (
                        <a href={`https://wa.me/${r.whatsappNumber.replace(/\D/g, '')}`} rel="noreferrer" target="_blank">
                           <Chip tone={r.whatsappVerifiedAt ? 'good' : 'plain'}>
                              WhatsApp {r.whatsappNumber}
                              {r.whatsappVerifiedAt ? ' ✓' : ''}
                           </Chip>
                        </a>
                     ) : null}
                     {r.telegramUsername ? (
                        <a href={`https://t.me/${r.telegramUsername}`} rel="noreferrer" target="_blank">
                           <Chip>Telegram @{r.telegramUsername}</Chip>
                        </a>
                     ) : null}
                     {r.lineId ? <Chip>LINE {r.lineId}</Chip> : null}
                  </div>
                  {r.reminders ? <ReminderChips reach={r.reminders} /> : null}

                  {r.messengerContactDates.length ? (
                     <details className="mt-2 text-sm text-[#b9a9d0]">
                        <summary className="cursor-pointer">
                           Messaged us {r.messengerContactDates.length}× · last {shortDateTime(r.messengerContactDates[0])}
                        </summary>
                        <p className="mt-1">{r.messengerContactDates.map(shortDateTime).join(' · ')}</p>
                     </details>
                  ) : null}

                  {r.messengerVerifiedAt ? (
                     <div className="mt-3 space-y-2">
                        {composingFor === r.id ? (
                           <div className="flex flex-col gap-2">
                              <textarea
                                 className="min-h-24 w-full rounded-xl border border-[#2a1453] bg-[#12052a] p-3 text-base text-white placeholder:text-[#7a6b8f]"
                                 maxLength={2000}
                                 onChange={(e) => setDraft(e.target.value)}
                                 placeholder={`Message ${fbNames.get(r.id) ?? r.username} on Messenger…`}
                                 value={draft}
                              />
                              <div className="flex flex-wrap gap-2">
                                 <button
                                    className="rounded-full bg-[#8336f0] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
                                    disabled={sending || !draft.trim()}
                                    onClick={() => void send(r)}
                                    type="button"
                                 >
                                    {sending ? 'Sending…' : 'Send'}
                                 </button>
                                 <button
                                    className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
                                    onClick={() => setComposingFor(null)}
                                    type="button"
                                 >
                                    Cancel
                                 </button>
                              </div>
                           </div>
                        ) : (
                           <div className="flex flex-wrap items-center gap-2">
                              <button
                                 className="rounded-full bg-[#0866ff] px-4 py-1.5 text-sm font-black text-white"
                                 onClick={() => {
                                    setComposingFor(r.id);
                                    setDraft('');
                                    setSendNote(null);
                                 }}
                                 type="button"
                              >
                                 💬 Message on Messenger
                              </button>
                              {profiles.get(r.id) && !profiles.get(r.id)?.canMessageNow ? (
                                 <span className="text-sm text-amber-300">Outside the 24h window — use the Page inbox</span>
                              ) : null}
                              <a className="text-sm font-bold text-[#a89bb8] underline" href={PAGE_INBOX_URL} rel="noreferrer" target="_blank">
                                 Page inbox
                              </a>
                           </div>
                        )}
                        {sendNote?.userId === r.id ? (
                           <p className={`text-sm font-bold ${sendNote.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                              {sendNote.text}{' '}
                              {!sendNote.ok ? (
                                 <a className="underline" href={PAGE_INBOX_URL} rel="noreferrer" target="_blank">
                                    Open Page inbox
                                 </a>
                              ) : null}
                           </p>
                        ) : null}
                     </div>
                  ) : null}
               </li>
            ))}
         </ul>
      </div>
   );
}
