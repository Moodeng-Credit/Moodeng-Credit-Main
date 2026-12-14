import { Link } from 'react-router-dom';

import { BorrowerTimeline } from '@/app/admin/AdminHistory';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import DirectoryApprovalControl from '@/app/admin/DirectoryApprovalControl';
import DirectoryCreditLevelControl from '@/app/admin/DirectoryCreditLevelControl';
import ProofHistory from '@/app/admin/ProofHistory';
import { Badge, DirectoryMetric } from '@/app/admin/usersDirectory/DirectoryBits';
import {
   countryLabel,
   formatDate,
   formatMoney,
   hasPositivePoints,
   riskTone,
   roleLabel,
   shortWallet,
   statusTone,
   walletLabel
} from '@/app/admin/usersDirectory/directoryFormat';
import { formatPointsMajor } from '@/shared/points';

// Admin → Users → a person's "Manage ▾" panel. Moved unchanged from page.tsx (2026-12-13 Users redesign): the
// JSX below is the same as it was there; page.tsx still owns what the buttons do and passes those handlers in.

export interface ManagePanelHandlers {
   handleWatchlistUser: (user: AdminDirectoryUser, severity: 'watchlist' | 'ban_review') => unknown;
   handleClearRestriction: (user: AdminDirectoryUser) => unknown;
   handleBanUser: (user: AdminDirectoryUser) => unknown;
   handleResetMfa: (user: AdminDirectoryUser) => unknown;
}

export default function ManagePanel({
   user,
   handleWatchlistUser,
   handleClearRestriction,
   handleBanUser,
   handleResetMfa
}: ManagePanelHandlers & { user: AdminDirectoryUser }) {
   return (
      <div className="border-t border-[#2a1453] bg-[#241044] p-5">
         <div className="flex flex-wrap gap-2">
            <Badge tone={user.user_role}>{roleLabel(user.user_role)}</Badge>
            <Badge tone={user.account_status}>{user.account_status}</Badge>
            <Badge tone={riskTone(user)}>{riskTone(user)} risk</Badge>
            <Badge tone={user.messenger_verified_at ? 'ACTIVE' : 'INACTIVE'}>
               {user.messenger_verified_at ? 'facebook linked' : 'no facebook'}
            </Badge>
            {user.restriction ? <Badge tone={user.restriction.status}>admin {user.restriction.status}</Badge> : null}
         </div>
         <p className="mt-3 break-all text-base text-[#a89bb8]">
            @{user.username} · {user.email ?? 'No email'} · {walletLabel(user)} · joined {formatDate(user.created_at)}
            {user.countryIso ? ` · ${countryLabel(user.countryIso)}${user.city ? ` (${user.city})` : ''}` : ''}
         </p>
         <DirectoryApprovalControl user={user} />
         <DirectoryCreditLevelControl user={user} />
         <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5">
            <DirectoryMetric label="Account" value={user.restriction?.status ?? user.account_status} tone={statusTone(user)} />
            <DirectoryMetric
               label="Wallet"
               value={`${shortWallet(user.wallet_address)} · ${user.wallet_chain_id ? `chain ${user.wallet_chain_id}` : walletLabel(user)}`}
               tone={user.wallet_address ? 'success' : 'warning'}
            />
            <DirectoryMetric label="Borrowed loans" value={`${user.borrowedLoanCount} total · ${formatMoney(user.totalBorrowedAmount)}`} />
            <DirectoryMetric label="Active loans" value={user.activeLoanCount} tone={user.activeLoanCount > 2 ? 'warning' : 'default'} />
            <DirectoryMetric
               label="Paid loans"
               value={`${user.paidLoanCount} paid · ${formatMoney(user.totalRepaidAmount)}`}
               tone={user.paidLoanCount > 0 ? 'success' : 'default'}
            />
            <DirectoryMetric label="Overdue loans" value={user.overdueLoanCount} tone={user.overdueLoanCount > 0 ? 'danger' : 'success'} />
            <DirectoryMetric
               label="Outstanding"
               value={formatMoney(user.outstandingDue)}
               tone={user.outstandingDue > 0 ? 'warning' : 'success'}
            />
            <DirectoryMetric label="Open requests" value={user.openRequestCount} />
            <DirectoryMetric label="Credit metrics" value={`CS ${user.cs ?? 0} · MAL ${user.mal ?? 0} · NAL ${user.nal ?? 0}`} />
            <DirectoryMetric
               label="IOU balance"
               value={formatPointsMajor(user.pointsTotal)}
               tone={hasPositivePoints(user.pointsTotal) ? 'success' : 'default'}
            />
            <DirectoryMetric label="Lender activity" value={`${user.lentLoanCount} funded`} />
            <DirectoryMetric label="Last loan activity" value={formatDate(user.lastLoanAt ?? user.updated_at)} />
         </div>
         <p className="mt-3 text-sm font-bold text-[#a89bb8]">
            Admin note: {user.restriction?.admin_note ?? 'none'} · IOU: {user.pointEventCount} recent events, updated{' '}
            {formatDate(user.pointsUpdatedAt)}
         </p>
         <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Link
               to={`/admin/user/${user.id}`}
               className="rounded-2xl bg-[#34234f] px-5 py-4 text-center text-xl font-black text-white no-underline"
            >
               👤 Full account
            </Link>
            <Link
               to={`/admin/calls?sheet=${user.id}`}
               className="rounded-2xl bg-[#34234f] px-5 py-4 text-center text-xl font-black text-white no-underline"
            >
               📋 Call sheet
            </Link>
            <button
               type="button"
               onClick={() => handleWatchlistUser(user, 'watchlist')}
               className="rounded-2xl bg-amber-500 px-5 py-4 text-xl font-black text-white"
            >
               Watchlist
            </button>
            <button
               type="button"
               onClick={() => handleWatchlistUser(user, 'ban_review')}
               className="rounded-2xl bg-red-600 px-5 py-4 text-xl font-black text-white"
            >
               Flag ban review
            </button>
            <button
               type="button"
               onClick={() => handleClearRestriction(user)}
               className="rounded-2xl bg-emerald-600 px-5 py-4 text-xl font-black text-white"
            >
               Clear restriction
            </button>
            <button
               type="button"
               onClick={() => handleBanUser(user)}
               disabled={user.account_status === 'banned'}
               className="rounded-2xl bg-red-800 px-5 py-4 text-xl font-black text-white disabled:opacity-40"
            >
               {user.account_status === 'banned' ? 'Banned' : 'Ban'}
            </button>
            <button
               type="button"
               onClick={() => handleResetMfa(user)}
               className="rounded-2xl bg-sky-600 px-5 py-4 text-xl font-black text-white"
            >
               Reset 2FA
            </button>
         </div>
         <details className="mt-3 text-sm font-bold text-[#a89bb8]">
            <summary className="cursor-pointer font-black">What these buttons do</summary>
            <p className="mt-2">
               Ban is the one-step ban: account, Didit block, KYC blacklist, open requests deleted, and a message to the user. Flag ban
               review does not ban anyone. It records an admin review item only. Reset 2FA removes every authenticator/passkey factor this
               user has enrolled — use it when they're locked out.
            </p>
         </details>
         <div className="mt-5">
            <ProofHistory userId={user.id} />
         </div>
         <BorrowerTimeline userId={user.id} />
      </div>
   );
}
