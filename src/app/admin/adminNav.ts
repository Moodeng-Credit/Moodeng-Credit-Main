// The admin panel's navigation: every tab (each is an /admin/:tab URL) and the sidebar areas that
// group them. Kept out of page.tsx so tests can check every tab stays reachable.

export type AdminTab =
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
   | 'pricing'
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
   | 'grab-vouchers'
   | 'spin-wheel'
   | 'borrower-contacts'
   | 'email'
   | 'campaigns'
   | 'notifications'
   | 'chat'
   | 'whatsapp'
   | 'relay'
   | 'test-lab'
   | 'progress'
   | 'demo-platform'
   | 'demo-b2c-dashboard'
   | 'demo-b2c-assets'
   | 'demo-monday'
   | 'demo-map'
   | 'demo-console'
   | 'demo-spec';

export type NavGroup = { id: string; label: string; items: Array<{ id: AdminTab; label: string }> };

// Seven areas in the sidebar; each area's tools are sub-tabs along the top of the page (Stripe-style).
// Tab ids — and so /admin/:tab URLs — are unchanged, so old links still land on the right tool.
export const navGroups: NavGroup[] = [
   {
      id: 'people',
      label: 'People',
      items: [
         { id: 'users', label: 'Directory' },
         { id: 'calls', label: 'Call approvals' },
         { id: 'waiting-to-book', label: 'Waiting to book' },
         { id: 'rejected', label: 'Rejected' },
         { id: 'proof-requests', label: 'Proof requests' },
         { id: 'fillout', label: 'Fillout' },
         { id: 'borrower-contacts', label: 'Borrower contacts' },
         { id: 'email', label: 'Email users' },
         { id: 'campaigns', label: 'Campaigns' }
      ]
   },
   {
      id: 'loans',
      label: 'Loans',
      items: [
         { id: 'loans', label: 'All loans' },
         { id: 'requests', label: 'Requests' },
         { id: 'next-loans', label: 'Repaid → next loan' },
         { id: 'coming-due', label: 'Coming due' },
         { id: 'extensions', label: 'Extensions' },
         { id: 'refunds', label: 'Refunds' },
         { id: 'defaults', label: 'Defaults' },
         { id: 'pricing', label: 'Pricing' }
      ]
   },
   {
      id: 'finance',
      label: 'Finance',
      items: [
         { id: 'bills', label: 'Bills' },
         { id: 'credit-line', label: 'Credit line' },
         { id: 'real-cost', label: 'Borrower real cost' },
         { id: 'credit-line-cost', label: 'Credit line real cost' }
      ]
   },
   {
      id: 'risk',
      label: 'Risk',
      items: [
         { id: 'risk', label: 'Assessment' },
         { id: 'self-lending', label: 'Self-lending' },
         { id: 'mule-risk', label: 'Mule risk' },
         { id: 'income-docs', label: 'Income docs' },
         { id: 'pre-screening', label: 'Pre-screening' },
         { id: 'ai-brain', label: 'AI brain' },
         { id: 'income-checks', label: 'Income check' }
      ]
   },
   {
      id: 'growth',
      label: 'Growth',
      items: [
         { id: 'marketing', label: 'Marketing' },
         { id: 'signups', label: 'Sign-up sources' },
         { id: 'borrower-profile', label: 'Borrower profile' },
         { id: 'post-links', label: 'Post links' },
         { id: 'audience', label: 'Audience' },
         { id: 'analytics', label: 'Analytics' },
         { id: 'ux-health', label: 'UX health' },
         { id: 'on-chain', label: 'On-chain' },
         { id: 'referrals', label: 'Referrals' },
         { id: 'affiliates', label: 'Affiliate payouts' },
         { id: 'grab-vouchers', label: 'Food vouchers' },
         { id: 'spin-wheel', label: 'Spin wheel' },
         { id: 'notifications', label: 'Notifications' },
         { id: 'points', label: 'IOU points' },
         { id: 'trust-points', label: 'Pandesal points' }
      ]
   },
   {
      id: 'support',
      label: 'Support',
      items: [
         { id: 'chat', label: 'Live chat' },
         { id: 'whatsapp', label: 'WhatsApp' },
         { id: 'calendar', label: 'Calendar' }
      ]
   },
   {
      id: 'more',
      label: 'More',
      items: [
         { id: 'progress', label: 'Progress' },
         { id: 'test-lab', label: 'Test lab' },
         { id: 'relay', label: 'Liquidity Relay' },
         { id: 'demo-platform', label: 'B2B demo' },
         { id: 'demo-b2c-dashboard', label: 'B2C dashboard demo' },
         { id: 'demo-b2c-assets', label: 'B2C asset pack' },
         { id: 'demo-monday', label: 'Old demo: Monday problem' },
         { id: 'demo-map', label: 'Old demo: Pool map' },
         { id: 'demo-console', label: 'Old demo: Facility console' },
         { id: 'demo-spec', label: 'Old demo: Build spec' }
      ]
   }
];

export const ALL_ADMIN_TABS: readonly AdminTab[] = [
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
   'pricing',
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
   'grab-vouchers',
   'spin-wheel',
   'borrower-contacts',
   'email',
   'campaigns',
   'notifications',
   'chat',
   'whatsapp',
   'relay',
   'test-lab',
   'progress',
   'demo-platform',
   'demo-b2c-dashboard',
   'demo-b2c-assets',
   'demo-monday',
   'demo-map',
   'demo-console',
   'demo-spec'
];

export function isAdminTab(value: string): value is AdminTab {
   return (ALL_ADMIN_TABS as readonly string[]).includes(value);
}
