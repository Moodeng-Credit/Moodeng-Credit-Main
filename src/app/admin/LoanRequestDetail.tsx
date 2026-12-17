import { type ReactNode, useEffect, useState } from 'react';

import { ClipboardList, User } from 'lucide-react';
import { Link } from 'react-router-dom';

import { type AdminLoanRequest, getLoanRequestPost } from '@/app/admin/adminSupabase';
import BorrowerNameLink from '@/app/admin/BorrowerNameLink';
import { holdWords } from '@/app/admin/loanRequestHold';
import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import { sharedDossier } from '@/app/admin/sharedLoads';
import SocialHandlesLine from '@/app/admin/SocialHandlesLine';
import CanBorrowCard from '@/app/admin/user/CanBorrowCard';
import { type EvidenceLoad, sharedEvidence } from '@/app/admin/user/evidenceApi';
import FilesSection from '@/app/admin/user/files/FilesSection';
import { MoneyHistoryRow } from '@/app/admin/user/MoneyHistoryRow';
import { OtherAccountsRow } from '@/app/admin/user/OtherAccountsRow';
import { BUTTON, CARD, Card, Row } from '@/app/admin/user/pageParts';
import { bestKyc } from '@/app/admin/user/personFacts';
import RiskVerdictsPanel from '@/app/admin/user/RiskVerdictsPanel';
import TeamSummaries from '@/app/admin/user/TeamSummaries';
import { bkkDateTime, type Dossier, loanStats } from '@/app/admin/user/userDossierModel';
import { formatDate, formatMoney } from '@/app/admin/usersDirectory/directoryFormat';
import VideoAnswersBlock from '@/app/admin/VideoAnswersBlock';

// Admin → Loan requests → tap one: everything the team knows about it in one place (George 2026-12-17: a payslip in
// another person's name was found by the AI, and nobody saw it here). The same blocks as the person's own page and the
// same post as Telegram, so the three never say different things. Reading only, apart from the review buttons.

/** The post the team got on Telegram, built again now: new papers and checks since then are in it. */
function TelegramPost({ loanId }: { loanId: string }) {
   const [post, setPost] = useState<string | null>(null);
   const [failed, setFailed] = useState(false);
   const [turn, setTurn] = useState(0);
   useEffect(() => {
      let live = true;
      setPost(null);
      setFailed(false);
      getLoanRequestPost(loanId).then(
         (text) => live && setPost(text),
         () => live && setFailed(true)
      );
      return () => {
         live = false;
      };
   }, [loanId, turn]);
   return (
      <Card title="Telegram post" right={<span className="text-xs text-[#a89bb8]">With today’s facts</span>}>
         {failed ? (
            <p className="text-sm text-red-300">
               Could not load the post.{' '}
               <button className="font-semibold underline" onClick={() => setTurn((n) => n + 1)} type="button">
                  Try again
               </button>
            </p>
         ) : post === null ? (
            <div aria-busy="true" className="h-40 animate-pulse rounded-lg bg-[#241044] motion-reduce:animate-none" />
         ) : (
            <p className="ph-no-capture whitespace-pre-wrap break-words text-sm leading-relaxed text-white" data-clarity-mask="true">
               {post}
            </p>
         )}
      </Card>
   );
}

/** Every name we have for them, side by side. */
function Names({ d }: { d: Dossier }) {
   const u = d.user;
   return (
      <>
         <Row label="Name on ID">{bestKyc(d.kyc)?.full_name ?? 'No ID check yet'}</Row>
         <Row label="Name they gave">{u.display_name}</Row>
         <Row label="Facebook name">{u.facebook_name}</Row>
      </>
   );
}

function PastLoans({ d }: { d: Dossier }) {
   const s = loanStats(d.loans);
   const parts = [
      `${s.count} so far`,
      s.onTime ? `${s.onTime} on time` : null,
      s.late ? `${s.late} late` : null,
      s.overdue ? `${s.overdue} overdue now` : null,
      s.open ? `${s.open} still open` : null
   ].filter(Boolean);
   return <Row label="Loans">{s.count ? parts.join(', ') : 'This would be the first'}</Row>;
}

function Everything({
   d,
   evidenceLoad,
   loanId,
   userId,
   onChanged
}: {
   d: Dossier;
   evidenceLoad?: Promise<EvidenceLoad>;
   loanId: string;
   userId: string;
   onChanged: () => void;
}) {
   return (
      <>
         <BorrowerScorecard dossier={d} evidenceLoad={evidenceLoad} userId={userId} />
         <RiskVerdictsPanel dossier={d} userId={userId} />
         <TelegramPost loanId={loanId} />
         <OtherAccountsRow userId={userId} />
         <VideoAnswersBlock userId={userId} />
         <MoneyHistoryRow userId={userId} />
         <div className={CARD}>
            <FilesSection evidenceLoad={evidenceLoad} onChanged={onChanged} reloadKey={d.income_docs.length} userId={userId} />
         </div>
         <TeamSummaries d={d} />
      </>
   );
}

/** Mount with `key={request.id}`: nothing of the last person may stay on screen. `children` = the review buttons. */
export default function LoanRequestDetail({ request, children }: { request: AdminLoanRequest; children: ReactNode }) {
   const userId = request.borrower_user_id;
   const [d, setD] = useState<Dossier | null | undefined>(undefined);
   const [failed, setFailed] = useState(false);
   const [turn, setTurn] = useState(0);
   const [evidenceLoad, setEvidenceLoad] = useState<Promise<EvidenceLoad> | undefined>(undefined);

   useEffect(() => {
      if (!userId) return undefined;
      let live = true;
      setFailed(false);
      const evidence = sharedEvidence(userId);
      // Each reader handles its own failure; this only keeps an early one from being "unhandled".
      evidence.catch(() => undefined);
      setEvidenceLoad(evidence);
      sharedDossier(userId).then(
         (x) => live && setD(x),
         () => live && setFailed(true)
      );
      return () => {
         live = false;
      };
   }, [userId, turn]);

   const hold = holdWords(request.hold);
   const again = () => setTurn((n) => n + 1);
   return (
      <div className="min-w-0 space-y-5" data-testid="loan-request-detail">
         <section className={CARD}>
            <div className="flex flex-wrap items-start justify-between gap-3">
               <h3 className="min-w-0 break-words text-2xl font-bold text-white">
                  <BorrowerNameLink userId={userId} username={request.borrower?.username} />
               </h3>
               <div className="flex flex-wrap gap-2">
                  {userId ? (
                     <>
                        <Link className={BUTTON} to={`/admin/user/${userId}`}>
                           <User aria-hidden="true" className="size-4 text-[#a89bb8]" /> Full page
                        </Link>
                        <Link className={BUTTON} to={`/admin/calls?sheet=${userId}`}>
                           <ClipboardList aria-hidden="true" className="size-4 text-[#a89bb8]" /> Call sheet
                        </Link>
                     </>
                  ) : null}
               </div>
            </div>
            <div className="mt-3">
               <Row label="Asking for">{`${formatMoney(request.loan_amount)}, pays back ${formatMoney(request.total_repayment_amount)} by ${formatDate(request.due_date)}`}</Row>
               <Row label="Why">{request.reason}</Row>
               <Row label="Asked">{bkkDateTime(request.created_at)}</Row>
               <Row label="On the board">{hold ? `No. ${hold.text}` : 'Yes'}</Row>
               {d ? <Names d={d} /> : null}
               {d ? <PastLoans d={d} /> : null}
               <Row label="Review">{request.review?.status.replace('_', ' ')}</Row>
            </div>
            <div className="mt-2">
               <SocialHandlesLine userId={userId} />
            </div>
            {userId ? <CanBorrowCard userId={userId} /> : null}
            {children}
         </section>
         {failed ? (
            <p className="rounded-2xl bg-red-950/40 p-4 text-sm font-semibold text-red-200">
               Could not load what we know about them.{' '}
               <button className="underline" onClick={again} type="button">
                  Try again
               </button>
            </p>
         ) : d && userId ? (
            <Everything d={d} evidenceLoad={evidenceLoad} loanId={request.id} onChanged={again} userId={userId} />
         ) : d === undefined && userId ? (
            <div aria-busy="true" className="space-y-5">
               <div className="h-64 animate-pulse rounded-2xl bg-[#1c0a3a] motion-reduce:animate-none" />
               <div className="h-40 animate-pulse rounded-2xl bg-[#1c0a3a] motion-reduce:animate-none" />
            </div>
         ) : (
            <p className="text-sm text-[#a89bb8]">This request has no account behind it.</p>
         )}
      </div>
   );
}
