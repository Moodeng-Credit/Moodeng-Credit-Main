import { type ReactNode, useState } from 'react';

import { Link } from 'react-router-dom';

import { BorrowerTimeline } from '@/app/admin/AdminHistory';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import DirectoryApprovalControl from '@/app/admin/DirectoryApprovalControl';
import DirectoryCreditLevelControl from '@/app/admin/DirectoryCreditLevelControl';
import { MONEY_VIEW, NOT_COUNTED_KINDS, NOT_COUNTED_VIEW, type NotCountedKind } from '@/app/admin/loanLabels';
import { type OldLoanPlanRow, planState } from '@/app/admin/oldLoanPlans';
import ProofHistory from '@/app/admin/ProofHistory';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { type DirectoryScores, DirectoryScoreStrip } from '@/app/admin/scorecard/DirectoryScores';
import {
   countryLabel,
   formatDate,
   formatMoney,
   hasPositivePoints,
   riskTone,
   roleLabel,
   shortWallet,
   walletLabel
} from '@/app/admin/usersDirectory/directoryFormat';
import { ageText, type ListAge } from '@/app/admin/usersDirectory/listAges';
import {
   ambitionIsAi,
   type OpenLoan,
   riskVerdict,
   shortDate,
   showsNumbers,
   statusView,
   VERDICT_VIEW
} from '@/app/admin/usersDirectory/personRowModel';
import ScammedMark from '@/app/admin/usersDirectory/ScammedMark';
import { formatPointsMajor } from '@/shared/points';

// Admin → Users → a person's "Manage" panel: their checks first (the risk verdict, the three musts, the other
// eight), then what we can do, then the account's numbers. page.tsx owns what the buttons do and passes those
// handlers in. Their papers and history load only when opened.

export interface ManagePanelHandlers {
   handleWatchlistUser: (user: AdminDirectoryUser, severity: 'watchlist' | 'ban_review') => unknown;
   handleClearRestriction: (user: AdminDirectoryUser) => unknown;
   handleBanUser: (user: AdminDirectoryUser) => unknown;
   handleResetMfa: (user: AdminDirectoryUser) => unknown;
}

function Fact({ label, value, tone }: { label: string; value: ReactNode; tone?: BentoTone }) {
   return (
      <div>
         <dt>{label}</dt>
         <dd>{tone ? <BentoState tone={tone}>{value}</BentoState> : value}</dd>
      </div>
   );
}

/**
 * Their open loans: what is left, when it is due, whose money it is, and whether it counts in "Late right now".
 * Changing the last one only changes the team's late numbers: the loan and its reminders stay as they are.
 */
function OpenLoans({
   loans,
   onMark
}: {
   loans: readonly OpenLoan[];
   onMark?: (loanId: string, kind: NotCountedKind | null) => Promise<unknown>;
}) {
   const [saving, setSaving] = useState('');
   const now = Date.now();
   return (
      <section className="bento-mg-part" data-testid="manage-loans">
         <h4>Open loans</h4>
         <ul className="bento-mg-loans">
            {loans.map((loan) => {
               const due =
                  loan.days < 0
                     ? `${-loan.days} ${loan.days === -1 ? 'day' : 'days'} late`
                     : `due ${shortDate(loan.date, now, true) ?? 'soon'}`;
               return (
                  <li key={loan.id}>
                     <span>
                        <b className="bento-num">{formatMoney(loan.left)}</b> left, {due}
                        {loan.money ? <span title={MONEY_VIEW[loan.money].title}> · {MONEY_VIEW[loan.money].label}</span> : null}
                     </span>
                     {onMark ? (
                        <label>
                           Overdue counts and call lists
                           <select
                              className="bento-field"
                              disabled={saving === loan.id}
                              onChange={(event) => {
                                 setSaving(loan.id);
                                 void onMark(loan.id, (event.target.value || null) as NotCountedKind | null).finally(() => setSaving(''));
                              }}
                              value={loan.notCounted ?? ''}
                           >
                              <option value="">Counted</option>
                              {NOT_COUNTED_KINDS.map((kind) => (
                                 <option key={kind} value={kind}>
                                    Not counted: {NOT_COUNTED_VIEW[kind].words}
                                 </option>
                              ))}
                           </select>
                        </label>
                     ) : loan.notCounted ? (
                        <span title={NOT_COUNTED_VIEW[loan.notCounted].title}>Not counted: {NOT_COUNTED_VIEW[loan.notCounted].words}</span>
                     ) : null}
                  </li>
               );
            })}
         </ul>
      </section>
   );
}

const NO_LOANS: readonly OpenLoan[] = [];

/** A part that is only loaded once it is opened. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
   const [opened, setOpened] = useState(false);
   return (
      <details className="bento-mg-fold" onToggle={(event) => event.currentTarget.open && setOpened(true)}>
         <summary>{title}</summary>
         {opened ? <div className="bento-mg-loaded">{children}</div> : null}
      </details>
   );
}

export default function ManagePanel({
   user,
   scores,
   aiRead,
   age,
   plan,
   loans = NO_LOANS,
   onMarkLoan,
   handleWatchlistUser,
   handleClearRestriction,
   handleBanUser,
   handleResetMfa
}: ManagePanelHandlers & {
   user: AdminDirectoryUser;
   scores: DirectoryScores;
   aiRead: AiRead | undefined;
   age: ListAge | undefined;
   plan?: OldLoanPlanRow;
   /** Their open loans, for the "Open loans" part. */
   loans?: readonly OpenLoan[];
   /** Mark one loan as not counted in the overdue counts and call lists, or (null) count it again. */
   onMarkLoan?: (loanId: string, kind: NotCountedKind | null) => Promise<unknown>;
}) {
   const row = scores.ready && !scores.failed ? scores.stored.get(user.id) : undefined;
   const verdict = riskVerdict(row);
   const status = statusView(user);
   const risk = riskTone(user);
   const ageShown = age ? ageText(age) : null;
   const banned = user.account_status === 'banned';
   return (
      <>
         <div className="bento-mg-top">
            <BentoState pill tone={status.tone}>
               {status.label}
            </BentoState>
            <BentoState tone={user.messenger_verified_at ? 'good' : 'plain'}>
               {user.messenger_verified_at ? 'Facebook linked' : 'No Facebook'}
            </BentoState>
            {user.restriction ? (
               <BentoState tone={user.restriction.status === 'banned' ? 'bad' : 'warn'}>Admin: {user.restriction.status}</BentoState>
            ) : null}
         </div>
         {plan ? (
            <p className="ph-no-capture" data-clarity-mask="true" data-testid="manage-plan">
               <b>Mahjid program:</b> {planState(plan).text}.{' '}
               <Link className="bento-link" to="/admin/old-loan-plans">
                  Open the program
               </Link>
            </p>
         ) : null}
         {aiRead?.who ? <p className="bento-mg-who">{aiRead.who}</p> : null}
         <p className="bento-mg-contact">
            {ageShown ? (
               <span data-testid="row-age" title={ageShown.title}>
                  Age {ageShown.text}
               </span>
            ) : null}
            <span>@{user.username}</span>
            <span>{user.email ?? 'No email'}</span>
            <span>Joined {formatDate(user.created_at)}</span>
            {user.countryIso ? (
               <span>
                  {countryLabel(user.countryIso)}
                  {user.city ? ` (${user.city})` : ''}
               </span>
            ) : null}
         </p>

         {showsNumbers(user) && scores.ready && !scores.failed ? (
            <section className="bento-mg-part" data-verdict={verdict}>
               <h4>
                  Checks
                  {row ? (
                     <BentoState pill tone={VERDICT_VIEW[verdict].tone}>
                        {VERDICT_VIEW[verdict].label}
                     </BentoState>
                  ) : null}
               </h4>
               <DirectoryScoreStrip aiAmbition={ambitionIsAi(row, aiRead)} scores={scores} user={user} />
            </section>
         ) : null}

         {loans.length ? <OpenLoans loans={loans} onMark={onMarkLoan} /> : null}
         {user.borrowedLoanCount && !plan ? <ScammedMark userId={user.id} /> : null}

         <section className="bento-mg-part">
            <h4>Decide</h4>
            <DirectoryApprovalControl user={user} />
            <DirectoryCreditLevelControl user={user} />
            <div className="bento-mg-acts">
               <Link className="bento-btn" to={`/admin/calls?sheet=${user.id}`}>
                  Call sheet
               </Link>
               <button className="bento-btn" onClick={() => handleWatchlistUser(user, 'watchlist')} type="button">
                  Watchlist
               </button>
               <button className="bento-btn" onClick={() => handleClearRestriction(user)} type="button">
                  Clear restriction
               </button>
               <button className="bento-btn" onClick={() => handleResetMfa(user)} type="button">
                  Reset 2FA
               </button>
               <button className="bento-btn" data-kind="bad" onClick={() => handleWatchlistUser(user, 'ban_review')} type="button">
                  Flag ban review
               </button>
               <button className="bento-btn" data-kind="bad" disabled={banned} onClick={() => handleBanUser(user)} type="button">
                  {banned ? 'Banned' : 'Ban'}
               </button>
            </div>
            <details className="bento-mg-fold">
               <summary>What these buttons do</summary>
               <p>
                  Ban is the one-step ban: account, Didit block, KYC blacklist, open requests deleted, and a message to the user. Flag ban
                  review does not ban anyone. It records an admin review item only. Reset 2FA removes every authenticator or passkey this
                  user has enrolled. Use it when they are locked out.
               </p>
            </details>
         </section>

         <section className="bento-mg-part">
            <h4>Account</h4>
            <dl className="bento-mg-facts">
               <Fact label="Role" value={roleLabel(user.user_role)} />
               <Fact label="Account" tone={user.account_status === 'active' ? 'good' : 'bad'} value={user.account_status} />
               <Fact label="Account risk" tone={risk === 'low' ? 'good' : risk === 'high' ? 'bad' : 'warn'} value={risk} />
               <Fact
                  label="Wallet"
                  value={
                     user.wallet_address
                        ? `${shortWallet(user.wallet_address)}, ${walletLabel(user)}${user.wallet_chain_id ? `, chain ${user.wallet_chain_id}` : ''}`
                        : 'No wallet saved'
                  }
               />
               <Fact label="Borrowed loans" value={`${user.borrowedLoanCount} total, ${formatMoney(user.totalBorrowedAmount)}`} />
               <Fact label="Active loans" tone={user.activeLoanCount > 2 ? 'warn' : undefined} value={user.activeLoanCount} />
               <Fact label="Paid loans" value={`${user.paidLoanCount} paid, ${formatMoney(user.totalRepaidAmount)}`} />
               <Fact label="Overdue loans" tone={user.overdueLoanCount > 0 ? 'bad' : undefined} value={user.overdueLoanCount} />
               <Fact label="Still owed" value={formatMoney(user.outstandingDue)} />
               <Fact label="Open requests" value={user.openRequestCount} />
               <Fact label="Credit metrics" value={`CS ${user.cs ?? 0}, MAL ${user.mal ?? 0}, NAL ${user.nal ?? 0}`} />
               <Fact
                  label="IOU balance"
                  value={
                     hasPositivePoints(user.pointsTotal)
                        ? `${formatPointsMajor(user.pointsTotal)}, ${user.pointEventCount} recent events, updated ${formatDate(user.pointsUpdatedAt)}`
                        : 'None'
                  }
               />
               <Fact label="Lender activity" value={`${user.lentLoanCount} funded`} />
               <Fact label="Last loan activity" value={formatDate(user.lastLoanAt ?? user.updated_at)} />
               <Fact label="Admin note" value={user.restriction?.admin_note ?? 'None'} />
            </dl>
         </section>

         <Fold title="Everything they sent">
            <ProofHistory userId={user.id} />
         </Fold>
         <Fold title="History">
            <BorrowerTimeline userId={user.id} />
         </Fold>
      </>
   );
}
