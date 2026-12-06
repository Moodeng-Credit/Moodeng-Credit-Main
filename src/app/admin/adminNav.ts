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
   | 'ai-brain'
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
   | 'test-lab'
   | 'progress'
   | 'demo-platform'
   | 'demo-b2c-dashboard'
   | 'demo-b2c-assets';

export type NavGroup = { id: string; label: string; items: Array<{ id: AdminTab; label: string }> };

// Seven areas in the sidebar, named by the job, each dropping down to its tools. Inside an area the tools
// used every day come first (ordered by 60 days of admin page views, 2026-12-07); rarely opened ones and
// the old demos sit in "Other tools". Tab ids — and so /admin/:tab URLs — are unchanged, so old links
// still land on the right tool.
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
         { id: 'calls', label: 'Call approvals' },
         { id: 'pre-screening', label: 'Pre-screening' },
         { id: 'income-docs', label: 'Income docs' },
         { id: 'fillout', label: 'Call sheets' },
         { id: 'waiting-to-book', label: 'Waiting to book' },
         { id: 'proof-requests', label: 'Proof requests' },
         { id: 'income-checks', label: 'Income check' },
         { id: 'calendar', label: 'Calendar' },
         { id: 'rejected', label: 'Rejected' }
      ]
   },
   {
      id: 'money',
      label: 'Money',
      items: [
         { id: 'loans', label: 'All loans' },
         { id: 'requests', label: 'Requests' },
         { id: 'coming-due', label: 'Coming due' },
         { id: 'defaults', label: 'Overdue' },
         { id: 'credit-line', label: 'Credit line' },
         { id: 'bills', label: 'Bills' },
         { id: 'extensions', label: 'Extensions' },
         { id: 'refunds', label: 'Refunds' },
         { id: 'next-loans', label: 'Repaid → next loan' },
         { id: 'real-cost', label: 'Borrower real cost' },
         { id: 'credit-line-cost', label: 'Credit line real cost' }
      ]
   },
   {
      id: 'people',
      label: 'People',
      items: [
         { id: 'users', label: 'Directory' },
         { id: 'whatsapp', label: 'WhatsApp' },
         { id: 'chat', label: 'Live chat' },
         { id: 'borrower-contacts', label: 'Borrower contacts' },
         { id: 'email', label: 'Email users' },
         { id: 'campaigns', label: 'Campaigns' }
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
         { id: 'referrals', label: 'Referrals' },
         { id: 'affiliates', label: 'Affiliate payouts' },
         { id: 'audience', label: 'Audience' },
         { id: 'borrower-profile', label: 'Borrower profile' },
         { id: 'marketing', label: 'Marketing' },
         { id: 'signups', label: 'Sign-up sources' },
         { id: 'post-links', label: 'Post links' },
         { id: 'analytics', label: 'Analytics' },
         { id: 'ux-health', label: 'UX health' }
      ]
   },
   {
      id: 'other',
      label: 'Other tools',
      items: [
         { id: 'test-lab', label: 'Test lab' },
         { id: 'progress', label: 'Progress' },
         { id: 'relay', label: 'Liquidity Relay' },
         { id: 'on-chain', label: 'On-chain' },
         { id: 'points', label: 'IOU points' },
         { id: 'trust-points', label: 'Pandesal points' },
         { id: 'demo-platform', label: 'B2B demo' },
         { id: 'demo-b2c-dashboard', label: 'B2C dashboard demo' },
         { id: 'demo-b2c-assets', label: 'B2C asset pack' }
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
   'ai-brain',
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
   'test-lab',
   'progress',
   'demo-platform',
   'demo-b2c-dashboard',
   'demo-b2c-assets'
];

export function isAdminTab(value: string): value is AdminTab {
   return (ALL_ADMIN_TABS as readonly string[]).includes(value);
}
