import { mostNeededLendingButtons } from '@/config/buttonConfig';
import type { ActionButtonConfig } from '@/types/actionButtonTypes';

export interface CardData {
   id: string;
   regionLabel: string;
   regionDetail: string;
   regionSymbols: {
      label: string;
      value: string;
      type?: 'image' | 'text';
   }[];
   title: string;
   titleColor: string;
   accentColor: string;
   accentSoftColor: string;
   mainNumber: string;
   mainNumberColor: string;
   subtitle?: string;
   features: {
      title: string;
      description: string;
   }[];
   opportunitySection: {
      title: string;
      titleColor: string;
      items: {
         title: string;
         description?: string;
      }[];
   };
   ctaButtonConfig?: ActionButtonConfig[];
}

export const mostNeededCards: CardData[] = [
   {
      id: 'overseas-filipinos',
      regionLabel: 'PH',
      regionDetail: 'where we start',
      regionSymbols: [{ label: 'Philippines', value: '🇵🇭' }],
      title: 'Workers in the Philippines',
      titleColor: 'text-emerald-500',
      accentColor: '#10b981',
      accentSoftColor: '#ecfdf5',
      mainNumber: 'First',
      mainNumberColor: 'text-zinc-900',
      subtitle: 'market',
      features: [
         {
            title: 'Waiting for payday',
            description: 'They have a job. Payday is days away or their pay is late, and a bill is due now.'
         },
         {
            title: 'Small urgent gaps',
            description: 'A loan may be for a bill, transport, family support, or a short emergency before payday.'
         },
         {
            title: 'A credit record to build',
            description: 'Every loan paid back adds to a record the borrower can share with a link.'
         }
      ],
      opportunitySection: {
         title: 'What moo-lenders fund',
         titleColor: 'text-emerald-500',
         items: [
            {
               title: 'USDC microloans',
               description: 'Small amounts. You see the expected payback and the date before you choose.'
            },
            {
               title: 'Real repayment history',
               description: 'Each repayment helps create a record the borrower can keep building.'
            }
         ]
      }
   },
   {
      id: 'world-id-corridors',
      regionLabel: 'ID',
      regionDetail: 'one-time check',
      regionSymbols: [{ label: 'ID card', value: '/icons/clay/id-checked.webp', type: 'image' }],
      title: 'One person, one account',
      titleColor: 'text-indigo-500',
      accentColor: '#6366f1',
      accentSoftColor: '#eef2ff',
      mainNumber: 'ID + selfie',
      mainNumberColor: 'text-zinc-900',
      features: [
         {
            title: 'Verified borrowers first',
            description: 'Every borrower completes a one-time identity check before they can borrow.'
         },
         {
            title: 'A call with a real person',
            description: 'The first time, borrowers join a short video call with our team.'
         },
         {
            title: 'Income papers',
            description: 'Moodeng also asks for proof of income, like a payslip.'
         }
      ],
      opportunitySection: {
         title: 'Why this matters',
         titleColor: 'text-indigo-500',
         items: [
            {
               title: 'Lower trust friction',
               description: 'Verification helps moo-lenders evaluate people they have never met.'
            },
            {
               title: 'Instead of illegal lending apps',
               description: 'Transparent loans can help borrowers avoid predatory emergency options.'
            }
         ]
      },
      ctaButtonConfig: mostNeededLendingButtons
   },
   {
      id: 'portable-credit',
      regionLabel: 'USDC',
      regionDetail: 'small emergency loans',
      regionSymbols: [{ label: 'USDC', value: '/icons/usdc-logo.png', type: 'image' }],
      title: 'Credit builders',
      titleColor: 'text-amber-500',
      accentColor: '#f59e0b',
      accentSoftColor: '#fffbeb',
      mainNumber: 'Small',
      mainNumberColor: 'text-zinc-900',
      subtitle: 'steps',
      features: [
         {
            title: 'Not huge money',
            description: 'The first loans are intentionally small, useful, and easier to repay responsibly.'
         },
         {
            title: 'Emergency plus progress',
            description: 'A borrower can solve a near-term problem while building a repayment record.'
         },
         {
            title: 'Independent credit',
            description: 'The record belongs to the borrower, not to where they work.'
         }
      ],
      opportunitySection: {
         title: 'Moo-lender upside',
         titleColor: 'text-amber-500',
         items: [
            {
               title: 'Fund useful moments',
               description: 'Support real needs without pretending every loan is life-changing.'
            },
            {
               title: 'Back repeat borrowers',
               description: 'Good repayment can become a signal for better future access.'
            }
         ]
      }
   }
];
