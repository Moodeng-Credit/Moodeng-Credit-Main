// The admin panel's navigation: every tab (each is an /admin/:tab URL) and the sidebar areas that
// group them. Kept out of page.tsx so tests can check every tab stays reachable.

export type AdminTab =
   | 'home'
   | 'users'
   | 'credit-line'
   | 'real-cost'
   | 'credit-line-cost'
   | 'marketing'
   | 'signups'
   | 'audience'
   | 'borrower-profile'
   | 'post-links'
   | 'calls'
   | 'call-today'
   | 'waiting-to-book'
   | 'rejected'
   | 'fillout'
   | 'calendar'
   | 'analytics'
   | 'ux-health'
   | 'on-chain'
   | 'loans'
   | 'coming-due'
   | 'extensions'
   | 'agencies'
   | 'old-loan-plans'
   | 'points'
   | 'trust-points'
   | 'defaults'
   | 'requests'
   | 'next-loans'
   | 'refunds'
   | 'risk'
   | 'self-lending'
   | 'mule-risk'
   | 'income-docs'
   | 'pre-screening'
   | 'new-applicants'
   | 'stuck'
   | 'ai-brain'
   | 'ai-rules'
   | 'income-checks'
   | 'proof-requests'
   | 'referrals'
   | 'affiliates'
   | 'bills'
   | 'borrower-contacts'
   | 'email'
   | 'campaigns'
   | 'chat'
   | 'whatsapp'
   | 'relay'
   | 'payout-wallet'
   | 'test-lab'
   | 'progress'
   | 'demo-platform'
   | 'demo-b2c-dashboard'
   | 'demo-b2c-assets';

export type NavItem = { id: AdminTab; label: string; section?: string };
export type NavGroup = { id: string; label: string; items: NavItem[] };

// Seven areas in the sidebar, named by the job, each dropping down to its tools. Inside an area the tools
// sit under short headings (what you do with them), daily ones first; rarely opened ones and the old
// demos sit in "Other tools". Tab ids — and so /admin/:tab URLs — are unchanged, so old links still land
// on the right tool.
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
         { id: 'calls', label: 'Call approvals', section: 'Decide' },
         { id: 'new-applicants', label: 'New applicants', section: 'Decide' },
         { id: 'stuck', label: 'Stuck people', section: 'Decide' },
         { id: 'pre-screening', label: 'Pre-screening', section: 'Decide' },
         { id: 'income-docs', label: 'Income docs', section: 'Decide' },
         { id: 'ai-rules', label: 'AI rules', section: 'Decide' },
         { id: 'fillout', label: 'Call sheets', section: 'Calls' },
         { id: 'waiting-to-book', label: 'Waiting to book', section: 'Calls' },
         { id: 'calendar', label: 'Calendar', section: 'Calls' },
         { id: 'proof-requests', label: 'Proof requests', section: 'Checks' },
         { id: 'income-checks', label: 'Income check', section: 'Checks' },
         { id: 'rejected', label: 'Rejected', section: 'Checks' }
      ]
   },
   {
      id: 'money',
      label: 'Money',
      items: [
         { id: 'loans', label: 'All loans', section: 'Loans' },
         { id: 'requests', label: 'Requests', section: 'Loans' },
         { id: 'coming-due', label: 'Coming due', section: 'Loans' },
         { id: 'defaults', label: 'Overdue', section: 'Loans' },
         { id: 'call-today', label: 'Call today', section: 'Loans' },
         { id: 'extensions', label: 'Extensions', section: 'Loans' },
         { id: 'agencies', label: 'Agencies', section: 'Loans' },
         { id: 'old-loan-plans', label: 'Mahjid program', section: 'Loans' },
         { id: 'refunds', label: 'Refunds', section: 'Loans' },
         { id: 'credit-line', label: 'Credit line', section: 'We owe' },
         { id: 'bills', label: 'Bills', section: 'We owe' },
         { id: 'next-loans', label: 'Repaid → next loan', section: 'Reports' },
         { id: 'real-cost', label: 'Borrower real cost', section: 'Reports' },
         { id: 'credit-line-cost', label: 'Credit line real cost', section: 'Reports' }
      ]
   },
   {
      id: 'people',
      label: 'People',
      items: [
         { id: 'users', label: 'Directory', section: 'Find' },
         { id: 'whatsapp', label: 'WhatsApp', section: 'Talk' },
         { id: 'chat', label: 'Live chat', section: 'Talk' },
         { id: 'borrower-contacts', label: 'Borrower contacts', section: 'Talk' },
         { id: 'email', label: 'Email users', section: 'Talk' },
         { id: 'campaigns', label: 'Campaigns', section: 'Talk' }
      ]
   },
   {
      id: 'risk',
      label: 'Risk',
      items: [
         { id: 'risk', label: 'Assessment' },
         { id: 'mule-risk', label: 'Mule risk' },
         { id: 'self-lending', label: 'Self-lending' },
         { id: 'ai-brain', label: 'AI brain' }
      ]
   },
   {
      id: 'growth',
      label: 'Growth',
      items: [
         { id: 'referrals', label: 'Referrals', section: 'Partners' },
         { id: 'affiliates', label: 'Affiliate payouts', section: 'Partners' },
         { id: 'audience', label: 'Audience', section: 'Who signs up' },
         { id: 'borrower-profile', label: 'Borrower profile', section: 'Who signs up' },
         { id: 'signups', label: 'Sign-up sources', section: 'Who signs up' },
         { id: 'marketing', label: 'Marketing', section: 'Marketing' },
         { id: 'post-links', label: 'Post links', section: 'Marketing' },
         { id: 'analytics', label: 'Analytics', section: 'Marketing' },
         { id: 'ux-health', label: 'UX health', section: 'Marketing' }
      ]
   },
   {
      id: 'other',
      label: 'Other tools',
      items: [
         { id: 'test-lab', label: 'Test lab', section: 'Tools' },
         { id: 'progress', label: 'Progress', section: 'Tools' },
         { id: 'relay', label: 'Liquidity Relay', section: 'Tools' },
         { id: 'payout-wallet', label: 'Indonesia payout wallet', section: 'Tools' },
         { id: 'on-chain', label: 'On-chain', section: 'Tools' },
         { id: 'points', label: 'IOU points', section: 'Points' },
         { id: 'trust-points', label: 'Pandesal points', section: 'Points' },
         { id: 'demo-platform', label: 'B2B demo', section: 'Demos' },
         { id: 'demo-b2c-dashboard', label: 'B2C dashboard demo', section: 'Demos' },
         { id: 'demo-b2c-assets', label: 'B2C asset pack', section: 'Demos' }
      ]
   }
];

export const ALL_ADMIN_TABS: readonly AdminTab[] = [
   'home',
   'users',
   'credit-line',
   'real-cost',
   'credit-line-cost',
   'marketing',
   'calls',
   'call-today',
   'waiting-to-book',
   'rejected',
   'fillout',
   'calendar',
   'signups',
   'audience',
   'borrower-profile',
   'post-links',
   'analytics',
   'ux-health',
   'on-chain',
   'loans',
   'coming-due',
   'extensions',
   'agencies',
   'old-loan-plans',
   'points',
   'trust-points',
   'defaults',
   'requests',
   'next-loans',
   'refunds',
   'risk',
   'self-lending',
   'mule-risk',
   'income-docs',
   'pre-screening',
   'new-applicants',
   'stuck',
   'ai-brain',
   'ai-rules',
   'income-checks',
   'proof-requests',
   'referrals',
   'affiliates',
   'bills',
   'borrower-contacts',
   'email',
   'campaigns',
   'chat',
   'whatsapp',
   'relay',
   'payout-wallet',
   'test-lab',
   'progress',
   'demo-platform',
   'demo-b2c-dashboard',
   'demo-b2c-assets'
];

export function isAdminTab(value: string): value is AdminTab {
   return (ALL_ADMIN_TABS as readonly string[]).includes(value);
}
