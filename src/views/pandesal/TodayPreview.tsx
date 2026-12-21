// /today-preview (dev only): the Today card on the MOCK server, so the daily spin can be checked signed out.
//   ?preset=limit_open | limit_month | limit_week | limit_used | limit_top | limit_win | limit_paced (comma-separated mock presets)
import { useMemo } from 'react';

import { useSearchParams } from 'react-router-dom';

import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import TodayCard from '@/views/pandesal/TodayCard';

export default function TodayPreview() {
   const [params] = useSearchParams();
   const presets = (params.get('preset') ?? '').split(',').filter(Boolean);
   const api = useMemo(() => createMockPandesalApi(makeWorld(...presets), { delayMs: 150 }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto max-w-[440px] px-5 py-6">
            <PandesalApiProvider api={api}>
               <TodayCard />
            </PandesalApiProvider>
         </div>
      </div>
   );
}
