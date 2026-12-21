// Account page row that opens the Play list (/base-games). Shows only while the base_lessons switch is on for
// this account; otherwise renders nothing, so the Account page is unchanged.

import { useNavigate } from 'react-router-dom';

import { useBaseLessons } from '@/views/baseLessons/api';
import { ASSET } from '@/views/baseLessons/networks';
import { baseCopy, baseLangOf } from '@/views/baseLessons/strings';
import { useLocalization } from '@/i18n';

export default function BasePlayRow() {
   const navigate = useNavigate();
   const { locale } = useLocalization();
   const q = useBaseLessons();
   if (q.status !== 'success' || !q.data?.enabled) return null;
   const c = baseCopy(baseLangOf(locale));
   return (
      <button
         type="button"
         data-i18n-skip=""
         onClick={() => navigate('/base-games')}
         className="flex items-center justify-between px-md-5 py-md-3 border border-md-neutral-400 rounded-md-md w-full text-left transition-colors hover:bg-md-neutral-100 active:bg-md-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-md-primary-900"
      >
         <span className="flex items-center gap-3">
            <img src={ASSET('sprite-coin.webp')} alt="" className="size-6" />
            <span className="text-md-b1 font-medium text-md-neutral-1900 tracking-[-0.02em]">
               {c.play}: {c.playRow}
            </span>
         </span>
         <span aria-hidden="true" className="text-md-neutral-700">
            ›
         </span>
      </button>
   );
}
