// Income interview: the page a link opens (moodeng.app/screen-interview/TOKEN) — from the Messenger follow-up
// when the next answer is a short video or a photo, and from the help rounds on a later day. The token is the
// pre-screening's own (the same secret its resume uses). It shows only the interview cards, picks up where
// they stopped, and ends with a plain thank-you. Nothing about a decision is shown here.
import { useState } from 'react';

import { useParams } from 'react-router-dom';

import InterviewFlow from '@/app/screen/intake/InterviewFlow';
import { AnswerRecorder } from '@/app/screen/page';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { UI_COPY } from '@/lib/intake/interview';

export default function InterviewResumePage() {
   const { token } = useParams<{ token: string }>();
   const [done, setDone] = useState(false);
   // Filipino when the app is in Filipino (picked earlier, or ?lang=fil), else when the phone is.
   const appInFilipino = useOptionalLocalization()?.locale === 'fil';
   const locale = appInFilipino || (typeof navigator !== 'undefined' && /^(fil|tl)/i.test(navigator.language)) ? 'fil' : 'en';
   const ok = typeof token === 'string' && /^[0-9a-f]{32}$/.test(token);
   return (
      <main className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col gap-4 px-4 py-6">
         {ok && !done ? <InterviewFlow Recorder={AnswerRecorder} locale={locale} onDone={() => setDone(true)} token={token} /> : null}
         {!ok || done ? (
            <p className="rounded-[20px] bg-white px-5 py-6 text-[17px] font-semibold text-[#3b2f4a] dark:bg-dv2-card dark:text-[#f5f0ff]">
               {UI_COPY.thanks[locale === 'fil' ? 'fil' : 'en']}
            </p>
         ) : null}
      </main>
   );
}
