import { type ReactNode, useState } from 'react';

import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Card, Empty, List, Pill, Row } from '@/app/admin/user/pageParts';
import { deciderText, linkedPeople, plainCode, type SummaryGroup, teamPostGroup } from '@/app/admin/user/personFacts';
import { bkkDate, bkkDateTime, type Dossier } from '@/app/admin/user/userDossierModel';

// What the team was told is long: every Telegram post about the person plus the AI's reads. It is
// sorted into a few tabs, each with one line saying what it is, and every entry opens on a tap.
const SUMMARY_TABS: Array<{ id: SummaryGroup; label: string; about: string }> = [
   { id: 'ai', label: 'AI reads', about: 'What our AI concluded from their pre-screening answers and the booking chat. Start here.' },
   {
      id: 'screen',
      label: 'Pre-screening and proof',
      about: 'What the team was sent when they answered the pre-screening questions or sent proof of income.'
   },
   { id: 'calls', label: 'Calls', about: 'Their call: booked, moved, confirmed, and how it ended.' },
   { id: 'alerts', label: 'Alerts', about: 'Risk alerts and links to other accounts.' },
   { id: 'other', label: 'Everything else', about: 'Other team posts about them, like connecting WhatsApp or Messenger.' }
];
export default function TeamSummaries({ d }: { d: Dossier }) {
   const [picked, setPicked] = useState<SummaryGroup | null>(null);
   const [openKey, setOpenKey] = useState<string | null>(null);
   const items: Array<{ key: string; group: SummaryGroup; title: string; at: string | null; body: ReactNode }> = [];
   for (const p of d.prescreens) {
      items.push({
         key: `ps-${p.created_at}`,
         group: 'ai',
         title: `Pre-screening: ${p.status === 'open' ? 'started, not finished' : p.score == null && p.overall == null ? 'not graded yet' : `${p.score ?? p.overall} pts`}${p.repay_chance != null ? `, repay chance ${p.repay_chance}%` : ''}`,
         at: p.created_at,
         body: (
            <>
               <div className="flex flex-wrap gap-2">
                  {p.verdict ? <Pill tone={p.verdict === 'good' ? 'good' : 'warn'}>AI read: {p.verdict}</Pill> : null}
                  {p.team_decision ? (
                     <Pill tone={p.team_decision === 'good' ? 'good' : 'bad'}>
                        Decided by {deciderText(p.team_decided_by)}: {p.team_decision === 'not_fit' ? 'not a fit' : p.team_decision}
                        {p.team_decided_at ? ` ${bkkDate(p.team_decided_at)}` : ''}
                     </Pill>
                  ) : null}
               </div>
               {p.summary ? <p className="mt-2 text-sm text-[#cfc6dd]">{p.summary}</p> : null}
               <List items={p.repay_reasons} />
               <List items={p.flags} />
               {p.team_reason ? <p className="mt-1 text-xs text-[#a89bb8]">Why: {p.team_reason}</p> : null}
            </>
         )
      });
   }
   for (const t of d.call_transcripts) {
      if (!t.summary) continue;
      items.push({
         key: `ct-${t.call_started_at}`,
         group: 'ai',
         title: `Call summary${t.risk_level ? `, ${t.risk_level} risk` : ''}`,
         at: t.call_started_at,
         body: (
            <>
               {t.summary.summary ? <p className="text-sm text-[#cfc6dd]">{t.summary.summary}</p> : null}
               <Row label="Loan use">{t.summary.loan_use}</Row>
               <Row label="Repay plan">{t.summary.repayment_plan}</Row>
               <Row label="Work & income">{t.summary.income_and_work}</Row>
               <Row label="Matches bio">{t.summary.consistency_with_bio}</Row>
               {t.summary.positives?.length ? <p className="mt-2 text-sm font-semibold text-emerald-300">Good signs</p> : null}
               <List items={t.summary.positives} />
               {t.summary.red_flags?.length ? <p className="mt-2 text-sm font-semibold text-red-300">Red flags</p> : null}
               <List items={t.summary.red_flags} />
            </>
         )
      });
   }
   for (const p of d.team_posts ?? []) {
      // Telegram HTML (<b>, <i>, links) shown as plain text; the first line is the title.
      const rest = p.body
         .replace(/<[^>]+>/g, '')
         .split('\n')
         .slice(1)
         .join('\n')
         .trim();
      items.push({
         key: `tp-${p.first_at}-${p.title}`,
         group: teamPostGroup(p.title),
         title: `${p.title}${p.times > 1 ? `, ${p.times} times` : ''}`,
         at: p.last_at,
         body: (
            <>
               {rest ? <p className="whitespace-pre-wrap break-words text-sm text-[#cfc6dd]">{rest}</p> : null}
               <p className="mt-1 text-xs text-[#a89bb8]">
                  Telegram{' '}
                  {p.times > 1 ? `· first ${bkkDateTime(p.first_at)} · last ${bkkDateTime(p.last_at)}` : `· ${bkkDateTime(p.last_at)}`}
                  {p.edited_at ? ' · updated' : ''}
               </p>
            </>
         )
      });
   }
   for (const a of d.risk_alerts) {
      items.push({
         key: `ra-${a.created_at}`,
         group: 'alerts',
         title: `${[a.severity, 'risk alert'].filter(Boolean).join(' ')}: ${plainCode(a.signal ?? '')}`,
         at: a.created_at,
         body: <p className="text-sm text-[#cfc6dd]">{a.message}</p>
      });
   }
   if (d.linked_alert) {
      const l = d.linked_alert;
      const people = [...linkedPeople(l.detail), ...linkedPeople(l.hold_detail)].filter(
         (p, i, all) => all.findIndex((q) => q.id === p.id) === i
      );
      const held = l.hold_at && !l.hold_released_at;
      items.push({
         key: 'linked',
         group: 'alerts',
         title: `Linked accounts${l.auto_rejected_at ? ', auto-rejected' : ''}${held ? ', on hold' : ''}${l.team_cleared_at ? ', cleared by team' : ''}`,
         at: l.alerted_at,
         body: (
            <>
               {people.map((p) => (
                  <p className="text-sm text-[#cfc6dd]" key={p.id}>
                     <Link to={`/admin/user/${p.id}`} className="font-bold text-[#c9a7ff] hover:underline">
                        {p.name}
                     </Link>{' '}
                     {p.text}
                  </p>
               ))}
               {!people.length ? (
                  <p className="text-sm text-[#cfc6dd]">
                     {typeof l.detail === 'string' ? l.detail : 'The alert did not save which account it was about.'}
                  </p>
               ) : null}
               {l.hold_at ? (
                  <p className="mt-1 text-sm text-[#a89bb8]">
                     On hold since {bkkDateTime(l.hold_at)}
                     {l.hold_released_at ? `, released ${bkkDateTime(l.hold_released_at)}` : ', still on hold'}
                  </p>
               ) : null}
            </>
         )
      });
   }
   for (const b of d.bot_answers) {
      items.push({
         key: `bot-${b.created_at}`,
         group: 'ai',
         title: `Booking bot: ${b.fit_verdict ?? b.kind ?? ''}`,
         at: b.created_at,
         body: b.fit_reason ? <p className="text-sm text-[#cfc6dd]">{b.fit_reason}</p> : null
      });
   }
   items.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
   const tabs = SUMMARY_TABS.map((t) => ({ ...t, count: items.filter((it) => it.group === t.id).length })).filter((t) => t.count);
   const tab = tabs.find((t) => t.id === picked) ?? tabs[0];
   const shown = tab ? items.filter((it) => it.group === tab.id) : [];
   // The newest entry of a tab starts open, so there is something to read without a tap.
   // '' = the reader closed everything.
   const open = openKey === '' ? null : openKey !== null && shown.some((it) => it.key === openKey) ? openKey : (shown[0]?.key ?? null);
   return (
      <Card id="notes" title="What the team was told">
         {!items.length ? <Empty>No summaries yet.</Empty> : null}
         {tab ? (
            <>
               <div className="flex flex-wrap gap-1.5" role="tablist">
                  {tabs.map((t) => (
                     <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={t.id === tab.id}
                        onClick={() => {
                           setPicked(t.id);
                           setOpenKey(null);
                        }}
                        className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7] ${t.id === tab.id ? 'bg-[#34234f] text-white' : 'text-[#a89bb8] hover:bg-[#241044]'}`}
                     >
                        {t.label} <span className="font-medium">{t.count}</span>
                     </button>
                  ))}
               </div>
               <p className="mb-3 mt-2 text-sm text-[#a89bb8]">{tab.about}</p>
               <div>
                  {shown.map((it) => {
                     const isOpen = it.key === open;
                     return (
                        <div className="border-t border-[#2a1453]" key={it.key}>
                           <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() => setOpenKey(isOpen ? '' : it.key)}
                              className="flex w-full items-center justify-between gap-3 rounded py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]"
                           >
                              <span
                                 className={`min-w-0 text-sm font-semibold text-white first-letter:uppercase ${isOpen ? 'break-words' : 'truncate'}`}
                              >
                                 {it.title}
                              </span>
                              <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-[#a89bb8]">
                                 {bkkDate(it.at)}
                                 <ChevronDown
                                    aria-hidden="true"
                                    className={`size-4 transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
                                 />
                              </span>
                           </button>
                           {isOpen && it.body ? <div className="max-w-prose pb-4">{it.body}</div> : null}
                        </div>
                     );
                  })}
               </div>
               <p className="mt-3 text-xs text-[#a89bb8]">Team Telegram posts are saved from Nov 25, 2026; repeats are counted once.</p>
            </>
         ) : null}
      </Card>
   );
}
