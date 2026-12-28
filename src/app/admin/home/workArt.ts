import { ADMIN_ICONS, isAdminTab } from '@/app/admin/adminNav';
import type { BentoIconName } from '@/app/admin/scorecard/BentoIcon';

/** Kinds of work on Home without a page of their own; the others have the picture of their page. */
const WORK_ART: Readonly<Record<string, BentoIconName>> = {
   'calls-today': 'phone',
   notes: 'note',
   'interest-refunds': 'gift',
   'referral-claims': 'gift',
   creators: 'megaphone',
   'ai-lessons': 'bulb'
};

/** The picture of one kind of work waiting on Home (HomeWorkGroup.key). None for a kind nobody gave one. */
export const workArt = (key: string): BentoIconName | undefined => (isAdminTab(key) ? ADMIN_ICONS[key] : WORK_ART[key]);
