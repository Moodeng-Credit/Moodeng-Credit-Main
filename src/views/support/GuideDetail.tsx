import { Navigate, useParams } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { useLadderLive } from '@/lib/ladderGate';
import { useBakeryOn } from '@/views/pandesal/entry';
import NeedMoreHelp from '@/views/support/components/NeedMoreHelp';
import SupportHeader from '@/views/support/components/SupportHeader';
import { getGuideForLocale, guideBodyWithBakery, PANDESAL_SPEND_GUIDE } from '@/views/support/data/guides';
import HowCreditLevelsWork from '@/views/support/HowCreditLevelsWork';
import QrCashoutGuide, { QR_CASHOUT_GUIDE_SLUG } from '@/views/support/QrCashoutGuide';

const GUIDE_DETAIL_COPY = {
   en: {
      title: 'Guide',
      createdBy: 'Created by',
      lastUpdated: 'Last Updated',
      team: 'Moodeng Team'
   },
   fil: {
      title: 'Gabay',
      createdBy: 'Ginawa ng',
      lastUpdated: 'Huling update',
      team: 'Moodeng Team'
   },
   id: {
      title: 'Panduan',
      createdBy: 'Dibuat oleh',
      lastUpdated: 'Terakhir diperbarui',
      team: 'Tim Moodeng'
   },
   th: {
      title: 'คู่มือ',
      createdBy: 'สร้างโดย',
      lastUpdated: 'อัปเดตล่าสุด',
      team: 'ทีม Moodeng'
   },
   vi: {
      title: 'Hướng dẫn',
      createdBy: 'Tạo bởi',
      lastUpdated: 'Cập nhật lần cuối',
      team: 'Đội ngũ Moodeng'
   }
} as const;

export default function GuideDetail() {
   const { slug } = useParams<{ slug: string }>();
   const { locale } = useLocalization();
   // The ladder gate (src/lib/ladderGate.ts): closed or signed out = today's wording.
   const ladderLive = useLadderLive();
   const copy = GUIDE_DETAIL_COPY[locale] ?? GUIDE_DETAIL_COPY.en;
   const guide = getGuideForLocale(slug, locale, ladderLive);
   // The Pandesal guide's "never spent" line is untrue while the bakery is on for them: read only on that guide.
   const bakeryOn = useBakeryOn(slug === PANDESAL_SPEND_GUIDE.slug);

   if (!guide) {
      return <Navigate to="/support/guides" replace />;
   }

   // This guide gets a richer, SEO-optimized layout with custom graphics.
   if (slug === 'how-credit-levels-work') {
      return <HowCreditLevelsWork />;
   }

   if (slug === QR_CASHOUT_GUIDE_SLUG) {
      return (
         <div className="min-h-screen bg-md-neutral-200">
            <div className="max-w-[440px] mx-auto pb-28 flex flex-col">
               <SupportHeader title={copy.title} />
               <QrCashoutGuide variant="app" />
            </div>
         </div>
      );
   }

   return (
      <div className="min-h-screen bg-md-neutral-200">
         <div className="max-w-[440px] mx-auto pb-28 flex flex-col">
            <SupportHeader title={copy.title} />

            <div className="flex flex-col gap-md-4 p-md-4">
               <div className="flex flex-col gap-md-2">
                  <h1 className="text-md-h4 font-semibold text-md-heading tracking-[-0.96px]">{guide.title}</h1>
                  <div className="flex items-start gap-md-5">
                     <div className="flex items-center gap-md-1">
                        <img src="/hippos/thinking.png" alt="" className="w-8 h-8 rounded-full object-cover" />
                        <div className="flex flex-col">
                           <span className="text-md-b3 text-md-neutral-1000">{copy.createdBy}</span>
                           <span className="text-md-b2 font-medium text-md-neutral-1900">{copy.team}</span>
                        </div>
                     </div>
                     <div className="flex flex-col">
                        <span className="text-md-b3 text-md-neutral-1000">{copy.lastUpdated}</span>
                        <span className="text-md-b2 font-medium text-md-neutral-1900">{guide.lastUpdated}</span>
                     </div>
                  </div>
               </div>

               <article className="flex flex-col gap-md-3 text-md-b1 text-md-neutral-1200 whitespace-pre-line">
                  {bakeryOn ? guideBodyWithBakery(guide, locale) : guide.body}
               </article>

               <NeedMoreHelp />
            </div>
         </div>
      </div>
   );
}
