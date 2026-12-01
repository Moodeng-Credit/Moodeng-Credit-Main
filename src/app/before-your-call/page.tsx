import { useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useCallLesson } from '@/hooks/useCallLesson';
import type { RootState } from '@/store/store';
import CallLessonStep, { type CallLessonWhere } from '@/views/onboarding/CallLessonStep';

// moodeng.app/before-your-call: "3 things to know before your call" on its own page, the link in the booked-call
// and day-before Messenger messages (?from=msg) and the "While you wait" tile (?from=hub). Public: Messenger opens
// links signed out. Signed in, finishing it saves it as done (so the reminders stop offering it); signed out it just
// plays. Close goes back where they came from (the dashboard when there is no page to go back to).
export default function BeforeYourCallPage() {
   const navigate = useNavigate();
   const [params] = useSearchParams();
   const userId = useSelector((state: RootState) => state.auth.user?.id ?? null);
   const { state } = useCallLesson(userId);
   const where: CallLessonWhere = params.get('from') === 'hub' ? 'hub' : 'page';
   const leave = () => {
      if (window.history.length > 1) navigate(-1);
      else navigate(userId ? '/dashboard' : '/');
   };

   return (
      <main className="connect-ui mx-auto flex w-full max-w-[440px] flex-col bg-white">
         <CallLessonStep
            grows={state?.on === true ? state.grows : true}
            onDone={() => undefined}
            onSkip={leave}
            skipLabel="Close"
            userId={userId}
            where={where}
         />
      </main>
   );
}
