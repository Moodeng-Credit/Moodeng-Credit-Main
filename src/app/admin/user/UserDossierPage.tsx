'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { Link, useParams } from 'react-router-dom';
import { Bar, BarChart, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { BorrowerTimeline } from '@/app/admin/AdminHistory';
import { type AdminCallFace, approveAdminUser, incomeDocumentUrl, rejectAdminUser } from '@/app/admin/adminSupabase';
import CanBorrowCard from '@/app/admin/user/CanBorrowCard';
import CallBriefCard from '@/app/admin/CallBrief';
import { FaceStrip, FaceThumb, useCallFaces } from '@/app/admin/CallFaces';
import ProofHistory from '@/app/admin/ProofHistory';
import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import { JOB_TIME_LABEL, jobTimeBand } from '@/app/admin/scorecard/scorecardModel';
import TruthFunnel from '@/app/admin/TruthFunnel';
import VideoAnswersBlock from '@/app/admin/VideoAnswersBlock';
import { claimedIncome } from '@/app/admin/truthFunnelModel';
import { AdminLiveProvider } from '@/app/admin/useAdminLive';
import { type EvidenceLoad, sharedEvidence } from '@/app/admin/user/evidenceApi';
import EvidenceSection from '@/app/admin/user/EvidenceSection';
import IncomeDocDecide, { useIncomeDocIds } from '@/app/admin/user/IncomeDocDecide';
import BaseLessonsRow from '@/app/admin/user/BaseLessonsRow';
import PrivacyConsentRow from '@/app/admin/user/PrivacyConsentRow';
import ProofOfIncomeSection from '@/app/admin/user/proofOfIncome/ProofOfIncomeSection';
import {
   ANSWER_TEXT,
   type CashoutCheckin,
   followupText,
   formatMinutes,
   loadCashoutCheckins,
   summarizeCheckins
} from '@/app/admin/user/cashoutCheckins';
import LadderRow from '@/app/admin/user/LadderRow';
import { MoneyHistoryRow } from '@/app/admin/user/MoneyHistoryRow';
import MoveMessengerButton from '@/app/admin/user/MoveMessengerButton';
import { OtherAccountsRow } from '@/app/admin/user/OtherAccountsRow';
import GrowthHoldsPanel from '@/app/admin/user/GrowthHoldsPanel';
import LimitGrowthRow from '@/app/admin/user/LimitGrowthRow';
import LimitHistoryPanel from '@/app/admin/user/LimitHistoryPanel';
import PaceRow from '@/app/admin/user/PaceRow';
import RiskVerdictsPanel from '@/app/admin/user/RiskVerdictsPanel';
import RepaymentCalendar from '@/app/admin/user/repayments/RepaymentCalendar';
import { SamePersonBanner } from '@/app/admin/user/SamePersonBanner';
import StatementsRow from '@/app/admin/user/StatementsRow';
import {
   approvedByBackfill,
   bestKyc,
   callMinutes,
   deciderText,
   jobText,
   kycConflict,
   linkedPeople,
   nextPart,
   nextPartText,
   paydayText,
   payslipText,
   plainCode,
   rejectReasonText,
   type SummaryGroup,
   teamPostGroup,
   verifiedConflict
} from '@/app/admin/user/personFacts';
import IncomeCheckUserRow from '@/app/admin/incomeCheck/IncomeCheckUserRow';
import {
   aboutVsId,
   type AutoSignals,
   bkkDate,
   CHECK_IN_ADMIN_LABEL,
   bkkDateTime,
   daysEarly,
   dueDay,
   facebookLinks,
   type DiditSessionMedia,
   type Dossier,
   type DossierLoan,
   journey,
   loadDiditMedia,
   loadDossier,
   type LoanOutcome,
   loanOutcome,
   loanStats,
   loadAutoSignals,
   quickAdminLine,
   REPAY_SOURCE_ADMIN_LABEL,
   photoEstimateText,
   usd,
   WHY_NOW_ADMIN_LABEL
} from '@/app/admin/user/userDossierModel';

// Admin → Users → click a name: one person's whole account on one page, like a bank's customer view.
// Approve / Reject are here (same as the Telegram buttons); the other actions (ban, watchlist, 2FA,
// notices) stay on the Users list under "Manage".

const OUTCOME: Record<LoanOutcome, { label: string; color: string; text: string }> = {
   on_time: { label: 'On time', color: '#2ecc71', text: 'text-emerald-300' },
   late: { label: 'Late', color: '#f5a524', text: 'text-amber-300' },
   overdue: { label: 'Overdue', color: '#ff4d5e', text: 'text-red-300' },
   open: { label: 'Open', color: '#a06bff', text: 'text-purple-300' },
   refunded: { label: 'Refunded', color: '#6f6385', text: 'text-[#a89bb8]' },
   requested: { label: 'Requested', color: '#6f6385', text: 'text-[#a89bb8]' }
};

function Card({ title, children, right, className = '' }: { title: string; children: ReactNode; right?: ReactNode; className?: string }) {
   return (
      <section className={`rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5 ${className}`}>
         <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-black text-white">{title}</h2>
            {right}
         </div>
         {children}
      </section>
   );
}

function Kpi({
   label,
   value,
   note,
   tone = 'default'
}: {
   label: string;
   value: ReactNode;
   note?: ReactNode;
   tone?: 'default' | 'good' | 'warn' | 'bad';
}) {
   const color = { default: 'text-white', good: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-red-300' }[tone];
   return (
      <div className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
         <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">{label}</p>
         <p className={`mt-1 text-2xl font-black ${color}`}>{value}</p>
         {note ? <p className="mt-0.5 text-xs text-[#a89bb8]">{note}</p> : null}
      </div>
   );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
   if (children == null || children === '' || children === false) return null;
   return (
      <div className="flex gap-3 border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <span className="w-36 shrink-0 text-[#a89bb8]">{label}</span>
         <span className="min-w-0 flex-1 break-words font-bold text-white">{children}</span>
      </div>
   );
}

function Pill({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad' | 'gold' }) {
   const cls = {
      default: 'bg-[#34234f] text-[#d9c9f5]',
      good: 'bg-emerald-900/60 text-emerald-200',
      warn: 'bg-amber-900/60 text-amber-200',
      bad: 'bg-red-900/60 text-red-200',
      gold: 'bg-[#f5c542] text-black'
   }[tone];
   return <span className={`rounded-full px-3 py-1 text-xs font-black uppercase ${cls}`}>{children}</span>;
}

function Empty({ children }: { children: ReactNode }) {
   return <p className="text-sm text-[#6f6385]">{children}</p>;
}

function List({ items }: { items: string[] | null | undefined }) {
   if (!items?.length) return null;
   return (
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-[#d9c9f5]">
         {items.map((t, i) => (
            <li key={i}>{t}</li>
         ))}
      </ul>
   );
}

const age = (dob: string | null) => {
   if (!dob) return null;
   const ms = Date.now() - new Date(dob).getTime();
   return Number.isFinite(ms) ? Math.floor(ms / (365.25 * 86_400_000)) : null;
};

// Saved as a USD band slug ("200_400", "under_200", "700_plus") or, on old forms, a plain number.
const moneyBand = (v: unknown): string | null => {
   if (v == null || v === '') return null;
   const t = String(v);
   const range = t.match(/^(\d+)_(\d+)$/);
   if (range) return `$${range[1]}–${range[2]} / month`;
   const under = t.match(/^under_(\d+)$/);
   if (under) return `Under $${under[1]} / month`;
   const plus = t.match(/^(\d+)_plus$/);
   if (plus) return `$${plus[1]}+ / month`;
   const n = Number(t);
   return Number.isFinite(n) ? `$${n.toLocaleString()} / month` : t;
};

/** What they said they earn, in pesos like the rest of the page (the bands were made from peso amounts). */
const saidIncome = (v: unknown) => {
   const band = claimedIncome(v);
   return band ? `${band.label} a month` : moneyBand(v);
};

const riskTone = (band: string | null): 'good' | 'warn' | 'bad' | 'default' => {
   const b = (band ?? '').toLowerCase();
   return b === 'low' ? 'good' : b === 'medium' ? 'warn' : b === 'high' || b === 'critical' ? 'bad' : 'default';
};

const accessTone = (s: string | null) => (s === 'approved' ? 'good' : s === 'rejected' ? 'bad' : s === 'pending' ? 'warn' : 'default');

function Photo({ label, url }: { label: string; url: string }) {
   return (
      <a
         href={url}
         target="_blank"
         rel="noreferrer"
         className="group block overflow-hidden rounded-2xl border border-[#2a1453] bg-black/30"
      >
         <img src={url} alt={label} loading="lazy" className="h-40 w-full object-cover transition group-hover:opacity-80" />
         <p className="px-3 py-1.5 text-xs font-black uppercase text-[#a89bb8]">{label}</p>
      </a>
   );
}

// Approve / Reject for someone not decided yet. Same code path as Telegram's buttons, so the borrower
// gets the usual message and a booked call is cancelled on reject. Rejected is final and an approved
// borrower can't be rejected from here, so decided people get no buttons.
function AccessButtons({ userId, name, status, onChanged }: { userId: string; name: string; status: string | null; onChanged: () => void }) {
   const [busy, setBusy] = useState(false);
   const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
   const decided = status === 'approved' || status === 'rejected';
   const act = async (kind: 'approve' | 'reject') => {
      const ask =
         kind === 'reject'
            ? `Reject ${name}? They're told they can't borrow and any booked call is cancelled. This is final.`
            : `Approve ${name}? They're told they can borrow.`;
      if (!window.confirm(ask)) return;
      setBusy(true);
      setNote(null);
      try {
         const result = await (kind === 'reject' ? rejectAdminUser(userId) : approveAdminUser(userId));
         setNote({ ok: result.ok, text: result.summary });
         onChanged();
      } catch (err) {
         setNote({ ok: false, text: err instanceof Error ? err.message : 'Could not save.' });
      } finally {
         setBusy(false);
      }
   };
   if (decided && !note) return null;
   return (
      <>
         {!decided ? (
            <>
               <button
                  type="button"
                  disabled={busy}
                  onClick={() => void act('approve')}
                  className="rounded-2xl bg-emerald-600 px-4 py-2 text-center text-sm font-black text-white hover:bg-emerald-500 disabled:opacity-50"
               >
                  ✅ Approve
               </button>
               <button
                  type="button"
                  disabled={busy}
                  onClick={() => void act('reject')}
                  className="rounded-2xl border border-red-800 px-4 py-2 text-center text-sm font-black text-red-300 hover:bg-red-950 disabled:opacity-50"
               >
                  🚫 Reject
               </button>
            </>
         ) : null}
         {note ? <p className={`max-w-[14rem] text-xs font-bold ${note.ok ? 'text-emerald-300' : 'text-amber-300'}`}>{note.text}</p> : null}
      </>
   );
}

// Their MDNG-XXXXXX Messenger code: tap to copy, then search it in SendPulse / the Page inbox.
function CopyCodeChip({ code }: { code: string }) {
   const [copied, setCopied] = useState(false);
   return (
      <button
         type="button"
         title="Copy their Messenger code, then search it in SendPulse or the Page inbox to find them"
         onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => {
               setCopied(true);
               window.setTimeout(() => setCopied(false), 1500);
            });
         }}
         className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-1.5 font-mono text-sm font-bold text-[#d9c9f5] hover:border-[#8336f0]"
      >
         {copied ? '✅ Copied' : `📋 ${code}`}
      </button>
   );
}

// Their Moodeng wallet (Base): the full address, tap to copy, plus a Basescan link to see what moved in and out.
function WalletChip({ address }: { address: string }) {
   const [copied, setCopied] = useState(false);
   return (
      <span className="inline-flex items-stretch overflow-hidden rounded-xl border border-[#3d1f6e] bg-[#241044] text-sm font-bold text-[#d9c9f5]">
         <button
            type="button"
            title="Copy their wallet address"
            onClick={() => {
               void navigator.clipboard?.writeText(address).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
               });
            }}
            className="break-all px-3 py-1.5 text-left font-mono hover:bg-[#2e1557]"
         >
            {copied ? '✅ Copied' : `👛 ${address}`}
         </button>
         <a
            href={`https://basescan.org/address/${address}#tokentxns`}
            title="Open their wallet on Basescan"
            target="_blank"
            rel="noreferrer"
            className="border-l border-[#3d1f6e] px-3 py-1.5 text-[#d9c9f5] no-underline hover:bg-[#2e1557]"
         >
            Basescan ↗
         </a>
      </span>
   );
}

function Header({ d, selfie, face, onChanged }: { d: Dossier; selfie: string | null; face?: AdminCallFace; onChanged: () => void }) {
   const u = d.user;
   const kyc = bestKyc(d.kyc);
   const overdue = loanStats(d.loans).overdue;
   const sheetName = d.call_screenings[0]?.answers?.fullName;
   const realName = kyc?.full_name ?? (typeof sheetName === 'string' ? sheetName : null);
   const verified = u.is_didit === 'ACTIVE' || u.is_world_id;
   const fb = facebookLinks(u);
   const contacts: Array<{ label: string; href?: string; title?: string; ok?: boolean }> = [
      u.email && !u.email.endsWith('.invalid') && !u.email.endsWith('@moodeng.app') ? { label: u.email, href: `mailto:${u.email}` } : null,
      u.facebook_name || fb.main
         ? {
              label: `Facebook: ${u.facebook_name ?? 'profile'}`,
              href: fb.main ?? undefined,
              title: fb.profile ? 'Open their Facebook profile' : fb.chat ? 'Open their Messenger chat in SendPulse' : 'Search Facebook for this name',
              ok: Boolean(u.messenger_verified_at)
           }
         : null,
      fb.search && fb.main !== fb.search ? { label: '🔎 Search Facebook', href: fb.search, title: 'Search Facebook for their Facebook name' } : null,
      u.whatsapp_number
         ? {
              label: `WhatsApp ${u.whatsapp_number}`,
              href: `https://wa.me/${u.whatsapp_number.replace(/\D/g, '')}`,
              ok: Boolean(u.whatsapp_verified_at)
           }
         : null,
      u.viber_number ? { label: `${u.viber_verified_at ? '✅ ' : ''}Viber ${u.viber_number}` } : null,
      // The number they signed in with: for many people the only phone we have.
      u.phone && u.phone.replace(/\D/g, '') !== u.whatsapp_number?.replace(/\D/g, '')
         ? { label: `✅ Phone +${u.phone.replace(/\D/g, '')}`, title: 'The phone they signed in with' }
         : null,
      u.telegram_username
         ? { label: `Telegram @${u.telegram_username.replace(/^@/, '')}`, href: `https://t.me/${u.telegram_username.replace(/^@/, '')}` }
         : null,
      u.instagram_handle ? { label: `IG @${u.instagram_handle}`, href: `https://instagram.com/${u.instagram_handle}` } : null,
      u.tiktok_handle ? { label: `TikTok @${u.tiktok_handle}`, href: `https://tiktok.com/@${u.tiktok_handle}` } : null
   ].filter(Boolean) as Array<{ label: string; href?: string; title?: string; ok?: boolean }>;

   return (
      <section className="rounded-3xl border border-[#2a1453] bg-gradient-to-br from-[#2a1060] to-[#1c0a3a] p-6">
         <div className="flex flex-wrap items-start gap-5">
            {selfie ? (
               <a href={selfie} target="_blank" rel="noreferrer">
                  <img src={selfie} alt="Selfie" className="h-24 w-24 rounded-full border-4 border-[#8336f0] object-cover" />
               </a>
            ) : (
               <FaceThumb face={face} name={u.display_name || u.username} size="lg" />
            )}
            <div className="min-w-0 flex-1 basis-full sm:basis-0">
               <h1 className="break-words text-3xl font-black text-white">{realName || u.display_name || u.username}</h1>
               <p className="mt-1 text-base text-[#a89bb8]">
                  @{u.username} · joined {bkkDate(u.created_at)}
                  {u.market ? ` · ${u.market.toUpperCase()}` : ''}
                  {kyc?.city || kyc?.province ? ` · ${[kyc.city, kyc.province].filter(Boolean).join(', ')}` : ''}
               </p>
               <div className="mt-3 flex flex-wrap gap-2">
                  <Pill tone={accessTone(u.loan_access_status)}>
                     {u.loan_access_status === 'approved'
                        ? approvedByBackfill(u.loan_access_approved_at)
                           ? 'Approved before Sep 25, 2026'
                           : `Approved ${bkkDate(u.loan_access_approved_at)}`
                        : u.loan_access_status === 'none'
                          ? 'Not approved yet'
                          : (u.loan_access_status ?? 'no access')}
                  </Pill>
                  <Pill tone={u.account_status === 'active' ? 'good' : 'bad'}>{u.account_status ?? 'unknown'}</Pill>
                  <Pill tone={verified ? 'good' : 'warn'}>
                     {verified ? (u.is_world_id ? 'World ID verified' : 'Didit verified') : 'ID not verified'}
                  </Pill>
                  {overdue ? <Pill tone="bad">Overdue now</Pill> : null}
                  {u.current_risk_band ? (
                     <Pill tone={riskTone(u.current_risk_band) === 'default' ? 'warn' : riskTone(u.current_risk_band)}>
                        {u.current_risk_band} risk
                     </Pill>
                  ) : null}
                  {u.ghosted_at ? <Pill tone="bad">Ghosted</Pill> : null}
                  {u.blocked_for_good_at ? <Pill tone="bad">Blocked for good</Pill> : null}
                  {u.wallet_suspended ? <Pill tone="bad">Wallet suspended</Pill> : null}
                  {u.is_test ? <Pill>Test account</Pill> : null}
                  {d.restriction ? <Pill tone="bad">Admin {d.restriction.status}</Pill> : null}
               </div>
               {contacts.length || u.wallet_address || u.facebook_code ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                     {contacts.map((c) =>
                        c.href ? (
                           <a
                              key={c.label}
                              href={c.href}
                              title={c.title}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-1.5 text-sm font-bold text-[#d9c9f5] no-underline hover:border-[#8336f0]"
                           >
                              {c.ok ? '✅ ' : ''}
                              {c.label}
                           </a>
                        ) : (
                           <span
                              key={c.label}
                              className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-1.5 text-sm font-bold text-[#d9c9f5]"
                           >
                              {c.label}
                           </span>
                        )
                     )}
                     {u.facebook_code ? <CopyCodeChip code={u.facebook_code} /> : null}
                     {u.messenger_verified_at ? (
                        <MoveMessengerButton userId={u.id} names={[u.facebook_name, realName, u.display_name]} onMoved={onChanged} />
                     ) : null}
                     {u.wallet_address ? <WalletChip address={u.wallet_address} /> : null}
                  </div>
               ) : null}
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-col">
               <a
                  href={`/user/${encodeURIComponent(u.username)}`}
                  className="rounded-2xl bg-[#34234f] px-4 py-2 text-center text-sm font-black text-white no-underline"
               >
                  Public profile
               </a>
               <Link
                  to={`/admin?q=${encodeURIComponent(u.username)}&user=${u.id}`}
                  className="rounded-2xl bg-[#8336f0] px-4 py-2 text-center text-sm font-black text-white no-underline"
               >
                  Manage
               </Link>
               <Link
                  to={`/admin/calls?sheet=${u.id}`}
                  className="rounded-2xl bg-[#34234f] px-4 py-2 text-center text-sm font-black text-white no-underline"
               >
                  📋 Call sheet
               </Link>
               <AccessButtons userId={u.id} name={realName || u.display_name || u.username} status={u.loan_access_status} onChanged={onChanged} />
            </div>
         </div>
      </section>
   );
}

function Journey({ d }: { d: Dossier }) {
   const steps = journey(d);
   return (
      <section className="overflow-x-auto rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5">
         <ol className="flex min-w-[760px] items-start">
            {steps.map((s, i) => (
               <li key={s.label} className="relative flex-1 px-1 text-center">
                  {i > 0 ? <span className={`absolute left-0 right-1/2 top-3 h-0.5 ${s.done ? 'bg-[#8336f0]' : 'bg-[#2a1453]'}`} /> : null}
                  {i < steps.length - 1 ? (
                     <span className={`absolute left-1/2 right-0 top-3 h-0.5 ${steps[i + 1].done ? 'bg-[#8336f0]' : 'bg-[#2a1453]'}`} />
                  ) : null}
                  <span
                     className={`relative z-10 mx-auto grid h-6 w-6 place-items-center rounded-full text-xs font-black ${
                        s.done
                           ? s.label === 'Rejected'
                              ? 'bg-red-500 text-white'
                              : 'bg-[#8336f0] text-white'
                           : s.missed
                             ? 'bg-red-500 text-white'
                             : 'border border-[#3d1f6e] bg-[#120429] text-[#6f6385]'
                     }`}
                  >
                     {s.done ? (s.label === 'Rejected' ? '✕' : '✓') : s.missed ? '✕' : i + 1}
                  </span>
                  <p className={`mt-2 text-sm font-black ${s.done ? 'text-white' : 'text-[#6f6385]'}`}>{s.label}</p>
                  <p className="text-xs text-[#a89bb8]">{s.at ? bkkDate(s.at) : s.done ? '' : '—'}</p>
                  {s.note ? (
                     <p className="mx-auto mt-0.5 max-w-[120px] truncate text-xs text-[#c9a7ff]" title={s.note}>
                        {s.note}
                     </p>
                  ) : null}
               </li>
            ))}
         </ol>
      </section>
   );
}

function Loans({ loans }: { loans: DossierLoan[] }) {
   const chart = useMemo(
      () =>
         [...loans]
            .filter((l) => l.loan_status !== 'Requested')
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
            .map((l) => ({
               name: bkkDate(l.funded_at ?? l.created_at).replace(/, \d{4}$/, ''),
               amount: Number(l.amount ?? 0),
               outcome: loanOutcome(l)
            })),
      [loans]
   );
   if (!loans.length)
      return (
         <Card title="Loans">
            <Empty>No loans yet.</Empty>
         </Card>
      );
   return (
      <Card title={`Loans (${loans.length})`}>
         {chart.length > 1 ? (
            <div className="mb-4 h-40">
               <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart}>
                     <XAxis dataKey="name" tick={{ fill: '#a89bb8', fontSize: 11 }} axisLine={false} tickLine={false} />
                     <YAxis
                        tick={{ fill: '#a89bb8', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={36}
                        tickFormatter={(v) => `$${v}`}
                     />
                     <Tooltip
                        cursor={{ fill: '#ffffff10' }}
                        contentStyle={{ background: '#241044', border: '1px solid #3d1f6e', borderRadius: 12, color: '#fff' }}
                        formatter={(v, _n, p) => [`$${v} · ${OUTCOME[(p.payload as { outcome: LoanOutcome }).outcome].label}`, 'Loan']}
                     />
                     <Bar dataKey="amount" radius={[6, 6, 0, 0]}>
                        {chart.map((c, i) => (
                           <Cell key={i} fill={OUTCOME[c.outcome].color} />
                        ))}
                     </Bar>
                  </BarChart>
               </ResponsiveContainer>
            </div>
         ) : null}
         <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
               <thead className="text-xs uppercase text-[#a89bb8]">
                  <tr>
                     <th className="py-2 pr-3">Funded</th>
                     <th className="pr-3">Amount</th>
                     <th className="pr-3">Result</th>
                     <th className="pr-3">To repay</th>
                     <th className="pr-3">Due</th>
                     <th className="pr-3">Repaid</th>
                     <th>Reason</th>
                  </tr>
               </thead>
               <tbody>
                  {loans.map((l) => {
                     const o = loanOutcome(l);
                     const early = daysEarly(l);
                     return (
                        <tr key={l.id} className="border-t border-[#2a1453] align-top [&>td]:py-2">
                           <td className="py-2 pr-3 text-[#d9c9f5]">{l.funded_at ? bkkDate(l.funded_at) : 'Not funded'}</td>
                           <td className="pr-3 font-black text-white">
                              {usd(l.amount)}
                              {l.is_test ? (
                                 <span className="block text-xs font-bold text-[#c9a7ff]" title="Marked as a test loan: not in the totals above">
                                    test, not counted
                                 </span>
                              ) : null}
                           </td>
                           <td className={`pr-3 font-black ${OUTCOME[o].text}`}>
                              {OUTCOME[o].label}
                              {early != null && early !== 0 ? (
                                 <span className="block text-xs font-bold text-[#a89bb8]">
                                    {early > 0 ? `${early}d early` : `${-early}d late`}
                                 </span>
                              ) : null}
                           </td>
                           <td className="pr-3 text-[#d9c9f5]">
                              {usd(l.total)}
                              {l.two_part ? <span className="ml-1 text-xs text-[#c9a7ff]">{l.schedule?.length ?? 2} parts</span> : null}
                           </td>
                           <td className="pr-3 text-[#d9c9f5]">
                              {dueDay(l.due_date)}
                              {!l.repaid_at && !l.refunded_at && l.loan_status !== 'Requested' && nextPart(l) ? (
                                 <span className={`block text-xs font-bold ${o === 'overdue' ? 'text-red-300' : 'text-[#c9a7ff]'}`}>{nextPartText(l)}</span>
                              ) : null}
                           </td>
                           <td className="pr-3 text-[#d9c9f5]">
                              {l.refunded_at
                                 ? `Refunded ${bkkDate(l.refunded_at)}`
                                 : l.repaid_at
                                   ? bkkDateTime(l.repaid_at)
                                   : l.repayment_status === 'Paid'
                                     ? 'Paid, date not saved'
                                     : Number(l.repaid ?? 0) > 0
                                       ? `${usd(l.repaid)} so far`
                                       : '—'}
                           </td>
                           <td className="max-w-[260px] text-xs text-[#a89bb8]">{l.reason ?? ''}</td>
                        </tr>
                     );
                  })}
               </tbody>
            </table>
         </div>
      </Card>
   );
}

/** What they tapped on the "About you" card, 🟡 when the ID disagrees (team-only, never graded). */
function AboutVsIdRow({ d }: { d: Dossier }) {
   const a = aboutVsId(d);
   if (!a) return null;
   return (
      <Row label="They said">
         <span className="inline-flex flex-wrap items-center gap-2">
            {a.said}
            {a.mismatches.length ? (
               <Pill tone="warn">🟡 {a.mismatches.join(' · ')}</Pill>
            ) : a.checked ? (
               <span className="text-xs font-semibold text-[#a89bb8]">matches ID</span>
            ) : null}
         </span>
      </Row>
   );
}

function Identity({ d, media, mediaError }: { d: Dossier; media: DiditSessionMedia[] | null; mediaError: string | null }) {
   const u = d.user;
   const kyc = bestKyc(d.kyc);
   const conflicts = [kycConflict(d.kyc), verifiedConflict(u, d.kyc)].filter(Boolean);
   // The check that holds the ID, not a later retry that expired.
   const good = media?.filter((m) => !m.error) ?? [];
   const latest = good.find((m) => m.status === 'Approved' && m.documentType) ?? good.find((m) => m.status === 'Approved') ?? good[0] ?? null;
   // One of each kind (ID front, back, selfie…) from the newest check; repeat checks would show the same shots again.
   const photos = (media?.flatMap((m) => m.photos) ?? []).filter((p, i, all) => all.findIndex((q) => q.label === p.label) === i);
   const checks = media?.filter((m) => !m.error).length ?? 0;
   const warnings = Array.isArray(kyc?.warnings)
      ? (kyc.warnings as unknown[]).map((w) => (typeof w === 'string' ? w : JSON.stringify(w)))
      : [];
   return (
      <Card
         title="🪪 Identity (Didit)"
         right={latest?.status ? <Pill tone={latest.status === 'Approved' ? 'good' : 'warn'}>{latest.status}</Pill> : null}
      >
         {!kyc && !media?.length && u.is_didit !== 'ACTIVE' && !u.is_world_id ? <Empty>Not verified yet.</Empty> : null}
         {conflicts.map((c) => (
            <div className="mb-2 rounded-xl bg-amber-950/40 p-3 text-sm text-amber-200" key={c}>
               ⚠️ {c}
            </div>
         ))}
         <Row label={u.is_didit === 'ACTIVE' || u.is_world_id ? 'Verified with' : 'Checked with'}>
            {[
               u.is_world_id ? 'World ID' : null,
               u.is_didit === 'ACTIVE' ? 'Didit' : null,
               latest?.method
                  ? `${latest.method}${latest.features.length ? ` (${latest.features.join(', ').replace(/_/g, ' ').toLowerCase()})` : ''}`
                  : null
            ]
               .filter(Boolean)
               .join(' · ') || null}
         </Row>
         <Row label="Document">
            {[
               latest?.documentType ?? kyc?.document_type,
               latest?.issuingCountry ?? kyc?.issuing_state,
               kyc?.document_last4 ? `…${kyc.document_last4}` : null
            ]
               .filter(Boolean)
               .join(' · ') || null}
         </Row>
         <Row label="Name on ID">{kyc?.full_name}</Row>
         <Row label="Born">{kyc?.date_of_birth ? `${bkkDate(kyc.date_of_birth)} (${age(kyc.date_of_birth)})` : null}</Row>
         <Row label="Gender">{kyc?.gender}</Row>
         <Row label="Looks like">{photoEstimateText(d.photo_estimate)}</Row>
         <AboutVsIdRow d={d} />
         <Row label="Address on ID">{kyc?.formatted_address || kyc?.address}</Row>
         <Row label="Marital status">{kyc?.marital_status && !/^unknown$/i.test(kyc.marital_status) ? kyc.marital_status.toLowerCase() : null}</Row>
         <Row label="Face match">{latest?.faceMatchScore != null ? `${Math.round(latest.faceMatchScore)}%` : null}</Row>
         <Row label="Liveness">{latest?.livenessScore != null ? `${Math.round(latest.livenessScore)}%` : u.liveness_status}</Row>
         <Row label="Didit status">
            {u.didit_id_status ? `${u.didit_id_status}${u.didit_decline_reason ? ` — ${u.didit_decline_reason}` : ''}` : null}
         </Row>
         <Row label="Checked">
            {kyc?.session_created_at
               ? bkkDateTime(kyc.session_created_at)
               : u.didit_submitted_at
                 ? bkkDateTime(u.didit_submitted_at)
                 : null}
         </Row>
         <Row label="Cash-out face">{u.wallet_face_status === 'CONSUMED' ? 'Passed and used' : u.wallet_face_status}</Row>
         {d.kyc_declines.length ? (
            <Row label="Declines">
               {d.kyc_declines.map((k) => `${k.kind ?? 'declined'} ${bkkDate(k.declined_at)}${k.voided_at ? ' (voided)' : ''}`).join(' · ')}
            </Row>
         ) : (
            <Row label="Declines">
               {d.kyc
                  .filter((k) => k.session_status === 'Declined')
                  .map((k) => `declined ${bkkDate(k.session_created_at)}`)
                  .join(' · ') || null}
            </Row>
         )}
         {[...new Set([...warnings, ...(latest?.warnings ?? [])])].length ? (
            <div className="mt-2 rounded-xl bg-amber-950/40 p-3 text-sm text-amber-200">
               ⚠️ {[...new Set([...warnings, ...(latest?.warnings ?? [])])].map(plainCode).join(' · ')}
            </div>
         ) : null}
         {media == null ? <p className="mt-3 text-sm text-[#a89bb8]">Loading Didit photos…</p> : null}
         {checks > 1 ? <p className="mt-3 text-xs text-[#a89bb8]">{checks} Didit checks · photos from the newest</p> : null}
         {photos.length ? (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
               {photos.map((p) => (
                  <Photo key={p.url} label={p.label} url={p.url} />
               ))}
            </div>
         ) : media && (kyc || u.is_didit === 'ACTIVE') ? (
            <p className="mt-3 text-sm text-[#6f6385]">No Didit photos{mediaError ? ` (${mediaError})` : ''}.</p>
         ) : null}
      </Card>
   );
}

function Income({ d, onChanged }: { d: Dossier; onChanged: () => void }) {
   const u = d.user;
   // Reload the ids when a document is added or decided.
   const docIdAt = useIncomeDocIds(u.id, d.income_docs.length);
   const job = jobText(d);
   const payday = paydayText(d);
   const payslips = payslipText(d);
   const empty = !job && !payday && !payslips && !u.monthly_income && !u.income_type && !d.income_docs.length && !u.about_age;
   return (
      <Card title="💼 Work & income">
         {empty ? <Empty>Nothing filled in yet.</Empty> : null}
         <Row label="Job">{job}</Row>
         <Row label="Income type">{u.income_type}</Row>
         <Row label="Pay, they said">{saidIncome(u.monthly_income)}</Row>
         <Row label="Pay, payslips show">{payslips}</Row>
         <Row label="Monthly costs">{moneyBand(u.monthly_expenses)}</Row>
         <Row label="Other income">{u.other_income}</Row>
         <Row label="Payday">{payday}</Row>
         <Row label="About them">{u.income_description}</Row>
         <Row label="Age / kids">
            {u.about_age || u.about_kids
               ? `${u.about_age ?? '?'} · ${Number(u.about_kids) >= 5 ? '5+' : (u.about_kids ?? '?')} kid${Number(u.about_kids) === 1 ? '' : 's'}${u.about_others != null ? ` · ${u.about_others} other${Number(u.about_others) === 1 ? '' : 's'} on their money` : ''}${u.about_gender ? ` · ${u.about_gender}` : ''}`
               : null}
         </Row>
         <Row label="Lives with someone on Moodeng">
            {u.household_pledge_at ? (u.household_declared ? u.household_declared_who || 'Yes' : 'No') : null}
         </Row>
         <Row label="Lives in">{u.location || [bestKyc(d.kyc)?.city, bestKyc(d.kyc)?.province].filter(Boolean).join(', ') || null}</Row>
         {d.income_docs.map((doc, i) => (
            <div key={i} className="mt-3 rounded-2xl border border-[#2a1453] bg-[#14062b] p-3">
               <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-black text-white">📄 {(doc.doc_type ?? 'Proof of income').replace(/_/g, ' ')}</span>
                  {doc.risk === 'red' ? <Pill tone="bad">high risk</Pill> : null}
                  {doc.verdict ? <Pill tone={doc.verdict === 'looks_good' ? 'good' : 'warn'}>{doc.verdict.replace(/_/g, ' ')}</Pill> : null}
                  {doc.decision ? <Pill tone={doc.decision === 'approved' ? 'good' : 'bad'}>
                        {deciderText(doc.decided_by)}: {doc.decision}
                     </Pill> : null}
                  <span className="ml-auto text-xs text-[#a89bb8]">{bkkDate(doc.created_at)}</span>
               </div>
               {doc.ai_note ? <p className="mt-2 text-sm text-[#d9c9f5]">{doc.ai_note}</p> : null}
               {doc.memo ? <p className="mt-1 whitespace-pre-wrap text-xs text-[#a89bb8]">{doc.memo}</p> : null}
               <List items={doc.repay_reasons} />
               {doc.decision_reason ? <p className="mt-1 text-xs text-[#a89bb8]">Why: {doc.decision_reason}</p> : null}
               {!doc.decision && u.loan_access_status !== 'rejected' && docIdAt(doc.created_at) ? (
                  <IncomeDocDecide docId={docIdAt(doc.created_at) as string} onChanged={onChanged} />
               ) : null}
            </div>
         ))}
      </Card>
   );
}

// What the team was told is long: every Telegram post about the person plus the AI's reads. It is
// sorted into a few tabs, each with one line saying what it is, and every entry opens on a tap.
const SUMMARY_TABS: Array<{ id: SummaryGroup; label: string; about: string }> = [
   { id: 'ai', label: '✨ AI reads', about: 'What our AI concluded from their pre-screening answers and the booking chat. Start here.' },
   { id: 'screen', label: '🎥 Pre-screening and proof', about: 'What the team was sent when they answered the pre-screening questions or sent proof of income.' },
   { id: 'calls', label: '📞 Calls', about: 'Their call: booked, moved, confirmed, and how it ended.' },
   { id: 'alerts', label: '🚨 Alerts', about: 'Risk alerts and links to other accounts.' },
   { id: 'other', label: 'Everything else', about: 'Other team posts about them, like connecting WhatsApp or Messenger.' }
];
function TeamSummaries({ d }: { d: Dossier }) {
   const [picked, setPicked] = useState<SummaryGroup | null>(null);
   const [openKey, setOpenKey] = useState<string | null>(null);
   const items: Array<{ key: string; group: SummaryGroup; title: string; at: string | null; body: ReactNode }> = [];
   for (const p of d.prescreens) {
      items.push({
         key: `ps-${p.created_at}`,
         group: 'ai',
         title: `🎥 Pre-screening · ${p.status === 'open' ? 'started, not finished' : p.score == null && p.overall == null ? 'not graded yet' : `${p.score ?? p.overall} pts`}${p.repay_chance != null ? ` · repay chance ${p.repay_chance}%` : ''}`,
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
               {p.summary ? <p className="mt-2 text-sm text-[#d9c9f5]">{p.summary}</p> : null}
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
         title: `📞 Call summary${t.risk_level ? ` · ${t.risk_level} risk` : ''}`,
         at: t.call_started_at,
         body: (
            <>
               {t.summary.summary ? <p className="text-sm text-[#d9c9f5]">{t.summary.summary}</p> : null}
               <Row label="Loan use">{t.summary.loan_use}</Row>
               <Row label="Repay plan">{t.summary.repayment_plan}</Row>
               <Row label="Work & income">{t.summary.income_and_work}</Row>
               <Row label="Matches bio">{t.summary.consistency_with_bio}</Row>
               <List items={t.summary.positives?.map((x) => `👍 ${x}`)} />
               <List items={t.summary.red_flags?.map((x) => `🚩 ${x}`)} />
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
         title: `💬 ${p.title}${p.times > 1 ? ` · ×${p.times}` : ''}`,
         at: p.last_at,
         body: (
            <>
               {rest ? <p className="whitespace-pre-wrap break-words text-sm text-[#d9c9f5]">{rest}</p> : null}
               <p className="mt-1 text-xs text-[#6f6385]">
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
         title: `🚨 Risk alert · ${a.severity ?? ''} · ${plainCode(a.signal ?? '')}`,
         at: a.created_at,
         body: <p className="text-sm text-[#d9c9f5]">{a.message}</p>
      });
   }
   if (d.linked_alert) {
      const l = d.linked_alert;
      const people = [...linkedPeople(l.detail), ...linkedPeople(l.hold_detail)].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i);
      const held = l.hold_at && !l.hold_released_at;
      items.push({
         key: 'linked',
         group: 'alerts',
         title: `🔗 Linked accounts${l.auto_rejected_at ? ' · auto-rejected' : ''}${held ? ' · on hold' : ''}${l.team_cleared_at ? ' · cleared by team' : ''}`,
         at: l.alerted_at,
         body: (
            <>
               {people.map((p) => (
                  <p className="text-sm text-[#d9c9f5]" key={p.id}>
                     <Link to={`/admin/user/${p.id}`} className="font-black text-[#c9a7ff] underline">
                        {p.name}
                     </Link>{' '}
                     {p.text}
                  </p>
               ))}
               {!people.length ? (
                  <p className="text-sm text-[#d9c9f5]">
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
         title: `🤖 Booking bot · ${b.fit_verdict ?? b.kind ?? ''}`,
         at: b.created_at,
         body: b.fit_reason ? <p className="text-sm text-[#d9c9f5]">{b.fit_reason}</p> : null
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
      <Card title="📝 What the team was told">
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
                        className={`rounded-full px-3 py-1.5 text-sm font-black ${t.id === tab.id ? 'bg-[#8336f0] text-white' : 'border border-[#3d1f6e] text-[#c9bde0] hover:bg-[#2a1453]'}`}
                     >
                        {t.label} <span className="opacity-70">{t.count}</span>
                     </button>
                  ))}
               </div>
               <p className="mb-3 mt-2 text-sm text-[#a89bb8]">{tab.about}</p>
               <div className="space-y-2">
                  {shown.map((it) => {
                     const isOpen = it.key === open;
                     return (
                        <div key={it.key} className="rounded-2xl border border-[#2a1453] bg-[#14062b]">
                           <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() => setOpenKey(isOpen ? '' : it.key)}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
                           >
                              <span className={`min-w-0 text-sm font-black text-white ${isOpen ? 'break-words' : 'truncate'}`}>{it.title}</span>
                              <span className="shrink-0 text-xs text-[#a89bb8]">
                                 {bkkDate(it.at)} {isOpen ? '▴' : '▾'}
                              </span>
                           </button>
                           {isOpen && it.body ? <div className="border-t border-[#2a1453] px-3 py-2.5">{it.body}</div> : null}
                        </div>
                     );
                  })}
               </div>
               <p className="mt-3 text-xs text-[#6f6385]">Team Telegram posts are saved from Nov 25, 2026; repeats are counted once.</p>
            </>
         ) : null}
      </Card>
   );
}

const ANSWER_LABELS: Record<string, string> = {
   fullName: 'Full name',
   role: 'Job',
   loanUse: 'Loan use',
   exchanges: 'Cash out with',
   referral: 'Referral',
   referredBy: 'Referred by',
   facebookUrl: 'Facebook',
   tiktokUrl: 'TikTok',
   showedCashInOut: 'Showed cash in/out',
   informedTerms: 'Told the terms',
   addedEmma: 'Added Emma',
   ambition: 'Ambition (1-5)',
   jobTime: 'Time in this job'
};

/** A saved call-sheet answer as words: the job-time tap as its button words (not lt4), anything else as it is. */
const answerText = (k: string, v: unknown) => {
   const band = k === 'jobTime' ? jobTimeBand(v) : null;
   return band ? JOB_TIME_LABEL[band] : String(v);
};

function Call({ d }: { d: Dossier }) {
   const u = d.user;
   const [showTranscript, setShowTranscript] = useState(false);
   const transcript = d.call_transcripts.find((t) => t.transcript)?.transcript ?? null;
   const missed = d.no_shows.filter((n) => n.kind !== 'attended');
   const released = d.call_events.filter((e) => e.kind === 'unconfirmed');
   const booked = d.call_events.filter((e) => e.kind === 'booked');
   const hadCall = u.video_call_starts_at || d.call_screenings.length || d.call_events.length || d.no_shows.length;
   const minutes = callMinutes(u);
   return (
      <Card
         title="📞 Call & call sheet"
         right={
            u.video_call_outcome ? (
               <Pill tone={u.video_call_outcome === 'attended' ? 'good' : 'bad'}>{u.video_call_outcome.replace('_', ' ')}</Pill>
            ) : d.call_screenings.length ? (
               <Pill tone="warn">Outcome not marked</Pill>
            ) : null
         }
      >
         {!hadCall ? <Empty>No call booked.</Empty> : null}
         <Row label="Call time">{u.video_call_starts_at ? bkkDateTime(u.video_call_starts_at) : null}</Row>
         <Row label="Host">{u.video_call_host}</Row>
         <Row label="On the call">{minutes != null ? `${minutes} min (joined ${bkkDateTime(u.video_call_joined_at)})` : null}</Row>
         <Row label="Booked">
            {!u.video_call_starts_at && booked.length ? booked.map((e) => `for ${bkkDateTime(e.call_at ?? e.recorded_at)}`).join(' · ') : null}
         </Row>
         <Row label="Never confirmed">
            {released.length ? released.map((e) => `slot released ${bkkDate(e.recorded_at)}`).join(' · ') : null}
         </Row>
         <Row label="No-shows">
            {missed.length ? missed.map((n) => `${bkkDate(n.recorded_at)}${n.active ? '' : ' (cleared)'}`).join(' · ') : null}
         </Row>
         <Row label="Moved">
            {d.call_events.some((e) => e.kind === 'moved' || e.kind === 'team_moved')
               ? `${d.call_events.filter((e) => e.kind === 'moved').length} by them · ${d.call_events.filter((e) => e.kind === 'team_moved').length} by team`
               : null}
         </Row>
         {d.call_screenings.map((s, i) => (
            <div key={i} className="mt-3 rounded-2xl border border-[#2a1453] bg-[#14062b] p-3">
               <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-white">🗒️ Call sheet{s.by ? ` · by ${s.by}` : ''}</span>
                  <span className="text-xs text-[#a89bb8]">{bkkDateTime(s.call_starts_at ?? s.created_at)}</span>
               </div>
               {s.score != null ? <Row label="Host score">{`${s.score} / 5`}</Row> : null}
               {Object.entries(s.answers ?? {}).map(([k, v]) =>
                  v == null || v === '' || (Array.isArray(v) && !v.length) ? null : (
                     <Row key={k} label={ANSWER_LABELS[k] ?? k}>
                        {Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : answerText(k, v)}
                     </Row>
                  )
               )}
               <Row label="Notes">{s.notes}</Row>
               {s.red_flags ? <div className="mt-2 rounded-xl bg-red-950/40 p-2 text-sm text-red-200">🚩 {s.red_flags}</div> : null}
            </div>
         ))}
         {transcript ? (
            <div className="mt-3">
               <button type="button" onClick={() => setShowTranscript((v) => !v)} className="text-sm font-black text-[#c9a7ff] underline">
                  {showTranscript ? 'Hide transcript' : 'Show call transcript'}
               </button>
               {showTranscript ? (
                  <pre className="mt-2 max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#14062b] p-3 text-xs text-[#d9c9f5]">
                     {transcript}
                  </pre>
               ) : null}
            </div>
         ) : null}
      </Card>
   );
}

function Approval({ d }: { d: Dossier }) {
   const u = d.user;
   return (
      <Card title="✅ Approval">
         <Row label="Status">{u.loan_access_status}</Row>
         <Row label={u.loan_access_status === 'approved' ? 'Approved' : 'Was approved'}>{approvedByBackfill(u.loan_access_approved_at) ? 'before Sep 25, 2026 (real date not saved)' : u.loan_access_approved_at ? bkkDateTime(u.loan_access_approved_at) : null}</Row>
         <Row label="Reject reason">{rejectReasonText(u.loan_access_reject_reason)}</Row>
         <Row label={u.loan_access_status === 'approved' ? 'Credit limit' : 'Starting limit if approved'}>{u.cs != null ? `${usd(u.cs)}${u.credit_progression_paused ? ' (paused)' : ''}` : null}</Row>
         <LadderRow userId={u.id} joinedAt={u.created_at} />
         <LimitGrowthRow userId={u.id} paused={u.credit_progression_paused} />
         <GrowthHoldsPanel userId={u.id} />
         <PaceRow userId={u.id} />
         <IncomeCheckUserRow userId={u.id} />
         <BaseLessonsRow userId={u.id} />
         <PrivacyConsentRow userId={u.id} />
         <StatementsRow userId={u.id} />
         <Row label="Loan cap">{d.loan_cap ? `${usd(d.loan_cap.cap_usd)}${d.loan_cap.soft ? ' (only a warning, holds nothing)' : ''}${d.loan_cap.note ? ` — ${d.loan_cap.note}` : ''}` : null}</Row>
         <Row label="Requests blocked">{u.loan_requests_blocked ? 'Yes' : null}</Row>
         {d.access_requests.length ? (
            <div className="mt-2 space-y-2">
               {d.access_requests.map((r, i) => (
                  <div key={i} className="rounded-xl bg-[#14062b] p-3 text-sm">
                     <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={accessTone(r.status)}>{r.status ? plainCode(r.status) : '—'}</Pill>
                        <span className="font-bold text-white">{(r.kind ?? 'request').replace(/_/g, ' ')}</span>
                        {r.channel ? <span className="text-[#a89bb8]">via {r.channel}</span> : null}
                        <span className="ml-auto text-xs text-[#a89bb8]">{bkkDateTime(r.created_at)}</span>
                     </div>
                     {r.reason ? <p className="mt-1 text-[#d9c9f5]">{r.reason}</p> : null}
                     {r.decided_at ? (
                        <p className="mt-1 text-xs text-[#a89bb8]">
                           Decided {bkkDateTime(r.decided_at)}
                           {r.decided_by ? `, ${deciderText(r.decided_by)}` : ''}
                        </p>
                     ) : null}
                  </div>
               ))}
            </div>
         ) : null}
      </Card>
   );
}

function Risk({ d }: { d: Dossier }) {
   const u = d.user;
   const stats = loanStats(d.loans);
   const points = d.risk_scores.map((r) => ({ at: bkkDate(r.at), score: r.score }));
   return (
      <Card title="🛡️ Risk">
         <Row label="Risk score">
            {u.current_risk_score != null ? `${u.current_risk_score}${u.current_risk_band ? ` (${u.current_risk_band})` : ''}` : null}
         </Row>
         <Row label="Overdue">{stats.overdue ? `${stats.overdue} loan${stats.overdue === 1 ? '' : 's'} overdue now. The score above does not count this well.` : null}</Row>
         <Row label="Open loans">{`${stats.open + stats.overdue} of ${u.mal ?? 0} allowed at once`}</Row>
         {points.length > 1 ? (
            <div className="my-2 h-28">
               <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points}>
                     <XAxis dataKey="at" hide />
                     <YAxis hide domain={['dataMin - 5', 'dataMax + 5']} />
                     <Tooltip contentStyle={{ background: '#241044', border: '1px solid #3d1f6e', borderRadius: 12, color: '#fff' }} />
                     <Line type="monotone" dataKey="score" stroke="#a06bff" strokeWidth={2} dot={false} />
                  </LineChart>
               </ResponsiveContainer>
            </div>
         ) : null}
         <Row label="Admin restriction">
            {d.restriction ? `${d.restriction.status}${d.restriction.admin_note ? ` — ${d.restriction.admin_note}` : ''}` : u.account_status === 'blocked' ? 'Blocked, no reason saved' : null}
         </Row>
         <Row label="Ghosted">{u.ghosted_at ? bkkDateTime(u.ghosted_at) : null}</Row>
         <Row label="Blocked for good">{u.blocked_for_good_at ? bkkDateTime(u.blocked_for_good_at) : null}</Row>
         <Row label="Cash-out face checks">
            {d.face_checks.length
               ? d.face_checks
                    .map(
                       (f) => `${f.status ?? '?'}${f.match_score != null ? ` ${Math.round(f.match_score)}%` : ''} ${bkkDate(f.created_at)}`
                    )
                    .join(' · ')
               : null}
         </Row>
         <Row label="Datacenter IP">{d.activity.hosting_ip ? '⚠️ Yes (VPN / hosting)' : null}</Row>
      </Card>
   );
}

function Activity({ d }: { d: Dossier }) {
   const a = d.activity;
   const u = d.user;
   return (
      <Card title="📱 Activity & devices">
         <Row label="Sign-ins">{`${a.sign_ins}${a.last_sign_in ? ` · last ${bkkDateTime(a.last_sign_in)}` : ''}`}</Row>
         <Row label="Days active">{`${a.days_seen}${a.last_seen ? ` · last seen ${bkkDateTime(a.last_seen)}` : ''}`}</Row>
         <Row label="Devices / IPs">{`${a.devices === 0 && a.ips > 0 ? 'devices not recorded' : `${a.devices} device${a.devices === 1 ? '' : 's'}`} · ${a.ips} IPs${a.push_devices ? ` · ${a.push_devices} with push` : ''}`}</Row>
         <Row label="Places">
            {a.places
               .filter((p) => p.city)
               .map((p) => `${p.city} (${p.days}d)`)
               .join(' · ') || null}
         </Row>
         <Row label="Messenger">
            {a.messenger_messages ? `${a.messenger_messages} messages · last ${bkkDate(a.messenger_last_seen)}` : null}
         </Row>
         <Row label="Messenger repay reminders">{a.reminders_sent || null}</Row>
         <CashoutCheckinRows userId={u.id} />
         <Row label="Signed up from">
            {[u.signup_source, u.signup_campaign, u.signup_browser, u.signup_os].filter(Boolean).join(' · ') || null}
         </Row>
         <Row label="Wallet">
            {u.wallet_address ? `${u.wallet_address.slice(0, 6)}…${u.wallet_address.slice(-4)} · ${plainCode(u.wallet_provider ?? '')}` : null}
         </Row>
         <Row label="Lent to others">{d.lent_count ? `${d.lent_count} loans` : null}</Row>
      </Card>
   );
}

// "Did your money arrive?" ~1h after each cash-out: how often and how fast they answer (responsiveness).
function CashoutCheckinRows({ userId }: { userId: string }) {
   const [rows, setRows] = useState<CashoutCheckin[] | null>(null);
   useEffect(() => {
      void loadCashoutCheckins(userId).then(setRows);
   }, [userId]);
   if (!rows?.length) return null;
   const s = summarizeCheckins(rows);
   const last = rows[0];
   const lastText = last.replied_at
      ? `${ANSWER_TEXT[last.answer ?? 'other']} in ${formatMinutes(last.response_minutes ?? 0)}${last.reply_text ? ` · “${last.reply_text.slice(0, 80)}”` : ''}`
      : last.status === 'sent'
        ? last.no_reply_at
           ? '🔕 no reply'
           : '⏳ waiting'
        : last.status;
   return (
      <>
         <Row label="Cash-out check-ins">
            <span className="inline-flex flex-wrap items-center gap-2">
               {s.asked ? (
                  <Pill tone={s.tone}>
                     {`replied ${s.replied}/${s.asked}${s.medianMinutes != null ? ` · median ${formatMinutes(s.medianMinutes)}` : ''}`}
                  </Pill>
               ) : null}
               {s.pending ? <Pill>{`${s.pending} waiting`}</Pill> : null}
               {s.unreachable ? <Pill>{`${s.unreachable} couldn't reach`}</Pill> : null}
            </span>
         </Row>
         <Row label="Last check-in">{`${bkkDateTime(last.cashout_at)} · ${last.exchange ?? ''} · ${lastText}`}</Row>
         {followupText(last) ? <Row label="Follow-ups">{followupText(last)}</Row> : null}
      </>
   );
}

function Rewards({ d }: { d: Dossier }) {
   const r = d.rewards;
   const ref = d.referrals;
   return (
      <Card title="🎁 Rewards & referrals">
         <Row label="Invited by">
            {ref.invited_by ? (
               <Link to={`/admin/user/${ref.invited_by.id}`} className="text-[#c9a7ff] underline">
                  @{ref.invited_by.username}
                  {ref.invited_by.code ? ` (${ref.invited_by.code})` : ''}
               </Link>
            ) : ref.redeemed?.owner_id ? (
               <Link to={`/admin/user/${ref.redeemed.owner_id}`} className="text-[#c9a7ff] underline">
                  @{ref.redeemed.username} ({ref.redeemed.code})
               </Link>
            ) : ref.redeemed?.code ? (
               `Code ${ref.redeemed.code}`
            ) : null}
         </Row>
         <Row label="Their code">{ref.own_code}</Row>
         <Row label="Friends invited">
            {ref.invited.length ? (
               <span className="flex flex-wrap gap-x-2">
                  {ref.invited.map((f) => (
                     <Link key={f.id} to={`/admin/user/${f.id}`} className="text-[#c9a7ff] underline">
                        @{f.username}
                        {f.repaid ? ' ✅' : ''}
                     </Link>
                  ))}
               </span>
            ) : null}
         </Row>
         <Row label="Vouchers">
            {r.vouchers.length
               ? r.vouchers.map((v) => `₱${v.amount_php ?? '?'} ${v.brand ?? v.reward ?? ''} (${v.status ?? ''})`).join(' · ')
               : null}
         </Row>
         <Row label="Interest back">
            {r.interest_refunds.length ? r.interest_refunds.map((x) => `${usd(x.amount_usd)} ${x.status ?? ''}`).join(' · ') : null}
         </Row>
         <Row label="Spins">{r.spins || null}</Row>
         <Row label="Trust points">{r.trust_points ?? null}</Row>
         {!ref.invited_by && !ref.redeemed && !ref.own_code && !ref.invited.length && !r.vouchers.length && !r.spins ? <Empty>Nothing yet.</Empty> : null}
      </Card>
   );
}

// Why-now answers, check-in answers and the last 5 would-auto-approve verdicts (observe only). Hidden
// when there's nothing yet or the RPC isn't deployed.
function RepeatSignals({ userId }: { userId: string }) {
   const [s, setS] = useState<AutoSignals | null>(null);
   useEffect(() => {
      let live = true;
      void loadAutoSignals(userId).then((r) => live && setS(r));
      return () => {
         live = false;
      };
   }, [userId]);
   if (!s || (!s.why_now.length && !s.check_ins.length && !s.verdicts.length && !s.repay_sources.length)) return null;
   return (
      <Card title="🤖 Repeat loans (observe only)">
         {s.verdicts.length ? (
            <div className="mb-3">
               <p className="mb-1 text-xs font-black uppercase tracking-wide text-[#a89bb8]">Would auto-approve (last 5)</p>
               {s.verdicts.map((v) => (
                  <div className="flex flex-wrap items-center gap-2 border-b border-[#2a1453] py-1.5 text-sm last:border-b-0" key={v.loan_id}>
                     <span className="w-32 shrink-0 text-[#a89bb8]">{bkkDateTime(v.created_at)}</span>
                     <Pill tone={v.eligible ? 'good' : 'warn'}>{v.eligible ? 'yes' : 'no'}</Pill>
                     <span className="min-w-0 flex-1 text-[#d9c9f5]">{v.reasons.join('; ')}</span>
                  </div>
               ))}
            </div>
         ) : null}
         {s.why_now.length ? (
            <div className="mb-3">
               <p className="mb-1 text-xs font-black uppercase tracking-wide text-[#a89bb8]">Why now?</p>
               {s.why_now.map((w) => (
                  <Row key={w.loan_id} label={bkkDateTime(w.created_at)}>
                     {WHY_NOW_ADMIN_LABEL[w.category] ?? w.category}
                     {w.note ? ` — “${w.note}”` : ''}
                     {quickAdminLine(w.quick_question, w.quick_answer) ? (
                        <span className="ml-2 text-[#c9a7ff]">❓ {quickAdminLine(w.quick_question, w.quick_answer)}</span>
                     ) : null}
                     {w.photo_path ? (
                        <button
                           className="ml-2 font-black text-[#c9a7ff] underline"
                           onClick={() => {
                              // Private bucket: a 10-minute link, opened in a new tab.
                              const tab = window.open('', '_blank');
                              void incomeDocumentUrl(w.photo_path!)
                                 .then((url) => {
                                    if (tab) tab.location.href = url;
                                 })
                                 .catch(() => tab?.close());
                           }}
                           type="button"
                        >
                           📷 Photo
                        </button>
                     ) : null}
                  </Row>
               ))}
            </div>
         ) : null}
         {s.repay_sources.length ? (
            <div className="mb-3">
               <p className="mb-1 text-xs font-black uppercase tracking-wide text-[#a89bb8]">Early repay: where the money came from</p>
               {s.repay_sources.map((r) => (
                  <Row key={r.loan_id} label={bkkDateTime(r.created_at)}>
                     {r.source === 'borrowed_elsewhere' ? <Pill tone="warn">{REPAY_SOURCE_ADMIN_LABEL[r.source]}</Pill> : (REPAY_SOURCE_ADMIN_LABEL[r.source] ?? r.source)}
                  </Row>
               ))}
            </div>
         ) : null}
         {s.check_ins.length ? (
            <div>
               <p className="mb-1 text-xs font-black uppercase tracking-wide text-[#a89bb8]">Check-ins</p>
               {s.check_ins.map((c) => (
                  <Row key={c.sent_at} label={bkkDateTime(c.sent_at)}>
                     {c.answer ? CHECK_IN_ADMIN_LABEL[c.answer] ?? String(c.answer) : 'No answer yet'}
                  </Row>
               ))}
            </div>
         ) : null}
      </Card>
   );
}

function DossierBody({ userId }: { userId: string }) {
   const [d, setD] = useState<Dossier | null | undefined>(undefined);
   const [error, setError] = useState<string | null>(null);
   const [media, setMedia] = useState<DiditSessionMedia[] | null>(null);
   const [mediaError, setMediaError] = useState<string | null>(null);
   // One evidence read per open, shared by the scorecard (needs it at once) and the Evidence section further down.
   const [evidenceLoad, setEvidenceLoad] = useState<Promise<EvidenceLoad> | undefined>(undefined);

   const load = useCallback(async () => {
      setError(null);
      try {
         setD(await loadDossier(userId));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load this account.');
      }
   }, [userId]);

   useEffect(() => {
      setD(undefined);
      setMedia(null);
      const evidence = sharedEvidence(userId);
      // Handled by each reader; this only keeps a failure before the Evidence section is on screen from being "unhandled".
      evidence.catch(() => undefined);
      setEvidenceLoad(evidence);
      void load();
      void loadDiditMedia(userId).then((r) => {
         setMedia(r.sessions);
         setMediaError(r.error ?? null);
      });
   }, [load, userId]);

   const stats = useMemo(() => (d ? loanStats(d.loans) : null), [d]);
   const face = useCallFaces([userId])[userId];
   const selfie = media?.flatMap((m) => m.photos).find((p) => p.label === 'Selfie' || p.label === 'Liveness')?.url ?? null;

   if (error) return <p className="rounded-2xl bg-red-950/40 p-4 font-bold text-red-200">{error}</p>;
   if (d === undefined) return <p className="text-[#a89bb8]">Loading account…</p>;
   if (d === null || !stats) return <p className="text-[#a89bb8]">No account with this id.</p>;

   const u = d.user;
   const faceStrip = face ? { ...face, proof: face.proof?.filter((p) => p.label === 'Pre-screen proof') } : face;
   return (
      <div className="space-y-5">
         <SamePersonBanner userId={userId} loans={stats.count} status={u.loan_access_status} />
         <Header d={d} selfie={selfie} face={face} onChanged={() => void load()} />
         <CanBorrowCard userId={userId} />
         {stats.count ? <RepaymentCalendar loans={d.loans} paydayDays={u.payday_days} /> : null}
         <div className="mx-auto w-full max-w-2xl space-y-5">
            <BorrowerScorecard dossier={d} evidenceLoad={evidenceLoad} userId={userId} />
            <VideoAnswersBlock userId={userId} />
            <TruthFunnel dossier={d} userId={userId} />
         </div>
         <EvidenceSection dossier={d} evidenceLoad={evidenceLoad} userId={userId} />
         <OtherAccountsRow userId={userId} />
         <MoneyHistoryRow userId={userId} />
         {faceStrip && (faceStrip.avatar || faceStrip.clip || faceStrip.photos.length || faceStrip.proof?.length) ? (
            <section className="space-y-4 rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5">
               <h2 className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Face, intro video and pre-screening photos</h2>
               <FaceStrip face={faceStrip} />
            </section>
         ) : null}
         {/* Proof-of-income sends, statements and Messenger income pictures; other Messenger things in their own section under it. */}
         <ProofOfIncomeSection dossier={d} evidenceLoad={evidenceLoad} userId={userId} />
         <CallBriefCard
            userId={userId}
            auto={false}
            newestDataAt={[...d.loans.map((l) => l.created_at), ...d.income_docs.map((i) => i.created_at)].sort().at(-1) ?? null}
         />
         <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Credit limit" value={u.loan_access_status === 'approved' ? usd(u.cs) : 'Not approved'} note={d.loan_cap ? `cap ${usd(d.loan_cap.cap_usd)}` : undefined} />
            <Kpi label="Borrowed" value={usd(stats.borrowed)} note={`${stats.count} loan${stats.count === 1 ? '' : 's'} · biggest ${usd(stats.biggest)}`} />
            <Kpi label="Repaid" value={usd(stats.repaid)} tone={stats.repaid > 0 ? 'good' : 'default'} />
            <Kpi
               label="Owes now"
               value={usd(stats.outstanding)}
               tone={stats.overdue ? 'bad' : stats.outstanding > 0 ? 'warn' : 'good'}
               note={stats.overdue ? `${stats.overdue} overdue` : stats.open ? `${stats.open} open` : undefined}
            />
         </div>
         <Journey d={d} />
         <div className="grid gap-5 xl:grid-cols-2">
            <div className="min-w-0 space-y-5 break-words">
               <Loans loans={d.loans} />
               <TeamSummaries d={d} />
               <Call d={d} />
            </div>
            <div className="min-w-0 space-y-5 break-words">
               <Identity d={d} media={media} mediaError={mediaError} />
               <Income d={d} onChanged={() => void load()} />
               <Approval d={d} />
               <LimitHistoryPanel userId={userId} />
               <Risk d={d} />
               <RiskVerdictsPanel userId={userId} />
               <Activity d={d} />
               <Rewards d={d} />
               <RepeatSignals userId={userId} />
            </div>
         </div>
         <section>
            <h2 className="mb-2 text-lg font-black text-white">📸 Photos & proof they sent</h2>
            <ProofHistory userId={userId} />
         </section>
         <BorrowerTimeline userId={userId} linkedRejectedAt={d.linked_alert?.auto_rejected_at ?? null} />
      </div>
   );
}

export default function UserDossierPage() {
   const { userId = '' } = useParams<{ userId: string }>();
   return (
      <AdminLiveProvider>
         <main className="min-h-screen bg-[#120429] px-4 py-6 text-white sm:px-8">
            <div className="mx-auto max-w-[1400px]">
               <Link to="/admin/users" className="mb-4 inline-block text-sm font-black text-[#c9a7ff] no-underline">
                  ← All users
               </Link>
               <DossierBody key={userId} userId={userId} />
            </div>
         </main>
      </AdminLiveProvider>
   );
}
