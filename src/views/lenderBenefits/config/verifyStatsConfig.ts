import { BadgeCheck, Globe2, type LucideIcon, ShieldCheck } from 'lucide-react';

export interface VerifyStatsCardProps {
   title: string;
   titleColor: string;
   subtitle: string;
   description: string;
   icon: LucideIcon;
   accentColor: string;
   accentSoftColor: string;
}

export const VerifyStatsCardConfig: VerifyStatsCardProps[] = [
   {
      title: 'Identity verified',
      titleColor: 'text-sky-600',
      subtitle: 'Real-person signal',
      description: 'Borrowers pass an ID and selfie check before they can borrow.',
      icon: BadgeCheck,
      accentColor: '#0ea5e9',
      accentSoftColor: '#e0f2fe'
   },
   {
      title: 'Philippines first',
      titleColor: 'text-indigo-600',
      subtitle: 'Working people',
      description: 'Borrowers need a job or steady income, and a valid ID.',
      icon: Globe2,
      accentColor: '#6366f1',
      accentSoftColor: '#eef2ff'
   },
   {
      title: 'One borrower record',
      titleColor: 'text-emerald-600',
      subtitle: 'Less repeat-account risk',
      description: 'A verified borrower can build repayment history around one account instead of restarting with every new loan.',
      icon: ShieldCheck,
      accentColor: '#10b981',
      accentSoftColor: '#ecfdf5'
   }
];
