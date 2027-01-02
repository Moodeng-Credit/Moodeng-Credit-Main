// The admin panel's navigation: every page (each is an /admin/:tab URL), the few sidebar areas that group the
// ones used every day, and the rarely used tools that live on the "All tools" page instead of the menu.
// Kept out of page.tsx so tests can check every page stays reachable and every old link still lands somewhere.
//
// 2026-12-25: 55 menu entries became 17. Sixty days of page views showed four pages take 82% of the use and
// fourteen were never opened. Pages nobody opened and that do nothing were removed; look-alikes were merged
// (five late-loan pages into Collect, three "who signs up" reports into one, two cost pages into one); tools
// that are rare but do something only they can do are one click away on All tools, and in the search.
import type { BentoIconName } from '@/app/admin/scorecard/BentoIcon';

export type AdminTab =
   | 'home'
   // Approvals
   | 'calls'
   | 'requests'
   | 'new-applicants'
   | 'stuck'
   | 'pre-screening'
   | 'income-docs'
   | 'proof-requests'
   | 'rejected'
   | 'ai-rules'
   | 'claude-rules'
   // Money
   | 'collect'
   | 'loans'
   | 'old-loan-plans'
   | 'credit-line'
   | 'bills'
   | 'services'
   // People
   | 'users'
   | 'whatsapp'
   | 'team-notes'
   // All tools
   | 'tools'
   | 'agencies'
   | 'affiliates'
   | 'referrals'
   | 'real-cost'
   | 'relay'
   | 'payout-wallet'
   | 'pay-abroad'
   | 'email'
   | 'campaigns'
   | 'borrower-contacts'
   | 'post-links'
   | 'marketing'
   | 'ads'
   | 'self-lending'
   | 'risk'
   | 'income-checks'
   | 'claude-reads'
   | 'ai-brain'
   | 'test-lab'
   | 'audience'
   | 'next-loans'
   | 'fillout';

/** `hidden`: a real page with its own URL, found by search and listed on All tools, but not in the sidebar. */
export type NavItem = { id: AdminTab; label: string; section?: string; hidden?: true };
export type AreaId = 'home' | 'approvals' | 'money' | 'people' | 'other';
export type NavGroup = { id: AreaId; label: string; items: NavItem[] };

// Five areas, named by the job. Inside an area the pages sit under short headings, daily ones first.
// The last area is one page, All tools; its hidden items are what that page lists, grouped by `section`.
export const navGroups: NavGroup[] = [
   {
      id: 'home',
      label: 'Home',
      items: [{ id: 'home', label: 'Home' }]
   },
   {
      id: 'approvals',
      label: 'Approvals',
      items: [
         { id: 'calls', label: 'Calls', section: 'Decide' },
         { id: 'requests', label: 'Loan requests', section: 'Decide' },
         { id: 'new-applicants', label: 'New applicants', section: 'Decide' },
         { id: 'stuck', label: 'Stuck people', section: 'Decide' },
         { id: 'pre-screening', label: 'Pre-screenings', section: 'Papers' },
         { id: 'income-docs', label: 'Income papers', section: 'Papers' },
         { id: 'proof-requests', label: 'Proof requests', section: 'Papers' },
         { id: 'rejected', label: 'Rejected', section: 'Look back' },
         { id: 'ai-rules', label: 'AI rules', section: 'Look back' }
      ]
   },
   {
      id: 'money',
      label: 'Money',
      items: [
         { id: 'collect', label: 'Collect', section: 'Owed to us' },
         { id: 'loans', label: 'All loans', section: 'Owed to us' },
         { id: 'old-loan-plans', label: 'Mahjid program', section: 'Owed to us' },
         { id: 'credit-line', label: 'Credit line', section: 'We owe' },
         { id: 'bills', label: 'Bills', section: 'We owe' },
         { id: 'services', label: 'Paid services', section: 'We owe' }
      ]
   },
   {
      id: 'people',
      label: 'People',
      items: [
         { id: 'users', label: 'Users' },
         { id: 'whatsapp', label: 'WhatsApp' },
         { id: 'team-notes', label: 'Team notes' }
      ]
   },
   {
      id: 'other',
      label: 'All tools',
      items: [
         { id: 'tools', label: 'All tools' },
         { id: 'agencies', label: 'Agencies', section: 'Money', hidden: true },
         { id: 'affiliates', label: 'Affiliate payouts', section: 'Money', hidden: true },
         { id: 'referrals', label: 'Referrals and interest refunds', section: 'Money', hidden: true },
         { id: 'real-cost', label: 'What loans really cost', section: 'Money', hidden: true },
         { id: 'relay', label: 'Liquidity Relay', section: 'Money', hidden: true },
         { id: 'payout-wallet', label: 'Indonesia payout wallet', section: 'Money', hidden: true },
         { id: 'pay-abroad', label: 'Repay and cash out', section: 'Money', hidden: true },
         { id: 'email', label: 'Email people', section: 'Messages', hidden: true },
         { id: 'campaigns', label: 'Campaigns', section: 'Messages', hidden: true },
         { id: 'borrower-contacts', label: 'Borrower contacts', section: 'Messages', hidden: true },
         { id: 'post-links', label: 'Post links', section: 'Messages', hidden: true },
         { id: 'marketing', label: 'Marketing goal and spend', section: 'Messages', hidden: true },
         { id: 'self-lending', label: 'Fraud alerts', section: 'Checks', hidden: true },
         { id: 'risk', label: 'Risk profiles', section: 'Checks', hidden: true },
         { id: 'income-checks', label: 'Income check', section: 'Checks', hidden: true },
         { id: 'claude-reads', label: 'Claude’s answers', section: 'Checks', hidden: true },
         { id: 'claude-rules', label: 'Claude’s rules', section: 'Checks', hidden: true },
         { id: 'ai-brain', label: 'AI lessons', section: 'Checks', hidden: true },
         { id: 'test-lab', label: 'Test lab', section: 'Checks', hidden: true },
         { id: 'ads', label: 'Facebook ads', section: 'Reports', hidden: true },
         { id: 'audience', label: 'Who signs up', section: 'Reports', hidden: true },
         { id: 'next-loans', label: 'Repaid, then the next loan', section: 'Reports', hidden: true },
         { id: 'fillout', label: 'Call sheets, every form', section: 'Reports', hidden: true }
      ]
   }
];

/** The picture of each area in the menu. */
export const AREA_ICONS: Readonly<Record<AreaId, BentoIconName>> = {
   home: 'home',
   approvals: 'tick',
   money: 'pay',
   people: 'people',
   other: 'toolbox'
};

/** The picture of each page: in the menu, in the bar on top and on All tools. A new page must get one. */
export const ADMIN_ICONS: Readonly<Record<AdminTab, BentoIconName>> = {
   home: 'home',
   ads: 'bars',
   calls: 'phone',
   requests: 'mail',
   'new-applicants': 'newperson',
   stuck: 'hourglass',
   'pre-screening': 'video',
   'income-docs': 'payslip',
   'proof-requests': 'papers',
   // Not 'cross': that one is a plus, like a pharmacy's, and reads as "add" or "doctor".
   rejected: 'no',
   'ai-rules': 'robot',
   collect: 'basket',
   loans: 'loan',
   'old-loan-plans': 'handshake',
   'credit-line': 'card',
   bills: 'receipt',
   services: 'plug',
   users: 'idcard',
   whatsapp: 'chat',
   'team-notes': 'note',
   tools: 'toolbox',
   agencies: 'office',
   affiliates: 'megaphone',
   referrals: 'gift',
   'real-cost': 'scale',
   relay: 'loop',
   'payout-wallet': 'landing',
   'pay-abroad': 'rates',
   email: 'mail',
   campaigns: 'sent',
   'borrower-contacts': 'contacts',
   'post-links': 'link',
   marketing: 'target',
   'self-lending': 'siren',
   risk: 'gauge',
   'income-checks': 'look',
   'claude-reads': 'sparkle',
   'claude-rules': 'book',
   'ai-brain': 'bulb',
   'test-lab': 'flask',
   audience: 'pie',
   'next-loans': 'sprout',
   fillout: 'brief'
};

export const ALL_ADMIN_TABS: readonly AdminTab[] = navGroups.flatMap((group) => group.items.map((item) => item.id));

export function isAdminTab(value: string): value is AdminTab {
   return (ALL_ADMIN_TABS as readonly string[]).includes(value);
}

/** The path of a page. Home has one like every other page: bare /admin only forwards there (bareAdminTarget). */
export const adminTabPath = (tab: AdminTab): string => `/admin/${tab}`;

// Pages that are gone, and where their work lives now. An old link (a bookmark, a Telegram post, a browser's
// memory) lands on the new place instead of silently showing Home. The last lines were never pages; people type them.
export const RETIRED_TABS: Readonly<Record<string, string>> = {
   status: '/admin/services',
   subscriptions: '/admin/services',
   'coming-due': '/admin/collect',
   defaults: '/admin/collect',
   'call-today': '/admin/collect?view=calls',
   extensions: '/admin/collect?view=extend',
   refunds: '/admin/collect?view=refund',
   'waiting-to-book': '/admin/calls?view=waiting',
   calendar: '/admin/calls?view=hours',
   'credit-line-cost': '/admin/real-cost?scope=credit-line',
   'mule-risk': '/admin/self-lending',
   'facebook-ads': '/admin/ads',
   signups: '/admin/audience?view=sources',
   'borrower-profile': '/admin/audience?view=repay',
   points: '/admin/users',
   'trust-points': '/admin/users',
   chat: '/admin/tools',
   analytics: '/admin/tools',
   'ux-health': '/admin/tools',
   'on-chain': '/admin/tools',
   progress: '/admin/tools',
   'demo-platform': '/admin/tools',
   'demo-b2c-dashboard': '/admin/tools',
   'demo-b2c-assets': '/admin/tools',
   'grab-vouchers': '/admin/tools',
   'spin-wheel': '/admin/tools',
   'income-documents': '/admin/income-docs',
   call: '/admin/calls',
   people: '/admin/users',
   overdue: '/admin/collect',
   late: '/admin/collect'
};

/**
 * Where an old /admin/<tab> link goes now, keeping what came after the "?" (so /admin/refunds?q=ana still finds Ana).
 * Null for a page that still exists and for a name we never had.
 */
export function retiredTabTarget(tab: string | null | undefined, search: string = ''): string | null {
   if (!tab || isAdminTab(tab)) return null;
   const target = RETIRED_TABS[tab];
   if (!target) return null;
   const [path, own = ''] = target.split('?');
   const params = new URLSearchParams(own);
   for (const [key, value] of new URLSearchParams(search)) {
      if (!params.has(key)) params.append(key, value);
   }
   const query = params.toString();
   return query ? `${path}?${query}` : path;
}
