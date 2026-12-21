import { useSearchParams } from 'react-router-dom';

import { ProtectedRoute } from '@/components/ProtectedRoute';

import SharkChompPage from '@/app/chomp/page';

// Shark Chomp stays public (call reminders open it signed out), except in quest mode (?quest=1, the
// "earn a higher limit" card): the quest is saved on their account, so signed out they go to sign-in first
// and come back here (ProtectedRoute keeps where they were going).
export default function SharkChompRoute() {
   const [params] = useSearchParams();
   if (params.get('quest') === '1') {
      return (
         <ProtectedRoute>
            <SharkChompPage />
         </ProtectedRoute>
      );
   }
   return <SharkChompPage />;
}
