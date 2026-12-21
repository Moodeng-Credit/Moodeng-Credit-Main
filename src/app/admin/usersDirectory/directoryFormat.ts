import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { formatPointsMajor } from '@/shared/points';

// Small formatting helpers shared by the admin page (src/app/admin/page.tsx) and the Users list
// (usersDirectory/). Moved here unchanged from page.tsx so the Users list and its Manage panel could leave that file.

export function badgeTone(value: string) {
   if (['banned', 'blocked', 'deleted', 'high', 'overdue', 'needs_review'].includes(value)) return 'bg-red-900/50 text-red-300';
   if (['watchlist', 'reported', 'duplicate', 'medium', 'Partial'].includes(value)) return 'bg-amber-900/50 text-amber-300';
   if (['active', 'kept', 'low', 'Paid', 'ACTIVE'].includes(value)) return 'bg-emerald-900/50 text-emerald-300';
   if (['lender', 'Lent'].includes(value)) return 'bg-blue-900/50 text-blue-300';
   return 'bg-purple-900/50 text-purple-300';
}

export function formatMoney(value: number | null | undefined) {
   const amount = Number(value ?? 0);
   return amount.toLocaleString(undefined, {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
   });
}

export function formatDate(value: string | null | undefined) {
   if (!value) return 'No date';
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return 'No date';
   return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function shortWallet(wallet: string | null | undefined) {
   if (!wallet) return 'No wallet';
   if (wallet.length <= 14) return wallet;
   return `${wallet.slice(0, 6)}...${wallet.slice(-4)}`;
}

export function walletLabel(user: AdminDirectoryUser) {
   if (!user.wallet_address) return 'No wallet saved';
   return user.wallet_provider ?? user.wallet_connector_name ?? 'Wallet saved';
}

export function statusTone(user: AdminDirectoryUser): 'danger' | 'warning' | 'success' | 'default' {
   if (user.account_status === 'banned' || user.restriction?.status === 'banned') return 'danger';
   if (user.account_status === 'blocked' || user.restriction?.status === 'watchlist') return 'warning';
   return 'success';
}

export function riskTone(user: AdminDirectoryUser) {
   if (user.restriction?.status === 'banned' || user.account_status === 'banned') return 'high';
   if (user.overdueLoanCount > 0 || user.restriction?.status === 'watchlist' || user.account_status === 'blocked') return 'high';
   return user.riskProfile?.risk_level ?? 'low';
}

const countryNames = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

export function countryLabel(iso: string) {
   const flag = iso.length === 2 ? String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
   let name = iso;
   try {
      name = countryNames?.of(iso.toUpperCase()) ?? iso;
   } catch {
      // Unknown region code — fall back to the raw ISO code.
   }
   return `${flag} ${name}`.trim();
}

// A user is verified if they passed EITHER identity method — World ID (legacy)
// or Didit (current KYC). Checking only is_world_id showed Didit-verified users
// as "not verified".
export function isUserVerified(user: { is_world_id?: string | null; is_didit?: string | null } | null | undefined) {
   return user?.is_world_id === 'ACTIVE' || user?.is_didit === 'ACTIVE';
}

export function roleLabel(role: AdminDirectoryUser['user_role']) {
   return role === 'unset' ? 'no role' : role;
}

export function hasPositivePoints(points: number | string) {
   return Number(formatPointsMajor(points)) > 0;
}
